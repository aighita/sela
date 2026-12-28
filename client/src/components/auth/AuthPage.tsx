"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth } from "convex/react";
import { Button, Card, Link } from "@heroui/react";
import { ArrowLeft, ArrowRight, CircleCheck, Globe } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import PatternWaves from "@/components/PatternWaves";
import { Brand } from "@/components/Brand";
import { SessionLoading } from "./AuthStateTransition";

export function AuthPage() {
  const searchParams = useSearchParams();
  const mode = searchParams.get("mode") === "signup" ? "signup" : "signin";
  const reducedMotion = useReducedMotion();
  const creating = mode === "signup";
  const { signIn } = useAuthActions();
  const { isAuthenticated, isLoading } = useConvexAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const switchMode = () => {
    if (pending) return;
    const query = new URLSearchParams(searchParams.toString());
    query.set("mode", creating ? "signin" : "signup");
    window.history.pushState(null, "", `/auth?${query.toString()}`);
    setError("");
  };
  const continueWithGoogle = async () => {
    if (pending) return;
    setPending(true); setError("");
    try {
      const result = await signIn("google", { redirectTo: creating ? "/profile" : "/" });
      if (!result.redirect && !result.signingIn) throw new Error("Google sign-in did not start");
    } catch {
      setError("Google sign-in couldn't start. Check your Convex auth configuration and Google callback URL, then try again.");
      setPending(false);
    }
  };

  return <main className="grid min-h-dvh bg-background lg:grid-cols-2">
    <section className="relative flex flex-col px-6 py-6 sm:px-12 lg:min-h-dvh lg:px-16">
      <Brand />
      <div className="mx-auto flex w-full max-w-sm flex-1 items-center py-12 lg:py-16">
        <motion.div key={isLoading ? "loading" : isAuthenticated ? "signed-in" : mode} className="w-full" initial={false} animate={{ opacity: reducedMotion ? 1 : [0.7, 1], y: reducedMotion ? 0 : [12, 0] }} transition={{ duration: reducedMotion ? 0 : 0.2, ease: "easeInOut" }}>
        {isLoading ? <div className="flex min-h-80 items-center justify-center" aria-busy="true"><SessionLoading /></div> :
        <Card variant="transparent" className="w-full gap-8 p-0 shadow-none">
          <Card.Header className="gap-3">
            <p className="text-xs font-medium uppercase tracking-[0.18em] text-muted">{isAuthenticated ? "Your sound space" : creating ? "Make room for inspiration" : "Your next idea starts here"}</p>
            <h1 className="text-4xl font-medium tracking-[-0.045em]">{isAuthenticated ? "You’re home." : creating ? "Join Sela." : "Welcome back."}</h1>
            <Card.Description className="text-base leading-relaxed">{isAuthenticated ? "Your session is active. Continue exploring or visit your profile." : creating ? "A little space for sounds you love. Create your account with Google." : "Sign in to your sound space. Pick up wherever inspiration left you."}</Card.Description>
          </Card.Header>
          <Card.Content className="space-y-5">
            {isAuthenticated ? <Link href="/profile" className="gap-2"><CircleCheck size={18} aria-hidden="true" />You’re signed in. Go to your profile<ArrowRight size={16} aria-hidden="true" /></Link> :
              <Button fullWidth size="lg" variant="primary" isPending={pending} isDisabled={pending} onPress={continueWithGoogle}><Globe size={18} aria-hidden="true" />{pending ? "Connecting…" : creating ? "Sign up with Google" : "Continue with Google"}<ArrowRight size={17} aria-hidden="true" /></Button>}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
            {!isAuthenticated && <div className="flex flex-wrap items-center justify-center gap-1 text-sm text-muted"><span>{creating ? "Already have an account?" : "New here?"}</span><Button size="sm" variant="ghost" isDisabled={pending} onPress={switchMode} className="font-medium text-accent">{creating ? "Sign in" : "Create an account"}</Button></div>}
          </Card.Content>
        </Card>}
        </motion.div>
      </div>
      <Link href="/" className="gap-2 text-sm text-muted"><ArrowLeft size={15} aria-hidden="true" />Back to exploring</Link>
    </section>
    <aside aria-label="Sela pattern artwork" className="relative isolate order-first min-h-48 overflow-hidden bg-[#f3f3ef] lg:order-last lg:min-h-dvh">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0">
        <PatternWaves
          renderMode="canvas"
          preset="silk"
          color="#008bd1"
          backgroundColor="#ffffff"
          interactive
          cursorSize={50}
          cursorStrength={0.6}
          pattern="dot"
          wave="silk"
          spacing={9}
          markSize={0.95}
          depth={0.95}
          light={0}
          shine={0.8}
          contrast={1.2}
          speed={2}
          scale={0.75}
          direction={20}
          opacity={1}
          fadeSize={0.5}
          characters=".:-=+*#%@"
          intro
          paused={false}
        />
      </div>
      <div className="relative z-10 flex min-h-48 flex-col justify-end px-8 py-6 lg:min-h-dvh lg:px-12 lg:py-14"><div className="bg-gradient-to-r from-cyan-400 via-blue-500 to-blue-600 p-5"><p className="mb-3 text-xs uppercase tracking-[0.2em] text-black/45 lg:mb-5 text-white">A place for sound.</p><p className="max-w-md text-3xl leading-[1.1] font-medium tracking-[-0.05em] text-[#283a28] lg:text-5xl">Small sounds.<br />Endless possibilities.</p></div></div>
    </aside>
  </main>;
}
