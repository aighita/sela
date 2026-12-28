import type { EmbeddingPoint } from "./embedding-projection";

const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);
const unit = (vector: number[]) => {
  const norm = Math.hypot(...vector);
  if (norm < 1e-12) return null;
  return vector.map(value => value / norm);
};

/** Straight-line interpolation of unit audio vectors; retrieval uses full-space cosine. */
export function buildEmbeddingPath(rows: EmbeddingPoint[], sourceId: string, destinationId: string, intervals = 8) {
  if (!Number.isInteger(intervals) || intervals < 2 || intervals > 32) throw new Error("Choose 2–32 intervals.");
  const source = rows.find(row => row.id === sourceId);
  const destination = rows.find(row => row.id === destinationId);
  if (!source || !destination) throw new Error("Choose two indexed sounds.");
  if (sourceId === destinationId) throw new Error("Choose different source and destination sounds.");
  const dimensions = source.vector.length;
  if (!dimensions || rows.some(row => row.namespace !== source.namespace || row.vector.length !== dimensions || row.vector.some(value => !Number.isFinite(value)))) {
    throw new Error("Sounds must have valid vectors from the same model space.");
  }
  const normalized = rows.map(row => ({ row, vector: unit(row.vector) }));
  const a = normalized.find(item => item.row.id === sourceId)!.vector;
  const b = normalized.find(item => item.row.id === destinationId)!.vector;
  if (!a || !b) throw new Error("The selected sound has an empty embedding.");
  const direction = b.map((value, i) => value - a[i]);
  const length = Math.hypot(...direction);
  if (length < 1e-10) throw new Error("These sounds have identical embeddings. Choose another destination.");
  const axis = direction.map(value => value / length);
  // Pick the strongest residual direction. Both axes use the same scale, and the
  // interpolation is exactly horizontal. Retrieval never uses these 2D positions.
  const centered = normalized.filter((item): item is { row: EmbeddingPoint; vector: number[] } => item.vector !== null)
    .map(item => ({ ...item, delta: item.vector.map((value, i) => value - a[i]) }));
  let residual: number[] = Array(dimensions).fill(0);
  let largest = 0;
  for (const item of centered) {
    const x = dot(item.delta, axis);
    const candidate = item.delta.map((value, i) => value - x * axis[i]);
    const magnitude = dot(candidate, candidate);
    if (magnitude > largest) { largest = magnitude; residual = candidate; }
  }
  const secondAxis = unit(residual) ?? residual;
  const points = centered.map(item => ({ id: item.row.id, x: dot(item.delta, axis), y: dot(item.delta, secondAxis) }));
  const steps = Array.from({ length: intervals + 1 }, (_, index) => {
    const t = index / intervals;
    const target = unit(a.map((value, i) => (1 - t) * value + t * b[i]));
    if (!target) return { t, x: length * t, id: null, score: null };
    // Preserve the selected endpoints, including when catalog vectors tie.
    if (index === 0 || index === intervals) return { t, x: length * t, id: index === 0 ? sourceId : destinationId, score: 1 };
    let id: string | null = null;
    let score = -Infinity;
    for (const item of centered) {
      const similarity = dot(target, item.vector);
      if (similarity > score || (similarity === score && item.row.id < (id ?? ""))) { id = item.row.id; score = similarity; }
    }
    return { t, x: length * t, id, score: Math.max(-1, Math.min(1, score)) };
  });
  return { points, steps, length, endpointSimilarity: Math.max(-1, Math.min(1, dot(a, b))) };
}

export type EmbeddingPath = ReturnType<typeof buildEmbeddingPath>;
