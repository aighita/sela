"use client";

import { Link } from "@heroui/react";
import { Disc3 } from "lucide-react";

export function Brand() {
  return <Link href="/about" aria-label="Sela home" className="gap-2.5 text-foreground no-underline">
    <span className="flex size-9 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Disc3 size={21} aria-hidden="true" /></span>
    <span className="text-2xl font-semibold tracking-[-0.08em]">sela<span className="text-accent">.</span></span>
  </Link>;
}
