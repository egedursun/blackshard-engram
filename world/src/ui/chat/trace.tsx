import { createContext, memo, useContext, useEffect, useReducer, useState, type ComponentType, type ReactNode } from "react";
import { AlertCircle, Ban, Check, ChevronDown, Loader2, Sparkles, Wrench, type LucideIcon } from "lucide-react";

import { useLang, useUi } from "../i18n";
import { cn } from "../utils";
import { Disclosure } from "../disclosure";
import { InlineError } from "../inline-error";
import { JsonBlock } from "../json-view";
import type { StepSummary } from "../../protocol";
import { describeStep, isFailed, isWorldTool, serviceParts } from "./tool-describe";
import { worldTool } from "../../names";
import { t } from "./blackshard/i18n";
import type { ChatToolBlock, Photo } from "./blackshard/api";
import type { ToolLabel } from "./blackshard/use-tools";
import { isAgentTool, isArtifactTool, isCollectiveTool, isDocumentTool, isWorkTool } from "./trace-kinds";
import { TOOL_WORDS } from "./tool-words";
import { hasTypedDetails, ToolDetails } from "./tool-views";
import { withoutMisnamed } from "./tool-results";
import { hasPictures, ToolImages, toolImageUrl, type ToolImageRef } from "./tool-images";
import { ChatImage } from "./media";

export type TraceStep = {
  id: number;
  name: string;
  title: string;
  status: string;
  took: string | null;
  input: string;
  result: string | null;
  shortened: boolean;
  summary?: StepSummary | null;
  icon?: LucideIcon;
  images?: ToolImageRef[];
};

export type StepBody = { input: string; result: string | null };

