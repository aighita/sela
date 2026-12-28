"use client";

import { useEffect } from "react";

/** Mounted outside the request/auth Suspense boundary for startup isolation. */
export function ClientStartupMarker() {
  useEffect(() => {
    document.documentElement.dataset.selaReactReady = "true";
    return () => { delete document.documentElement.dataset.selaReactReady; };
  }, []);
  return null;
}
