import { buildEmbeddingPath } from "../../lib/embedding-lerp";
import type { EmbeddingPoint } from "../../lib/embedding-projection";

self.onmessage = (event: MessageEvent<{ rows: EmbeddingPoint[]; sourceId: string; destinationId: string }>) => {
  try {
    const { rows, sourceId, destinationId } = event.data;
    self.postMessage({ path: buildEmbeddingPath(rows, sourceId, destinationId) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : "Could not calculate the path." });
  }
};
