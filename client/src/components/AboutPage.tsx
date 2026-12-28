"use client";

import { useState } from "react";
import { Card, Link } from "@heroui/react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Compass, Headphones, Mic, Music2, SlidersHorizontal } from "lucide-react";
import FlexCarousel, { type FlexCarouselItem } from "@/components/FlexCarousel";

const audiences = [
  { icon: SlidersHorizontal, title: "Producers & beatmakers", text: "Find a loop, a texture, or a one-shot that sparks your next track. Follow a sound you like to discover related ideas.", src: "/about/produce.svg", alt: "A forest-green beat pad with bright, illuminated sample pads", href: "/", action: "Find your starting point" },
  { icon: Music2, title: "Musicians & songwriters", text: "Start with a melody in your head or an instrument within reach. Hum or play a short idea to search from sound rather than words.", src: "/about/play.svg", alt: "A warm, amber keyboard floating against a cream background", href: "/hum", action: "Bring your idea to life" },
  { icon: Headphones, title: "DJs & curious listeners", text: "Explore rhythm, tone, and energy. Build a collection of sounds that catch your ear, even when you don’t know what to call them.", src: "/about/listen.svg", alt: "A vinyl record with a lavender Sela label and concentric grooves", href: "/", action: "Follow your ears" },
];
const audienceItems: FlexCarouselItem[] = audiences.map(({ src, alt, title }) => ({ src, alt, title }));

export function AboutPage() {
  const [activeAudience, setActiveAudience] = useState(0);
  const reducedMotion = useReducedMotion();
  const audience = audiences[activeAudience];
  const Icon = audience.icon;
  return <>
    <div className="mx-auto max-w-5xl">
      <section className="max-w-3xl py-8 sm:py-14">
        <p className="mb-5 text-xs uppercase tracking-[0.18em] text-muted">ABOUT SELA</p>
        <h1 className="text-5xl font-medium tracking-[-0.05em] sm:text-7xl">A place for sound.</h1>
        <p className="mt-7 text-xl leading-relaxed text-foreground sm:text-2xl">Sela helps you discover audio samples and loops by following what you hear—not just what you can describe.</p>
        <p className="mt-5 max-w-2xl text-base leading-relaxed text-muted">Listen to a sample, explore sounds like it, and keep the ones that inspire you. Or begin with your own voice or instrument: a short recording can become a starting point for discovery.</p>
        <div className="mt-8 flex flex-wrap gap-6">
          <Link href="/" className="gap-2 text-sm">Explore sounds<ArrowRight size={16} aria-hidden="true" /></Link>
          <Link href="/hum" className="gap-2 text-sm text-muted">Start with a hum<Mic size={16} aria-hidden="true" /></Link>
        </div>
      </section>

      <section aria-labelledby="audience-heading" className="border-t border-border py-10 sm:py-14">
        <h2 id="audience-heading" className="text-2xl font-medium tracking-tight">For people who think in sound.</h2>
        <p className="mt-3 text-sm text-muted">Different ways in. The same love of sound.</p>
        <div className="mt-6 overflow-hidden rounded-3xl border border-border bg-surface-secondary/40">
          <div className="h-96 sm:h-120" aria-describedby="audience-carousel-help">
            <FlexCarousel items={audienceItems} preset="ribbon" intro="deal" fit="portrait" cardHeight={0.78} radius={20} gap={24} bend={0.22} dispersion={0.12} liquid={0.3} squeeze={0.08} captions={false} captureWheel={false} focusOnClick onChange={index => setActiveAudience(index)} />
          </div>
          <div className="flex items-center justify-between gap-4 px-6 pb-5 text-xs text-muted sm:px-8"><p id="audience-carousel-help">Drag to discover. Focus the carousel and use ← → to browse.</p><span className="shrink-0 font-mono tabular-nums">0{activeAudience + 1} / 03</span></div>
        </div>
        <div className="mt-5 min-h-60 sm:min-h-48" aria-live="polite" aria-atomic="true">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={activeAudience} initial={{ opacity: 0, y: reducedMotion ? 0 : 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reducedMotion ? 0 : -8 }} transition={{ duration: reducedMotion ? 0 : 0.18 }}>
              <Card className="gap-4 border border-border p-6 shadow-none sm:flex-row sm:items-center sm:gap-6 sm:p-8">
                <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-surface-secondary"><Icon size={23} className="text-accent" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1"><Card.Header className="p-0"><Card.Title className="text-lg">{audience.title}</Card.Title></Card.Header><Card.Content className="mt-2 p-0"><p className="max-w-2xl text-sm leading-relaxed text-muted">{audience.text}</p></Card.Content></div>
                <Link href={audience.href} className="shrink-0 gap-2 text-sm">{audience.action}<ArrowRight size={16} aria-hidden="true" /></Link>
              </Card>
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      <section aria-labelledby="discovery-heading" className="grid gap-8 border-t border-border py-10 sm:py-14 md:grid-cols-2 md:gap-14">
        <div><Compass size={24} className="mb-5 text-accent" aria-hidden="true" /><h2 id="discovery-heading" className="text-2xl font-medium tracking-tight">Similar is a starting point.</h2><p className="mt-4 text-sm leading-relaxed text-muted">Sela’s analyzer describes musical qualities such as tempo, pitch class, brightness, loudness, and onset rate. These qualities help connect sounds with related characteristics. You decide what belongs in your music.</p></div>
        <div><h2 className="text-2xl font-medium tracking-tight">Real sound. Room to grow.</h2><p className="mt-4 text-sm leading-relaxed text-muted">Explore brings together analyzed FMA Small tracks and samples shared by the community. Audio lives in R2, and samples only join the library after successful analysis. Each FMA track keeps its artist attribution and license; check those terms before downloading or reusing a recording.</p><p className="mt-4 text-sm leading-relaxed text-muted">Microphone and Explore uploads are private searches: the audio is analyzed, then deleted, without joining the library. To share a sample, upload it from your profile; after successful analysis it appears in your profile and Explore. Audio search requires sign-in and compares audio characteristics—not exact melodies. Bookmarks stay in this browser.</p></div>
      </section>
    </div>
  </>;
}
