"use client";

import { Link } from "@heroui/react";
import { usePathname } from "next/navigation";
import { Brand } from "./Brand";

const groups = [
  {
    title: "Explore",
    links: [
      { href: "/", label: "Explore Sounds" },
      { href: "/embeddings", label: "Vector space" },
      { href: "/lerp", label: "Sound path" },
      { href: "/hum", label: "Hum & Sound Search" },
    ],
  },
  {
    title: "Your space",
    links: [
      { href: "/library", label: "My Library" },
      { href: "/profile", label: "Profile" },
      { href: "/about", label: "About Sela" },
      { href: "/blog", label: "Blog" },
    ],
  },
];

export function AppFooter() {
  const pathname = usePathname();

  return <footer className="mt-10 border-t border-border bg-surface-secondary/30">
    <div className="mx-auto max-w-7xl px-5 pt-10 sm:px-8 sm:pt-12">
      <div className="grid gap-x-8 gap-y-10 pb-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div>
          <Brand />
          <p className="mt-4 max-w-60 text-sm leading-relaxed text-muted">A place for sound. Find something familiar, or follow your ears somewhere new.</p>
        </div>
        {groups.map(group => <nav key={group.title} aria-label={`${group.title} footer navigation`}>
          <h2 className="mb-4 text-xs font-medium uppercase tracking-[0.14em]">{group.title}</h2>
          <ul className="space-y-3">{group.links.map(link => <li key={link.href}>
            <Link href={link.href} aria-current={pathname === link.href ? "page" : undefined} className={`text-sm no-underline transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent ${pathname === link.href ? "text-foreground" : "text-muted"}`}>{link.label}</Link>
          </li>)}</ul>
        </nav>)}
        <section aria-labelledby="footer-developers">
          <div className="mb-4 flex flex-wrap items-center gap-2"><h2 id="footer-developers" className="text-xs font-medium uppercase tracking-[0.14em]">Build with Sela</h2><span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted">Coming soon</span></div>
          <ul className="space-y-3 text-sm text-muted">{["API Keys", "Developers", "SDKs", "Documentation"].map(label => <li key={label}><span aria-disabled="true" title={`${label} is coming soon`}>{label}<span className="sr-only"> — coming soon</span></span></li>)}</ul>
        </section>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-5 text-xs text-muted"><span>Sela · A place for sound.</span><span>Discover. Listen. Create.</span></div>
    </div>
  </footer>;
}
