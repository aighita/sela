import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalQuery } from "./_generated/server";
import { embeddingValidator, validateEmbedding } from "./embedding";
import { toSample } from "./library";
import { paginationOptsValidator } from "convex/server";
import { query } from "./_generated/server";
import { MELODY_VERSION } from "./melody";

type Sample = NonNullable<Awaited<ReturnType<typeof toSample>>>;
type SearchResult = { selected: Sample | null; matches: { sample: Sample; score: number }[]; method: "embedding" };

export const source = internalQuery({
  args: { sampleId: v.string() },
  handler: async (ctx, { sampleId }) => {
    const id = ctx.db.normalizeId("audioFiles", sampleId);
    const file = id ? await ctx.db.get("audioFiles", id) : null;
    if (!file || file.visibility !== "public" || file.status !== "ready") throw new ConvexError("Sample is no longer available");
    return toSample(ctx, file);
  },
});

export const hydrate = internalQuery({
  args: { hits: v.array(v.object({ _id: v.id("audioEmbeddings"), _score: v.number() })), namespace: v.string(), exclude: v.optional(v.string()) },
  handler: async (ctx, { hits, namespace, exclude }) => {
    const matches = await Promise.all(hits.map(async hit => {
      const row = await ctx.db.get("audioEmbeddings", hit._id);
      if (!row || row.namespace !== namespace || row.assetId === exclude) return null;
      const file = await ctx.db.get("audioFiles", row.assetId);
      if (!file || file.visibility !== "public" || file.status !== "ready") return null;
      const sample = await toSample(ctx, file);
      if (!sample?.analysis.embedding || validateEmbedding(sample.analysis.embedding) !== namespace) return null;
      return { sample, score: hit._score, embeddingId: hit._id };
    }));
    return matches.filter(match => match !== null);
  },
});

/** Sonic similarity only. Hummed melodies use the separate melody index. */
export const similar = action({
  args: { query: v.union(v.object({ sampleId: v.string() }), v.object({ embedding: embeddingValidator })), limit: v.optional(v.number()) },
  handler: async (ctx, args): Promise<SearchResult> => {
    const limit = args.limit ?? 30;
    if (!Number.isInteger(limit) || limit < 1 || limit > 60) throw new ConvexError("Search limit must be between 1 and 60");
    const selected: Awaited<ReturnType<typeof toSample>> = "sampleId" in args.query
      ? await ctx.runQuery(internal.search.source, { sampleId: args.query.sampleId }) : null;
    if ("embedding" in args.query && !await getAuthUserId(ctx)) throw new ConvexError("Sign in to search by audio");
    const embedding = "embedding" in args.query ? args.query.embedding : selected?.analysis.embedding;
    if (!embedding) throw new ConvexError("This sample has no audio embedding yet. Run the embedding backfill before searching.");
    const namespace = validateEmbedding(embedding);
    const hits = await ctx.vectorSearch("audioEmbeddings", "by_vector", {
      vector: embedding.vector, limit: limit + 1, filter: q => q.eq("namespace", namespace),
    });
    const matches: { sample: NonNullable<Awaited<ReturnType<typeof toSample>>>; score: number }[] = await ctx.runQuery(internal.search.hydrate, { hits, namespace, ...(selected ? { exclude: selected.id } : {}) });
    return { selected, matches: matches.slice(0, limit).map(({ sample, score }) => ({ sample, score })), method: "embedding" as const };
  },
});

export const recommendationSeeds = internalQuery({
  args: { ids: v.array(v.string()) },
  handler: async (ctx, { ids }) => {
    // Bound database reads, and prefer the most recently saved sounds.
    const seeds = await Promise.all([...new Set(ids)].slice(-8).map(async sampleId => {
      const id = ctx.db.normalizeId("audioFiles", sampleId);
      const file = id ? await ctx.db.get("audioFiles", id) : null;
      if (file?.visibility !== "public" || file.status !== "ready" || !file.analysisId) return null;
      const analysis = await ctx.db.get("analysis", file.analysisId);
      if (!analysis?.embedding || analysis.assetId !== file._id) return null;
      return { embedding: analysis.embedding, namespace: validateEmbedding(analysis.embedding) };
    }));
    return seeds.filter(seed => seed !== null);
  },
});

