import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, AudioLines } from "lucide-react";
import { blogPosts } from "@/lib/blog";

export const metadata: Metadata = { title: "Blog · Sela", description: "Notes on sound discovery, listening, and building with Sela." };

export default function BlogPage() {
  return <section>
    <p className="mb-2 text-xs uppercase tracking-[0.16em] text-muted">THE SELA JOURNAL</p>
    <h1 className="text-4xl font-medium tracking-[-0.045em] sm:text-5xl">Notes for curious ears.</h1>
    <p className="mt-4 max-w-xl text-sm leading-relaxed text-muted">Ideas, listening habits, and a closer look at how we explore sound.</p>
    <p className="mt-5 inline-flex rounded-full border border-border px-3 py-1 text-xs text-muted">Preview · placeholder articles</p>
    <div className="mt-8 grid gap-6 md:grid-cols-3">{blogPosts.map((post, index) => <article key={post.slug} className="flex flex-col overflow-hidden rounded-2xl border border-border">
      <Link href={`/blog/${post.slug}`} aria-label={`Read ${post.title}`} className={`relative flex h-48 items-center justify-center ${post.color} focus-visible:outline-2 focus-visible:outline-accent`}>
        <AudioLines size={72 + index * 12} strokeWidth={1} aria-hidden="true" />
        <span className="absolute bottom-4 left-5 font-mono text-xs uppercase tracking-widest">Field notes / 0{index + 1}</span>
        <ArrowUpRight size={20} className="absolute right-4 top-4" aria-hidden="true" />
      </Link>
      <div className="flex flex-1 flex-col p-5"><p className="text-xs text-muted">{post.category} · {post.readTime}</p><h2 className="mt-3 text-xl font-medium tracking-tight"><Link href={`/blog/${post.slug}`} className="hover:underline focus-visible:outline-2 focus-visible:outline-accent">{post.title}</Link></h2><p className="mb-5 mt-3 text-sm leading-relaxed text-muted">{post.summary}</p><Link href={`/blog/${post.slug}`} className="mt-auto inline-flex items-center gap-2 text-sm font-medium hover:underline">Read article <ArrowUpRight size={14} aria-hidden="true" /></Link></div>
    </article>)}</div>
  </section>;
}
