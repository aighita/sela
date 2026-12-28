import { describe, expect, it } from "vitest";
import { buildEmbeddingPath } from "./embedding-lerp";
import type { EmbeddingPoint } from "./embedding-projection";

const point = (id: string, vector: number[], namespace = "clap-v2"): EmbeddingPoint => ({ id, vector, namespace, name: id, category: "Samples", model: "clap", modelVersion: "v2" });

describe("audio embedding interpolation", () => {
  const rows = [point("source", [2, 0, 0]), point("destination", [0, 5, 0]), point("middle", [1, 1, 0]), point("off-path", [1, 1, 2])];
  it("preserves endpoints and retrieves by cosine in all dimensions", () => {
    const path = buildEmbeddingPath(rows, "source", "destination");
    expect(path.steps[0].id).toBe("source");
    expect(path.steps[8].id).toBe("destination");
    expect(path.steps[4].id).toBe("middle");
    expect(path.steps[4].score).toBeCloseTo(1);
    expect(path.endpointSimilarity).toBeCloseTo(0);
    expect(path.points.find(row => row.id === "source")?.y).toBeCloseTo(0);
    expect(path.points.find(row => row.id === "destination")?.y).toBeCloseTo(0);
  });
  it("retraces the same matches when endpoints are swapped", () => {
    const forward = buildEmbeddingPath(rows, "source", "destination");
    const backward = buildEmbeddingPath(rows, "destination", "source");
    expect(backward.steps.map(step => step.id)).toEqual(forward.steps.map(step => step.id).reverse());
  });
  it("rejects incompatible spaces, invalid vectors and identical endpoints", () => {
    expect(() => buildEmbeddingPath([...rows, point("other", [1, 0, 0], "different")], "source", "destination")).toThrow(/same model space/);
    expect(() => buildEmbeddingPath([...rows, point("bad", [NaN, 0, 0])], "source", "destination")).toThrow(/valid vectors/);
    expect(() => buildEmbeddingPath(rows, "source", "source")).toThrow(/different/);
    expect(() => buildEmbeddingPath([point("a", [1, 0]), point("b", [2, 0])], "a", "b")).toThrow(/identical embeddings/);
    expect(() => buildEmbeddingPath([point("a", [0, 0]), point("b", [0, 1])], "a", "b")).toThrow(/empty embedding/);
  });
  it("does not invent a cosine match for a zero antipodal midpoint", () => {
    const path = buildEmbeddingPath([point("a", [1, 0]), point("b", [-1, 0])], "a", "b");
    expect(path.steps[4].id).toBeNull();
    expect(path.steps[4].score).toBeNull();
  });
  it("breaks equal-score ties by ID independently of catalog order", () => {
    const tied = [...rows, point("another-middle", [1, 1, 0])];
    expect(buildEmbeddingPath(tied, "source", "destination").steps[4].id).toBe("another-middle");
    expect(buildEmbeddingPath(tied.reverse(), "source", "destination").steps[4].id).toBe("another-middle");
  });
});
