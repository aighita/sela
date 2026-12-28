import { fitEmbeddingProjection, projectOnBasis, type EmbeddingPoint, type ProjectionBasis } from "@/lib/embedding-projection";

let basis: ProjectionBasis | null = null;

self.onmessage = (event: MessageEvent<{ rows: EmbeddingPoint[]; final: boolean; requestId: number }>) => {
  const { rows, final, requestId } = event.data;
  try {
    // Fit a small early preview, then cheaply place arrivals on the same axes.
    // Refit once loading finishes to get PCA/variance for the complete corpus.
    if (final || !basis || basis.namespace !== rows[0]?.namespace || (basis.axes.length < 3 && rows.length >= 4)) {
      const fitted = fitEmbeddingProjection(rows);
      basis = fitted.basis;
      self.postMessage({ projection: fitted.projection, requestId, final, namespace: rows[0]?.namespace });
    } else {
      self.postMessage({ projection: projectOnBasis(rows, basis), requestId, final: false, namespace: basis.namespace });
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Could not project these embeddings", requestId, namespace: rows[0]?.namespace });
  }
};
