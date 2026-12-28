import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";
import { embeddingValidator } from "./embedding";
import { melodyValidator } from "./melody";

export const analysisFields = {
    analysisVersion: v.string(),
    assetId: v.id("audioFiles"),
    source: v.object({
        durationSeconds: v.number(),
        container: v.string(),
        codec: v.string(),
        sampleRate: v.number(),
        channels: v.number(),
        bitRate: v.union(v.null(), v.number()),
    }),
    rhythm: v.object({
        bpm: v.union(v.null(), v.number()),
        mapBpm: v.union(v.null(), v.number()),
        confidence: v.number(),
        beats: v.array(v.number()),
        candidates: v.array(v.object({
            bpm: v.number(),
            score: v.number(),
        })),
        onsetCount: v.number(),
        onsetRate: v.number(),
    }),
    tonal: v.object({
        key: v.union(v.null(), v.string()),
        pitchClass: v.union(v.null(), v.number()),
        mode: v.union(v.null(), v.literal("major"), v.literal("minor")),
        confidence: v.number(),
        tuningHz: v.union(v.null(), v.number()),
        isTonal: v.boolean(),
        chromaMean: v.union(v.null(), v.array(v.number())),
    }),
    dynamics: v.object({
        integratedLufs: v.union(v.null(), v.number()),
        loudnessRange: v.union(v.null(), v.number()),
        rmsMean: v.number(),
        rmsPeak: v.number(),
        crestFactor: v.union(v.null(), v.number()),
    }),
    spectral: v.object({
        centroidMeanHz: v.number(),
        centroidStdHz: v.number(),
        bandwidthMeanHz: v.number(),
        rolloffMeanHz: v.number(),
        zeroCrossingRateMean: v.number(),
    }),
    embedding: v.union(
        v.null(),
        embeddingValidator,
    ),
    melody: v.optional(v.union(v.null(), melodyValidator)),
    fingerprint: v.union(
        v.null(),
        v.object({
            algorithm: v.string(),
            version: v.string(),
            value: v.string(),
        }),
    ),
    artifacts: v.object({
        waveform: v.string(),
        spectrogram: v.union(v.null(), v.string()),
    }),
    quality: v.object({
        warnings: v.array(v.string()),
        overallConfidence: v.number(),
    }),
    processing: v.object({
        startedAt: v.string(),
        completedAt: v.string(),
        workerVersion: v.string(),
        processingSeconds: v.number(),
        modules: v.record(v.string(), v.number()),
    }),
};

export default defineSchema({
  ...authTables,
  melodySearches: defineTable({
    ownerId: v.id("users"), objectKey: v.string(),
    status: v.union(v.literal("queued"), v.literal("analyzing"), v.literal("matching"), v.literal("complete"), v.literal("failed"), v.literal("cancelled")),
    step: v.number(), searched: v.number(), cursor: v.union(v.string(), v.null()),
    workId: v.optional(v.string()), melody: v.optional(melodyValidator), duration: v.optional(v.number()),
    hits: v.array(v.object({ id: v.id("audioFiles"), distance: v.number(), startSeconds: v.number(), endSeconds: v.number(), transposeSemitones: v.number() })),
    error: v.optional(v.string()), expiresAt: v.number(),
  }).index("by_ownerId", ["ownerId"]).index("by_objectKey", ["objectKey"]),
  audioFiles: defineTable({
    objectKey: v.string(),
    filename: v.string(),
    ownerId: v.optional(v.id("users")),
    status: v.optional(v.union(v.literal("reserved"), v.literal("uploaded"), v.literal("analyzing"), v.literal("ready"), v.literal("failed"))),
    analysisMode: v.optional(v.literal("callback")),
    sourceHash: v.optional(v.string()),
    visibility: v.optional(v.union(v.literal("public"), v.literal("private"))),
    name: v.optional(v.string()),
    collection: v.optional(v.string()),
    category: v.optional(v.union(v.literal("Drums"), v.literal("Bass"), v.literal("Keys"), v.literal("Textures"), v.literal("Tracks"), v.literal("Samples"))),
    artist: v.optional(v.string()),
    license: v.optional(v.string()),
    sourceUrl: v.optional(v.string()),
    waveform: v.optional(v.array(v.number())),
    analysisId: v.optional(v.id("analysis")),
    error: v.optional(v.string()),
  })
    .index("by_objectKey", ["objectKey"])
    .index("by_ownerId", ["ownerId"])
    .index("by_ownerId_and_status", ["ownerId", "status"])
    .index("by_analysisMode_and_status", ["analysisMode", "status"])
    .index("by_visibility_and_status", ["visibility", "status"]),
  analysis: defineTable({
    ...analysisFields,
  }).index("by_assetId", ["assetId"]),
  audioEmbeddings: defineTable({
    assetId: v.id("audioFiles"), namespace: v.string(), vector: v.array(v.float64()),
  }).index("by_assetId", ["assetId"]).vectorIndex("by_vector", {
    vectorField: "vector", dimensions: 512, filterFields: ["namespace"],
  }),
  audioMelodies: defineTable({ assetId: v.id("audioFiles"), version: v.string(), melody: melodyValidator })
    .index("by_assetId", ["assetId"]).index("by_version", ["version"]),
  profiles: defineTable({ userId: v.id("users"), name: v.string(), pictureId: v.optional(v.id("_storage")) }).index("by_userId", ["userId"]),
  analysisControl: defineTable({
    name: v.string(), activeId: v.optional(v.id("analysisAttempts")), paused: v.boolean(), error: v.optional(v.string()),
  }).index("by_name", ["name"]),
  analysisAttempts: defineTable({
    assetId: v.id("audioFiles"), objectKey: v.string(), filename: v.string(), sourceHash: v.string(),
    token: v.string(), state: v.union(v.literal("active"), v.literal("complete"), v.literal("failed")),
    error: v.optional(v.string()), completedAt: v.optional(v.number()),
  }).index("by_assetId", ["assetId"]),
});
