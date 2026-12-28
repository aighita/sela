"use client";

import { useEffect, useState } from "react";

/** Bound loading UI without treating an unverified session as authenticated. */
export function useLoadingTimeout(waiting: boolean, milliseconds = 15000) {
  const [state, setState] = useState({ waiting, expired: false });
  if (state.waiting !== waiting) setState({ waiting, expired: false });
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setState({ waiting: true, expired: true }), milliseconds);
    return () => window.clearTimeout(timer);
  }, [waiting, milliseconds]);
  return waiting && state.expired;
}
