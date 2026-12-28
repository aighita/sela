"use client";

import { Card, Chip } from "@heroui/react";

const sections = [
  { id: "catalog", title: "Sound catalog", description: "A home for reviewing recordings, metadata, sources, and licenses.", detail: "Catalog management is coming soon." },
  { id: "analysis", title: "Analysis", description: "A place to monitor audio processing and the embedding index.", detail: "Analysis monitoring is coming soon." },
  { id: "content", title: "Content", description: "An editorial workspace for blog posts and public updates.", detail: "Publishing tools are coming soon." },
];

export default function Home() {
  return <div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-xs uppercase tracking-[0.16em] text-muted">SELA WORKSPACE</p><h1 className="mt-3 text-3xl font-medium tracking-tight">Overview</h1><p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">The starting point for managing Sela’s sounds, analysis, and stories.</p></div><Chip variant="soft">Admin preview</Chip></div>
    <div className="mt-10 rounded-2xl border border-border bg-surface p-6 sm:p-8"><p className="text-xs uppercase tracking-widest text-muted">A place for sound</p><h2 className="mt-3 text-2xl font-medium tracking-tight">Make room for what’s next.</h2><p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">Your workspace is taking shape. Use the sidebar to explore the sections below. Live data and management actions will appear as each tool is connected.</p></div>
    <div className="mt-6 grid gap-5 xl:grid-cols-3">{sections.map(section => <section id={section.id} key={section.id} className="scroll-mt-8"><Card className="h-full gap-4 border border-border p-6 shadow-none"><Card.Header><Card.Title>{section.title}</Card.Title><Card.Description className="mt-2 leading-relaxed">{section.description}</Card.Description></Card.Header><Card.Content className="mt-auto text-xs text-muted">{section.detail}</Card.Content></Card></section>)}</div>
  </div>;
}
