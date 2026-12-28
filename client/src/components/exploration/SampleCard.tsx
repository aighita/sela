"use client";

import { useState } from "react";
import { Avatar, Button, Card, Chip, Link, Slider, Spinner } from "@heroui/react";
import { ArrowLeft, ArrowUpRight, Bookmark, Download, Drum, Guitar, Music2, Pause, Piano, Play, Repeat2, Sparkles, Trash2, Volume2 } from "lucide-react";
import FlipCard from "@/components/FlipCard";
import { keyLabel, type AudioSample } from "@/lib/exploration";
import { useSamplePlayback } from "@/lib/use-sample-playback";
import { LiveWaveform } from "./LiveWaveform";

const categories = {
  Drums: { icon: Drum, style: "bg-orange-50 text-orange-800" },
  Bass: { icon: Guitar, style: "bg-violet-50 text-violet-800" },
  Keys: { icon: Piano, style: "bg-teal-50 text-teal-800" },
  Textures: { icon: Sparkles, style: "bg-blue-50 text-blue-800" },
  Tracks: { icon: Music2, style: "bg-stone-50 text-stone-700" },
  Samples: { icon: Music2, style: "bg-green-50 text-green-800" },
};
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const scalar = (value: number | number[]) => Array.isArray(value) ? value[0] : value;

