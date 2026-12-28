// Match Convex Auth's deployment-scoped storage keys, not unrelated app data.
export function clearLocalAuth(storage: Pick<Storage, "removeItem">, deploymentUrl: string) {
  const namespace = deploymentUrl.replace(/[^a-zA-Z0-9]/g, "");
  for (const name of ["JWT", "RefreshToken", "OAuthVerifier", "ServerStateFetchTime"]) {
    storage.removeItem(`__convexAuth${name}_${namespace}`);
  }
}
