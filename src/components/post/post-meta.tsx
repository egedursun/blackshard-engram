import type { ReactNode } from "react";
import { ArrowUpRight, ShieldCheck } from "lucide-react";

import type { PostItem, PostKind } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { parseWhen, whenLabel } from "@/lib/memory-when";
import { locale, t } from "@/i18n";
import { Badge } from "@/components/ui/badge";
import { Text } from "@/components/ui/typography";

export function headline(item: PostItem): string {
  const first = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  switch (item.kind) {
    case "person":
      return first(item.name) || t.post.list.untitled;
    case "experience":
      return first(item.title) || first(item.summary).slice(0, 80) || t.post.list.untitled;
    case "writing":
      return first(item.title) || first(item.body).slice(0, 80) || t.post.list.untitled;
    default:
      return first(item.body).slice(0, 90) || t.post.list.untitled;
  }
}

export function dated(kind: PostKind): boolean {
  return kind === "memory" || kind === "anecdote";
}

export function humanDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", year: "numeric" }).format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function humanWhen(spec: string): string {
  const parsed = parseWhen(spec);
  return parsed?.precision === "day" ? humanDay(parsed.date) : whenLabel(spec);
}

export function dayLabel(item: PostItem): string | null {
  if (item.dateSpec) return humanWhen(item.dateSpec);
  const day = item.dateFrom ?? item.occurredOn;
  return day ? humanDay(day) : null;
}

export function itemTitle(item: PostItem): string {
  return dated(item.kind) ? (dayLabel(item) ?? headline(item)) : headline(item);
}

export function sourceLabel(item: PostItem): string {
  return t.post.meta.sources[item.source] ?? item.source;
}

function actorLabel(actor: string): string | null {
  const A = t.post.meta.actors;
  if (actor.startsWith("subagent:")) return A.subagent;
  if (actor === "proactive") return A.proactive;
  if (actor === "engrave") return A.engrave;
  return null;
}

export function visibility(item: PostItem | null): string {
  if (!item) return t.post.meta.newVisibility;
  return item.speaker ? t.post.meta.visibleToPerson(item.speaker) : t.post.meta.visibleToAll;
}

export function MetaStrip({ item, onOpenChat }: { item: PostItem; onOpenChat?: (sessionId: string) => void }) {
  const M = t.post.meta;
  const owner = item.source === "owner";
  const actor = owner ? null : actorLabel(item.actor);
  const edited = !owner && item.ownerEditedAt !== null;
  const chat = item.sessionId && !item.sessionGone && onOpenChat ? item.sessionId : null;
  return (
    <section aria-label={M.label} className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5 text-[12.5px] text-muted-foreground">
        <Badge variant={owner ? "violet" : "cyan"}>{sourceLabel(item)}</Badge>
        {actor && <Badge variant="outline">{actor}</Badge>}
        <Badge variant="outline">{item.speaker ? M.with(item.speaker) : M.nobody}</Badge>
        {edited && <Badge variant="violet">{M.edited}</Badge>}
        {item.sessionGone && <Badge variant="outline" className="text-muted-foreground/90">{M.sessionGone}</Badge>}
        <span className="tabular-nums" aria-hidden="true">
          ·
        </span>
        <span className="tabular-nums">{formatDateTime(edited ? (item.ownerEditedAt as number) : item.createdAt)}</span>
        {chat && (
          <button type="button" onClick={() => onOpenChat?.(chat)} className="ml-1 inline-flex cursor-pointer items-center gap-0.5 rounded text-[12.5px] font-medium text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {M.openChat}
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <p className="flex items-start gap-1.5 text-[13px] leading-5 text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
        {visibility(item)}
      </p>
    </section>
  );
}

export function RecordHeader({ kicker, title, purpose, action, children }: { kicker: string; title: string; purpose?: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <header className="max-w-[680px] space-y-2 pt-2">
      <Text variant="caption">{kicker}</Text>
      <div className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
        <Text as="h2" variant="question" className="min-w-0 line-clamp-3 [overflow-wrap:anywhere]">
          {title}
        </Text>
        {action}
      </div>
      {purpose && <Text variant="small">{purpose}</Text>}
      {children && <div className="pt-1">{children}</div>}
    </header>
  );
}
