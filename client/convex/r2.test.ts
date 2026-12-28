/// <reference types="vite/client" />
import r2Test from "@convex-dev/r2/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

beforeEach(() => {
  vi.stubEnv("R2_BUCKET", "test-bucket");
  vi.stubEnv("R2_ENDPOINT", "https://example.r2.cloudflarestorage.com");
  vi.stubEnv("R2_ACCESS_KEY_ID", "test-access-key");
  vi.stubEnv("R2_SECRET_ACCESS_KEY", "test-secret-key");
  vi.stubEnv("AUTH_GOOGLE_ID", "test-google-id");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "test-google-secret");
});
afterEach(() => vi.unstubAllEnvs());

function backend() {
  const t = convexTest(schema, modules);
  r2Test.register(t);
  return t;
}

test("anonymous clients cannot obtain upload URLs or sync arbitrary keys", async () => {
  const t = backend();
  await expect(t.mutation(api.r2.generateUploadUrl, { filename: "sample.mp3" })).rejects.toThrow("Sign in");
  await expect(t.mutation(api.r2.syncMetadata, { key: "someone-elses.mp3" })).rejects.toThrow("Sign in");
});

test("upload keys are generated on the server and ownership is reserved", async () => {
  const t = backend();
  const userId = await t.run((ctx) => ctx.db.insert("users", { email: "owner@example.com" }));
  const owner = t.withIdentity({ subject: `${userId}|first-session` });
  const upload = await owner.mutation(api.r2.generateUploadUrl, { filename: "Sample.MP3" });
  expect(upload.key).toMatch(/^originals\/[a-f0-9-]+\.mp3$/);
  expect(upload.url).toContain("test-bucket");
  const row = await t.run((ctx) => ctx.db.query("audioFiles")
    .withIndex("by_objectKey", (q) => q.eq("objectKey", upload.key)).unique());
  expect(row?.ownerId).toBe(userId);
  expect(row?.filename).toBe("Sample.MP3");
  await expect(owner.mutation(api.r2.generateUploadUrl, { filename: "../bad.mp3" })).rejects.toThrow("Invalid");
  await expect(owner.mutation(api.r2.generateUploadUrl, { filename: "bad.exe" })).rejects.toThrow("Unsupported");
});

test("ownership survives new sessions and blocks access by a different user", async () => {
  const t = backend();
  const { ownerId, otherId } = await t.run(async (ctx) => {
    const ownerId = await ctx.db.insert("users", { email: "owner@example.com" });
    const otherId = await ctx.db.insert("users", { email: "other@example.com" });
    await ctx.db.insert("audioFiles", { objectKey: "originals/sample.wav", filename: "sample.wav", ownerId });
    return { ownerId, otherId };
  });
  const owner = t.withIdentity({ subject: `${ownerId}|new-session` });
  await expect(owner.query(api.r2.getDownloadUrl, { key: "originals/sample.wav" })).resolves.toContain("X-Amz-Signature");
  const other = t.withIdentity({ subject: `${otherId}|other-session` });
  await expect(other.query(api.r2.getDownloadUrl, { key: "originals/sample.wav" })).rejects.toThrow("access denied");
  await expect(other.query(api.r2.getMetadata, { key: "originals/sample.wav" })).rejects.toThrow("access denied");
  await expect(other.mutation(api.r2.syncMetadata, { key: "originals/sample.wav" })).rejects.toThrow("access denied");
});
