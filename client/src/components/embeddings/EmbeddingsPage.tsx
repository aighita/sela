"use client";

import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Button, Card, Chip, Label, ListBox, Select, Spinner } from "@heroui/react";
import { Box, Maximize2, Orbit, RotateCcw, X } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { EmbeddingPoint, EmbeddingProjection } from "@/lib/embedding-projection";
import { SampleCard } from "@/components/exploration/SampleCard";

const Scene = dynamic(() => import("./EmbeddingScene"), { ssr: false, loading: () => <Loading label="Loading 3D viewer…" /> });
const COLORS = { Drums: "bg-orange-600", Bass: "bg-violet-500", Keys: "bg-teal-600", Textures: "bg-blue-500", Tracks: "bg-green-700", Samples: "bg-amber-600" };
function Loading({ label }: { label: string }) {
  return <div role="status" className="pointer-events-none absolute top-4 right-4 z-10 flex items-center gap-2 rounded-full border border-border bg-white/90 px-3 py-2 text-xs text-muted shadow-sm"><Spinner size="sm" /><span>{label}</span></div>;
}

class ViewerBoundary extends Component<{ children: ReactNode; message: string }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <Card role="alert" className="m-6 gap-4 border border-border p-6 shadow-none"><Card.Title>Embedding space unavailable</Card.Title><Card.Description>{this.props.message}</Card.Description><Button size="sm" variant="secondary" onPress={() => window.location.reload()}>Reload</Button></Card> : this.props.children;
  }
}

