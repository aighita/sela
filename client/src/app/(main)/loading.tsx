import { SessionLoading } from "@/components/auth/AuthStateTransition";

// Next nests this loading boundary inside the shared layout. Only page content
// is replaced while navigating; the existing header and footer stay mounted.
export default function Loading() {
  return <div className="flex min-h-72 items-center justify-center" aria-busy="true">
    <SessionLoading label="Loading page" />
  </div>;
}
