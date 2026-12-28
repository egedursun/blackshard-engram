import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { Brush, FilePen, FilePlus2, FileSearch, Globe, Library, MessageCircleQuestion, Music, Search, SquareTerminal, Users, type LucideIcon } from "lucide-react";

import type { ActivityRecord, AttachmentView } from "../protocol";
import { ArtifactCard, artifactsOf, type ArtifactStep } from "../ui/chat/artifact";
import { citationsOf, CiteProvider, Sources } from "../ui/chat/sources";
import { FRAME_TOOLS } from "../ui/chat/engram/frame-tools";
import { linkedIn, MadeDone, MadePending, shownInText } from "./made";
import { AgentRuns } from "./crew";
import { Contacts, Rooms } from "./collective";
import { AudioPlayer, ChatImage, FileCard, fileKind, MadeMetaProvider, SENT_IMAGE, SENT_WAITING, VideoCard, type MadeMeta } from "../ui/chat/media";
import { ReadableWords, Trace, type TraceStep } from "../ui/chat/trace";
import { AskedCard } from "../ui/chat/asked-card";
import { keyLabel, valueLabel } from "./words";
import { cn } from "../ui/utils";
import { humanTool } from "../presence/human";
import { tookShown } from "../life/format";
import { useController, usePanel } from "./hooks";
import { t } from "./strings";
import { allSteps } from "./steps";
import { previewOfSent } from "./previews";
import { LONG_DOCUMENT } from "./composer";

const EngramFrames = lazy(() => import("../ui/chat/engram/frames").then((m) => ({ default: m.EngramFrames })));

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

export function attachmentUrl(id: number): string {
  return `/api/attachments/${id}`;
}

export function SentFiles({ attachments }: { attachments: AttachmentView[] }) {
  const lang = usePanel((p) => p.ui.lang);
  const chars = (n: number) => `${t(lang, n === 1 ? "charsOne" : "charsMany", { n: n.toLocaleString(lang === "tr" ? "tr-TR" : "en-GB") })}${n > LONG_DOCUMENT ? ` · ${t(lang, "readInParts")}` : ""}`;
  const c = useController();
  if (!attachments.length) return null;
  return (
    <div data-sent className="flex max-w-[80%] flex-wrap justify-end gap-2">
      {attachments.map((a) => {
        const url = attachmentUrl(a.attachment_id);
        const kind = fileKind(a.mime);
        const preview = previewOfSent(a.attachment_id);
        return kind === "image" ? (
          <ChatImage key={a.attachment_id} id={`a${a.attachment_id}`} url={preview ?? url} fallback={preview ? url : undefined} name={a.name} size={a.size} imageClassName={SENT_IMAGE} waitingClassName={SENT_WAITING} onBroken={(stalled) => c.imageFailed(a.attachment_id, stalled)} />
        ) : kind === "video" ? (
          <VideoCard key={a.attachment_id} url={url} name={a.name} size={a.size} className="max-w-xs" />
        ) : kind === "audio" ? (
          <AudioPlayer key={a.attachment_id} url={url} name={a.name} size={a.size} className="max-w-sm" />
        ) : (
          <FileCard key={a.attachment_id} url={url} name={a.name} size={a.size} mime={a.mime} note={a.chars != null ? chars(a.chars) : undefined} className="max-w-sm" />
        );
      })}
    </div>
  );
}

export function mergeSteps(fetched: ActivityRecord[] | null, pushed: ActivityRecord[] | undefined): ActivityRecord[] | null {
  if (!pushed?.length) return fetched;
  const byId = new Map((fetched ?? []).map((r) => [r.id, r] as const));
  for (const p of pushed) {
    const had = byId.get(p.id);
    if (!had || had.status === "running" || p.status !== "running") byId.set(p.id, had && had.shortened === false && p.shortened && had.status === p.status ? had : p);
  }
  return [...byId.values()].sort((a, b) => a.started_at - b.started_at || a.id - b.id);
}

function useSteps(job: string, live: boolean) {
  const c = useController();
  const [records, setRecords] = useState<ActivityRecord[] | null>(null);
  const [error, setError] = useState(false);
  const pushed = usePanel((p) => p.state.steps.get(job));
  useEffect(() => {
    let on = true;
    allSteps(c.api, job).then(
      (list) => {
        if (!on) return;
        setRecords(list);
        setError(false);
      },
      () => on && setError(true),
    );
    return () => {
      on = false;
    };
  }, [c, job, live]);
  const merged = useMemo(() => mergeSteps(records, pushed), [records, pushed]);
  return { records: merged, error: error && !pushed?.length };
}

const ARTIFACT_TOOLS = ["artifact_create", "artifact_str_replace", "artifact_insert"];
const WEB_TOOLS = ["web_search", "web_fetch"];
const MADE_TOOLS = ["draw", "compose"];
const WHOLE = [...ARTIFACT_TOOLS, ...WEB_TOOLS, ...MADE_TOOLS, ...FRAME_TOOLS, "agent_run"];

