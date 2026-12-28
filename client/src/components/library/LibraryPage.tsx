"use client";

import { useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { AlertDialog, Button, Card, Chip, Link, Spinner, Tabs } from "@heroui/react";
import { ArrowRight, Bookmark, Folder, Music2, Trash2 } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { SampleCard } from "@/components/exploration/SampleCard";
import { UploadSample } from "@/components/exploration/UploadSample";
import { useSavedSamples } from "@/lib/saved-samples";
import { useLoadingTimeout } from "@/lib/use-loading-timeout";
import { AuthStateTransition, SessionLoading } from "@/components/auth/AuthStateTransition";

export function LibraryPage() {
  const [tab, setTab] = useState<"samples" | "saved">("samples");
  const deleteSample = useMutation(api.library.deleteSample);
  const [deleteTarget, setDeleteTarget] = useState<{ id: Id<"audioFiles">; name: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const requestDelete = (sample: { id: Id<"audioFiles">; name: string }) => {
    setDeleteError("");
    setDeleteTarget(sample);
  };
  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteSample({ id: deleteTarget.id });
      setDeleteTarget(null);
    } catch {
      setDeleteError("Couldn’t delete this sample. Please try again.");
    } finally {
      setDeleting(false);
    }
  };
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { saved, toggle } = useSavedSamples();
  const uploads = useQuery(api.library.myUploads, isAuthenticated ? {} : "skip");
  const ownSamples = useQuery(api.library.mySamples, isAuthenticated ? {} : "skip");
  const savedSamples = useQuery(api.library.saved, isAuthenticated && tab === "saved" ? { ids: [...saved].slice(0, 256) } : "skip");
  const readyIds = new Set(ownSamples?.map(sample => sample.id));
  const pendingUploads = uploads?.filter(upload => upload.status !== "ready" && !readyIds.has(upload.id)) ?? [];
  const panelLoading = isAuthenticated && (tab === "samples" ? uploads === undefined || ownSamples === undefined : savedSamples === undefined);
  const timedOut = useLoadingTimeout(panelLoading);
  const sessionTimedOut = useLoadingTimeout(isLoading);
  const panelStatus = panelLoading ? timedOut ? "timeout" : "loading" : "ready";
  const panelFeedback = panelLoading && (timedOut ?
    <Card className="my-8 gap-4 border border-border p-8 shadow-none" role="alert"><Card.Header><Card.Title>We couldn’t load these sounds.</Card.Title><Card.Description>Please check your connection and try again.</Card.Description></Card.Header><Card.Footer><Link href="/library">Reload library</Link></Card.Footer></Card> :
    <div className="flex min-h-48 items-center justify-center"><SessionLoading label={tab === "samples" ? "Loading your samples" : "Loading saved sounds"} /></div>);

  return <>
    <div className="mb-8"><p className="mb-3 text-xs uppercase tracking-[0.18em] text-muted">YOUR SOUND SPACE</p><h1 className="text-4xl font-medium tracking-[-0.045em]">My Library.</h1></div>
    <AuthStateTransition state={isLoading ? sessionTimedOut ? "timeout" : "loading" : isAuthenticated ? "signed-in" : "signed-out"}>
      {isLoading ? sessionTimedOut ?
        <Card className="my-8 gap-4 border border-border p-8 shadow-none" role="alert">
          <Card.Header><Card.Title>We couldn’t load your library.</Card.Title><Card.Description>Please check your connection and try again.</Card.Description></Card.Header>
          <Card.Footer className="gap-5"><Link href="/library">Reload library</Link><Link href="/">Keep exploring</Link></Card.Footer>
        </Card> : <div className="flex min-h-72 items-center justify-center"><SessionLoading label="Loading your library" /></div> : !isAuthenticated ?
        <Card className="mx-auto my-12 max-w-md gap-5 border border-border p-8 text-center shadow-none">
          <Card.Header className="items-center gap-4"><Folder size={28} className="text-muted" aria-hidden="true" /><Card.Title>Your sounds, in one place.</Card.Title><Card.Description>Sign in to upload and manage your samples.</Card.Description></Card.Header>
          <Card.Footer className="justify-center gap-5"><Link href="/auth?mode=signin">Sign in<ArrowRight size={16} aria-hidden="true" /></Link><Link href="/auth?mode=signup" className="text-muted">Create an account</Link></Card.Footer>
        </Card> : <>
        <Tabs selectedKey={tab} onSelectionChange={key => setTab(key === "saved" ? "saved" : "samples")}>
          <Tabs.ListContainer className="mb-5">
            <Tabs.List aria-label="Library views">
              <Tabs.Tab id="samples"><Folder size={15} aria-hidden="true" />Your samples<Tabs.Indicator /></Tabs.Tab>
              <Tabs.Tab id="saved"><Bookmark size={15} aria-hidden="true" />Saved sounds<Tabs.Indicator /></Tabs.Tab>
            </Tabs.List>
          </Tabs.ListContainer>
          <Tabs.Panel id="samples">
            <UploadSample mode="publish" toolbar={<p className="text-xs text-muted">Your samples join Explore after successful analysis.</p>} />
            <AuthStateTransition state={panelStatus}>
              {panelLoading ? panelFeedback : (ownSamples?.length || pendingUploads.length) ?
                <div className="grid gap-4 min-[400px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {pendingUploads.map(upload => <Card key={upload.id} className="h-[360px] gap-4 border border-border p-4 shadow-none">
                    <Card.Header className="gap-3"><div className="flex h-32 w-full items-center justify-center rounded-xl bg-surface-secondary"><Music2 size={36} strokeWidth={1.25} className="text-muted" aria-hidden="true" /></div><Card.Title className="break-words text-sm">{upload.name}</Card.Title></Card.Header>
                    <Card.Content className="gap-3"><Chip size="sm" variant="soft" color={upload.status === "failed" ? "danger" : "default"}>{upload.status === "failed" ? "Failed — upload again" : upload.status === "uploaded" ? "Waiting for analysis" : upload.status === "reserved" ? "Uploading" : "Analyzing"}</Chip>{upload.error && <p className="line-clamp-3 text-xs text-muted" title={upload.error}>{upload.error}</p>}</Card.Content>
                    <Card.Footer className="mt-auto justify-end border-t border-border pt-2"><Button size="sm" variant="ghost" isIconOnly className="text-danger" aria-label={`Delete ${upload.name}`} onPress={() => requestDelete(upload)}><Trash2 size={16} aria-hidden="true" /></Button></Card.Footer>
                  </Card>)}
                  {ownSamples?.map(sample => <SampleCard key={sample.id} sample={sample} saved={saved.has(sample.id)} onSave={() => toggle(sample.id)} onDelete={() => requestDelete(sample)} downloadable />)}
                </div> : <Card variant="secondary" className="items-center gap-3 p-12 text-center shadow-none"><Folder size={24} className="text-muted" aria-hidden="true" /><Card.Title className="text-base">Your first sound belongs here.</Card.Title><Card.Description>Add a sample to analyze it and share it in Explore.</Card.Description></Card>}
            </AuthStateTransition>
          </Tabs.Panel>
          <Tabs.Panel id="saved">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted">Bookmarks are stored in this browser, not synced to your account.</p><Link href="/" className="gap-2 text-sm">Explore more<ArrowRight size={15} aria-hidden="true" /></Link></div>
            <AuthStateTransition state={panelStatus}>
              {panelLoading ? panelFeedback : savedSamples?.length ? <div className="grid gap-4 min-[400px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{savedSamples.map(sample => <SampleCard key={sample.id} sample={sample} saved onSave={() => toggle(sample.id)} downloadable />)}</div> :
                <Card variant="secondary" className="items-center gap-3 p-12 text-center shadow-none"><Bookmark size={24} className="text-muted" aria-hidden="true" /><Card.Title className="text-base">Nothing saved. Yet.</Card.Title><Card.Description>Bookmark a sound while exploring to find it here.</Card.Description><Link href="/" className="mt-2 gap-2 text-sm">Explore sounds<ArrowRight size={15} aria-hidden="true" /></Link></Card>}
            </AuthStateTransition>
          </Tabs.Panel>
        </Tabs>
        </>}
    </AuthStateTransition>
    <AlertDialog isOpen={!!deleteTarget} onOpenChange={open => { if (!open && !deleting) setDeleteTarget(null); }}>
      <AlertDialog.Backdrop>
        <AlertDialog.Container placement="center" size="sm">
          <AlertDialog.Dialog>
            <AlertDialog.Header><AlertDialog.Heading>Delete sample?</AlertDialog.Heading></AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm text-muted">“{deleteTarget?.name}” will be permanently removed from your library, Explore, and saved sounds. Its audio and analysis will be deleted. This can’t be undone.</p>
              {deleteError && <p role="alert" className="mt-3 text-sm text-danger">{deleteError}</p>}
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button variant="secondary" isDisabled={deleting} onPress={() => setDeleteTarget(null)}>Cancel</Button>
              <Button variant="danger" isDisabled={deleting} onPress={confirmDelete}>{deleting ? <Spinner size="sm" color="current" /> : <Trash2 size={16} aria-hidden="true" />}{deleting ? "Deleting…" : "Delete sample"}</Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  </>;
}
