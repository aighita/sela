/** Canonical analyzer fields used by the UI; no visual coordinates live here. */
export interface SampleAnalysis {
  analysisVersion: string;
  rhythm: { bpm: number | null; mapBpm: number | null; onsetRate: number };
  tonal: { pitchClass: number | null; mode: "major" | "minor" | null };
  dynamics: { integratedLufs: number | null; rmsMean: number };
  spectral: { centroidMeanHz: number };
  embedding: { model: string; modelVersion: string; dimensions: number; normalized: boolean; pooling: string; vector: number[] } | null;
}

export interface AudioSample {
  id: string;
  name: string;
  collection: string;
  category: "Drums" | "Bass" | "Keys" | "Textures" | "Tracks" | "Samples";
  artist?: string;
  license?: string;
  sourceUrl?: string;
  uploader?: { name: string; image: string | null };
  duration: number;
  analysis: SampleAnalysis;
  waveform: number[];
  audioUrl?: string;
  previewKind?: "synthesized" | "original";
}

/** A separate projection-stage product, never an analyzer field. */
export interface Projection {
  sampleId: string;
  projectionVersion: string;
  method: "mock";
  coordinates: readonly [number, number];
}

export const PITCH_CLASSES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const CATEGORIES = ["Drums", "Bass", "Keys", "Textures"] as const;
export const CATEGORY_COLORS = { Drums: "#80aaff", Bass: "#b499ff", Keys: "#74e0c5", Textures: "#e9b785" };
export const BPM_BOUNDS = [70, 180] as const;
export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

export function keyLabel(sample: AudioSample) {
  const { pitchClass, mode } = sample.analysis.tonal;
  return pitchClass === null || mode === null ? "Unpitched" : `${PITCH_CLASSES[pitchClass]} ${mode}`;
}

export function musicalPosition(analysis: SampleAnalysis): readonly [number, number] | null {
  const { mapBpm } = analysis.rhythm;
  const { pitchClass } = analysis.tonal;
  if (mapBpm === null || pitchClass === null) return null;
  return [clamp((mapBpm - BPM_BOUNDS[0]) / (BPM_BOUNDS[1] - BPM_BOUNDS[0])), pitchClass / 11];
}

export function slatAppearance(analysis: SampleAnalysis) {
  return {
    tilt: analysis.tonal.mode === "minor" ? -18 : analysis.tonal.mode === "major" ? 18 : 0,
    brightness: 0.55 + clamp(analysis.spectral.centroidMeanHz / 6000) * 0.45,
    height: 12 + clamp(((analysis.dynamics.integratedLufs ?? -36) + 36) / 30) * 22,
    // Onset rate drives a bounded pulse, not coordinate movement.
    pulseSeconds: 3.8 - clamp(analysis.rhythm.onsetRate / 8) * 3,
  };
}

export function similarity(a: AudioSample, b: AudioSample) {
  const left = a.analysis.embedding, right = b.analysis.embedding;
  if (!left || !right || left.model !== right.model || left.modelVersion !== right.modelVersion || left.pooling !== right.pooling || left.dimensions !== right.dimensions) return null;
  const x = a.analysis.embedding?.vector;
  const y = b.analysis.embedding?.vector;
  if (!x || !y || x.length !== y.length || !x.length) return null;
  let dot = 0, xx = 0, yy = 0;
  for (let i = 0; i < x.length; i++) { dot += x[i] * y[i]; xx += x[i] ** 2; yy += y[i] ** 2; }
  return xx && yy ? clamp(dot / Math.sqrt(xx * yy)) : null;
}

export interface SampleFilters {
  search: string;
  category: string;
  mode: string;
  pitchClass: string;
  minBpm: number;
  maxBpm: number;
  savedOnly: boolean;
}

export const DEFAULT_FILTERS: SampleFilters = {
  search: "", category: "all", mode: "all", pitchClass: "all", minBpm: 70, maxBpm: 180, savedOnly: false,
};

