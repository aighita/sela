"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";

const KEY = "sela.saved-samples.v1";
const EVENT = "sela:saved-samples";
let memory = "[]";
let memoryOnly = false;

function snapshot() {
  if (memoryOnly) return memory;
  try { return window.localStorage.getItem(KEY) ?? memory; } catch { return memory; }
}
function subscribe(callback: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) callback(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(EVENT, callback);
  return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(EVENT, callback); };
}
const clientReady = () => true;
const serverReady = () => false;
export function parseSavedSampleIds(value: string): string[] {
  try {
    const ids: unknown = JSON.parse(value);
    // Retired fixtures must not count as bookmarks in the real library.
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && !id.startsWith("mock-")) : [];
  } catch { return []; }
}

// Library bookmarks are device-local, not uploaded to an account.
export function useSavedSamples() {
  const isLoaded = useSyncExternalStore(subscribe, clientReady, serverReady);
  const raw = useSyncExternalStore(subscribe, snapshot, () => "[]");
  const saved = useMemo(() => new Set(parseSavedSampleIds(raw)), [raw]);
  useEffect(() => {
    // Migrate legacy bookmarks while retaining every real saved sample. Read
    // the latest snapshot so a concurrent save is never overwritten.
    const current = snapshot();
    if (!current.includes('"mock-')) return;
    memory = JSON.stringify([...new Set(parseSavedSampleIds(current))]);
    try { window.localStorage.setItem(KEY, memory); } catch { memoryOnly = true; }
    window.dispatchEvent(new Event(EVENT));
  }, [raw]);
  const toggle = (id: string) => {
    const next = new Set(parseSavedSampleIds(snapshot()));
    if (next.has(id)) next.delete(id); else next.add(id);
    memory = JSON.stringify([...next]);
    try { window.localStorage.setItem(KEY, memory); } catch { memoryOnly = true; }
    window.dispatchEvent(new Event(EVENT));
  };
  return { saved, toggle, isLoaded };
}
