import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { blogPosts } from "@/lib/blog";

export function generateStaticParams() { return blogPosts.map(post => ({ slug: post.slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = blogPosts.find(item => item.slug === slug);
  return { title: post ? `${post.title} · Sela` : "Article not found · Sela", description: post?.summary };
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = blogPosts.find(item => item.slug === slug);
  if (!post) notFound();
  return <article className="mx-auto max-w-2xl">
    <Link href="/blog" className="text-sm text-muted hover:text-foreground">← All articles</Link>
    <p className="mt-10 text-xs uppercase tracking-widest text-muted">{post.category} · {post.readTime}</p>
    <h1 className="mt-4 text-4xl font-medium tracking-[-0.045em] sm:text-5xl">{post.title}</h1>
    <p className="mt-5 text-lg leading-relaxed text-muted">{post.summary}</p>
    <p className="my-8 rounded-xl border border-border p-4 text-xs text-muted">Placeholder article · sample editorial content for the Sela blog.</p>
    <div className="space-y-6 text-base leading-8">{post.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}</div>
    <Link href="/blog" className="mt-10 inline-block text-sm font-medium hover:underline">More from the journal →</Link>
  </article>;
}
