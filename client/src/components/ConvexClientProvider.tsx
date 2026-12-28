"use client";

import { ConvexAuthNextjsProvider } from "@convex-dev/auth/nextjs";
import { ConvexReactClient } from "convex/react";
import { useEffect, useState, type ReactNode } from "react";
import { SessionRecovery } from "./auth/SessionRecovery";

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.dataset.selaProviderReady = "true";
    return () => { delete document.documentElement.dataset.selaProviderReady; };
  }, []);
  const [client] = useState(() => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) throw new Error("NEXT_PUBLIC_CONVEX_URL is required");
    return new ConvexReactClient(url);
  });
  return <ConvexAuthNextjsProvider client={client}><SessionRecovery />{children}</ConvexAuthNextjsProvider>;
}