export function filterSamples(samples: AudioSample[], filters: SampleFilters, saved: Set<string>) {
  const query = filters.search.trim().toLowerCase();
  return samples.filter((sample) => {
    const { mapBpm } = sample.analysis.rhythm;
    const tonal = sample.analysis.tonal;
    return (!query || `${sample.name} ${sample.collection} ${sample.category} ${keyLabel(sample)}`.toLowerCase().includes(query))
      && (filters.category === "all" || sample.category === filters.category)
      && (filters.mode === "all" || tonal.mode === filters.mode)
      && (filters.pitchClass === "all" || tonal.pitchClass === Number(filters.pitchClass))
      && (mapBpm === null ? filters.minBpm === 70 && filters.maxBpm === 180 : mapBpm >= filters.minBpm && mapBpm <= filters.maxBpm)
      && (!filters.savedOnly || saved.has(sample.id));
  });
}

// Deterministic fixtures prevent hydration differences and jumping coordinates.
const noise = (seed: number) => { const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };
const names = ["Velvet dusk", "After hours", "Glass currents", "Soft focus", "Midnight shuffle", "Orbital drift", "Blue room", "Slow bloom", "Copper waves", "Parallel lines", "Warm machinery", "Neon rain"];
const collections = ["Night studies", "Analog archive", "Sundown sessions", "Future fragments"];

export const MOCK_SAMPLES: AudioSample[] = Array.from({ length: 144 }, (_, i) => {
  const category = CATEGORIES[i % 4];
  const vector = Array.from({ length: 512 }, (_, d) => (d % 4 === i % 4 ? 1 : 0.08) + noise(i * 512 + d + 1) * 0.32);
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  const unpitched = i % 23 === 0;
  const bpm = Math.round(74 + noise(i + 9) * 102);
  return {
    id: `mock-${i.toString().padStart(3, "0")}`,
    audioUrl: `/api/demo-audio?id=mock-${i.toString().padStart(3, "0")}`,
    previewKind: "synthesized",
    name: `${names[i % names.length]} ${String(Math.floor(i / names.length) + 1).padStart(2, "0")}`,
    collection: collections[Math.floor(i / 4) % collections.length], category,
    duration: Math.round((4 + noise(i + 100) * 20) * 10) / 10,
    analysis: {
      analysisVersion: "analysis-v1.0.0",
      rhythm: { bpm, mapBpm: bpm, onsetRate: 0.5 + noise(i + 200) * 7 },
      tonal: { pitchClass: unpitched ? null : i % 12, mode: unpitched ? null : Math.floor(i / 12) % 2 ? "minor" : "major" },
      dynamics: { integratedLufs: -28 + noise(i + 300) * 20, rmsMean: 0.04 + noise(i + 350) * 0.4 },
      spectral: { centroidMeanHz: 500 + noise(i + 400) * 5200 },
      embedding: { model: "mock", modelVersion: "mock-v1", normalized: true, pooling: "mock", dimensions: 512, vector: vector.map((value) => value / norm) },
    },
    waveform: Array.from({ length: 64 }, (_, p) => 0.08 + noise(i * 64 + p + 600) * 0.8 * (0.6 + Math.sin(p / 9) * 0.3)),
  };
});

// Illustrative, fixed cluster positions. These are NOT PCA/UMAP/t-SNE output.
export const MOCK_PROJECTIONS: Record<string, Projection> = Object.fromEntries(MOCK_SAMPLES.map((sample, i) => {
  const centers = [[0.28, 0.3], [0.72, 0.32], [0.36, 0.73], [0.76, 0.72]];
  const center = centers[i % 4];
  return [sample.id, { sampleId: sample.id, projectionVersion: "mock-projection-v1", method: "mock",
    coordinates: [clamp(center[0] + (noise(i + 700) - 0.5) * 0.38), clamp(center[1] + (noise(i + 800) - 0.5) * 0.36)] }];
}));
