"use client";

import type { ReactNode } from "react";
import { Spinner } from "@heroui/react";
import { motion, useReducedMotion } from "motion/react";

export function SessionLoading({ label = "Checking your session" }: { label?: string }) {
  return <span role="status" className="inline-flex items-center justify-center text-muted">
    <Spinner size="sm" color="current" className="motion-reduce:animate-none" aria-hidden="true" />
    <span className="sr-only">{label}</span>
  </span>;
}

/** Only animate between explicitly resolved states; loading is never signed-out. */
export function AuthStateTransition({ state, children, className }: { state: string; children: ReactNode; className?: string }) {
  const reducedMotion = useReducedMotion();
  return <div className={className} aria-busy={state === "loading"}>
    {/* Auth correctness must never wait for an exit-animation callback. Mount
        the current state immediately; animate its entrance only. */}
    <motion.div key={state} initial={false} animate={{ opacity: reducedMotion ? 1 : [0.7, 1], y: reducedMotion ? 0 : [4, 0] }} transition={{ duration: reducedMotion ? 0 : 0.16, ease: "easeInOut" }}>
      {children}
    </motion.div>
  </div>;
}
