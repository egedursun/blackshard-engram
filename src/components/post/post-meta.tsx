import { createContext, useContext, type ReactNode } from "react";
import { ArrowRight, ChevronDown, ShieldCheck } from "lucide-react";

import type { PostItem, PostKind } from "@/lib/api";
import { parseWhen, whenLabel } from "@/lib/memory-when";
import { informativeTitle, isRawId, memoPreview, scrubIds, sourceTag, stripMarkdown, whoLabel, withLabel } from "@/lib/human-text";
import { t } from "@/i18n";
import { formatDate, formatDateTimeFull, formatShortDate, formatTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { PersonAvatar } from "@/components/people/person-avatar";
import { ProfileAvatar } from "@/components/profile-avatar";
import { initialOf } from "@/lib/people";
import { cn } from "@/lib/utils";
import { pieceLabel } from "@/components/ui/artifact-preview";

function oneLine(text: string | null | undefined): string {
  return scrubIds(stripMarkdown(text ?? "")).replace(/\s+/g, " ").trim();
}

export function pieceKind(item: PostItem): string | null {
  return item.piece ? pieceLabel(item.piece.kind, item.piece.language) : null;
}

export function headline(item: PostItem): string {
  switch (item.kind) {
    case "person":
      return oneLine(item.name) || t.post.list.untitled;
    case "experience":
      return informativeTitle(item.title, [item.speaker]) ?? memoPreview(item.summary)?.slice(0, 90) ?? t.human.noSummary;
    case "writing":
      return oneLine(item.piece?.title) || oneLine(item.title) || oneLine(item.body).slice(0, 80) || t.post.list.untitled;
    default:
      return oneLine(item.body).slice(0, 90) || t.post.list.untitled;
  }
}

export function dated(kind: PostKind): boolean {
  return kind === "memory" || kind === "anecdote";
}

function dayOf(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

function dateText(d: Date, time?: string | null): string {
  const day = formatDate(d);
  return time ? `${day}, ${formatTime(time)}` : day;
}

export function humanDay(iso: string): string {
  const d = dayOf(iso);
  return d ? dateText(d) : iso;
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

function recordDay(item: PostItem): Date {
  const day = item.kind === "experience" ? item.occurredOn : item.dateFrom;
  return (day && dayOf(day)) || new Date(item.createdAt);
}

export function shortDate(item: PostItem): string {
  if (dated(item.kind) && item.dateSpec && parseWhen(item.dateSpec)?.precision !== "day") return whenLabel(item.dateSpec);
  const d = recordDay(item);
  return formatShortDate(d);
}

export function fullDate(item: PostItem): string {
  if (dated(item.kind) && item.dateSpec && parseWhen(item.dateSpec)?.precision !== "day") return whenLabel(item.dateSpec);
  if (item.kind === "experience") return dateText(recordDay(item), item.startTime);
  if (dated(item.kind)) return dateText(recordDay(item));
  return formatDateTimeFull(item.createdAt);
}

export function itemTitle(item: PostItem): string {
  return dated(item.kind) ? (dayLabel(item) ?? headline(item)) : headline(item);
}

export function rowWho(item: PostItem): string {
  return item.kind === "person" ? oneLine(item.name) || t.post.list.untitled : whoLabel(item);
}

export function rowLead(item: PostItem): string | null {
  if (item.kind === "writing") return headline(item);
  if (item.kind === "experience") return informativeTitle(item.title, [item.speaker, whoLabel(item)]);
  return null;
}

export function rowText(item: PostItem): string | null {
  switch (item.kind) {
    case "experience":
      return memoPreview(item.summary) ?? t.human.noSummary;
    case "writing":
      return pieceKind(item) ?? (item.category ? t.writings.categories[item.category].label : null);
    case "person":
      return [oneLine(item.relation), oneLine(item.body)].filter(Boolean).join(" · ") || null;
    default:
      return oneLine(item.body) || null;
  }
}

export function visibility(item: PostItem | null): string {
  if (!item) return t.post.meta.newVisibility;
  if (!item.speaker) return t.post.meta.visibleToAll;
  return isRawId(item.speaker) ? t.post.meta.visibleToCaller : t.post.meta.visibleToPerson(item.speaker);
}

export const RecordOwner = createContext<{ id: string; name: string } | null>(null);

export function RecordAvatar({ item, className }: { item: PostItem; className?: string }) {
  const owner = useContext(RecordOwner);
  const who = item.kind === "person" ? rowWho(item) : whoLabel(item);
  if (owner && item.kind !== "person" && who === t.human.you) return <ProfileAvatar seed={owner.id} initial={initialOf(owner.name)} className={cn("rounded-full", className)} />;
  return <PersonAvatar id={item.caller ?? item.speaker ?? item.personId ?? item.id} name={who} className={className} />;
}

function Technical({ item }: { item: PostItem }) {
  const H = t.human;
  const rows: [string, string][] = [];
  if (item.caller) rows.push([H.callerId, item.caller]);
  rows.push([H.recordKey, item.key]);
  if (item.sessionId) rows.push([H.sessionId, item.sessionId]);
  return (
    <details className="group text-[12px] text-muted-foreground">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {H.technical}
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt>{label}</dt>
            <dd className="font-mono text-[11.5px] text-foreground/80 [overflow-wrap:anywhere] select-text">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

export function DetailHeader({ item, title, action, onOpenChat }: { item: PostItem; title?: string; action?: ReactNode; onOpenChat?: (sessionId: string) => void }) {
  const M = t.post.meta;
  const named = rowLead(item);
  const heading = title ?? (item.kind === "person" ? rowWho(item) : (named ?? withLabel(item)));
  const showWho = item.kind === "person" || Boolean(title) || Boolean(named);
  const chat = item.sessionId && !item.sessionGone && onOpenChat ? item.sessionId : null;
  const edited = item.source !== "owner" && item.ownerEditedAt !== null;
  const meta = [item.kind === "writing" ? pieceKind(item) : null, showWho ? withLabel(item) : null, sourceTag(item), fullDate(item), edited ? M.edited : null, item.sessionGone ? M.sessionGone : null].filter((x): x is string => Boolean(x));
  return (
    <header className="max-w-[680px] space-y-3 pt-2">
      <div className="flex items-start gap-3">
        <RecordAvatar item={item} className="mt-0.5 size-10" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <Text as="h2" variant="question" className="min-w-0 line-clamp-3 [overflow-wrap:anywhere]">
              {heading}
            </Text>
            <div className="flex max-w-full flex-wrap items-center gap-2">
              {action}
              {chat && (
                <Button variant="outline" size="sm" onClick={() => onOpenChat?.(chat)} className="gap-1">
                  {M.openChat}
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
          <p aria-label={M.label} className="text-[13px] text-muted-foreground">
            {meta.join(" · ")}
          </p>
        </div>
      </div>
      <p className="flex items-start gap-1.5 text-[13px] leading-5 text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
        {visibility(item)}
      </p>
      {(item.caller || item.source === "collective") && <Technical item={item} />}
    </header>
  );
}

export function RecordHeader({ kicker, title, purpose, action, children }: { kicker?: string; title: string; purpose?: string; action?: ReactNode; children?: ReactNode }) {
  return (
    <header className="max-w-[680px] space-y-2 pt-2">
      {kicker && <Text variant="caption">{kicker}</Text>}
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