function EmbeddingsContent() {
  const { results, status, loadMore } = usePaginatedQuery(api.search.embeddingPage, {}, { initialNumItems: 25 });
  const [mode, setMode] = useState<"2d" | "3d">("3d");
  const [namespace, setNamespace] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cameraVersion, setCameraVersion] = useState(0);
  type ProjectionJob = { rows: EmbeddingPoint[]; final: boolean };
  const enqueue = useRef<((job: ProjectionJob) => void) | null>(null);
  const [computed, setComputed] = useState<{ rows: EmbeddingPoint[]; final: boolean; projection?: EmbeddingProjection; error?: string } | null>(null);
  // Automatically consume all pages, not a silent latest-256 subset.
  useEffect(() => { if (status === "CanLoadMore") loadMore(25); }, [status, loadMore]);
  const groups = useMemo(() => {
    const all = new Map<string, { model: string; modelVersion: string; count: number }>();
    for (const row of results) {
      const previous = all.get(row.namespace);
      all.set(row.namespace, { model: row.model, modelVersion: row.modelVersion, count: (previous?.count ?? 0) + 1 });
    }
    return [...all.entries()].sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]));
  }, [results]);
  const activeNamespace = groups.some(([key]) => key === namespace) ? namespace : groups[0]?.[0];
  const rows = useMemo(() => results.filter(row => row.namespace === activeNamespace), [results, activeNamespace]);
  const loaded = status === "Exhausted";
  useEffect(() => {
    const worker = new Worker(new URL("./projection.worker.ts", import.meta.url), { type: "module" });
    let disposed = false;
    let active: ProjectionJob | null = null;
    let pending: ProjectionJob | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let requestId = 0;
    const send = (job: ProjectionJob) => {
      active = job;
      timer = setTimeout(() => {
        disposed = true; worker.terminate(); enqueue.current = null;
        setComputed({ ...job, error: "Projection took too long. Reload to try again." });
      }, 180000);
      worker.postMessage({ ...job, requestId: ++requestId });
    };
    worker.onmessage = (event: MessageEvent<{ projection?: EmbeddingProjection; error?: string }>) => {
      if (disposed || !active) return;
      clearTimeout(timer); setComputed({ ...active, ...event.data }); active = null;
      if (pending) { const next = pending; pending = null; send(next); }
    };
    worker.onerror = () => {
      if (disposed) return;
      disposed = true; clearTimeout(timer); worker.terminate(); enqueue.current = null;
      setComputed({ rows: active?.rows ?? [], final: false, error: "The projection worker could not start. Reload or check your browser's worker policy." });
    };
    // Keep the in-flight preview; coalesce arrivals instead of cancelling it.
    enqueue.current = job => { if (active) pending = job; else send(job); };
    return () => { disposed = true; clearTimeout(timer); worker.terminate(); enqueue.current = null; };
  }, []);
  useEffect(() => {
    if (rows.length) enqueue.current?.({ rows, final: loaded });
  }, [loaded, rows]);
  const projection = computed?.rows[0]?.namespace === activeNamespace ? computed?.projection : undefined;
  const projectionError = computed?.error;
  const finalized = loaded && computed?.rows === rows && computed.final;
  const points = useMemo(() => {
    const ids = new Set<string>(rows.map(row => row.id));
    return projection?.points.filter(point => ids.has(point.id)) ?? [];
  }, [projection, rows]);
  const selected = rows.find(row => row.id === selectedId);
  const sample = useQuery(api.library.saved, selected ? { ids: [selected.id] } : "skip");
  const categories = [...new Set(rows.map(row => row.category))].sort();
  const variance = projection ? projection.explainedVariance.slice(0, mode === "2d" ? 2 : 3).reduce((sum, value) => sum + value, 0) : 0;

  return <section>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div><p className="mb-2 flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-muted"><Orbit size={14} />ANALYZED AUDIO</p><h1 className="text-3xl font-medium tracking-[-0.045em] sm:text-4xl">Embedding space.</h1></div>
      <div className="flex items-center gap-2">
        <div role="group" aria-label="Projection dimensions" className="flex gap-1 rounded-full bg-surface-secondary p-1">
          <Button size="sm" variant={mode === "2d" ? "secondary" : "ghost"} aria-pressed={mode === "2d"} onPress={() => setMode("2d")}><Maximize2 size={14} />2D</Button>
          <Button size="sm" variant={mode === "3d" ? "secondary" : "ghost"} aria-pressed={mode === "3d"} onPress={() => setMode("3d")}><Box size={14} />3D</Button>
        </div>
        <Button size="sm" variant="secondary" aria-label="Reset camera" onPress={() => setCameraVersion(value => value + 1)}><RotateCcw size={14} />Reset view</Button>
      </div>
    </div>
    {groups.length > 1 && <div role="group" aria-label="Embedding model namespace" className="mb-4 flex flex-wrap gap-2">{groups.map(([key, group], index) => <span key={key} title={key}><Button size="sm" variant={key === activeNamespace ? "secondary" : "ghost"} aria-pressed={key === activeNamespace} onPress={() => { setNamespace(key); setSelectedId(null); }}>Space {index + 1} · {group.model} · {group.modelVersion.replace("sha256:", "").slice(0, 8)} · {group.count}</Button></span>)}</div>}
    <div className="relative h-[min(70dvh,720px)] min-h-[420px] overflow-hidden rounded-2xl border border-border bg-[#fafbf9]">
      <ViewerBoundary key={`${activeNamespace}:${mode}:${cameraVersion}`} message="The WebGL viewer could not initialize. Enable hardware acceleration or try another browser."><Scene rows={rows} points={points} mode={mode} selectedId={selected?.id ?? null} onSelect={setSelectedId} /></ViewerBoundary>
      {loaded && !rows.length && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center"><Orbit size={28} className="text-muted" /><h2 className="text-lg font-medium">No indexed audio yet.</h2><p className="max-w-md text-sm text-muted">Analyze samples and run the embedding backfill to populate this space. Only ready, public samples with compatible vectors appear.</p></div>}
      {projectionError ? <p role="alert" className="absolute right-4 top-4 max-w-sm rounded-xl border border-danger/20 bg-white/95 p-4 text-sm text-danger">{projectionError}</p>
        : (!loaded || (rows.length > 0 && !finalized)) && <Loading label={!loaded ? `Loading embeddings · ${results.length} found` : `Finalizing PCA · ${points.length} dots`} />}
      {projection && <div className="pointer-events-none absolute left-4 top-16 flex flex-wrap items-center gap-2 sm:top-4"><Chip size="sm" variant="soft">{points.length} sounds</Chip><Chip size="sm" variant="soft">{finalized ? "PCA" : "Preview"} · {mode === "2d" ? "PC1 / PC2" : "PC1 / PC2 / PC3"}</Chip></div>}
      {selected && <aside aria-label="Selected sample" className="absolute right-3 bottom-3 z-10 w-60 max-w-[calc(100%-24px)] rounded-2xl bg-white shadow-lg sm:right-4 sm:bottom-4 sm:w-64">
        <div className="flex items-center justify-between px-3 py-1"><span className="text-[10px] uppercase tracking-wider text-muted">Selected sound</span><Button size="sm" variant="ghost" isIconOnly aria-label="Clear sample selection" onPress={() => setSelectedId(null)}><X size={14} /></Button></div>
        {sample === undefined ? <div role="status" className="flex h-40 items-center justify-center"><Spinner /></div> : sample[0] ? <SampleCard key={sample[0].id} sample={sample[0]} downloadable /> : <p className="p-4 text-sm text-muted">This sound is no longer public or available.</p>}
      </aside>}
      {projection && <p className={`pointer-events-none absolute bottom-4 text-[11px] text-muted ${mode === "3d" ? "left-28" : "left-4"}`}>{mode === "3d" ? "Drag to orbit · right-drag to pan" : "Drag to pan"} · scroll to zoom</p>}
    </div>
    <div className="mt-4 flex flex-wrap items-start justify-between gap-3 text-xs text-muted">
      <div className="flex flex-wrap gap-x-4 gap-y-2">{categories.map(category => <span key={category} className="flex items-center gap-1.5"><span className={`size-2 rounded-full ${COLORS[category]}`} />{category}</span>)}</div>
      <p>{projection && finalized ? `${(variance * 100).toFixed(1)}% of variance shown` : "512D audio embeddings · live preview"}</p>
    </div>
    {rows.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-3">
      <Select className="w-full max-w-sm" placeholder="Choose a point or sample…" value={selected?.id ?? null} onChange={key => setSelectedId(key === null ? null : String(key))}>
        <Label className="text-xs text-muted">Select a sound</Label>
        <Select.Trigger><Select.Value /><Select.Indicator /></Select.Trigger>
        <Select.Popover><ListBox items={rows}>{row => <ListBox.Item id={row.id} textValue={row.name}>{row.name}<ListBox.ItemIndicator /></ListBox.Item>}</ListBox></Select.Popover>
      </Select>
    </div>}
    <p className="mt-3 max-w-3xl text-xs leading-relaxed text-muted">PCA compresses 512 dimensions into a view, so nearby dots are not guaranteed nearest neighbors in the full embedding space. Axes are principal components, not BPM or key. Positions are recomputed when the public corpus changes; incompatible model versions are never mixed.</p>
  </section>;
}

export function EmbeddingsPage() {
  return <ViewerBoundary message="Could not load the public embedding index. Check your connection and deploy the latest Convex functions, then reload."><EmbeddingsContent /></ViewerBoundary>;
}
