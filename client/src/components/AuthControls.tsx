"use client";

import { useAuthActions } from "@convex-dev/auth/react";
import { useConvexAuth, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar, Button, Link } from "@heroui/react";
import { api } from "../../convex/_generated/api";
import { AuthStateTransition, SessionLoading } from "./auth/AuthStateTransition";

export function AuthControls() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const user = useQuery(api.auth.currentUser, !isLoading && isAuthenticated ? {} : "skip");
  const waiting = isLoading || (isAuthenticated && user === undefined);
  const name = user?.name || user?.email?.split("@")[0] || "Sela member";

  return <AuthStateTransition state={waiting ? "loading" : isAuthenticated ? "signed-in" : "signed-out"} className="flex min-h-9 min-w-36 items-center justify-end">
    {waiting ? <SessionLoading /> : isAuthenticated ?
      <Link href="/profile" aria-label={`Open ${name}'s profile`} className="gap-3 text-sm text-foreground no-underline">
        <Avatar size="sm">
          {user?.image && <Avatar.Image src={user.image} alt="" referrerPolicy="no-referrer" />}
          <Avatar.Fallback>{name.split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}</Avatar.Fallback>
        </Avatar>
        <span className="max-w-36 truncate font-medium">{name}</span>
      </Link> :
      <div className="flex items-center gap-4">
        <Link href="/auth?mode=signin" className="text-sm text-muted">Sign in</Link>
        <Link href="/auth?mode=signup" className="rounded-full bg-accent px-4 py-2 text-sm font-medium text-accent-foreground no-underline">Join Sela</Link>
      </div>}
  </AuthStateTransition>;
}

export function SignOutButton() {
  const { signOut } = useAuthActions();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  return (
    <div className="flex flex-col items-end gap-2">
        <Button
          variant="secondary"
          size="sm"
          isPending={pending}
          isDisabled={pending}
          onPress={async () => {
            setPending(true);
            setError("");
            try {
              await signOut();
              router.refresh();
            } catch {
              setError("Could not sign out. Please try again.");
            } finally {
              setPending(false);
            }
          }}
        >{pending ? "Signing out…" : "Sign out"}</Button>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
