import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { Brush, FilePen, FilePlus2, FileSearch, Globe, Library, MessageCircleQuestion, Music, Search, SquareTerminal, Users, type LucideIcon } from "lucide-react";

import type { ActivityRecord, AttachmentView } from "../protocol";
import { ArtifactCard, artifactOf, type Artifact } from "../ui/chat/artifact";
import { ChatImage, FileCard } from "../ui/chat/media";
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
        const image = IMAGE.test(a.mime);
        return (
          <li key={a.attachment_id} data-sent-file={image ? "image" : "file"} className={image ? "max-w-[320px]" : "w-full max-w-[320px]"}>
            {image ? <ChatImage id={`a${a.attachment_id}`} url={previews.get(a.attachment_id) ?? url} name={a.name} size={a.size} className="ml-auto" imageClassName="max-h-56" /> : <FileCard url={url} name={a.name} size={a.size} mime={a.mime} className="my-0" />}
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

function ArtifactFrom({ record }: { record: ActivityRecord }) {
  const c = useController();
  const quick = useMemo(() => (record.shortened ? null : artifactOf(record.input)), [record]);
  const [full, setFull] = useState<Artifact | null>(quick);
  useEffect(() => {
    if (quick || !record.shortened) return;
    let on = true;
    c.api.record(record.id).then(
      (r) => on && setFull(artifactOf(r.input)),
      () => undefined,
    );
    return () => {
      on = false;
    };
  }, [c, record.id, record.shortened, quick]);
  return <ArtifactCard artifact={full ?? quick} running={record.status === "running"} loading={record.shortened && !full} />;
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
  const artifacts = (records ?? []).filter((r) => r.name === "artifact_create" && r.status !== "error" && r.status !== "denied");
  return (
    <>
      <ReadableWords keyLabel={keyLabel(lang)} valueLabel={valueLabel(lang)}>
        <Trace steps={steps} live={live} load={load} error={error && !records} />
      </ReadableWords>
      {children}
      {artifacts.length > 0 && (
        <div data-artifacts className={cn("flex flex-col gap-2")}>
          {artifacts.map((r) => (
            <ArtifactFrom key={r.id} record={r} />
          ))}
        </div>
      )}
    </>
  );
});
