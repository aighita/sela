import type { AudioSample, SampleAnalysis } from "./exploration";

export interface AudioHumResult {
  method: "embedding";
  analysis: SampleAnalysis;
  duration: number;
  matches: { sample: AudioSample; score: number }[];
  library: "real";
  cleanupPending: boolean;
}

export interface MelodyHumResult {
  method: "melody";
  duration: number;
  searched: number;
  matches: { sample: AudioSample; distance: number; startSeconds: number; endSeconds: number; transposeSemitones: number }[];
  library: "real";
  cleanupPending: boolean;
}
export type HumResult = AudioHumResult | MelodyHumResult;

export function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new ArrayBuffer(44 + length * 2);
  const view = new DataView(bytes);
  const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  text(0, "RIFF"); view.setUint32(4, 36 + length * 2, true); text(8, "WAVE");
  text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, length * 2, true);
  let offset = 44;
  for (const chunk of chunks) for (const value of chunk) {
    const sample = Math.max(-1, Math.min(1, Number.isFinite(value) ? value : 0));
    view.setInt16(offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true); offset += 2;
  }
  return new Blob([bytes], { type: "audio/wav" });
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const nullableNumber = (value: unknown) => value === null || finite(value);
export function parseWorkerAnalysis(value: unknown): { analysis: SampleAnalysis; duration: number } {
  if (!record(value) || !record(value.analysis)) throw new Error("Invalid worker response");
  const a = value.analysis;
  let embedding: NonNullable<SampleAnalysis["embedding"]> | null = null;
  if (a.embedding !== null && a.embedding !== undefined) {
    const e = a.embedding;
    if (!record(e) || typeof e.model !== "string" || !e.model || typeof e.modelVersion !== "string" || !e.modelVersion ||
        typeof e.pooling !== "string" || !e.pooling || e.dimensions !== 512 || e.normalized !== true ||
        !Array.isArray(e.vector) || e.vector.length !== 512 || !e.vector.every(finite) ||
        Math.abs(e.vector.reduce((sum: number, x: number) => sum + x * x, 0) - 1) > 1e-4) throw new Error("Invalid worker embedding");
    embedding = { model: e.model, modelVersion: e.modelVersion, dimensions: e.dimensions, normalized: true, pooling: e.pooling, vector: e.vector };
  }
  if (typeof a.analysisVersion !== "string" || !record(a.source) || !finite(a.source.durationSeconds) ||
      !record(a.rhythm) || !nullableNumber(a.rhythm.bpm) || !nullableNumber(a.rhythm.mapBpm) || !finite(a.rhythm.onsetRate) ||
      !record(a.tonal) || !nullableNumber(a.tonal.pitchClass) || ![null, "major", "minor"].includes(a.tonal.mode as string | null) ||
      !record(a.dynamics) || !nullableNumber(a.dynamics.integratedLufs) || !finite(a.dynamics.rmsMean) ||
      !record(a.spectral) || !finite(a.spectral.centroidMeanHz)) throw new Error("Invalid worker analysis");
  return { analysis: {
    analysisVersion: a.analysisVersion,
    rhythm: { bpm: a.rhythm.bpm as number | null, mapBpm: a.rhythm.mapBpm as number | null, onsetRate: a.rhythm.onsetRate },
    tonal: { pitchClass: a.tonal.pitchClass as number | null, mode: a.tonal.mode as "major" | "minor" | null },
    dynamics: { integratedLufs: a.dynamics.integratedLufs as number | null, rmsMean: a.dynamics.rmsMean },
    spectral: { centroidMeanHz: a.spectral.centroidMeanHz }, embedding,
  }, duration: a.source.durationSeconds };
}