export function pretty(text: string): { code: string; lang: string | null } {
  const trimmed = text.trim();
  if (/^[[{]/.test(trimmed)) {
    try {
      return { code: JSON.stringify(JSON.parse(trimmed), null, 2), lang: "json" };
    } catch {
      return { code: text, lang: null };
    }
  }
  return { code: text, lang: null };
}

type Words = { key: (k: string) => string; value: (v: string) => string };

const WordsContext = createContext<Words>({ key: (k) => humanKey(k), value: (v) => v });

export function ReadableWords({ keyLabel, valueLabel, children }: { keyLabel: (k: string) => string; valueLabel: (v: string) => string; children: ReactNode }) {
  return <WordsContext.Provider value={{ key: keyLabel, value: valueLabel }}>{children}</WordsContext.Provider>;
}

const HIDDEN = /(^|_)(id|ids|uuid|call|job|seq|sig|hash|token)$/i;
const LONG = 280;

function parsed(text: string | null): unknown {
  if (text === null) return null;
  const trimmed = text.trim();
  if (!/^[[{]/.test(trimmed)) return text;
  try {
    return JSON.parse(trimmed);
  } catch {
    return text;
  }
}

export function humanKey(key: string): string {
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toLocaleUpperCase() + words.slice(1);
}

function Clamp({ text }: { text: string }) {
  const t = useUi();
  const [full, setFull] = useState(false);
  const long = text.length > LONG || text.split("\n").length > 5;
  return (
    <span className="block min-w-0">
      <span data-selectable className={cn("text-[12.5px] leading-5 whitespace-pre-wrap text-foreground/85 [overflow-wrap:anywhere]", long && !full ? "line-clamp-4" : "block")}>
        {text}
      </span>
      {long && (
        <button type="button" onClick={() => setFull((v) => !v)} className="mt-0.5 cursor-pointer rounded text-[11.5px] font-medium text-brand-lavender outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {full ? t.trace.less : t.trace.more}
        </button>
      )}
    </span>
  );
}

function ValueOf({ value }: { value: unknown }) {
  const t = useUi();
  const words = useContext(WordsContext);
  if (value === null || value === undefined || value === "") return <span className="text-[12.5px] text-muted-foreground italic">{t.trace.empty}</span>;
  if (typeof value === "string") return <Clamp text={words.value(value)} />;
  if (typeof value === "number" || typeof value === "boolean") return <span className="text-[12.5px] text-foreground/85 tabular-nums">{String(value)}</span>;
  if (Array.isArray(value)) {
    if (value.every((v) => v === null || typeof v !== "object")) return <Clamp text={value.map((v) => words.value(String(v))).join(", ")} />;
    return <span className="text-[12.5px] text-foreground/85">{t.trace.items(value.length)}</span>;
  }
  return <Fields data={value as Record<string, unknown>} nested />;
}

function Fields({ data, nested = false }: { data: Record<string, unknown>; nested?: boolean }) {
  const words = useContext(WordsContext);
  const rows = Object.entries(data).filter(([k, v]) => !HIDDEN.test(k) && v !== null && v !== undefined && !(nested && typeof v === "object"));
  if (!rows.length) return null;
  return (
    <dl data-fields className={cn("grid grid-cols-[minmax(72px,auto)_minmax(0,1fr)] gap-x-3 gap-y-1.5", nested && "rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/50")}>
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="pt-px text-[11.5px] text-muted-foreground">{words.key(k)}</dt>
          <dd className="min-w-0">
            <ValueOf value={v} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function summaryOf(value: unknown, version: (n: number) => string): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const inner = (v.artifact ?? v.drawing ?? v.song ?? v.file ?? v.saved) as Record<string, unknown> | undefined;
  const target = inner && typeof inner === "object" ? inner : v;
  const title = typeof target.title === "string" ? target.title : typeof target.name === "string" ? target.name : null;
  if (!title) return null;
  return typeof target.version === "number" ? `${title} · ${version(target.version)}` : title;
}

export function Section({ label, text, empty, result }: { label: string; text: string | null; empty: string; result?: boolean }) {
  const t = useUi();
  const value = parsed(text);
  const summary = result ? summaryOf(value, t.trace.version) : null;
  return (
    <div className="space-y-1.5">
      {label && <p className="text-[11px] font-medium text-muted-foreground">{label}</p>}
      {value === null || value === "" ? (
        <p className="text-[12px] text-muted-foreground italic">{empty}</p>
      ) : summary ? (
        <p data-summary className="text-[12.5px] font-medium text-foreground/90">
          {summary}
        </p>
      ) : typeof value === "object" && !Array.isArray(value) ? (
        <Fields data={value as Record<string, unknown>} />
      ) : (
        <ValueOf value={value} />
      )}
    </div>
  );
}

const Step = memo(function Step({ step, bodyFailed = false, onRetry, onOpen }: { step: TraceStep; bodyFailed?: boolean; onRetry?: () => void; onOpen?: (id: number) => void }) {
  const t = useUi();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const running = step.status === "running";
  const failed = isFailed(step.status);
  const fresh = !step.shortened;
  const body = { input: step.input, result: step.result };
  const like = { name: step.name, status: step.status, input: body.input, result: body.result };
  const look = describeStep({ ...like, shortened: step.shortened, summary: step.summary, pictures: step.images?.length }, lang);
  const Icon = look.icon ?? step.icon ?? Wrench;
  const typed = fresh ? hasTypedDetails(like) || hasPictures({ ...like, images: step.images }) : false;
  return (
    <li data-trace-step={step.name} data-tool={step.name} data-tool-status={step.status} data-state={step.status} className="relative">
      <div className="rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
        <button
          type="button"
          onClick={() => {
            if (!open) onOpen?.(step.id);
            setOpen((o) => !o);
          }}
          aria-expanded={open}
          className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] outline-none hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className={cn("grid size-6 shrink-0 place-items-center rounded-md ring-1 ring-inset", failed ? "bg-destructive/10 text-destructive ring-destructive/30" : look.tone)}>
            <Icon className="size-3.5" />
          </span>
          <span data-step-title className="min-w-0 flex-1 truncate text-foreground/85">
            {look.title}
          </span>
          {running ? (
            <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" aria-label={t.trace.running} />
          ) : step.status === "cancelled" || step.status === "cut" ? (
            <Ban className="size-3.5 shrink-0 text-muted-foreground" aria-label={t.trace.cancelled} />
          ) : failed ? (
            <AlertCircle className="size-3.5 shrink-0 text-destructive" aria-label={t.trace.failed} />
          ) : (
            <Check className="size-3.5 shrink-0 text-success" />
          )}
          <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
        </button>
        {open && (
          <div className="space-y-3 border-t border-border/50 px-3 py-3">
            {bodyFailed && !fresh && (
              <InlineError data-step-failed message={t.trace.bodyFailed} onRetry={onRetry} />
            )}
            {typed ? (
              <div data-typed>
                <ToolDetails step={like} />
              </div>
            ) : (
              <>
                <Section label={t.trace.input} text={body.input} empty="—" />
                <Section label={t.trace.result} text={body.result} empty={running ? t.trace.noResult : "—"} result />
              </>
            )}
            <ToolImages step={{ ...step, input: body.input, result: body.result }} />
            <Disclosure label={t.trace.raw} tone="muted">
              <JsonBlock parts={[body.input, body.result]} className="[&_pre]:max-h-60 [&_pre]:text-[11.5px] [&_pre]:leading-[18px]" />
            </Disclosure>
          </div>
        )}
      </div>
    </li>
  );
});

const PICTURES_SHOWN = 6;

function Pictures({ steps, onMore }: { steps: TraceStep[]; onMore: () => void }) {
  const t = useUi();
  const shots = steps.filter((s) => s.status !== "running" && s.images?.length).flatMap((s) => (s.images ?? []).map((_, i) => ({ step: s, i, n: s.images?.length ?? 1 })));
  if (!shots.length) return null;
  const shown = shots.slice(0, PICTURES_SHOWN);
  const more = shots.length - shown.length;
  return (
    <ul data-trace-pictures aria-label={t.toolImages.label} className="flex flex-wrap gap-1.5 border-t border-border/50 px-3 py-2.5">
      {shown.map(({ step, i, n }) => (
        <li key={`${step.id}-${i}`} data-trace-picture className="size-16 shrink-0">
          <ChatImage id={`tool-${step.id}-${i}`} url={toolImageUrl(step.id, i)} name={t.toolImages.numbered(step.title, i + 1, n)} className="size-16 rounded-lg" imageClassName="size-16 max-h-none object-cover" />
        </li>
      ))}
      {more > 0 && (
        <li className="size-16 shrink-0">
          <button type="button" onClick={onMore} aria-label={t.toolImages.more(more)} className="grid size-16 cursor-pointer place-items-center rounded-lg bg-background/40 text-[12.5px] font-medium text-muted-foreground tabular-nums ring-1 ring-inset ring-border/60 outline-none transition-colors hover:bg-accent/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            +{more}
          </button>
        </li>
      )}
    </ul>
  );
}

function blockOf(step: TraceStep): ChatToolBlock {
  const status = step.status === "running" ? "running" : step.status === "done" ? "done" : "error";
  const input = parsed(step.input);
  return { type: "tool", id: String(step.id), name: step.name, input: input && typeof input === "object" ? input : {}, status, result: step.result ?? undefined };
}

function worldOnly(step: TraceStep): boolean {
  return isWorldTool(step.name) || !["running", "done", "error"].includes(step.status) || step.shortened || Boolean(step.images?.length);
}

const NO_PHOTOS: Map<string, Photo> = new Map();

type CardView = ComponentType<{ block: ChatToolBlock; photos: Map<string, Photo>; label?: ToolLabel | null }>;

let Card: CardView | null = null;
const waiting = new Set<() => void>();

export const traceReady: Promise<void> = import("./trace/tool-card").then((m) => {
  Card = m.ToolCard;
  for (const wake of waiting) wake();
  waiting.clear();
});

function useCard(): CardView | null {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const view = Card;
  useEffect(() => {
    if (view) return;
    if (Card) {
      redraw();
      return;
    }
    waiting.add(redraw);
    return () => {
      waiting.delete(redraw);
    };
  }, [view]);
  return view;
}

type Bodies = { bodies: Map<number, { status: string; body: StepBody }>; failed: Set<number>; retry: () => void };

function useBodies(steps: TraceStep[], open: boolean, load?: (id: number) => Promise<StepBody>): Bodies {
  const [bodies, setBodies] = useState<Map<number, { status: string; body: StepBody }>>(() => new Map());
  const [failed, setFailed] = useState<Set<number>>(() => new Set());
  const [attempt, setAttempt] = useState(0);
  const wanted = open && load ? steps.filter((s) => s.shortened && s.status !== "running" && bodies.get(s.id)?.status !== s.status && !failed.has(s.id)) : [];
  const key = wanted.map((s) => `${s.id}:${s.status}`).join(",");
  useEffect(() => {
    if (!key || !load) return;
    let live = true;
    for (const s of wanted) {
      const status = s.status;
      load(s.id).then(
        (body) => {
          if (!live) return;
          setBodies((m) => new Map(m).set(s.id, { status, body }));
        },
        () => live && setFailed((f) => new Set(f).add(s.id)),
      );
    }
    return () => {
      live = false;
    };
  }, [key, attempt]);
  return { bodies, failed, retry: () => (setFailed(new Set()), setAttempt((n) => n + 1)) };
}

function headerOf(steps: TraceStep[], blocks: ChatToolBlock[], live: boolean): { title: string; detail: string } {
  const L = t.chat.trace;
  const W = TOOL_WORDS[useLang()].trace;
  const liveTitle = L.live as Record<string, string>;
  const ours = blocks.filter((b) => !isWorldTool(b.name));
  const running = steps.find((b) => b.status === "running");
  const failed = steps.filter((b) => b.status === "error").length;
  const denied = steps.filter((s) => s.status === "denied").length;
  const declined = steps.filter((s) => s.status === "declined").length;
  const stopped = steps.filter((s) => s.status === "cancelled" || s.status === "cut").length;
  const worldSteps = steps.filter((s) => isWorldTool(s.name)).length;
  const searches = ours.filter((b) => b.name === "SearchIndexTool" || b.name === "MsearchTool").length;
  const looked = ours.filter((b) => b.name === "view_photos" || b.name === "search_photos" || b.name === "list_photos" || b.name === "see_own_face" || b.name === "see_own_body").length;
  const webSteps = ours.filter((b) => b.name === "web_search" || b.name === "web_fetch").length;
  const docSteps = ours.filter((b) => isDocumentTool(b.name)).length;
  const agentSteps = ours.filter((b) => isAgentTool(b.name)).length;
  const artifactSteps = ours.filter((b) => isArtifactTool(b.name)).length;
  const workSteps = ours.filter((b) => isWorkTool(b.name)).length;
  const serviceSteps = ours.filter((b) => b.name.includes("__")).length;
  const collectiveSteps = ours.filter((b) => isCollectiveTool(b.name)).length;
  const memorySteps = ours.length - webSteps - docSteps - serviceSteps - agentSteps - artifactSteps - workSteps - collectiveSteps;
  const summary = [searches > 0 ? L.searches(searches) : null, looked > 0 ? L.photoSteps(looked) : null, agentSteps > 0 ? L.agentSteps(agentSteps) : null, artifactSteps > 0 ? L.artifactSteps(artifactSteps) : null, workSteps > 0 ? L.workSteps(workSteps) : null, docSteps > 0 ? L.docSteps(docSteps) : null, webSteps > 0 ? L.webSteps(webSteps) : null, collectiveSteps > 0 ? L.collectiveSteps(collectiveSteps) : null, worldSteps > 0 ? W.worldSteps(worldSteps) : null, serviceSteps > 0 ? L.serviceSteps(serviceSteps) : null].filter(Boolean).join(" · ");
  const only = (count: number) => count > 0 && count === steps.length;
  const doneTitle = only(webSteps) ? L.doneWeb : only(docSteps) ? L.doneDoc : only(memorySteps) ? L.doneMemory : only(agentSteps) ? L.doneAgent : only(artifactSteps) ? L.doneArtifact : only(workSteps) ? L.doneWork : only(collectiveSteps) ? L.doneCollective : only(worldSteps) ? W.doneWorld : L.done;
  const ran = steps.length - denied - declined - stopped;
  const service = running && running.name.includes("__") && !isWorldTool(running.name) ? serviceParts(running.name, useLang()) : null;
  const title = running
    ? (liveTitle[worldTool(running.name) ?? running.name] ?? (service ? L.usingService(service.server) : L.researching))
    : live
      ? t.chat.page.recalling
      : ran > 0
        ? doneTitle
        : declined > 0 && denied === 0 && stopped === 0
          ? W.declinedAll
          : denied > 0 && declined === 0 && stopped === 0
            ? W.deniedAll
            : denied + declined > 0
              ? W.notRun
              : W.stoppedAll;
  const detail = [L.steps(steps.length), summary, failed > 0 ? L.errors(failed) : "", denied > 0 && title !== W.deniedAll ? W.denied(denied) : "", declined > 0 && title !== W.declinedAll ? W.declined(declined) : ""].filter(Boolean).join(" · ");
  return { title, detail };
}

export function Trace({ steps: given, live, load, error }: { steps: TraceStep[]; live: boolean; load?: (id: number) => Promise<StepBody>; error?: boolean }) {
  const ui = useUi();
  const [open, setOpen] = useState(false);
  const ToolCard = useCard();
  const { bodies, failed: unloaded, retry } = useBodies(given, open, load);
  const [held, setHeld] = useState<Set<number>>(() => new Set());
  const full = given.map((s) => {
    const b = bodies.get(s.id);
    return b && b.status === s.status ? { ...s, input: b.body.input, result: b.body.result, shortened: false } : s;
  });
  const steps = withoutMisnamed(full);
  const blocks = steps.map(blockOf);
  const head = headerOf(steps, blocks, live);
  if (!steps.length && !error) return null;
  const running = steps.some((s) => s.status === "running");
  const title = error && !steps.length ? ui.trace.loadFailed : head.title;
  const detail = error && !steps.length ? null : head.detail;
  return (
    <div data-trace data-tool-trace className="rounded-xl bg-background/25 ring-1 ring-inset ring-border/60">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left outline-none transition-colors hover:bg-accent/25 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-gradient-to-br from-brand-violet/25 to-brand-cyan/20 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          {running || live ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
        </span>
        <span data-trace-title className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/85" title={detail ? `${title} · ${detail}` : title}>
          {title}
          {detail && <span className="text-muted-foreground"> · {detail}</span>}
        </span>
        <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {!open && <Pictures steps={steps} onMore={() => setOpen(true)} />}
      {open && steps.length > 0 && (
        <ol data-trace-timeline className="relative space-y-2 border-t border-border/50 px-3 py-3 before:absolute before:top-4 before:bottom-4 before:left-[23px] before:w-px before:bg-border/70">
          {steps.map((s, i) =>
            worldOnly(s) || held.has(s.id) ? (
              <Step key={s.id} step={s} bodyFailed={unloaded.has(s.id)} onRetry={retry} onOpen={(id) => s.shortened && setHeld((h) => new Set(h).add(id))} />
            ) : (
              <li key={s.id} data-trace-step={s.name} data-tool={s.name} data-tool-status={s.status} className="relative">
                {ToolCard ? <ToolCard block={blocks[i]} photos={NO_PHOTOS} label={null} /> : <div aria-hidden="true" className="h-10 rounded-xl bg-background/30 ring-1 ring-inset ring-border/60" />}
              </li>
            ),
          )}
        </ol>
      )}
    </div>
  );
}
