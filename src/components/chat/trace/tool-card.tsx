import { memo, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronDown, ExternalLink, Globe, ImageIcon, Loader2 } from "lucide-react";

import { t } from "@/i18n";
import type { ChatToolBlock, Photo } from "@/lib/api";
import { formatInteger, formatMemoryDate } from "@/lib/format";
import type { ToolLabel } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import { PhotoImage } from "@/components/photo-image";
import { WEB_ONLY } from "@/components/chat/links";
import { LinkFailed, useOpenLink } from "@/components/chat/use-open-link";
import { describe, kindLabel, tone, toolFailure, type ToolDetails } from "@/components/chat/trace/tool-describe";
import { hasWork, WorkDetails } from "@/components/chat/trace/work-details";
import { agentHits, fetched, host, imageHits, inputQueries, parseJson, passages, photoHits, readableUrl, searchHits, webHits } from "@/components/chat/trace/tool-results";

function Highlighted({ text }: { text: string }) {
  const parts = text.split(/(<em>.*?<\/em>)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("<em>") ? (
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

function details(block: ChatToolBlock): ToolDetails {
  const search = block.name === "SearchIndexTool" || block.name === "MsearchTool";
  const photo = block.name === "search_photos" || block.name === "list_photos" || block.name === "view_photos";
  return {
    queries: inputQueries(block),
    hits: search ? searchHits(parseJson(block.result)) : [],
    photos: photo ? photoHits(block) : [],
    web: webHits(block),
    page: fetched(block),
    found: passages(block),
    recalled: agentHits(block),
    images: imageHits(block),
  };
}

type Props = { block: ChatToolBlock; photos: Map<string, Photo>; label?: ToolLabel | null };

function same(a: Props, b: Props): boolean {
  if (a.photos !== b.photos || a.label !== b.label) return false;
  const x = a.block;
  const y = b.block;
  if (x === y) return true;
  return x.id === y.id && x.name === y.name && x.status === y.status && x.result === y.result && (x.status !== "running" || JSON.stringify(x.input) === JSON.stringify(y.input));
}

export const ToolCard = memo(function ToolCard({ block, photos, label }: Props) {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const parsed = useMemo(() => details(block), [block]);
  const { queries, web, page, found, hits, recalled, images } = parsed;
  const photoList = parsed.photos;
  const { icon, title } = describe(block, parsed, label);
  const failure = block.status === "error" ? toolFailure(block.name, block.result) : null;
  const L = t.chat.toolCard;
  const cap = <T,>(list: T[], n: number): T[] => (full ? list : list.slice(0, n));
  const link = useOpenLink();
  const work = hasWork(block);
  const hasDetails = block.status !== "running" && (work || queries.length > 0 || hits.length > 0 || photoList.length > 0 || web.length > 0 || page !== null || found.length > 0 || recalled.length > 0 || images.length > 0 || block.status === "error");

  return (
    <div className="rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
      <button
        type="button"
        onClick={() => hasDetails && setOpen((o) => !o)}
        aria-expanded={open}
        className={cn("flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl", hasDetails ? "cursor-pointer hover:bg-accent/30" : "cursor-default")}
      >
        <span className={cn("grid size-6 shrink-0 place-items-center rounded-md ring-1 ring-inset", block.status === "error" ? "bg-destructive/10 text-destructive ring-destructive/30" : tone(block.name))}>{icon}</span>
        <span className="min-w-0 flex-1 truncate text-foreground/85">{title}</span>
        {block.status === "running" ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin text-brand-cyan" />
        ) : block.status === "error" ? (
          <AlertCircle className="size-3.5 shrink-0 text-destructive" />
        ) : (
          <Check className="size-3.5 shrink-0 text-success" />
        )}
        {hasDetails && <ChevronDown className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />}
      </button>
      {open && hasDetails && (
        <div className="space-y-3 border-t border-border/50 px-3 py-3">
          {work && <WorkDetails block={block} />}
          {queries.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {queries.map((q) => (
                <span key={q} className="max-w-full truncate rounded-md bg-accent/60 px-2 py-0.5 text-[11.5px] text-foreground/80" title={q}>
                  {q}
                </span>
              ))}
            </div>
          )}
          {hits.length > 0 && (
            <ul className="space-y-2">
              {cap(hits, 12).map((h) => (
                <li key={h.key} className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/50">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="rounded bg-brand-violet/12 px-1.5 py-px font-medium text-brand-lavender">{kindLabel(h.kind)}</span>
                    {h.date && <span className="tabular-nums">{h.date.length === 10 ? formatMemoryDate(h.date) : h.date}</span>}
                    {h.score !== null && <span className="ml-auto tabular-nums">{h.score.toFixed(1)}</span>}
                  </div>
                  {h.title && <p className="mt-1 line-clamp-1 text-[12.5px] font-medium text-foreground/90">{h.title}</p>}
                  {h.snippet && (
                    <p className="mt-0.5 line-clamp-3 text-[12.5px] leading-5 text-foreground/75">
                      <Highlighted text={h.snippet} />
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          {recalled.length > 0 && (
            <ul className="space-y-2">
              {cap(recalled, 12).map((r) => (
                <li key={r.id} className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/50">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="rounded bg-success/12 px-1.5 py-px font-medium text-success">{kindLabel(r.kind)}</span>
                    {r.day && <span className="tabular-nums">{formatMemoryDate(r.day)}</span>}
                    {r.person && <span className="ml-auto truncate">{r.person}</span>}
                  </div>
                  {r.text && <p className="mt-0.5 line-clamp-3 text-[12.5px] leading-5 text-foreground/75">{r.text}</p>}
                </li>
              ))}
            </ul>
          )}
          {images.length > 0 && (
            <ul className="space-y-2">
              {cap(images, 12).map((im) => (
                <li key={im.id} className="flex items-start gap-2.5 rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/50">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-warning/10 text-warning ring-1 ring-inset ring-warning/20">
                    <ImageIcon className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="truncate font-medium text-foreground/85">{im.name ?? L.noCaption}</span>
                      {im.score !== null && <span className="ml-auto shrink-0 tabular-nums">{Math.round(im.score * 100)}%</span>}
                    </span>
                    {im.caption && <span className="mt-0.5 line-clamp-2 block text-[12px] leading-5 text-foreground/70">{im.caption}</span>}
                    {(im.person || im.day) && (
                      <span className="mt-0.5 block text-[10.5px] text-muted-foreground tabular-nums">{[im.person ? L.sentBy(im.person) : null, im.day ? formatMemoryDate(im.day) : null].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {web.length > 0 && (
            <ul className="space-y-2">
              {cap(web, 10).map((r) => (
                <li key={r.url}>
                  <button type="button" onClick={() => link.open(r.url, WEB_ONLY)} className="group block w-full cursor-pointer rounded-lg bg-background/40 px-2.5 py-2 text-left ring-1 ring-inset ring-border/50 outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring">
                    <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className="truncate">{host(r.url)}</span>
                      {r.date && <span className="shrink-0 tabular-nums">· {r.date.slice(0, 10)}</span>}
                      <ExternalLink className="ml-auto size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
                    </span>
                    <span className="mt-0.5 line-clamp-1 block text-[12.5px] font-medium text-foreground/90">{r.title || r.url}</span>
                    {r.snippet && <span className="mt-0.5 line-clamp-2 block text-[12px] leading-5 text-foreground/70">{r.snippet}</span>}
                    <LinkFailed show={link.failed === r.url} className="mt-0.5 block" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {page && (
            <button type="button" onClick={() => link.open(page.url, WEB_ONLY)} className="group flex w-full cursor-pointer items-center gap-2.5 rounded-lg bg-background/40 px-2.5 py-2 text-left ring-1 ring-inset ring-border/50 outline-none transition-colors hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring">
              <Globe className="size-4 shrink-0 text-brand-cyan" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12.5px] font-medium text-foreground/90">{page.title ?? host(page.url)}</span>
                <span className="block truncate font-mono text-[11px] text-muted-foreground">{readableUrl(page.url)}</span>
                <LinkFailed show={link.failed === page.url} className="block" />
              </span>
              {page.total !== null && <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{L.chars(page.total)}</span>}
              <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          )}
          {found.length > 0 && (
            <ul className="space-y-2">
              {cap(found, 10).map((p, i) => (
                <li key={`${p.offset}-${i}`} className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/50">
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                    <span className="truncate font-medium text-brand-lavender">{p.name}</span>
                    <span className="ml-auto shrink-0 tabular-nums">{L.charAt(formatInteger(p.offset))}</span>
                  </div>
                  <p className="mt-0.5 line-clamp-3 text-[12.5px] leading-5 text-foreground/75">{p.snippet}</p>
                </li>
              ))}
            </ul>
          )}
          {!full && (hits.length > 12 || recalled.length > 12 || images.length > 12 || web.length > 10 || found.length > 10) && (
            <button type="button" onClick={() => setFull(true)} className="w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-brand-lavender outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
              {L.showAll(hits.length + recalled.length + images.length + web.length + found.length)}
            </button>
          )}
          {photoList.length > 0 && (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
              {photoList.map((p) => {
                const local = photos.get(p.id);
                return (
                  <figure key={p.id} className="overflow-hidden rounded-lg bg-background/40 ring-1 ring-inset ring-border/50">
                    {local ? (
                      <PhotoImage photo={local} className="aspect-square w-full object-cover" fallbackClassName="aspect-square w-full" />
                    ) : (
                      <div className="grid aspect-square w-full place-items-center text-muted-foreground">
                        <ImageIcon className="size-5" />
                      </div>
                    )}
                    <figcaption className="space-y-0.5 px-2 py-1.5">
                      <p className="line-clamp-2 text-[11.5px] leading-4 text-foreground/85">{p.caption ?? p.aiCaption ?? L.noCaption}</p>
                      {(p.date || p.score !== null) && (
                        <p className="flex justify-between text-[10.5px] text-muted-foreground tabular-nums">
                          <span>{p.date ? formatMemoryDate(p.date) : ""}</span>
                          {p.score !== null && <span>{Math.round(p.score * 100)}%</span>}
                        </p>
                      )}
                    </figcaption>
                  </figure>
                );
              })}
            </div>
          )}
          {failure && (
            <div className="rounded-lg bg-destructive/[0.05] px-2.5 py-2 ring-1 ring-inset ring-destructive/20">
              <p className="text-[12.5px] leading-5 text-foreground/85">{failure.summary}</p>
              {failure.detail && (
                <details className="mt-1.5 group">
                  <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md text-[11.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    {t.ui.loadError.detail}
                    <ChevronDown className="size-3.5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                  </summary>
                  <pre className="mt-1.5 max-h-40 overflow-auto rounded-md bg-background/60 px-2 py-1.5 font-mono text-[11px] leading-4 whitespace-pre-wrap break-words text-muted-foreground scrollbar-thin">{failure.detail}</pre>
                </details>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}, same);
