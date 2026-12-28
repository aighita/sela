"use client";

import { useConvexAuth as useBrowserAuth } from "@convex-dev/auth/react";
import { useConvexAuth, useConvexConnectionState, useQuery } from "convex/react";
import { Button, Card } from "@heroui/react";
import { useEffect, useState } from "react";
import { useLoadingTimeout } from "@/lib/use-loading-timeout";
import { clearLocalAuth } from "@/lib/session-recovery";
import { AuthStateTransition } from "./AuthStateTransition";
import { api } from "../../../convex/_generated/api";

/** Observe auth; never turn an unverified session into an anonymous one. */
export function SessionRecovery() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const user = useQuery(api.auth.currentUser, !isLoading && isAuthenticated ? {} : "skip");
  const browserAuth = useBrowserAuth();
  const connection = useConvexConnectionState();
  const profilePending = !isLoading && isAuthenticated && user === undefined;
  const timedOut = useLoadingTimeout(isLoading || profilePending);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const stage = browserAuth.isLoading ? "Browser session initialization is still pending."
    : !connection.isWebSocketConnected ? "The live connection to Convex has not connected."
      : profilePending ? "Authentication is confirmed, but the profile query response has not reached the UI."
        : "Convex is connected, but authentication has not been confirmed.";

  useEffect(() => {
    document.documentElement.dataset.selaSessionStage = browserAuth.isLoading ? "browser"
      : !connection.isWebSocketConnected && (isLoading || profilePending) ? "connection"
        : profilePending ? "profile" : isLoading ? "auth" : "ready";
  }, [browserAuth.isLoading, connection.isWebSocketConnected, isLoading, profilePending]);

  useEffect(() => {
    if (!timedOut) return;
    // Only booleans/counters: never log cookies, tokens or personal information.
    console.warn("Sela session check stalled", { browserInitializing: browserAuth.isLoading,
      browserHasSession: browserAuth.isAuthenticated, connected: connection.isWebSocketConnected,
      authenticationConfirmed: isAuthenticated, profilePending,
      connectionRetries: connection.connectionRetries });
  }, [timedOut, browserAuth.isLoading, browserAuth.isAuthenticated, connection.isWebSocketConnected, connection.connectionRetries, isAuthenticated, profilePending]);

  const reset = async () => {
    setPending(true); setError("");
    try {
      const response = await fetch("/api/session/reset", { method: "POST", signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error("Session reset failed");
      clearLocalAuth(window.localStorage, process.env.NEXT_PUBLIC_CONVEX_URL!);
      // A full navigation also discards the stalled client/refresh operation.
      window.location.replace("/");
    } catch {
      setError("Could not reset the session. Allow browser storage and try again, or open Sela in a private window.");
      setPending(false);
    }
  };

  return <div className="fixed right-4 bottom-4 left-4 z-[100] mx-auto max-w-lg">
    <AuthStateTransition state={timedOut ? "stalled" : "ready"}>
      {timedOut && <Card className="gap-4 border border-warning/30 bg-background p-5 shadow-lg" role="alert">
        <Card.Header className="gap-2"><Card.Title>Your session check is taking too long.</Card.Title><Card.Description>{stage} This does not mean you are signed out.</Card.Description></Card.Header>
        <Card.Content className="space-y-2 text-sm text-muted"><p>Reload to retry, or reset this browser’s Sela session and sign in again. Your account, samples and saved sounds are kept. Other tabs may also be signed out.</p>{error && <p className="text-danger">{error}</p>}</Card.Content>
        <Card.Footer className="flex-wrap gap-2"><Button size="sm" variant="secondary" isDisabled={pending} onPress={() => window.location.reload()}>Reload</Button><Button size="sm" isPending={pending} isDisabled={pending} onPress={reset}>Reset local session</Button></Card.Footer>
      </Card>}
    </AuthStateTransition>
  </div>;
}