function parseObject(text: string | null): Record<string, unknown> {
  if (!text) return {};
  try {
    const v = JSON.parse(text.slice(Math.max(0, text.indexOf("{")))) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function madeOf(records: readonly ActivityRecord[]): MadeMeta[] {
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  return records
    .filter((r) => MADE_TOOLS.includes(r.name) && r.status === "done")
    .map((r) => {
      const i = parseObject(r.input);
      const o = parseObject(r.result);
      return {
        tool: r.name as MadeMeta["tool"],
        id: text(r.name === "draw" ? o.drawing_id : o.song_id),
        orientation: text(i.orientation),
        title: text(o.title) ?? text(i.title) ?? "",
        prompt: text(i.prompt) ?? text(i.description),
        style: text(i.style),
        lyrics: text(i.lyrics),
        width: num(o.width) ?? num(i.width),
        height: num(o.height) ?? num(i.height),
        length: text(o.length),
        bpm: num(o.bpm),
        key: text(o.key),
        meter: text(o.time_signature) ?? (typeof o.time_signature === "number" ? String(o.time_signature) : null),
        seed: num(o.seed),
        voice: text(o.voice) ?? text(i.voice),
        bytes: num(o.bytes),
      };
    });
}

function useWhole(records: ActivityRecord[] | null): { whole: ActivityRecord[]; loading: boolean } {
  const c = useController();
  const mine = useMemo(() => (records ?? []).filter((r) => WHOLE.includes(r.name)), [records]);
  const [full, setFull] = useState<Map<number, ActivityRecord>>(new Map());
  const [failed, setFailed] = useState<Map<number, string>>(new Map());
  const missing = mine.filter((r) => r.shortened && r.status !== "running" && full.get(r.id)?.status !== r.status && failed.get(r.id) !== r.status).map((r) => r.id);
  const wanted = missing.join(",");
  useEffect(() => {
    if (!wanted) return;
    let on = true;
    const statuses = new Map(mine.map((r) => [r.id, r.status] as const));
    for (const id of wanted.split(",").map(Number)) {
      c.api.record(id).then(
        (r) => on && setFull((m) => new Map(m).set(id, r)),
        () => on && setFailed((m) => new Map(m).set(id, statuses.get(id) ?? "")),
      );
    }
    return () => {
      on = false;
    };
  }, [c, wanted]);
  return useMemo(() => ({ whole: mine.map((r) => (r.shortened ? (full.get(r.id) ?? r) : r)), loading: missing.length > 0 }), [mine, full, missing.length]);
}

function Artifacts({ records, loading, live }: { records: ActivityRecord[]; loading: boolean; live: boolean }) {
  const steps: ArtifactStep[] = useMemo(() => records.filter((r) => ARTIFACT_TOOLS.includes(r.name)).map((r) => ({ name: r.name, input: r.input, result: r.result, status: r.status, at: r.ended_at ?? r.started_at, key: r.id })), [records]);
  const made = useMemo(() => artifactsOf(steps), [steps]);
  const running = steps.some((r) => r.status === "running");
  if (!made.length) return loading && steps.length ? <ArtifactCard artifact={null} loading /> : null;
  return (
    <div data-artifacts className={cn("flex flex-col gap-2")}>
      {made.map((a, i) => (
        <ArtifactCard key={a.id ?? `n${i}`} artifact={a} running={running && i === made.length - 1} autoOpen={live && running && i === made.length - 1 && a.op === "create"} />
      ))}
    </div>
  );
}

export const AgentWork = memo(function AgentWork({ job, live, silent = false, text = "", children }: { job: string; live: boolean; silent?: boolean; text?: string; children?: ReactNode }) {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const { records, error } = useSteps(job, live);
  const { whole, loading } = useWhole(records);
  const steps: TraceStep[] = useMemo(
    () =>
      (records ?? []).map((r) => ({
        id: r.id,
        name: r.name,
        title: humanTool(r.name, lang),
        status: r.status,
        took: tookShown(r.started_at, r.ended_at, lang),
        input: r.input,
        result: r.result,
        shortened: r.shortened,
        summary: r.summary ?? null,
        icon: toolIcon(r.name),
        images: r.images,
      })),
    [records, lang],
  );
  const cites = useMemo(() => citationsOf(whole, text), [whole, text]);
  const made = useMemo(() => madeOf(whole), [whole]);
  const pending = (records ?? []).filter((r) => r.status === "running" && (r.name === "draw" || r.name === "compose" || r.name === "listen_audio"));
  const runs = useMemo(() => whole.filter((r) => r.name === "agent_run"), [whole]);
  const linked = useMemo(() => linkedIn(text), [text]);
  const shown = useMemo(() => made.filter((m) => m.id && !shownInText(m, linked, made)), [made, linked]);
  const load = useCallback((id: number) => c.api.record(id).then((r) => ({ input: r.input, result: r.result })), [c]);
  return (
    <>
      <ReadableWords keyLabel={keyLabel(lang)} valueLabel={valueLabel(lang)}>
        <Trace steps={steps} live={live} load={load} error={error && !records} />
      </ReadableWords>
      {(records ?? []).filter((r) => r.name.replace(/^.*__/, "") === "ask_user" && r.status !== "running").map((r) => <AskedCard key={r.id} step={r} />)}
      {whole.some((s) => FRAME_TOOLS.includes(s.name)) && (
        <Suspense fallback={null}>
          <EngramFrames steps={whole} />
        </Suspense>
      )}
      {runs.length > 0 && <AgentRuns job={job} live={live} records={runs} />}
      {pending.map((r) => (
        <MadePending key={r.id} job={job} record={r} />
      ))}
      {shown.map((m) => (
        <MadeDone key={`${m.tool}-${m.id}`} meta={m} />
      ))}
      <Contacts records={records ?? []} />
      <Rooms records={records ?? []} />
      <Artifacts records={whole} loading={loading} live={live} />
      <MadeMetaProvider value={made}>
        <CiteProvider value={cites.cite}>{children}</CiteProvider>
      </MadeMetaProvider>
      {!live && !silent && <Sources list={cites.list} />}
    </>
  );
});
