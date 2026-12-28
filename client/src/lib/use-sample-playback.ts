"use client";

import { useEffect, useId, useRef, useState } from "react";

let context: AudioContext | null = null;
const EVENT = "sela:sample-playing";
const getContext = () => { context ??= new (window.AudioContext || window.webkitAudioContext!)(); return context; };

export function useSamplePlayback(url: string | undefined) {
  const id = useId();
  const audio = useRef<HTMLAudioElement | null>(null);
  const graph = useRef<{ source: MediaElementAudioSourceNode; analyser: AnalyserNode; gain: GainNode } | null>(null);
  const mounted = useRef(true);
  const attempt = useRef(0);
  const pendingStart = useRef<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.7);
  const [loop, setLoop] = useState(false);
  const [error, setError] = useState("");
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const pause = () => { attempt.current++; audio.current?.pause(); if (mounted.current) setLoading(false); };
  const stop = () => { pause(); pendingStart.current = null; if (audio.current) audio.current.currentTime = 0; };
  const play = (startAt?: number) => {
    if (!url) { setError("No audio source is available for this sample."); return; }
    const current = ++attempt.current;
    setError(""); setLoading(true);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: id }));
    try {
      if (!audio.current) {
        const element = new Audio(url); element.preload = "none"; element.loop = loop;
        element.onplaying = () => { if (mounted.current) { setPlaying(true); setLoading(false); } };
        element.onpause = () => { if (mounted.current) setPlaying(false); };
        element.onended = () => { if (mounted.current) setPlaying(false); };
        element.ontimeupdate = () => { if (mounted.current) setPosition(element.currentTime); };
        element.onloadedmetadata = () => {
          if (mounted.current && Number.isFinite(element.duration)) {
            setDuration(element.duration);
            if (pendingStart.current !== null) { element.currentTime = Math.min(pendingStart.current, Math.max(0, element.duration - 0.05)); pendingStart.current = null; }
          }
        };
        element.onerror = () => { if (mounted.current) { setError("Couldn’t load this audio. Try again or check your session."); setLoading(false); setPlaying(false); } };
        audio.current = element;
        const ctx = getContext();
        const source = ctx.createMediaElementSource(element);
        const analyser = ctx.createAnalyser(); analyser.fftSize = 1024;
        const gain = ctx.createGain(); gain.gain.value = volume;
        source.connect(gain); gain.connect(analyser); analyser.connect(ctx.destination);
        graph.current = { source, analyser, gain }; setAnalyser(analyser);
      }
      // Call both directly in the click gesture so Safari permits playback.
      if (audio.current.error) audio.current.load();
      if (startAt !== undefined && Number.isFinite(startAt)) {
        pendingStart.current = Math.max(0, startAt);
        if (audio.current.readyState >= 1 && Number.isFinite(audio.current.duration)) {
          audio.current.currentTime = Math.min(pendingStart.current, Math.max(0, audio.current.duration - 0.05)); pendingStart.current = null;
        }
      }
      void getContext().resume().catch(() => { if (mounted.current && attempt.current === current) { setError("Audio is blocked. Press play to try again."); setLoading(false); } });
      void audio.current.play().catch(() => { if (mounted.current && attempt.current === current) { setError("Playback couldn’t start. Press play to try again."); setLoading(false); setPlaying(false); } });
    } catch { setError("Audio playback is unavailable in this browser."); setLoading(false); }
  };
  const seek = (value: number) => { if (audio.current && Number.isFinite(audio.current.duration)) { audio.current.currentTime = Math.max(0, Math.min(value, audio.current.duration)); setPosition(audio.current.currentTime); } };
  const changeVolume = (value: number) => { const next = Math.max(0, Math.min(value, 1)); setVolume(next); if (graph.current) graph.current.gain.gain.value = next; };
  const toggleLoop = () => { const next = !loop; setLoop(next); if (audio.current) audio.current.loop = next; };
  useEffect(() => {
    mounted.current = true;
    const otherStarted = (event: Event) => { if ((event as CustomEvent).detail !== id) pause(); };
    const hidden = () => { if (document.hidden) pause(); };
    window.addEventListener(EVENT, otherStarted); document.addEventListener("visibilitychange", hidden);
    return () => {
      mounted.current = false; window.removeEventListener(EVENT, otherStarted); document.removeEventListener("visibilitychange", hidden);
      const element = audio.current;
      if (element) { element.onplaying = element.onpause = element.onended = element.ontimeupdate = element.onloadedmetadata = element.onerror = null; element.pause(); element.removeAttribute("src"); element.load(); }
      const nodes = graph.current; nodes?.source.disconnect(); nodes?.analyser.disconnect(); nodes?.gain.disconnect(); audio.current = null; graph.current = null;
    };
  }, [id, url]);
  return { play, pause, stop, seek, changeVolume, toggleLoop, playing, loading, position, duration, volume, loop, error, analyser };
}
