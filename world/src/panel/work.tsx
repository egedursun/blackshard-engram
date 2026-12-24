import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { Brush, FilePen, FilePlus2, FileSearch, Globe, Library, MessageCircleQuestion, Music, Search, SquareTerminal, Users, type LucideIcon } from "lucide-react";

import type { ActivityRecord, AttachmentView } from "../protocol";
import { ArtifactCard, artifactsOf, type ArtifactStep } from "../ui/chat/artifact";
import { AudioPlayer, ChatImage, FileCard, VideoCard } from "../ui/chat/media";
import { ReadableWords, Trace, type TraceStep } from "../ui/chat/trace";
import { keyLabel, valueLabel } from "./words";
import { cn } from "../ui/utils";
import { humanTool } from "../presence/human";
import { took } from "../life/format";
import { useController, usePanel } from "./hooks";

export const TRACE_POLL_MS = 2_500;

export function toolIcon(name: string): LucideIcon | undefined {
  if (name === "draw" || name.startsWith("drawing_")) return Brush;
  if (name === "compose" || name.startsWith("song_")) return Music;
  if (name === "artifact_create") return FilePlus2;
  if (name.startsWith("artifact_")) return FilePen;
  if (name.startsWith("web_")) return Globe;
  if (name.startsWith("shell_") || name === "computer") return SquareTerminal;
  if (name.startsWith("doc_") || name.startsWith("file_")) return FileSearch;
  if (name.startsWith("agent_")) return Users;
  if (name === "ask_user") return MessageCircleQuestion;
  if (name.includes("search") || name.startsWith("engram_")) return Search;
  if (name.endsWith("_list")) return Library;
  return undefined;
}

const previews = new Map<number, string>();
const IMAGE = /^image\/(png|jpe?g|gif|webp)$/;
const VIDEO = /^video\/(mp4|webm|ogg|quicktime)$/;
const AUDIO = /^audio\//;

export function sentKind(mime: string): "image" | "video" | "audio" | "file" {
  if (IMAGE.test(mime)) return "image";
  if (VIDEO.test(mime)) return "video";
  if (AUDIO.test(mime)) return "audio";
  return "file";
}

export function attachmentUrl(id: number): string {
  return `/api/attachments/${id}`;
}

export function rememberPreview(id: number, url: string): void {
  previews.set(id, url);
}

export function SentFiles({ attachments }: { attachments: AttachmentView[] }) {
  if (!attachments.length) return null;
  return (
    <ul data-sent className="flex w-full max-w-[85%] flex-col items-end gap-2">
      {attachments.map((a) => {
        const url = attachmentUrl(a.attachment_id);
        const kind = sentKind(a.mime);
        return (
          <li key={a.attachment_id} data-sent-file={kind} className={kind === "image" ? "max-w-[320px]" : "w-full max-w-[340px]"}>
            {kind === "image" ? (
              <ChatImage id={`a${a.attachment_id}`} url={previews.get(a.attachment_id) ?? url} name={a.name} size={a.size} className="ml-auto" imageClassName="max-h-56" />
            ) : kind === "video" ? (
              <VideoCard url={url} name={a.name} size={a.size} className="ml-auto" />
            ) : kind === "audio" ? (
              <AudioPlayer url={url} name={a.name} size={a.size} className="ml-auto" />
            ) : (
              <FileCard url={url} name={a.name} size={a.size} mime={a.mime} className="my-0" />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function useSteps(job: string, live: boolean) {
  const c = useController();
  const [records, setRecords] = useState<ActivityRecord[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let on = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = async () => {
      try {
        const page = await c.api.activity({ job, kind: "tool", sort: "oldest", limit: 100 });
        if (!on) return;
        setRecords(page.records);
        setError(false);
      } catch {
        if (on) setError(true);
      }
      if (on && live) timer = setTimeout(() => void run(), TRACE_POLL_MS);
    };
    void run();
    return () => {
      on = false;
      if (timer) clearTimeout(timer);
    };
  }, [c, job, live]);
  return { records, error };
}

const ARTIFACT_TOOLS = ["artifact_create", "artifact_str_replace", "artifact_insert"];

function useArtifactSteps(records: ActivityRecord[] | null): { steps: ArtifactStep[]; loading: boolean } {
  const c = useController();
  const mine = useMemo(() => (records ?? []).filter((r) => ARTIFACT_TOOLS.includes(r.name)), [records]);
  const [full, setFull] = useState<Map<number, ActivityRecord>>(new Map());
  const missing = mine.filter((r) => r.shortened && !full.has(r.id)).map((r) => r.id);
  const wanted = missing.join(",");
  useEffect(() => {
    if (!wanted) return;
    let on = true;
    for (const id of wanted.split(",").map(Number)) {
      c.api.record(id).then(
        (r) => on && setFull((m) => new Map(m).set(id, r)),
        () => undefined,
      );
    }
    return () => {
      on = false;
    };
  }, [c, wanted]);
  return useMemo(() => {
    const steps = mine.map((r) => {
      const f = full.get(r.id) ?? r;
      return { name: r.name, input: f.input, result: r.result ?? f.result, status: r.status, at: r.ended_at ?? r.started_at };
    });
    return { steps, loading: missing.length > 0 };
  }, [mine, full, missing.length]);
}

function Artifacts({ records }: { records: ActivityRecord[] | null }) {
  const { steps, loading } = useArtifactSteps(records);
  const made = useMemo(() => artifactsOf(steps), [steps]);
  const running = (records ?? []).some((r) => ARTIFACT_TOOLS.includes(r.name) && r.status === "running");
  if (!made.length) return loading ? <ArtifactCard artifact={null} loading /> : null;
  return (
    <div data-artifacts className={cn("flex flex-col gap-2")}>
      {made.map((a, i) => (
        <ArtifactCard key={a.id ?? `n${i}`} artifact={a} running={running && i === made.length - 1} />
      ))}
    </div>
  );
}

export const AgentWork = memo(function AgentWork({ job, live, children }: { job: string; live: boolean; children?: ReactNode }) {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const { records, error } = useSteps(job, live);
  const steps: TraceStep[] = useMemo(
    () =>
      (records ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        title: humanTool(r.name, lang),
        status: r.status,
        took: r.ended_at === null ? null : took(r.started_at, r.ended_at, lang),
        input: r.input,
        result: r.result,
        shortened: r.shortened,
        icon: toolIcon(r.name),
      })),
    [records, lang],
  );
  const load = useCallback((id: number) => c.api.record(id).then((r) => ({ input: r.input, result: r.result })), [c]);
  return (
    <>
      <ReadableWords keyLabel={keyLabel(lang)} valueLabel={valueLabel(lang)}>
        <Trace steps={steps} live={live} load={load} error={error && !records} />
      </ReadableWords>
      {children}
      <Artifacts records={records} />
    </>
  );
});
