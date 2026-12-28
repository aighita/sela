"use client";

import { useEffect, useRef, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { Button, Card, Chip, Link } from "@heroui/react";
import { ArrowRight, Mic, RotateCcw } from "lucide-react";
import CrystalizedBall from "@/components/CrystalizedBall";
import VoicePill, { type VoicePillStopReason } from "@/components/VoicePill";
import { encodeWav, type HumResult } from "@/lib/hum";
import { PITCH_CLASSES } from "@/lib/exploration";
import { AuthStateTransition, SessionLoading } from "@/components/auth/AuthStateTransition";
import { SampleCard } from "@/components/exploration/SampleCard";
import { useAnalyzerHealth } from "@/lib/use-analyzer-health";
import { api } from "../../../convex/_generated/api";
import { isSearching } from "../../../convex/melodyJobState";

type Phase = "idle" | "permission" | "recording" | "processing" | "done" | "error";
interface Capture { chunks: Float32Array[]; rate: number; source: MediaStreamAudioSourceNode; node: AudioWorkletNode; mute: GainNode; }
const loadedContexts = new WeakSet<AudioContext>();

export function HumPage() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const [mode, setMode] = useState<"melody" | "audio">("melody");
  const analyzer = useAnalyzerHealth(mode === "melody" ? "melody" : "embeddings");
  const [localPhase, setPhase] = useState<Phase>("idle");
  const [localError, setError] = useState("");
  const [localResult, setResult] = useState<HumResult | null>(null);
  const latestJob = useQuery(api.melodyJobs.latest, isAuthenticated ? {} : "skip");
  const cancelJob = useMutation(api.melodyJobs.cancel);
  const [hiddenJobId, setHiddenJobId] = useState<string | null>(null);
  const job = mode === "melody" && isAuthenticated && latestJob?.id !== hiddenJobId ? latestJob : null;
  const searching = !!job && isSearching(job.status);
  const phase: Phase = job ? searching ? "processing" : job.status === "failed" ? "error" : job.status === "cancelled" ? "idle" : "done" : localPhase;
  const error = job?.error || localError;
  const result: HumResult | null = job && job.duration > 0 ? { method: "melody", duration: job.duration, searched: job.searched, matches: job.matches, library: "real", cleanupPending: false } : localResult;
  const capture = useRef<Capture | null>(null);
  const audioLevel = useRef(0);
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const dispose = () => {
    const active = capture.current;
    capture.current = null;
    audioLevel.current = 0;
    if (active) { active.source.disconnect(); active.node.disconnect(); active.mute.disconnect(); active.node.port.close(); }
    return active;
  };
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; request.current?.abort(); dispose(); };
  }, []);

  const start = () => { setHiddenJobId(latestJob?.id ?? null); generation.current++; audioLevel.current = 0; setResult(null); setError(""); setPhase("permission"); };
  const audioReady = async (stream: MediaStream, context: AudioContext) => {
    const current = generation.current;
    if (!context.audioWorklet) throw new Error("AudioWorklet unavailable");
    if (!loadedContexts.has(context)) {
      await context.audioWorklet.addModule("/hum-recorder.js");
      loadedContexts.add(context);
    }
    if (!alive.current || current !== generation.current || stream.getAudioTracks().every(track => track.readyState === "ended")) return;
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "hum-recorder");
    const mute = context.createGain(); mute.gain.value = 0;
    const active: Capture = { chunks: [], rate: context.sampleRate, source, node, mute };
    capture.current = active;
    node.port.onmessage = (event: MessageEvent<Float32Array>) => {
      if (capture.current !== active || !(event.data instanceof Float32Array)) return;
      active.chunks.push(event.data);
      // Measure the same PCM being recorded, without rerendering the page per chunk.
      let energy = 0;
      for (const sample of event.data) energy += sample * sample;
      const rms = Math.sqrt(energy / Math.max(1, event.data.length));
      // Gate quiet background noise; map -50 to -12 dBFS onto the visual range.
      audioLevel.current = Math.min(1, Math.max(0, (20 * Math.log10(Math.max(rms, 1e-8)) + 50) / 38));
    };
    source.connect(node); node.connect(mute); mute.connect(context.destination);
    setPhase("recording");
  };
  const stop = async ({ reason }: { reason: VoicePillStopReason }) => {
    generation.current++;
    const active = dispose();
    if (!alive.current) return;
    if (reason === "unmount") { setPhase("idle"); return; }
    if (reason === "mic-denied") { setError("Microphone access or audio capture failed. Allow microphone access and use HTTPS or localhost."); setPhase("error"); return; }
    if (!["tap", "key", "release", "limit"].includes(reason) || !active) { setPhase("idle"); return; }
    const samples = active.chunks.reduce((sum, chunk) => sum + chunk.length, 0);
    if (samples / active.rate < (mode === "melody" ? 3 : 0.5)) { setError(mode === "melody" ? "Hum several changing notes for at least 3 seconds." : "Record at least half a second before stopping."); setPhase("error"); return; }
    setPhase("processing");
    const controller = new AbortController(); request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 290000);
    try {
      const response = await fetch(`/api/hum?mode=${mode}`, { method: "POST", headers: { "Content-Type": "audio/wav" }, body: encodeWav(active.chunks, active.rate), signal: controller.signal });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "Analysis failed");
      if (alive.current) {
        if (response.status === 202 && body.method === "melody" && typeof body.jobId === "string") {
          // The reactive job query owns progress/results from here, even after
          // navigation or reload. No long-lived Next.js request or client poll.
          setPhase("processing");
        } else { setResult(body as HumResult); setPhase("done"); }
      }
    } catch (failure) {
      if (alive.current) { setError(controller.signal.aborted ? "Analysis timed out. Please try again." : failure instanceof Error ? failure.message : "Analysis failed. Please try again."); setPhase("error"); }
    } finally { window.clearTimeout(timeout); request.current = null; }
  };

  const status = phase === "permission" ? "Allow microphone access…" : phase === "recording" ? "Listening. Tap again to find matches." : phase === "processing" ? mode === "melody" ? job?.status === "matching" ? `Searching the library · ${job.searched} recordings compared · matches update live…` : job?.status === "queued" ? "Your melody search is queued…" : "Tracing your melody…" : "Analyzing your sound and finding matches…" : phase === "done" ? "Your sound, explored." : mode === "melody" ? "Hum a changing melody for 3–15 seconds. No backing track needed." : "Play a sample or loop to find a similar sound.";
  return <>
    <section className="mx-auto flex max-w-2xl flex-col items-center text-center">
      <Chip size="sm" variant="soft"><Mic size={13} aria-hidden="true" /><Chip.Label>SOUND SEARCH</Chip.Label></Chip>
      <h1 className="mt-4 text-4xl font-medium tracking-[-0.045em] sm:text-5xl">Start with a hum.</h1>
      <div role="group" aria-label="Search method" className="mt-5 flex gap-2">
        {(["melody", "audio"] as const).map(value => <Button key={value} size="sm" variant={mode === value ? "primary" : "secondary"} aria-pressed={mode === value} isDisabled={["permission", "recording", "processing"].includes(phase)} onPress={() => { setHiddenJobId(latestJob?.id ?? null); setMode(value); setResult(null); setError(""); setPhase("idle"); }}>{value === "melody" ? "Hum a melody" : "Match a sound"}</Button>)}
      </div>
      <div className="relative mt-3 h-64 w-full sm:h-80" aria-hidden="true"><CrystalizedBall preset="frost" theme="light" color="#00a6ff" particleCount={5000} size={0.7} speed={phase === "recording" ? 1.3 : phase === "processing" ? 0.8 : 0.25} audioLevelRef={audioLevel} glow={0.3} interactive intro electricalBorder={false}/></div>
      <p role="status" aria-live="polite" className="min-h-6 text-sm text-muted">{status}</p>
      {searching && <Button size="sm" variant="ghost" className="mt-2" onPress={() => { void cancelJob({ jobId: job.id }).then(() => setPhase("idle")).catch(() => setError("Could not cancel the search. Try again.")); }}>Cancel search</Button>}
      <AuthStateTransition state={analyzer} className="mt-3 flex min-h-6 justify-center">
        <Chip size="sm" variant="soft" color={analyzer === "online" ? "success" : analyzer === "offline" ? "danger" : "default"} role="status" aria-live="polite">{analyzer === "checking" ? "Checking analyzer…" : analyzer === "online" ? "Analyzer Online" : "Analyzer Offline — recording unavailable"}</Chip>
      </AuthStateTransition>
      <AuthStateTransition state={isLoading ? "loading" : isAuthenticated ? "signed-in" : "signed-out"} className="my-6 flex min-h-14 w-full items-center justify-center">
      {isLoading ? <SessionLoading /> : isAuthenticated ? <div className="flex min-h-14 w-full items-center justify-center">
        <VoicePill reactive="mic" mode="toggle" size={48} accentColor="#2e4935" iconColor="#2e4935" background="#edf1ed" maxDuration={30} slideToCancel={false} showCancelButton disabled={latestJob === undefined || phase === "processing" || (analyzer !== "online" && phase !== "recording" && phase !== "permission")} ariaLabel={phase === "recording" || phase === "permission" ? "Stop recording and find similar sounds" : "Record a hum or sound"} onStart={start} onAudioReady={audioReady} onStop={stop}
          className="left-0 data-[state=listening]:[left:calc((var(--vp-reach)+var(--vp-extra)+var(--vp-cancel-width))/2)] [transition:left_var(--vp-open)_cubic-bezier(0.23,1,0.32,1),transform_160ms_ease,color_150ms_ease] motion-reduce:[transition:none]" />
      </div> : <Link href="/auth?mode=signin" className="gap-2">Sign in to use your microphone<ArrowRight size={16} aria-hidden="true" /></Link>}
      </AuthStateTransition>
      <p className="max-w-md text-xs leading-relaxed text-muted">Tap the microphone to start, then stop to find matches. X discards the take. Up to 30 seconds. Your recording is uploaded privately for analysis, then deleted. Escape or moving away from this tab also discards a take.</p>
      {error && <Card className="mt-5 w-full gap-3 border border-danger/20 p-4 shadow-none" role="alert"><Card.Description className="text-danger">{error}</Card.Description><Button size="sm" variant="secondary" onPress={() => { setHiddenJobId(latestJob?.id ?? null); setError(""); setPhase("idle"); }}><RotateCcw size={14} aria-hidden="true" />Try again</Button></Card>}
    </section>
    {result && <section className="mt-12">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4"><div><h2 className="text-xl font-medium">{result.method === "melody" ? "Melodic matches" : "Similar sounds in Sela"}</h2><p className="mt-1 text-xs text-muted">{result.method === "melody" ? `Ranked by pitch sequence alignment across ${result.searched} indexed recordings. Click to hear the matched passage. These are candidates, not confirmed song identifications.` : "Ranked by audio embedding similarity—not melody recognition."}</p></div><Chip variant="soft" size="sm">{result.duration.toFixed(1)}s{result.method === "embedding" && <> · {result.analysis.rhythm.mapBpm?.toFixed(0) ?? "—"} BPM · {result.analysis.tonal.pitchClass === null ? "Unpitched" : PITCH_CLASSES[result.analysis.tonal.pitchClass]}</>}</Chip></div>
      {searching && <p role="status" className="mb-4 text-sm text-muted">Provisional matches · rankings may change as more recordings are compared. You can play results while the search continues.</p>}
      {!result.matches.length && <p className="mb-5 text-sm text-muted">{result.method === "melody" ? searching ? "Looking for melodic matches…" : result.searched ? "No melodic matches were returned for this recording." : "No searchable melody sequences are available. Run library:melodies to index existing samples; new My Library uploads are indexed automatically." : "No compatible audio embeddings were found. Backfill library embeddings or add samples through My Library."}</p>}
      {result.cleanupPending && <p role="status" className="mb-4 text-sm text-warning">Recording cleanup is pending; the scheduled backup will retry it.</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{result.method === "melody"
        ? result.matches.map(({ sample, startSeconds, endSeconds }) => <SampleCard key={sample.id} sample={sample} startAt={startSeconds} matchLabel={`Melody · ${startSeconds.toFixed(1)}–${endSeconds.toFixed(1)}s`} downloadable />)
        : result.matches.map(({ sample, score }) => <SampleCard key={sample.id} sample={sample} score={score} downloadable />)}</div>
    </section>}
  </>;
}