export function SampleCard({ sample, saved = false, onSave, onExplore, onDelete, selected = false, score, downloadable = false, startAt, matchLabel }: {
  sample: AudioSample; saved?: boolean; onSave?: () => void; onExplore?: () => void; onDelete?: () => void; selected?: boolean; score?: number | null; downloadable?: boolean;
  startAt?: number; matchLabel?: string;
}) {
  const { icon: Icon, style } = categories[sample.category];
  const [flipped, setFlipped] = useState(false);
  const player = useSamplePlayback(sample.audioUrl);
  const flip = (next: boolean) => { setFlipped(next); if (next) player.play(startAt); else player.stop(); };
  const save = onSave && <Button size="sm" variant="ghost" isIconOnly aria-label={`${saved ? "Unsave" : "Save"} ${sample.name}`} aria-pressed={saved} onPress={onSave}><Bookmark size={16} fill={saved ? "currentColor" : "none"} aria-hidden="true" /></Button>;
  const remove = onDelete && <Button size="sm" variant="ghost" isIconOnly className="text-danger" aria-label={`Delete ${sample.name}`} onPress={onDelete}><Trash2 size={16} aria-hidden="true" /></Button>;
  const similarityStyle = score != null && score >= 0.7 ? "bg-emerald-100 text-emerald-800"
    : score != null && score >= 0.5 ? "bg-green-50 text-green-700"
    : score != null && score >= 0.3 ? "bg-lime-50 text-lime-800"
    : "bg-zinc-100 text-zinc-600";
  const similarity = score != null && <span className={`rounded-full px-2 py-1 font-medium tabular-nums ${similarityStyle}`}>Similarity {score.toFixed(2)}</span>;
  const similar = onExplore && <Button size="sm" variant="ghost" onPress={onExplore} isDisabled={selected} className="text-xs">{selected ? "Selected" : similarity || "Similar sounds"}<ArrowUpRight size={14} aria-hidden="true" /></Button>;
  const key = new URLSearchParams(sample.audioUrl?.split("?")[1]).get("key");
  const extension = key?.split(".").pop()?.toLowerCase();
  const filename = `${sample.name.replace(/[\\/\x00-\x1f]/g, "_").slice(0, 120)}${extension && /^(wav|mp3|flac|m4a|aac|ogg|opus)$/.test(extension) ? `.${extension}` : ""}`;
  const download = downloadable && sample.audioUrl?.startsWith("/api/sample-audio?") && <Link href={`${sample.audioUrl}&download=${encodeURIComponent(filename)}`} download={filename} aria-label={`Download ${sample.name}`} className="flex size-8 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-surface-secondary"><Download size={16} aria-hidden="true" /></Link>;
  const uploaderAvatar = sample.uploader && <Avatar size="sm" className="size-7 shrink-0 ring-2 ring-white" aria-label={`Uploaded by ${sample.uploader.name}`}>
    {sample.uploader.image && <Avatar.Image src={sample.uploader.image} alt="" referrerPolicy="no-referrer" />}
    <Avatar.Fallback>{sample.uploader.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase() || "S"}</Avatar.Fallback>
  </Avatar>;
  const front = <Card className={`size-full gap-0 overflow-hidden rounded-2xl border p-0 shadow-none ${selected ? "border-accent" : "border-border"}`}>
    <div className={`relative flex h-40 shrink-0 items-center justify-center ${style}`}>
      <Icon size={44} strokeWidth={1.25} aria-hidden="true" />
      {uploaderAvatar && <span className="absolute left-3 top-3">{uploaderAvatar}</span>}
      <span className="absolute right-3 top-3 flex size-8 items-center justify-center rounded-full bg-white/70"><Play size={14} aria-hidden="true" /></span>
      <span className="absolute bottom-3 left-4 font-mono text-[10px] uppercase tracking-widest opacity-60">{sample.category}</span>
      <span className="absolute right-4 bottom-3 font-mono text-[10px] opacity-60">{sample.duration.toFixed(1)}s</span>
    </div>
    <Card.Header className="gap-1 px-4 pt-4"><Card.Title className="truncate text-sm font-semibold" title={sample.name}>{sample.name}</Card.Title><Card.Description className="truncate text-xs">{sample.artist ? `${sample.artist} · ${sample.collection}` : sample.collection}</Card.Description></Card.Header>
    <Card.Content className="flex flex-row items-center gap-2 px-4 py-3"><Chip size="sm" variant="soft">{sample.analysis.rhythm.mapBpm?.toFixed(0) ?? "—"} BPM</Chip><span className="text-xs text-muted">{keyLabel(sample)}</span></Card.Content>
    {sample.license && <p className="px-4 pb-2 text-[10px] leading-snug text-muted">{sample.license}{sample.sourceUrl && <> · <Link href={sample.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-[10px]">Source</Link></>}</p>}
    <Card.Footer className="mt-auto justify-between border-t border-border px-3 py-2">{similar ?? <span className="pl-1 text-xs text-muted">{matchLabel ?? (similarity || "Click to listen")}</span>}<div className="flex items-center">{download}{save}{remove}</div></Card.Footer>
  </Card>;
  const back = <Card data-no-flip className="size-full gap-2 rounded-2xl border border-border p-4 shadow-none">
    <Card.Header className="flex-row items-start justify-between gap-2"><div className="flex min-w-0 items-center gap-2">{uploaderAvatar}<div className="min-w-0"><Card.Title className="truncate text-sm">{sample.name}</Card.Title><Card.Description className="truncate text-[10px]">{sample.uploader ? `By ${sample.uploader.name}` : sample.previewKind === "synthesized" ? "Synthesized demo preview" : "Original sample"}</Card.Description></div></div><Button size="sm" variant="ghost" isIconOnly aria-label="Stop playback and flip back" onPress={() => flip(false)}><ArrowLeft size={15} aria-hidden="true" /></Button></Card.Header>
    <Card.Content className="gap-3">
      <LiveWaveform analyser={player.analyser} playing={player.playing} />
      <div>
        <Slider aria-label={`Seek in ${sample.name}`} value={player.position} minValue={0} maxValue={player.duration || sample.duration || 1} step={0.01} isDisabled={!player.duration} onChange={value => player.seek(scalar(value))}><Slider.Track><Slider.Fill /><Slider.Thumb /></Slider.Track></Slider>
        <div className="mt-1 flex justify-between font-mono text-[10px] text-muted"><span>{clock(player.position)}</span><span>{clock(player.duration || sample.duration)}</span></div>
      </div>
      <div className="flex items-center justify-between">
        <Button size="sm" isIconOnly aria-label={player.playing || player.loading ? "Pause sample" : "Play sample"} onPress={() => { if (player.playing || player.loading) player.pause(); else player.play(); }}>
          {player.loading ? <Spinner size="sm" color="current" /> : player.playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </Button>
        <Button size="sm" variant={player.loop ? "secondary" : "ghost"} isIconOnly aria-label="Loop sample" aria-pressed={player.loop} onPress={player.toggleLoop}><Repeat2 size={16} aria-hidden="true" /></Button>
      </div>
      <div className="flex items-center gap-3"><Volume2 size={14} className="shrink-0 text-muted" aria-hidden="true" /><Slider className="flex-1" aria-label="Playback volume" value={player.volume} minValue={0} maxValue={1} step={0.05} onChange={value => player.changeVolume(scalar(value))}><Slider.Track><Slider.Fill /><Slider.Thumb /></Slider.Track></Slider></div>
      {player.error && <p role="alert" className="text-[10px] leading-snug text-danger">{player.error}</p>}
    </Card.Content>
    <Card.Footer className="mt-auto justify-between border-t border-border pt-2">{similar ?? <span className="text-[10px] text-muted">{matchLabel ?? (similarity || sample.category)}</span>}<div className="flex items-center">{download}{save}{remove}</div></Card.Footer>
  </Card>;
  return <FlipCard front={front} back={back} flipped={flipped} onFlipChange={flip} interactiveContent draggable={false} tilt={false} glare={false} hoverScale={1} height={360} radius={16} background="#ffffff" color="#161616" shadow={true} ariaLabel={`${sample.name}. Click or press Enter to ${flipped ? "stop and flip back" : "flip and play"}.`} className="w-full! focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent" />;
}
