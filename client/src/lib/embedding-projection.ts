/** Display-only centered PCA. No mutation of canonical embeddings or search. */
export interface EmbeddingPoint {
  id: string;
  name: string;
  category: "Drums" | "Bass" | "Keys" | "Textures" | "Tracks" | "Samples";
  namespace: string;
  model: string;
  modelVersion: string;
  vector: number[];
}
export interface ProjectedPoint {
  id: string;
  position: [number, number, number];
}
export interface EmbeddingProjection {
  points: ProjectedPoint[];
  explainedVariance: [number, number, number];
}
export interface ProjectionBasis {
  namespace: string;
  mean: number[];
  axes: number[][];
}

/** Project incoming rows onto an already fitted preview basis. */
export function projectOnBasis(rows: EmbeddingPoint[], basis: ProjectionBasis): EmbeddingProjection {
  const points = rows.map(row => {
    if (row.namespace !== basis.namespace || row.vector.length !== basis.mean.length || row.vector.some(x => !Number.isFinite(x))) throw new Error("Incompatible projection input");
    const position: [number, number, number] = [0, 0, 0];
    for (let axis = 0; axis < basis.axes.length; axis++) {
      for (let j = 0; j < basis.mean.length; j++) position[axis] += (row.vector[j] - basis.mean[j]) * basis.axes[axis][j];
    }
    return { id: row.id, position };
  });
  let extent = 0;
  for (const point of points) for (const value of point.position) extent = Math.max(extent, Math.abs(value));
  const scale = extent > 1e-12 ? 6 / extent : 1;
  for (const point of points) point.position = point.position.map(value => value * scale) as [number, number, number];
  return { points, explainedVariance: [0, 0, 0] };
}

const dot = (a: Float64Array, b: Float64Array) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

/** Power iteration over XᵀX without allocating a dense covariance/Gram matrix.
 * Deterministic initial vectors, stable ID order, orthogonal deflation and sign
 * convention keep repeated projections of the same corpus reproducible.
 */
export function fitEmbeddingProjection(input: EmbeddingPoint[]): { projection: EmbeddingProjection; basis: ProjectionBasis | null } {
  const rows = [...input].sort((a, b) => a.id.localeCompare(b.id));
  if (!rows.length) return { projection: { points: [], explainedVariance: [0, 0, 0] }, basis: null };
  const dimensions = rows[0].vector.length;
  if (!dimensions || rows.some(row => row.namespace !== rows[0].namespace || row.vector.length !== dimensions || row.vector.some(x => !Number.isFinite(x)))) {
    throw new Error("PCA requires finite, equally sized vectors from one embedding namespace");
  }
  const mean = new Float64Array(dimensions);
  for (const row of rows) for (let j = 0; j < dimensions; j++) mean[j] += row.vector[j] / rows.length;
  const data = new Float64Array(rows.length * dimensions);
  let totalVariance = 0;
  for (let i = 0; i < rows.length; i++) for (let j = 0; j < dimensions; j++) {
    const value = rows[i].vector[j] - mean[j];
    data[i * dimensions + j] = value;
    totalVariance += value * value;
  }
  const axes: Float64Array[] = [];
  const coordinates = rows.map((): [number, number, number] => [0, 0, 0]);
  const explainedVariance: [number, number, number] = [0, 0, 0];
  const orthogonalize = (vector: Float64Array) => {
    for (const previous of axes) {
      const overlap = dot(vector, previous);
      for (let j = 0; j < dimensions; j++) vector[j] -= overlap * previous[j];
    }
    const norm = Math.sqrt(dot(vector, vector));
    if (norm > 1e-12) for (let j = 0; j < dimensions; j++) vector[j] /= norm;
    return norm;
  };
  for (let axis = 0; axis < Math.min(3, dimensions, rows.length - 1) && totalVariance > 1e-18; axis++) {
    let direction = Float64Array.from({ length: dimensions }, (_, j) => Math.sin((j + 1) * (axis + 1) * 1.618) + Math.cos((j + 1) * 0.731));
    if (orthogonalize(direction) < 1e-12) break;
    for (let iteration = 0; iteration < 100; iteration++) {
      const next = new Float64Array(dimensions);
      for (let i = 0; i < rows.length; i++) {
        const offset = i * dimensions;
        let score = 0;
        for (let j = 0; j < dimensions; j++) score += data[offset + j] * direction[j];
        for (let j = 0; j < dimensions; j++) next[j] += data[offset + j] * score;
      }
      if (orthogonalize(next) < 1e-12) break;
      const converged = Math.abs(dot(direction, next)) > 1 - 1e-9;
      direction = next;
      if (converged) break;
    }
    let anchor = 0;
    for (let j = 1; j < dimensions; j++) if (Math.abs(direction[j]) > Math.abs(direction[anchor])) anchor = j;
    if (direction[anchor] < 0) direction = direction.map(value => -value);
    let variance = 0;
    for (let i = 0; i < rows.length; i++) {
      let score = 0;
      for (let j = 0; j < dimensions; j++) score += data[i * dimensions + j] * direction[j];
      coordinates[i][axis] = score;
      variance += score * score;
    }
    axes.push(direction);
    explainedVariance[axis] = Math.min(1, variance / totalVariance);
  }
  // One scale for all axes: don't distort distances by stretching each axis.
  let extent = 0;
  for (const position of coordinates) for (const value of position) extent = Math.max(extent, Math.abs(value));
  const scale = extent > 1e-12 ? 6 / extent : 1;
  return {
    projection: { points: rows.map((row, i) => ({ id: row.id, position: coordinates[i].map(value => value * scale) as [number, number, number] })), explainedVariance },
    basis: { namespace: rows[0].namespace, mean: Array.from(mean), axes: axes.map(axis => Array.from(axis)) },
  };
}

export function projectEmbeddings(input: EmbeddingPoint[]): EmbeddingProjection {
  return fitEmbeddingProjection(input).projection;
}
