/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as analysisDispatch from "../analysisDispatch.js";
import type * as analysisPipeline from "../analysisPipeline.js";
import type * as auth from "../auth.js";
import type * as embedding from "../embedding.js";
import type * as embeddingBackfill from "../embeddingBackfill.js";
import type * as fma from "../fma.js";
import type * as fmaStatus from "../fmaStatus.js";
import type * as functions from "../functions.js";
import type * as http from "../http.js";
import type * as ingestion from "../ingestion.js";
import type * as ingestionActions from "../ingestionActions.js";
import type * as ingestionLookup from "../ingestionLookup.js";
import type * as library from "../library.js";
import type * as melody from "../melody.js";
import type * as melodyJobActions from "../melodyJobActions.js";
import type * as melodyJobState from "../melodyJobState.js";
import type * as melodyJobs from "../melodyJobs.js";
import type * as melodyPool from "../melodyPool.js";
import type * as profile from "../profile.js";
import type * as r2 from "../r2.js";
import type * as sampleSearch from "../sampleSearch.js";
import type * as search from "../search.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  analysisDispatch: typeof analysisDispatch;
  analysisPipeline: typeof analysisPipeline;
  auth: typeof auth;
  embedding: typeof embedding;
  embeddingBackfill: typeof embeddingBackfill;
  fma: typeof fma;
  fmaStatus: typeof fmaStatus;
  functions: typeof functions;
  http: typeof http;
  ingestion: typeof ingestion;
  ingestionActions: typeof ingestionActions;
  ingestionLookup: typeof ingestionLookup;
  library: typeof library;
  melody: typeof melody;
  melodyJobActions: typeof melodyJobActions;
  melodyJobState: typeof melodyJobState;
  melodyJobs: typeof melodyJobs;
  melodyPool: typeof melodyPool;
  profile: typeof profile;
  r2: typeof r2;
  sampleSearch: typeof sampleSearch;
  search: typeof search;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  r2: import("@convex-dev/r2/_generated/component.js").ComponentApi<"r2">;
  melodyWorkpool: import("@convex-dev/workpool/_generated/component.js").ComponentApi<"melodyWorkpool">;
};
