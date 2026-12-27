import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ExternalLink, Globe, ImageIcon } from "lucide-react";

import { useLang, type Lang } from "../i18n";
import { cn } from "../utils";
import { LinkFailed, useOpenLink } from "./open-link";
import { HighlightedCode } from "./highlighted-code";
import { JsonText } from "../json-view";
import { actionLabel, isFailed, kindLabel, toolFailure, type TraceStepLike } from "./tool-describe";
import { agentHits, fetched, host, imageHits, inputQueries, parseJson, passages, readableUrl, searchHits, webHits } from "./tool-results";
import { formatCount, formatDay, TOOL_WORDS } from "./tool-words";

export type { TraceStepLike } from "./tool-describe";

const WORK = ["shell_run", "file_view", "file_create", "file_str_replace", "file_insert", "computer"];

const LIMIT = { hits: 12, recalled: 12, images: 12, web: 10, found: 10 };

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function label(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : typeof value === "number" ? String(value) : null;
}

function objectOf(text: string | null): Record<string, unknown> {
  const value = parseJson(text);
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function details(step: TraceStepLike) {
  const { name, input, result } = step;
  return {
    queries: inputQueries(name, input, result),
    hits: searchHits(name, input, result),
    web: webHits(name, input, result),
    page: fetched(name, input, result),
    found: passages(name, input, result),
    recalled: agentHits(name, input, result),
    images: imageHits(name, input, result),
  };
}

export function hasWork(step: TraceStepLike): boolean {
  return WORK.includes(step.name) && step.status !== "running";
}

export function hasTypedDetails(step: TraceStepLike): boolean {
  if (step.status === "running") return false;
  if (hasWork(step) || isFailed(step.status)) return true;
  const d = details(step);
  return d.queries.length > 0 || d.hits.length > 0 || d.web.length > 0 || d.page !== null || d.found.length > 0 || d.recalled.length > 0 || d.images.length > 0;
}

function Highlighted({ text }: { text: string }) {
  const parts = text.split(/(<em>.*?<\/em>)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("<em>") && part.endsWith("</em>") ? (
          <mark key={i} className="rounded-sm bg-brand-violet/25 px-0.5 text-foreground">
            {part.slice(4, -5)}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

function Label({ children }: { children: ReactNode }) {
  return <p className="mb-1 text-[11px] font-medium text-muted-foreground">{children}</p>;
}

function Box({ children, tone }: { children: ReactNode; tone?: "add" | "remove" }) {
  return (
    <pre
      data-selectable
      tabIndex={0}
      className={cn(
        "max-h-64 overflow-auto rounded-lg px-2.5 py-2 font-mono text-[11.5px] leading-[1.55] whitespace-pre-wrap ring-1 ring-inset scrollbar-thin outline-none focus-visible:ring-2 focus-visible:ring-ring [overflow-wrap:anywhere]",
        tone === "add" ? "bg-success/[0.06] text-foreground/85 ring-success/25" : tone === "remove" ? "bg-destructive/[0.06] text-foreground/75 ring-destructive/25" : "bg-background/60 text-foreground/85 ring-border/60",
      )}
    >
      {children}
    </pre>
  );
}

function Meta({ items }: { items: (string | null | false)[] }) {
  const shown = items.filter((x): x is string => typeof x === "string" && x.length > 0);
  if (shown.length === 0) return null;
  const line = shown.join(" · ");
  return (
    <p data-meta className="line-clamp-2 font-mono text-[11px] text-muted-foreground [overflow-wrap:anywhere]" title={line}>
      {line}
    </p>
  );
}

export function WorkDetails({ step, lang }: { step: TraceStepLike; lang: Lang }) {
  const W = TOOL_WORDS[lang].work;
  const input = objectOf(step.input);
  const result = objectOf(step.result);
  const path = `${W.path}: ${str(result.path) ?? str(input.path) ?? ""}`;
  switch (step.name) {
    case "shell_run": {
      const output = str(result.output) ?? [str(result.stdout), str(result.stderr)].filter(Boolean).join("\n");
      const code = typeof result.exit_code === "number" ? result.exit_code : null;
      const cwd = str(result.cwd);
      const note = str(result.note);
      return (
        <div data-work="shell" className="space-y-2.5">
          <div>
            <Label>{W.command}</Label>
            <Box>
              <HighlightedCode code={str(input.command) ?? ""} lang="bash" />
            </Box>
          </div>
          {!isFailed(step.status) && (
            <div>
              <Label>{W.output}</Label>
              <Box>{output.trim() ? output : W.noOutput}</Box>
            </div>
          )}
          <Meta items={[code !== null && `${W.exit}: ${code}`, cwd && `${W.folder}: ${cwd}`, result.sandboxed === true && W.sandboxed]} />
          {note && <p className="text-[11.5px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{note}</p>}
        </div>
      );
    }
    case "file_view":
    case "file_create": {
      const lines = label(result.lines);
      const body = str(input.file_text);
      return (
        <div data-work="file" className="space-y-2">
          <Meta items={[path, lines && W.lines(lines)]} />
          {step.name === "file_create" && body && <Box tone="add">{body.split("\n").slice(0, 60).join("\n")}</Box>}
        </div>
      );
    }
    case "file_str_replace":
    case "file_insert": {
      const lines = label(result.changed_lines);
      const removed = str(input.old_str);
      const added = str(input.new_str);
      return (
        <div data-work="diff" className="space-y-2">
          <Meta items={[path, lines && W.lines(lines)]} />
          {step.name === "file_str_replace" && removed !== null && (
            <div>
              <Label>{W.removed}</Label>
              <Box tone="remove">{removed}</Box>
            </div>
          )}
          {added !== null && (
            <div>
              <Label>{W.added}</Label>
              <Box tone="add">{added || " "}</Box>
            </div>
          )}
        </div>
      );
    }
    case "computer": {
      const action = str(input.action) ?? "";
      const coord = Array.isArray(input.coordinate) ? input.coordinate.join(", ") : null;
      const typed = str(input.text);
      return <Meta items={[`${W.action}: ${actionLabel(action, lang)}`, coord && `${W.target}: ${coord}`, typed && `${W.text}: ${typed}`]} />;
    }
    default:
      return null;
  }
}

const CARD = "rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/50";
const LINK = "group block w-full cursor-pointer rounded-lg bg-background/40 px-2.5 py-2 text-left ring-1 ring-inset ring-border/50 outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring";

export function ToolDetails({ step }: { step: TraceStepLike }) {
  const lang = useLang();
  const L = TOOL_WORDS[lang].toolCard;
  const link = useOpenLink();
  const [full, setFull] = useState(false);
  const parsed = useMemo(() => details(step), [step]);
  const { queries, hits, web, page, found, recalled, images } = parsed;
  const failure = isFailed(step.status) ? toolFailure(step.name, step.result, lang, step.status) : null;
  const cap = <T,>(list: T[], n: number): T[] => (full ? list : list.slice(0, n));
  const day = (value: string) => (value.length === 10 ? formatDay(value, lang) : value);
  const more = hits.length > LIMIT.hits || recalled.length > LIMIT.recalled || images.length > LIMIT.images || web.length > LIMIT.web || found.length > LIMIT.found;
  return (
    <div data-tool-details={step.name} className="space-y-3">
      {hasWork(step) && <WorkDetails step={step} lang={lang} />}
      {queries.length > 0 && (
        <ul data-queries className="flex flex-wrap gap-1.5">
          {queries.map((q) => (
            <li key={q} className="max-w-full rounded-md bg-accent/60 px-2 py-0.5" title={q}>
              <span className="line-clamp-2 text-[11.5px] text-foreground/80 [overflow-wrap:anywhere]">{q}</span>
            </li>
          ))}
        </ul>
      )}
      {hits.length > 0 && (
        <ul data-hits className="space-y-2">
          {cap(hits, LIMIT.hits).map((h) => {
            const title = h.title ?? (h.teller ? L.toldBy(h.teller) : null);
            return (
              <li key={h.key} className={CARD}>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  {h.kind && <span className="rounded bg-brand-violet/12 px-1.5 py-px font-medium text-brand-lavender">{kindLabel(h.kind, lang)}</span>}
                  {h.date && <span className="tabular-nums">{day(h.date)}</span>}
                  {h.score !== null && <span className="ml-auto tabular-nums">{h.score.toFixed(1)}</span>}
                </div>
                {title && (
                  <p className="mt-1 line-clamp-1 text-[12.5px] font-medium text-foreground/90 [overflow-wrap:anywhere]" title={title}>
                    {title}
                  </p>
                )}
                {h.snippet && (
                  <p className="mt-0.5 line-clamp-3 text-[12.5px] leading-5 text-foreground/75 [overflow-wrap:anywhere]">
                    <Highlighted text={h.snippet} />
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {recalled.length > 0 && (
        <ul data-recalled className="space-y-2">
          {cap(recalled, LIMIT.recalled).map((r) => (
            <li key={r.id} className={CARD}>
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                {r.kind && <span className="rounded bg-success/12 px-1.5 py-px font-medium text-success">{kindLabel(r.kind, lang)}</span>}
                {r.day && <span className="tabular-nums">{formatDay(r.day, lang)}</span>}
                {r.person && (
                  <span className="ml-auto line-clamp-1 min-w-0 [overflow-wrap:anywhere]" title={r.person}>
                    {r.person}
                  </span>
                )}
              </div>
              {r.text && <p className="mt-0.5 line-clamp-3 text-[12.5px] leading-5 text-foreground/75 [overflow-wrap:anywhere]">{r.text}</p>}
            </li>
          ))}
        </ul>
      )}
      {images.length > 0 && (
        <ul data-images className="space-y-2">
          {cap(images, LIMIT.images).map((im) => (
            <li key={im.id} className={cn("flex items-start gap-2.5", CARD)}>
              <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-warning/10 text-warning ring-1 ring-inset ring-warning/20">
                <ImageIcon className="size-3.5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="line-clamp-1 min-w-0 font-medium text-foreground/85 [overflow-wrap:anywhere]" title={im.name ?? L.noCaption}>
                    {im.name ?? L.noCaption}
                  </span>
                  {im.score !== null && <span className="ml-auto shrink-0 tabular-nums">{Math.round(im.score * 100)}%</span>}
                </span>
                {im.caption && <span className="mt-0.5 line-clamp-2 text-[12px] leading-5 text-foreground/70">{im.caption}</span>}
                {(im.person || im.day) && <span className="mt-0.5 block text-[10.5px] text-muted-foreground tabular-nums">{[im.person ? L.sentBy(im.person) : null, im.day ? formatDay(im.day, lang) : null].filter(Boolean).join(" · ")}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {web.length > 0 && (
        <ul data-web className="space-y-2">
          {cap(web, LIMIT.web).map((r) => (
            <li key={r.url}>
              <a href={r.url} target="_blank" rel="noopener noreferrer nofollow" title={readableUrl(r.url)} onClick={link.onClick(r.url)} className={LINK}>
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="line-clamp-1 min-w-0 [overflow-wrap:anywhere]">{host(r.url)}</span>
                  {r.date && <span className="shrink-0 tabular-nums">· {r.date.slice(0, 10)}</span>}
                  <ExternalLink className="ml-auto size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden="true" />
                </span>
                <span className="mt-0.5 line-clamp-2 text-[12.5px] font-medium text-foreground/90 [overflow-wrap:anywhere]">{r.title || readableUrl(r.url)}</span>
                {r.snippet && <span className="mt-0.5 line-clamp-2 text-[12px] leading-5 text-foreground/70">{r.snippet}</span>}
                <span className="sr-only"> ({L.newTab})</span>
              </a>
              <LinkFailed show={link.failed === r.url} className="mt-1 px-1" />
            </li>
          ))}
        </ul>
      )}
      {page && (
        <a data-page href={page.url} target="_blank" rel="noopener noreferrer nofollow" title={readableUrl(page.url)} onClick={link.onClick(page.url)} className={cn(LINK, "flex items-center gap-2.5")}>
          <Globe className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-[12.5px] font-medium text-foreground/90 [overflow-wrap:anywhere]">{page.title ?? host(page.url)}</span>
            <span className="line-clamp-2 font-mono text-[11px] break-all text-muted-foreground">{readableUrl(page.url)}</span>
            <span className="sr-only"> ({L.newTab})</span>
          </span>
          {page.total !== null && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{L.chars(page.total, formatCount(page.total, lang))}</span>}
          <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </a>
      )}
      {page && <LinkFailed show={link.failed === page.url} className="px-1" />}
      {found.length > 0 && (
        <ul data-passages className="space-y-2">
          {cap(found, LIMIT.found).map((p, i) => (
            <li key={`${p.offset}-${i}`} className={CARD}>
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                {p.name && (
                  <span className="line-clamp-1 min-w-0 font-medium text-brand-lavender [overflow-wrap:anywhere]" title={p.name}>
                    {p.name}
                  </span>
                )}
                <span className="ml-auto shrink-0 tabular-nums">{L.charAt(formatCount(p.offset, lang))}</span>
              </div>
              <p className="mt-0.5 line-clamp-3 text-[12.5px] leading-5 text-foreground/75 [overflow-wrap:anywhere]">{p.snippet}</p>
            </li>
          ))}
        </ul>
      )}
      {!full && more && (
        <button type="button" onClick={() => setFull(true)} className="w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-brand-lavender outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
          {L.showAll(hits.length + recalled.length + images.length + web.length + found.length)}
        </button>
      )}
      {failure && (
        <div data-failure className="rounded-lg bg-destructive/[0.05] px-2.5 py-2 ring-1 ring-inset ring-destructive/20">
          <p className="text-[12.5px] leading-5 text-foreground/85">{failure.summary}</p>
          {failure.detail && (
            <details className="group mt-1.5">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md text-[11.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                {L.technical}
                <ChevronDown className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
              </summary>
              <pre data-selectable tabIndex={0} className="mt-1.5 max-h-40 overflow-auto rounded-md bg-background/60 px-2 py-1.5 font-mono text-[11px] leading-4 break-words whitespace-pre-wrap text-muted-foreground scrollbar-thin outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <JsonText text={failure.detail} />
              </pre>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
