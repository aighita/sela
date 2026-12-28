"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAction, useConvexAuth, usePaginatedQuery, useQuery } from "convex/react";
import { Button, Spinner } from "@heroui/react";
import { ArrowLeft, Bookmark, Compass, X } from "lucide-react";
import { SampleCard } from "./SampleCard";
import { type AudioSample } from "@/lib/exploration";
import { api } from "../../../convex/_generated/api";
import { UploadSample, type UploadedSampleSearch } from "./UploadSample";
import { useSavedSamples } from "@/lib/saved-samples";
import { AuthStateTransition } from "@/components/auth/AuthStateTransition";

export default function ExplorationPage() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [savedOnly, setSavedOnly] = useState(false);
  const [uploadedSearch, setUploadedSearch] = useState<UploadedSampleSearch | null>(null);
  const { saved, toggle, isLoaded: savesLoaded } = useSavedSamples();
  const { isAuthenticated, isLoading: sessionLoading } = useConvexAuth();
  const { results, status, loadMore } = usePaginatedQuery(api.library.explore, {}, { initialNumItems: 30 });
  const savedSamples = useQuery(api.library.saved, { ids: [...saved].slice(0, 256) });
  const findSimilar = useAction(api.search.similar);
  const recommend = useAction(api.search.recommended);
  const savedKey = JSON.stringify([...saved].slice(-256));
  const personalizing = isAuthenticated && saved.size > 0;
  const browsing = !savedOnly && !selectedId && !uploadedSearch;
  const [recommendations, setRecommendations] = useState<{ key: string; matches: { sample: AudioSample; score: number }[] } | null>(null);
  useEffect(() => {
    if (sessionLoading || !savesLoaded || !personalizing || !browsing) return;
    let cancelled = false;
    recommend({ savedIds: JSON.parse(savedKey) as string[] }).then(result => {
      if (!cancelled) setRecommendations({ key: savedKey, matches: result.matches });
    }).catch(() => {
      // Recommendations are optional: the public library remains usable.
      if (!cancelled) setRecommendations({ key: savedKey, matches: [] });
    });
    return () => { cancelled = true; };
  }, [recommend, sessionLoading, savesLoaded, personalizing, browsing, savedKey]);
  const feedWaiting = browsing && (sessionLoading || !savesLoaded || (personalizing && recommendations?.key !== savedKey));
  const personalized = personalizing && recommendations?.key === savedKey && recommendations.matches.length > 0;
  const [search, setSearch] = useState<{ id: string; selected: AudioSample | null; matches: { sample: AudioSample; score: number }[]; error: string | null } | null>(null);
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    findSimilar({ query: { sampleId: selectedId }, limit: 60 }).then(result => {
      if (!cancelled) setSearch({ id: selectedId, selected: result.selected, matches: result.matches, error: null });
    }).catch(error => {
      if (!cancelled) setSearch({ id: selectedId, selected: null, matches: [], error: error instanceof Error ? error.message : "Could not find similar sounds" });
    });
    return () => { cancelled = true; };
  }, [selectedId, findSimilar]);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = sentinel.current;
    if (!target || feedWaiting || savedOnly || selectedId || uploadedSearch || status !== "CanLoadMore") return;
    const observer = new IntersectionObserver(entries => { if (entries[0].isIntersecting) loadMore(30); }, { rootMargin: "600px" });
    observer.observe(target);
    return () => observer.disconnect();
  }, [status, loadMore, savedOnly, selectedId, uploadedSearch, feedWaiting]);
  const selected = (search?.id === selectedId ? search.selected : null) || results.find(sample => sample.id === selectedId) || savedSamples?.find(sample => sample.id === selectedId) || search?.matches.find(({ sample }) => sample.id === selectedId)?.sample || uploadedSearch?.matches.find(({ sample }) => sample.id === selectedId)?.sample;
  const loading = feedWaiting || status === "LoadingFirstPage" || (savedOnly && savedSamples === undefined) || (!!selectedId && search?.id !== selectedId);
  const matches = useMemo(() => {
    if (uploadedSearch && !selectedId) return uploadedSearch.matches;
    if (selectedId) return search?.id === selectedId && !search.error ? [...(search.selected ? [{ sample: search.selected, score: null }] : []), ...search.matches] : [];
    if (!savedOnly && personalized && recommendations) {
      const recommendedIds = new Set(recommendations.matches.map(({ sample }) => sample.id));
      return [...recommendations.matches, ...results.filter(sample => !recommendedIds.has(sample.id) && !saved.has(sample.id)).map(sample => ({ sample, score: null }))];
    }
    return (savedOnly ? savedSamples || [] : results).map(sample => ({ sample, score: null as number | null }));
  }, [savedOnly, savedSamples, results, search, uploadedSearch, selectedId, personalized, recommendations, saved]);
  const explore = (id: string) => {
    if (selectedId) setHistory(current => [...current, selectedId]);
    setSelectedId(id);
    setSavedOnly(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  };
  const reset = () => { setSelectedId(null); setHistory([]); setUploadedSearch(null); };

  return <>
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="mb-3 flex items-center gap-2 text-xs text-muted"><span className="size-1.5 rounded-full bg-accent" />THE SOUND LIBRARY</div>
        <h1 className="text-3xl font-medium tracking-[-0.045em] sm:text-4xl">{selected || uploadedSearch ? "More like this." : "Explore sounds."}</h1>
      </div>
    </div>
    <UploadSample mode="search" onAnalyzed={result => { setUploadedSearch(result); setSelectedId(null); setHistory([]); setSavedOnly(false); }} toolbar={
      <div className="flex gap-1 rounded-full bg-surface-secondary p-1">
        <Button size="sm" variant={!savedOnly ? "secondary" : "ghost"} aria-pressed={!savedOnly} onPress={() => { setSavedOnly(false); reset(); }}><Compass size={15} aria-hidden="true" />Explore</Button>
        <Button size="sm" variant={savedOnly ? "secondary" : "ghost"} aria-pressed={savedOnly} onPress={() => { setSavedOnly(true); reset(); }}><Bookmark size={15} aria-hidden="true" />Saved {!!savedSamples?.length && <span>{savedSamples.length}</span>}</Button>
      </div>
    } />
    <div className="mb-5 flex min-h-9 flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
      <div className="flex min-w-0 items-center gap-2">
        {selected ? <>
          <Button size="sm" isIconOnly variant="ghost" aria-label="Previous discovery" onPress={() => { setSelectedId(history.at(-1) ?? null); setHistory(current => current.slice(0, -1)); }}><ArrowLeft size={16} aria-hidden="true" /></Button>
          <p className="truncate text-sm text-muted">Similar to <span className="font-medium text-foreground">{selected.name}</span></p>
          <Button size="sm" isIconOnly variant="ghost" aria-label="Clear similarity selection" onPress={reset}><X size={14} aria-hidden="true" /></Button>
        </> : uploadedSearch ? <>
          <p className="truncate text-sm text-muted">Similar to your upload: <span className="font-medium text-foreground">{uploadedSearch.filename}</span></p>
          <Button size="sm" isIconOnly variant="ghost" aria-label="Clear uploaded sound search" onPress={reset}><X size={14} aria-hidden="true" /></Button>
        </> : <p className="text-sm text-muted">{savedOnly ? "Your saved sounds · stored on this device" : personalized ? "Inspired by your saved sounds" : "FMA tracks & community samples"}</p>}
      </div>
      <p className="text-xs text-muted" aria-live="polite">{!loading && `${matches.length} sounds`}</p>
    </div>
    {uploadedSearch && <p className="mb-5 text-xs text-muted">Ranked by audio embeddings—not exact melody recognition. Your upload is used only for this search.{uploadedSearch.cleanupPending && " Temporary-file cleanup is pending; scheduled cleanup will retry."}</p>}
    {selectedId && search?.id === selectedId && search.error && <p role="alert" className="mb-5 text-sm text-danger">{search.error}</p>}
    <AuthStateTransition state={loading ? "loading" : savedOnly ? "saved" : selectedId || uploadedSearch ? "search" : personalized ? "personalized" : "explore"}>
    {loading ? <div className="flex min-h-72 items-center justify-center" role="status"><Spinner /><span className="sr-only">Loading sounds</span></div> : matches.length ? <div className="grid grid-cols-1 gap-4 min-[400px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {matches.map(({ sample, score }) => <SampleCard key={sample.id} sample={sample} score={score} selected={selectedId === sample.id} saved={saved.has(sample.id)} onSave={() => toggle(sample.id)} onExplore={() => explore(sample.id)} downloadable />)}
    </div> : <div className="flex min-h-72 flex-col items-center justify-center gap-4 text-center"><Bookmark size={28} className="text-muted" aria-hidden="true" /><h2 className="text-lg font-medium">{savedOnly ? "Your collection starts here." : "The library is waiting for its first sounds."}</h2><p className="text-sm text-muted">{savedOnly ? "Save a sound to keep it close." : "Import the analyzed FMA collection or upload a sample above."}</p>{savedOnly && <Button variant="secondary" onPress={() => { setSavedOnly(false); reset(); }}>Explore sounds</Button>}</div>}
    </AuthStateTransition>
    <div ref={sentinel} className="flex min-h-12 items-center justify-center" role="status">{!savedOnly && !selectedId && !uploadedSearch && status === "LoadingMore" && <Spinner size="sm" />}</div>
  </>;
}
