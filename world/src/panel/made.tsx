import { memo, useMemo } from "react";
import { AudioLines, Music } from "lucide-react";

import type { ActivityRecord } from "../protocol";
import { DrawingPending, DrawingView, ratioOf, SongPending } from "../ui/chat/made-cards";
import { sameTitle, SongCard, type MadeMeta } from "../ui/chat/media";
import { usePanel, useTr } from "./hooks";
import { madeFileUrl } from "./library-api";
import { progressKey } from "./store";
import type { Key } from "./strings";

function parse(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function stageKey(tool: string, stage: string | null): Key {
  if (tool === "compose") {
    if (stage === null) return "songStarting";
    if (stage === "start" || stage === "load") return "songLoading";
    if (stage === "plan") return "songPlanning";
    if (stage === "sing") return "songSinging";
    if (stage === "mix") return "songMixing";
    return "songSaving";
  }
  if (tool === "listen_audio") return stage === null ? "listenStarting" : "listenListening";
  if (stage === null) return "drawStarting";
  if (stage === "load") return "drawLoading";
  if (stage === "save" || stage === "done") return "drawSaving";
  return "drawDrawing";
}

export const MadePending = memo(function MadePending({ job, record }: { job: string; record: ActivityRecord }) {
  const tr = useTr();
  const p = usePanel((c) => c.state.progress.get(progressKey(job, record.name)) ?? null);
  const input = useMemo(() => parse(record.input), [record.input]);
  const title = typeof input.title === "string" && input.title.trim() ? input.title.trim() : typeof input.prompt === "string" ? input.prompt.trim() : "";
  const label = tr(stageKey(record.name, p?.stage ?? null));
  const percent = p ? Math.round(Math.max(0, Math.min(1, p.progress)) * 100) : null;
  if (record.name === "draw") return <DrawingPending ratio={ratioOf(input.orientation)} title={title} label={label} percent={percent} stage={p?.stage ?? ""} />;
  return <SongPending tool={record.name} icon={record.name === "listen_audio" ? AudioLines : Music} title={title} label={label} percent={percent} stage={p?.stage ?? ""} />;
});

export type Linked = { images: string[]; songs: string[] };

const FILE_URL = String.raw`[^)\s]*(?:/api/files/|/v1/files/)[^)\s]+`;
const IMAGE_LINK = new RegExp(String.raw`!\[([^\]]*)\]\(` + FILE_URL + String.raw`\)`, "g");
const SONG_LINK = new RegExp(String.raw`\*\*([^*\n]+)\*\*:?\s*\[[^\]]*\]\(` + FILE_URL + String.raw`\)`, "g");

export function linkedIn(text: string): Linked {
  return { images: [...text.matchAll(IMAGE_LINK)].map((m) => m[1]), songs: [...text.matchAll(SONG_LINK)].map((m) => m[1]) };
}

export function shownInText(meta: MadeMeta, linked: Linked, all: readonly MadeMeta[]): boolean {
  const labels = meta.tool === "draw" ? linked.images : linked.songs;
  if (!labels.length) return false;
  const mine = all.filter((m) => m.tool === meta.tool);
  if (meta.title && labels.some((l) => sameTitle(l, meta.title))) return true;
  return labels.length >= mine.length && !mine.some((m) => m.title && labels.some((l) => sameTitle(l, m.title)));
}

export const MadeDone = memo(function MadeDone({ meta }: { meta: MadeMeta }) {
  if (!meta.id) return null;
  if (meta.tool === "draw") return <DrawingView id={`made-${meta.id}`} url={madeFileUrl(meta.id, "png")} title={meta.title} ratio={meta.width && meta.height ? meta.width / meta.height : ratioOf(meta.orientation)} meta={meta} source="record" />;
  return <SongCard url={madeFileUrl(meta.id, "mp3")} name={`${meta.title || meta.id}.mp3`} meta={meta} fromRecord />;
});
