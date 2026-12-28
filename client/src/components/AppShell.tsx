"use client";

import { Link } from "@heroui/react";
import { Compass, Mic, Folder, Orbit, Route } from "lucide-react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Brand } from "./Brand";
import { AuthControls } from "./AuthControls";
import { AppFooter } from "./AppFooter";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return <div className="flex min-h-dvh flex-col bg-background">
    <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-5 py-4 sm:px-8">
        <Brand />
        <nav aria-label="Main navigation" className="ml-auto flex max-w-full flex-wrap items-center gap-x-4 gap-y-2 sm:ml-10 sm:gap-x-6">
          {[{ href: "/", label: "Explore Sounds", icon: Compass }, { href: "/embeddings", label: "Vector space", icon: Orbit }, { href: "/lerp", label: "Sound path", icon: Route }, { href: "/hum", label: "Hum & Sound Search", icon: Mic }, { href: "/library", label: "My Library", icon: Folder }].map(({ href, label, icon: Icon }) =>
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={`gap-2 text-sm no-underline ${pathname === href ? "text-foreground" : "text-muted"}`}><Icon size={16} aria-hidden="true" />{label}</Link>)}
        </nav>
        <div className="ml-auto"><AuthControls /></div>
      </div>
    </header>
    <main className="mx-auto w-full max-w-7xl flex-1 px-5 py-8 sm:px-8 sm:py-10">{children}</main>
    <AppFooter />
  </div>;
}
