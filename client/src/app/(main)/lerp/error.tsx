"use client";

import { Button } from "@heroui/react";

export default function LerpError({ reset }: { reset: () => void }) {
  return <div role="alert" className="space-y-4 rounded-2xl border border-border p-6"><h1 className="text-xl font-medium">Sound path unavailable</h1><p className="text-sm text-muted">Could not load the public embedding catalog. Check your connection and try again.</p><Button variant="secondary" onPress={reset}>Try again</Button></div>;
}
