import { defineApp } from "convex/server";
import { v } from "convex/values";
import r2 from "@convex-dev/r2/convex.config";
import workpool from "@convex-dev/workpool/convex.config.js";

const app = defineApp({
  env: {
    R2_BUCKET: v.string(),
    R2_ENDPOINT: v.string(),
    R2_ACCESS_KEY_ID: v.string(),
    R2_SECRET_ACCESS_KEY: v.string(),
    SITE_URL: v.string(),
    AUTH_GOOGLE_ID: v.string(),
    AUTH_GOOGLE_SECRET: v.string(),
    JWT_PRIVATE_KEY: v.string(),
    JWKS: v.string(),
    ANALYSIS_INGEST_SECRET: v.optional(v.string()),
    ANALYSIS_WORKER_URL: v.optional(v.string()),
    WORKER_API_KEY: v.optional(v.string()),
  },
});

app.use(r2);
app.use(workpool, { name: "melodyWorkpool" });
export default app;
