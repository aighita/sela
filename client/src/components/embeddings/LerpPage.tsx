"use client";

import { useEffect, useMemo, useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Button, Spinner } from "@heroui/react";
import { ArrowLeftRight, ArrowRight, Route } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { SampleCard } from "@/components/exploration/SampleCard";
import type { EmbeddingPoint } from "@/lib/embedding-projection";
import type { EmbeddingPath } from "@/lib/embedding-lerp";
import { useLoadingTimeout } from "@/lib/use-loading-timeout";

function SoundPicker({ label, rows, value, onChange }: { label: string; rows: EmbeddingPoint[]; value: string; onChange: (id: string) => void }) {
  const [search, setSearch] = useState("");
  const matches = rows.filter(row => row.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const options = matches.slice(0, 100);
  const selected = rows.find(row => row.id === value);
  if (selected && !options.some(row => row.id === value)) options.unshift(selected);
  const fieldClass = "w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-accent";
  return <fieldset className="min-w-0 flex-1 space-y-2 rounded-2xl border border-border p-4">
    <legend className="px-2 text-xs font-medium uppercase tracking-widest text-muted">{label}</legend>
    <input aria-label={`Find ${label.toLowerCase()} sound`} type="search" placeholder="Find a sound by name…" value={search} onChange={event => setSearch(event.target.value)} className={fieldClass} />
    <select aria-label={`${label} sound`} value={value} onChange={event => onChange(event.target.value)} className={fieldClass} disabled={!rows.length}>
      <option value="">Choose a sound…</option>
      {options.map(row => <option key={row.id} value={row.id}>{row.name} · {row.category}</option>)}
    </select>
    <p className="text-xs text-muted">{matches.length ? matches.length > 100 ? `${matches.length} matches · showing the first 100; refine your search.` : `${matches.length} sounds` : "No matching sounds. Try another name."}</p>
  </fieldset>;
}

function PathPlot({ path, active, onSelect }: { path: EmbeddingPath; active: number; onSelect: (index: number) => void }) {
  let minX = 0, maxX = path.length, minY = -0.1, maxY = 0.1;
  for (const point of path.points) {
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
  }
  const scale = Math.min(820 / (maxX - minX), 260 / (maxY - minY));
  const x = (value: number) => 90 + (820 - (maxX - minX) * scale) / 2 + (value - minX) * scale;
  const y = (value: number) => 55 + (260 - (maxY - minY) * scale) / 2 + (maxY - value) * scale;
  const current = path.steps[active];
  const nearest = path.points.find(point => point.id === current.id);
  return <svg viewBox="0 0 1000 390" role="group" aria-label="Vector path. Choose a numbered step to inspect its nearest sound." className="block min-h-56 w-full">
    <defs><linearGradient id="lerp-gradient"><stop stopColor="#0f766e" /><stop offset="100%" stopColor="#7c3aed" /></linearGradient></defs>
    {path.points.map(point => <circle key={point.id} cx={x(point.x)} cy={y(point.y)} r={point.id === current.id ? 6 : 2.5} fill={point.id === current.id ? "#161616" : "#a3a99e"} opacity={point.id === current.id ? 1 : 0.35} />)}
    <line x1={x(0)} x2={x(path.length)} y1={y(0)} y2={y(0)} stroke="url(#lerp-gradient)" strokeWidth="3" />
    {nearest && <line x1={x(current.x)} y1={y(0)} x2={x(nearest.x)} y2={y(nearest.y)} stroke="#525252" strokeDasharray="5 5" />}
    {path.steps.map((step, index) => <g key={index} role="button" tabIndex={0} aria-label={`Step ${index + 1}, ${Math.round(step.t * 100)} percent`} aria-pressed={active === index} onClick={() => onSelect(index)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(index); } }} className="cursor-pointer outline-accent">
      <circle cx={x(step.x)} cy={y(0)} r={22} fill="transparent" />
      <circle cx={x(step.x)} cy={y(0)} r={active === index ? 10 : 6} fill={active === index ? "#161616" : "white"} stroke={index === path.steps.length - 1 ? "#7c3aed" : "#0f766e"} strokeWidth="2" />
      <text x={x(step.x)} y={y(0) + 34} textAnchor="middle" fontSize="12" fill="currentColor">{index + 1}</text>
    </g>)}
    <text x="30" y="365" fontSize="12" fill="#0f766e">SOURCE · 0%</text><text x="970" y="365" textAnchor="end" fontSize="12" fill="#7c3aed">DESTINATION · 100%</text>
  </svg>;
}

