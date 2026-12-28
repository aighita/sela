"use client";

import { useRef, useState, type ReactNode } from "react";
import { useConvexAuth } from "convex/react";
import { Button, Card, Checkbox, Input, Label, Link, TextField } from "@heroui/react";
import { Upload, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { AuthStateTransition, SessionLoading } from "@/components/auth/AuthStateTransition";
import { useAnalyzerHealth } from "@/lib/use-analyzer-health";
import type { AudioHumResult } from "@/lib/hum";

export type UploadedSampleSearch = AudioHumResult & { filename: string };
type UploadSampleProps = ({ mode: "search"; onAnalyzed: (result: UploadedSampleSearch) => void } | { mode: "publish" }) & { toolbar?: ReactNode };

export function UploadSample(props: UploadSampleProps) {
  const publishing = props.mode === "publish";
  const { isAuthenticated, isLoading } = useConvexAuth();
  const analyzer = useAnalyzerHealth();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file || (publishing && !shared) || pending) return;
    setError(""); setMessage("Uploading and analyzing… This may take a couple of minutes."); setPending(true);
    try {
      const response = await fetch(publishing ? "/api/samples" : "/api/sample-search", { method: "POST", headers: {
        "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(file.name),
        ...(publishing ? { "X-Sample-Name": encodeURIComponent(name), "X-Share-Confirmed": "true" } : {}),
      }, body: file, signal: AbortSignal.timeout(publishing ? 180000 : 240000) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Upload failed");
      if (props.mode === "search") props.onAnalyzed(result as UploadedSampleSearch);
      setMessage(publishing ? "Uploaded to My Library. Analysis will run automatically; your sample joins Explore when it is ready." : "Analysis complete. Explore the similar sounds below. Your upload is not added to the library."); setFile(null); setName(""); setShared(false);
      if (input.current) input.current.value = "";
    } catch (failure) { setMessage(""); setError(failure instanceof Error ? failure.message : "Upload failed. Please try again."); }
    finally { setPending(false); }
  };

  return <div className="mb-5">
    <div className={`flex flex-wrap items-center gap-3 ${props.toolbar ? "justify-between" : "justify-end"}`}>
    {props.toolbar}
    <AuthStateTransition state={isLoading ? "loading" : isAuthenticated ? "signed-in" : "signed-out"} className="flex min-h-9 justify-end">
      {isLoading ? <SessionLoading /> : isAuthenticated ? <Button size="sm" variant="secondary" isDisabled={pending} onPress={() => setOpen(value => !value)} aria-expanded={open}><Upload size={15} aria-hidden="true" />{publishing ? "Add to my samples" : "Find similar sounds"}</Button> : <Link href="/auth?mode=signin" className="gap-2 text-sm"><Upload size={15} aria-hidden="true" />{publishing ? "Sign in to add samples" : "Sign in to search by audio"}</Link>}
    </AuthStateTransition>
    </div>
    <AnimatePresence initial={false}>
      {open && isAuthenticated && <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
        <Card className="mt-4 gap-5 border border-border p-6 shadow-none">
          <Card.Header className="flex-row justify-between"><div><Card.Title>{publishing ? "Add a sound to your library." : "Start with your own sound."}</Card.Title><Card.Description>{publishing ? "Your audio is saved in R2 and joins Explore after successful analysis." : "Upload audio to find similar samples. It stays private, is deleted after analysis, and is never published."}</Card.Description></div><Button variant="ghost" size="sm" isIconOnly isDisabled={pending} aria-label="Close upload" onPress={() => setOpen(false)}><X size={16} aria-hidden="true" /></Button></Card.Header>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <input ref={input} type="file" accept=".wav,.mp3,.flac,.m4a,.aac,.ogg,.opus" className="hidden" onChange={event => {
              const next = event.target.files?.[0]; setError(""); setMessage("");
              if (next && next.size > 25 * 1024 * 1024) { setError("Choose a file up to 25 MB."); setFile(null); return; }
              setFile(next || null); setName(next?.name.replace(/\.[^.]+$/, "") || "");
            }} />
            <div className="flex flex-wrap items-center gap-3"><Button variant="secondary" type="button" isDisabled={pending} onPress={() => input.current?.click()}>Choose audio</Button><span className="text-sm text-muted">{file?.name || "WAV, MP3, FLAC, M4A, AAC, OGG or OPUS · 25 MB · up to 10 minutes"}</span></div>
            {publishing && <><TextField value={name} onChange={setName} isRequired isDisabled={pending}><Label>Sample name</Label><Input maxLength={120} /></TextField>
            <Checkbox isSelected={shared} onChange={setShared} isDisabled={pending}><Checkbox.Content><Checkbox.Control><Checkbox.Indicator /></Checkbox.Control><Label>I have the rights to share this audio publicly in Sela.</Label></Checkbox.Content></Checkbox></>}
            <div className="flex flex-wrap items-center gap-4"><Button type="submit" isPending={pending} isDisabled={pending || !file || (publishing && (!name.trim() || !shared)) || analyzer !== "online"}>{publishing ? "Analyze & publish" : "Analyze & find similar"}</Button><span role="status" className="text-xs text-muted">{analyzer === "online" ? "Analyzer online" : analyzer === "checking" ? "Checking analyzer…" : "Analyzer offline — uploads unavailable"}</span></div>
            {message && <p role="status" className="text-sm text-muted">{message}</p>}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </form>
        </Card>
      </motion.div>}
    </AnimatePresence>
  </div>;
}
