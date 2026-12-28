import type { Metadata } from "next";
import "./globals.css";
import { ConvexAuthNextjsServerProvider } from "@convex-dev/auth/nextjs/server";
import { ConvexClientProvider } from "@/components/ConvexClientProvider";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { ClientStartupMarker } from "@/components/auth/ClientStartupMarker";

export const metadata: Metadata = {
  title: "Sela · A place for sound",
  description: "A considered space to discover audio samples, loops, and your next idea.",
};

async function RequestAuthProviders({ children }: { children: ReactNode }) {
  // Convex Auth reads cookies and timestamps its server state with Date.now().
  // This must run for the current request, never in the cached static shell.
  await connection();
  return (
    <ConvexAuthNextjsServerProvider>
      <ConvexClientProvider>{children}</ConvexClientProvider>
    </ConvexAuthNextjsServerProvider>
  );
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-theme="light"
      suppressHydrationWarning={process.env.NODE_ENV === "development"}
      className="light h-full font-sans antialiased"
    >
      <body className="min-h-full flex flex-col">
        {process.env.NODE_ENV === "development" && <>
          <ClientStartupMarker />
          {/* This diagnostic must be visible even if React never hydrates.
              CSS starts the deadline; the ordinary async script reports stages. */}
          <style>{`#sela-startup-notice{visibility:hidden;animation:sela-startup-warning 15s steps(1,end) forwards}html[data-sela-session-stage="ready"]:not([data-sela-debug-session="true"]) #sela-startup-notice{display:none}@keyframes sela-startup-warning{from{visibility:hidden}to{visibility:visible}}`}</style>
          <aside id="sela-startup-notice" suppressHydrationWarning role="status" style={{ position: "fixed", zIndex: 1000, bottom: 16, left: 16, right: 16, maxWidth: 560, margin: "0 auto", padding: 20, background: "#fff", color: "#202820", border: "1px solid #d7ddd3", borderRadius: 16, boxShadow: "0 8px 32px #0002", fontSize: 14 }}>
            <p style={{ fontWeight: 600 }}>Sela startup diagnostic</p>
            <p id="sela-startup-stage" suppressHydrationWarning>Browser startup JavaScript has not run.</p>
            <p style={{ marginTop: 8 }}>Share the status above. This check runs independently of the session spinner.</p>
            <form action="/" method="get" style={{ marginTop: 12 }}><button type="submit" style={{ textDecoration: "underline" }}>Reload Sela</button></form>
          </aside>
          {/* Not next/script: that bootstrap is precisely what we are testing. */}
          <script async src="/session-startup.js" />
        </>}
        <Suspense fallback={<div role="status" className="flex min-h-screen items-center justify-center bg-background text-sm text-muted">Loading Sela…</div>}>
          <RequestAuthProviders>{children}</RequestAuthProviders>
        </Suspense>
      </body>
    </html>
  );
}
