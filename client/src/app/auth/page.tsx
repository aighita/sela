import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthPage } from "@/components/auth/AuthPage";

export const metadata: Metadata = { title: "Your sound space · Sela" };
export default function Auth() {
  return <Suspense fallback={<main role="status" className="flex min-h-dvh items-center justify-center bg-background text-muted">Loading Sela…</main>}><AuthPage /></Suspense>;
}
