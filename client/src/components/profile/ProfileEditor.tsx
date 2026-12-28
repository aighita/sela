"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { Avatar, Button, Card, Chip, Input, Label, Link, TextField } from "@heroui/react";
import { ArrowUpRight, Camera, LockKeyhole, Mail, Pencil, ShieldCheck } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { SignOutButton } from "@/components/AuthControls";
import { AuthStateTransition } from "@/components/auth/AuthStateTransition";

export function ProfileEditor({ name: initialName, image, email }: { name: string; image: string | null; email: string | null }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(initialName);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const uploadedImage = useRef<Id<"_storage"> | undefined>(undefined);
  const generateUrl = useMutation(api.profile.generateImageUploadUrl);
  const update = useMutation(api.profile.update);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const resetDraft = () => {
    setName(initialName); setFile(null); setPreview(null); setError(""); setSaved(false);
    uploadedImage.current = undefined;
    if (input.current) input.current.value = "";
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending || !editing) return;
    setPending(true); setError(""); setSaved(false);
    try {
      if (file && !uploadedImage.current) {
        const url = await generateUrl({});
        const response = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file, signal: AbortSignal.timeout(20000) });
        const body = await response.json();
        if (!response.ok || typeof body.storageId !== "string") throw new Error("Could not upload your profile picture");
        uploadedImage.current = body.storageId as Id<"_storage">;
      }
      await update({ name, ...(uploadedImage.current ? { pictureId: uploadedImage.current } : {}) });
      uploadedImage.current = undefined; setFile(null); setPreview(null); setSaved(true); setEditing(false);
      if (input.current) input.current.value = "";
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not update your profile"); }
    finally { setPending(false); }
  };

  return <Card className="max-w-3xl gap-6 border border-border p-6 shadow-none sm:p-8">
    <form onSubmit={submit} className="flex flex-col gap-6">
      <Card.Header className="flex-row flex-wrap items-center gap-5">
        <div className="relative shrink-0">
          <Avatar className="size-16">{(preview || image) && <Avatar.Image src={preview || image || undefined} alt="Your profile picture" referrerPolicy="no-referrer" />}<Avatar.Fallback>{(editing ? name : initialName).slice(0, 1).toUpperCase() || "S"}</Avatar.Fallback></Avatar>
          {editing && <Button variant="secondary" size="sm" isIconOnly type="button" className="absolute -right-2 -bottom-2 border border-border" aria-label="Change profile picture" isDisabled={pending} onPress={() => input.current?.click()}><Camera size={15} aria-hidden="true" /></Button>}
        </div>
        <AuthStateTransition state={editing ? "editing" : "viewing"} className="min-w-0 flex-1">
          {editing ? <TextField value={name} onChange={value => { setName(value); setSaved(false); }} isRequired isDisabled={pending} className="max-w-md"><Label>Display name</Label><Input maxLength={80} autoFocus /></TextField>
            : <div><Card.Title className="break-words text-2xl font-medium tracking-tight">{initialName}</Card.Title><Card.Description className="mt-1">Your account, connected through Google.</Card.Description></div>}
        </AuthStateTransition>
        {!editing && <Button type="button" variant="secondary" size="sm" onPress={() => { resetDraft(); setEditing(true); }}><Pencil size={14} aria-hidden="true" />Edit profile</Button>}
        <input ref={input} className="hidden" type="file" disabled={pending || !editing} accept="image/jpeg,image/png,image/webp" onChange={event => {
          const next = event.target.files?.[0]; setError(""); setSaved(false);
          if (!next) return;
          if (next.size > 2 * 1024 * 1024 || !["image/jpeg", "image/png", "image/webp"].includes(next.type)) { setError("Choose a JPG, PNG or WebP image up to 2 MB."); return; }
          uploadedImage.current = undefined; setFile(next); setPreview(URL.createObjectURL(next));
        }} />
      </Card.Header>
      {editing && <p className="text-xs text-muted">Use the camera button to change your picture. JPG, PNG or WebP · up to 2 MB.</p>}
      <Card.Content className="gap-4 border-t border-border pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm"><div className="flex min-w-0 items-center gap-3"><Mail size={17} className="shrink-0 text-muted" aria-hidden="true" /><span className="break-all">{email ?? "No email provided"}</span></div><Chip color="success" variant="soft" size="sm"><ShieldCheck size={13} aria-hidden="true" /><Chip.Label>Google sign-in</Chip.Label></Chip></div>
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4"><div className="flex items-start gap-3"><LockKeyhole size={17} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" /><div><p className="text-sm font-medium">Password</p><p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">You sign in with Google. Your password is managed by Google, not Sela.</p></div></div><Link href="https://myaccount.google.com/signinoptions/password" target="_blank" rel="noopener noreferrer" className="gap-2 text-sm">Change password on Google<ArrowUpRight size={15} aria-hidden="true" /></Link></div>
      </Card.Content>
      {editing && <div className="flex flex-wrap gap-3"><Button type="submit" isPending={pending} isDisabled={pending || !name.trim()}>Save changes</Button><Button type="button" variant="secondary" isDisabled={pending} onPress={() => { resetDraft(); setEditing(false); }}>Cancel</Button></div>}
      {saved && <p role="status" className="text-sm text-success">Profile updated.</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </form>
    <Card.Footer className="justify-end border-t border-border pt-4"><SignOutButton /></Card.Footer>
  </Card>;
}