/** A diverse saved-sound feed, not a centroid that blends unrelated tastes. */
export const recommended = action({
  args: { savedIds: v.array(v.string()) },
  handler: async (ctx, { savedIds }): Promise<{ matches: SearchResult["matches"] }> => {
    if (!await getAuthUserId(ctx)) throw new ConvexError("Sign in for recommendations");
    if (savedIds.length > 256) throw new ConvexError("Too many saved sounds");
    const seeds = await ctx.runQuery(internal.search.recommendationSeeds, { ids: savedIds });
    const excluded = new Set(savedIds);
    const lists = await Promise.all(seeds.map(async seed => ({
      namespace: seed.namespace,
      hits: await ctx.vectorSearch("audioEmbeddings", "by_vector", {
        vector: seed.embedding.vector, limit: 24, filter: q => q.eq("namespace", seed.namespace),
      }),
    })));
    // Round-robin nearest neighbors so one favorite cannot monopolize the feed.
    const picked = new Map<string, { _id: typeof lists[number]["hits"][number]["_id"]; _score: number; namespace: string }>();
    for (let rank = 0; rank < 24; rank++) {
      for (const list of lists) {
        const hit = list.hits[rank];
        if (!hit) continue;
        const previous = picked.get(hit._id);
        if (previous) previous._score = Math.max(previous._score, hit._score);
        else picked.set(hit._id, { ...hit, namespace: list.namespace });
      }
    }
    const candidates = [...picked.values()].slice(0, 80);
    const hydrated = await Promise.all([...new Set(lists.map(list => list.namespace))].map(namespace =>
      ctx.runQuery(internal.search.hydrate, {
        namespace, hits: candidates.filter(hit => hit.namespace === namespace).map(({ _id, _score }) => ({ _id, _score })),
      })
    ));
    // Hydration groups by model; restore the interleaved order across models.
    const indexOrder = new Map(candidates.map((hit, index) => [hit._id, index]));
    const ordered = hydrated.flat().filter(hit => !excluded.has(hit.sample.id))
      .sort((a, b) => indexOrder.get(a.embeddingId)! - indexOrder.get(b.embeddingId)!);
    const unique = new Map(ordered.map(({ sample, score }) => [sample.id, { sample, score }]));
    return { matches: [...unique.values()].slice(0, 60) };
  },
});

/** Paginate the complete melody corpus, never just the latest explore page.
 * Contours stay server-side; the Next route sends bounded batches for alignment.
 */
export const melodyPage = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    if (!await getAuthUserId(ctx)) throw new ConvexError("Sign in to search by melody");
    if (args.paginationOpts.numItems > 10) throw new ConvexError("Request at most ten melody records");
    const result = await ctx.db.query("audioMelodies").withIndex("by_version", q => q.eq("version", MELODY_VERSION)).paginate(args.paginationOpts);
    const page = await Promise.all(result.page.map(async row => {
      const file = await ctx.db.get("audioFiles", row.assetId);
      return file?.visibility === "public" && file.status === "ready" && row.melody.frames.length >= 8
        ? { id: file._id, melody: row.melody } : null;
    }));
    return { ...result, page: page.filter(row => row !== null) };
  },
});

export const melodyHydrate = query({
  args: { hits: v.array(v.object({ id: v.id("audioFiles"), distance: v.number(), startSeconds: v.number(), endSeconds: v.number(), transposeSemitones: v.number() })) },
  handler: async (ctx, { hits }) => {
    if (!await getAuthUserId(ctx)) throw new ConvexError("Sign in to search by melody");
    if (hits.length > 12) throw new ConvexError("Too many melody matches");
    const rows = await Promise.all(hits.map(async hit => {
      const file = await ctx.db.get("audioFiles", hit.id);
      const indexed = await ctx.db.query("audioMelodies").withIndex("by_assetId", q => q.eq("assetId", hit.id)).unique();
      if (file?.visibility !== "public" || file.status !== "ready" || indexed?.version !== MELODY_VERSION) return null;
      const sample = await toSample(ctx, file);
      return sample ? { sample, distance: hit.distance, startSeconds: Math.min(hit.startSeconds, sample.duration),
        endSeconds: Math.min(hit.endSeconds, sample.duration), transposeSemitones: hit.transposeSemitones } : null;
    }));
    return rows.filter(row => row !== null);
  },
});

/** Projection input only: never expose private, failed or stale indexed audio.
 * Read every page rather than projecting just the latest Explore results.
 */
export const embeddingPage = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    if (args.paginationOpts.numItems > 25) throw new ConvexError("Request at most 25 embedding records");
    const result = await ctx.db.query("audioEmbeddings").paginate(args.paginationOpts);
    const page = await Promise.all(result.page.map(async row => {
      const file = await ctx.db.get("audioFiles", row.assetId);
      if (file?.visibility !== "public" || file.status !== "ready" || !file.analysisId) return null;
      const analysis = await ctx.db.get("analysis", file.analysisId);
      if (!analysis?.embedding || analysis.assetId !== file._id || validateEmbedding(analysis.embedding) !== row.namespace) return null;
      // The canonical vector is authoritative even if a legacy index is stale.
      return { id: file._id, name: file.name || file.filename, category: file.category || "Samples",
        namespace: row.namespace, model: analysis.embedding.model, modelVersion: analysis.embedding.modelVersion,
        vector: analysis.embedding.vector };
    }));
    return { ...result, page: page.filter(row => row !== null) };
  },
});
