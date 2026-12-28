"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { Card, Link } from "@heroui/react";
import { ArrowRight, UserRound } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { ProfileEditor } from "./ProfileEditor";
import { useLoadingTimeout } from "@/lib/use-loading-timeout";
import { AuthStateTransition, SessionLoading } from "@/components/auth/AuthStateTransition";

export function ProfilePage() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const user = useQuery(api.auth.currentUser, isAuthenticated ? {} : "skip");
  const waiting = isLoading || (isAuthenticated && user === undefined);
  const timedOut = useLoadingTimeout(waiting);

  return <>
    <div className="mb-8"><p className="mb-3 text-xs uppercase tracking-[0.18em] text-muted">YOUR SOUND SPACE</p><h1 className="text-4xl font-medium tracking-[-0.045em]">Your profile.</h1></div>
    <AuthStateTransition state={waiting ? timedOut ? "timeout" : "loading" : !isAuthenticated ? "signed-out" : user ? "signed-in" : "unavailable"}>
    {waiting ? timedOut ?
      <Card className="my-8 gap-4 border border-border p-8 shadow-none" role="alert">
        <Card.Header><Card.Title>We couldn’t load your account.</Card.Title><Card.Description>The Convex session check or profile request hasn’t completed. Your account details haven’t been verified.</Card.Description></Card.Header>
        <Card.Content><p className="text-sm text-muted">Check the browser Console for errors and confirm the Convex deployment is running with the auth configuration and currentUser query deployed.</p></Card.Content>
        <Card.Footer className="gap-5"><Link href="/profile">Reload profile</Link><Link href="/">Keep exploring</Link></Card.Footer>
      </Card> : <div className="flex min-h-72 items-center justify-center"><SessionLoading label={isLoading ? "Checking your session" : "Loading your profile"} /></div> : !isAuthenticated ?
      <Card className="mx-auto my-12 max-w-md gap-5 border border-border p-8 text-center shadow-none">
        <Card.Header className="items-center gap-4"><UserRound size={28} className="text-muted" aria-hidden="true" /><Card.Title>Make yourself at home.</Card.Title><Card.Description>Sign in to see your account details.</Card.Description></Card.Header>
        <Card.Footer className="justify-center gap-5"><Link href="/auth?mode=signin">Sign in<ArrowRight size={16} aria-hidden="true" /></Link><Link href="/auth?mode=signup" className="text-muted">Create an account</Link></Card.Footer>
      </Card> : !user ? <Card className="my-8 gap-4 border border-border p-8 shadow-none"><Card.Header><Card.Title>Your profile is unavailable.</Card.Title><Card.Description>Your session is active, but account details could not be found.</Card.Description></Card.Header><Card.Footer><Link href="/profile">Reload profile</Link></Card.Footer></Card> :
        <ProfileEditor name={user.name || "Sela member"} image={user.image} email={user.email} />}
    </AuthStateTransition>
  </>;
}