export function LerpPage() {
  const { results, status, loadMore } = usePaginatedQuery(api.search.embeddingPage, {}, { initialNumItems: 25 });
  const [namespace, setNamespace] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [active, setActive] = useState(0);
  const [computed, setComputed] = useState<{ rows: EmbeddingPoint[]; sourceId: string; destinationId: string; path?: EmbeddingPath; error?: string } | null>(null);
  const loaded = status === "Exhausted";
  const loadingExpired = useLoadingTimeout(!loaded, 60000);
  useEffect(() => { if (status === "CanLoadMore") loadMore(25); }, [status, loadMore]);
  const groups = useMemo(() => [...new Set(results.map(row => row.namespace))].sort(), [results]);
  const activeNamespace = groups.includes(namespace) ? namespace : groups[0];
  const rows = useMemo(() => results.filter(row => row.namespace === activeNamespace), [results, activeNamespace]);
  const source = rows.find(row => row.id === sourceId);
  const destination = rows.find(row => row.id === destinationId);
  const sourceKey = source?.id ?? "", destinationKey = destination?.id ?? "";
  const current = computed?.rows === rows && computed.sourceId === sourceKey && computed.destinationId === destinationKey ? computed : null;
  const path = current?.path;
  useEffect(() => {
    if (!loaded || !sourceKey || !destinationKey) return;
    const worker = new Worker(new URL("./lerp.worker.ts", import.meta.url), { type: "module" });
    const identity = { rows, sourceId: sourceKey, destinationId: destinationKey };
    const timer = setTimeout(() => { worker.terminate(); setComputed({ ...identity, error: "Path calculation timed out. Choose another pair to retry." }); }, 30000);
    worker.onmessage = (event: MessageEvent<{ path?: EmbeddingPath; error?: string }>) => { clearTimeout(timer); setComputed({ ...identity, ...event.data }); worker.terminate(); };
    worker.onerror = () => { clearTimeout(timer); setComputed({ ...identity, error: "Could not calculate the path. Reload to try again." }); worker.terminate(); };
    worker.postMessage({ rows, sourceId: sourceKey, destinationId: destinationKey });
    return () => { clearTimeout(timer); worker.terminate(); };
  }, [loaded, rows, sourceKey, destinationKey]);
  const step = path?.steps[active];
  const samples = useQuery(api.library.saved, step?.id ? { ids: [step.id] } : "skip");
  const sample = samples?.find(item => item.id === step?.id);
  const resetPair = () => { setSourceId(""); setDestinationId(""); setActive(0); };

  return <section>
    <p className="mb-2 flex items-center gap-2 text-xs uppercase tracking-[0.16em] text-muted"><Route size={14} />SOUND EXPLORATION</p>
    <h1 className="text-3xl font-medium tracking-[-0.045em] sm:text-4xl">Between two sounds.</h1>
    <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">Choose a source and a destination. Follow the line between their audio vectors and listen to the closest sounds along the way.</p>
    {!loaded && <p role="status" className="mt-5 flex items-center gap-2 text-sm text-muted"><Spinner size="sm" />{loadingExpired ? "The catalog is taking longer than expected. Check your connection or reload." : `Loading the public catalog · ${results.length} sounds found…`}</p>}
    {loaded && rows.length < 2 && <p role="status" className="mt-5 rounded-xl border border-border p-5 text-sm text-muted">At least two analyzed public sounds in the same model space are needed. Add and analyze sounds to explore a path.</p>}
    {groups.length > 1 && <label className="mt-5 block text-sm">Model space<select value={activeNamespace} onChange={event => { setNamespace(event.target.value); resetPair(); }} className="mt-2 block w-full rounded-xl border border-border bg-background p-3">{groups.map((group, index) => <option key={group} value={group}>Space {index + 1} · {results.find(row => row.namespace === group)?.model} · {results.filter(row => row.namespace === group).length} sounds</option>)}</select></label>}
    <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
      <SoundPicker label="Source" rows={rows} value={sourceKey} onChange={id => { setSourceId(id); setActive(0); }} />
      <Button variant="secondary" isIconOnly aria-label="Swap source and destination" isDisabled={!source || !destination} className="self-center" onPress={() => { setSourceId(destinationKey); setDestinationId(sourceKey); setActive(8 - active); }}><ArrowLeftRight size={18} /></Button>
      <SoundPicker label="Destination" rows={rows} value={destinationKey} onChange={id => { setDestinationId(id); setActive(0); }} />
    </div>
    <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-[#fafbf9]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4 text-xs text-muted"><span>Linear interpolation · normalized audio vectors</span><span>{rows.length} sounds{path ? ` · endpoint cosine ${path.endpointSimilarity.toFixed(3)}` : ""}</span></div>
      {path ? <PathPlot path={path} active={active} onSelect={setActive} /> : <div className="flex min-h-64 items-center justify-center gap-3 p-6 text-center text-sm text-muted">{current?.error ? <p role="alert" className="text-danger">{current.error}</p> : source && destination && loaded ? <><Spinner size="sm" /><span>Finding sounds along the path…</span></> : <><Route size={22} /><span>Choose two sounds to draw their path.</span></>}</div>}
    </div>
    {path && step && <>
      <div className="mt-5 flex items-center gap-4"><label htmlFor="lerp-position" className="shrink-0 text-sm">Position · {Math.round(step.t * 100)}%</label><input id="lerp-position" type="range" min="0" max="8" step="1" value={active} onChange={event => setActive(Number(event.target.value))} className="min-w-0 flex-1 accent-teal-700" aria-valuetext={`${Math.round(step.t * 100)} percent from source to destination`} /></div>
      <div className="mt-4 flex gap-2 overflow-x-auto pb-2" aria-label="Sounds along the path">{path.steps.map((item, index) => <button key={index} aria-pressed={index === active} onClick={() => setActive(index)} className={`min-w-36 flex-1 rounded-xl border p-3 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-accent ${index === active ? "border-teal-700 bg-teal-50" : "border-border hover:bg-surface-secondary"}`}><span className="text-muted">{index === 0 ? "Source" : index === 8 ? "Destination" : `Step ${index + 1}`} · {Math.round(item.t * 100)}%</span><span className="mt-2 block truncate font-medium" title={rows.find(row => row.id === item.id)?.name}>{rows.find(row => row.id === item.id)?.name ?? "Undefined midpoint"}</span></button>)}</div>
      <div className="mt-5 grid items-start gap-6 sm:grid-cols-[minmax(0,280px)_1fr]">
        {step.id ? sample ? <SampleCard key={`${active}:${sample.id}`} sample={sample} matchLabel={`Step ${active + 1} · cosine ${step.score?.toFixed(3)}`} downloadable /> : samples === undefined ? <p role="status" className="flex items-center gap-2 text-sm text-muted"><Spinner size="sm" />Loading sound…</p> : <p role="status" className="text-sm text-muted">This sound is no longer available.</p> : <p className="text-sm text-muted">Opposite vectors cancel at this midpoint, so there is no cosine match.</p>}
        <div className="space-y-3 py-2 text-sm leading-relaxed text-muted"><h2 className="flex items-center gap-2 font-medium text-foreground">{Math.round(step.t * 100)}% of the way <ArrowRight size={16} /></h2><p>The highlighted sound is the closest catalog match to this step in the original vector space. A sound may appear at several steps when the catalog has no closer match.</p><p>This view uses two linear axes aligned with your chosen path. Distances between other dots are compressed; matches use the full vectors. The dashed line connects the selected step to its nearest sound.</p><p>These are existing recordings, not synthesized blends. Click the card to listen.</p></div>
      </div>
    </>}
  </section>;
}
