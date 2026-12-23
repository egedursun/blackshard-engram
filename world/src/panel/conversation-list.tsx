import { memo, useEffect, useMemo, useRef, useState } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Ellipsis, Loader2, Pencil, Sparkles, SquarePen, Trash2, type LucideIcon } from "lucide-react";

import type { ConversationView, Sort } from "../protocol";
import { useFloatingContainer } from "../ui/floating-layer";
import { InlineError } from "../ui/inline-error";
import { LoadError } from "../ui/load-error";
import { NoResults } from "../ui/no-results";
import { SearchField } from "../ui/search-field";
import { Select } from "../ui/select";
import { Delayed, ListSkeleton } from "../ui/skeleton";
import { Tip } from "../ui/tip";
import { Text } from "../ui/typography";
import { cn } from "../ui/utils";
import { useController, usePanel, useTr } from "./hooks";
import { say, type Key, type Lang } from "./strings";

const DAY = 86_400_000;

function groupOf(ms: number, now: number): Key {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const today = start.getTime();
  if (ms >= today) return "today";
  if (ms >= today - DAY) return "yesterday";
  if (ms >= today - 7 * DAY) return "lastWeek";
  return "olderGroup";
}

function relative(lang: Lang, ms: number, now: number): string {
  const rtf = new Intl.RelativeTimeFormat(lang === "tr" ? "tr-TR" : "en-GB", { numeric: "auto", style: "short" });
  const s = Math.round((ms - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 7 * 86_400) return rtf.format(Math.round(s / 86_400), "day");
  return new Date(ms).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "short" });
}

function MenuItem({ icon: Icon, label, danger, onSelect }: { icon: LucideIcon; label: string; danger?: boolean; onSelect: () => void }) {
  return (
    <Menu.Item
      onSelect={onSelect}
      className={cn(
        "flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] outline-none select-none transition-colors",
        danger ? "text-destructive data-[highlighted]:bg-destructive/10" : "text-foreground/90 data-[highlighted]:bg-accent data-[highlighted]:text-foreground",
      )}
    >
      <Icon className={cn("size-3.5 shrink-0", danger ? "text-destructive" : "text-muted-foreground")} />
      <span className="min-w-0 truncate">{label}</span>
    </Menu.Item>
  );
}

const Row = memo(function Row({ c: conv, active, busy, queued }: { c: ConversationView; active: boolean; busy: boolean; queued: boolean }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const container = useFloatingContainer();
  const title = conv.title || tr("fresh");
  return (
    <li data-conversation={conv.conversation_id} className={cn("group relative rounded-xl transition-colors [contain-intrinsic-size:auto_64px] [content-visibility:auto]", active ? "bg-accent" : "hover:bg-accent/50")}>
      <button
        type="button"
        onClick={() => void c.select(conv.conversation_id)}
        className="block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-current={active ? "true" : undefined}
      >
        <span className="flex items-center gap-1.5 pr-7">
          {conv.self_started && (
            <Sparkles className="size-3 shrink-0 text-brand-lavender" role="img" aria-label={tr("selfStarted")}>
              <title>{tr("selfStarted")}</title>
            </Sparkles>
          )}
          {busy && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" aria-label={tr("answering")} />}
          <span data-title className="truncate text-[13.5px] font-medium text-foreground/90">{title}</span>
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground/80 tabular-nums">
          <time dateTime={new Date(conv.updated_at).toISOString()}>{relative(lang, conv.updated_at, c.now())}</time>
          {conv.self_started && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-brand-lavender/90">{tr("selfStarted")}</span>
            </>
          )}
          {queued && (
            <span data-badge className="rounded-md bg-brand-cyan/10 px-1.5 py-px text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25">
              {tr("queued")}
            </span>
          )}
        </span>
      </button>
      <div className="absolute top-1.5 right-1.5">
        <Menu.Root modal={false}>
          <Menu.Trigger asChild>
            <button
              type="button"
              aria-label={`${tr("options")}: ${title}`}
              className="grid size-7 cursor-pointer place-items-center rounded-lg text-muted-foreground opacity-0 outline-none transition-[color,background-color,opacity] group-hover:opacity-100 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-foreground/[0.07] data-[state=open]:text-foreground data-[state=open]:opacity-100"
            >
              <Ellipsis className="size-4" />
            </button>
          </Menu.Trigger>
          <Menu.Portal container={container}>
            <Menu.Content align="end" sideOffset={4} collisionPadding={12} className="z-[150] min-w-[12rem] max-w-[18rem] rounded-xl bg-popover p-1 shadow-lg ring-1 ring-border/70 outline-none">
              <MenuItem icon={Pencil} label={tr("rename")} onSelect={() => c.startRename(conv.conversation_id)} />
              <Menu.Separator className="mx-1.5 my-1 h-px bg-border/70" />
              <MenuItem icon={Trash2} label={tr("remove")} danger onSelect={() => c.askRemove(conv.conversation_id)} />
            </Menu.Content>
          </Menu.Portal>
        </Menu.Root>
      </div>
    </li>
  );
});

function More() {
  const c = useController();
  const tr = useTr();
  const box = useRef<HTMLDivElement>(null);
  const conversations = usePanel((p) => p.state.conversations);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && void c.loadList(true), { rootMargin: "240px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [c, conversations]);
  return (
    <div ref={box} className="flex justify-center py-2">
      <button type="button" data-action="more" onClick={() => void c.loadList(true)} className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" aria-label={tr("more")}>
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {tr("more")}
      </button>
    </div>
  );
}

export function ConversationList({ onPicked }: { onPicked?: () => void }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const conversations = usePanel((p) => p.state.conversations);
  const total = usePanel((p) => p.state.total);
  const selected = usePanel((p) => p.state.selected);
  const chat = usePanel((p) => p.state.chat);
  const sort = usePanel((p) => p.state.sort);
  const hasMore = usePanel((p) => p.state.nextOffset !== null);
  const ready = usePanel((p) => p.ui.listReady);
  const searching = usePanel((p) => p.ui.searching);
  const listError = usePanel((p) => p.ui.listError);
  const [query, setQuery] = useState("");
  const pickedRef = useRef(onPicked);
  pickedRef.current = onPicked;

  useEffect(() => {
    if (selected !== null) pickedRef.current?.();
  }, [selected]);

  const queued = useMemo(() => new Set(chat.queued.map((m) => m.conversation_id)), [chat.queued]);
  const groups = useMemo(() => {
    const now = c.now();
    const out: [Key, ConversationView[]][] = [];
    for (const conv of conversations) {
      const g = groupOf(conv.updated_at, now);
      const last = out[out.length - 1];
      if (last && last[0] === g) last[1].push(conv);
      else out.push([g, [conv]]);
    }
    return out;
  }, [conversations, c]);

  const search = (v: string) => {
    setQuery(v);
    c.setQuery(v);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-4 pt-4 pb-3">
        <h2 id="panel-list-title" className="min-w-0 flex-1 truncate text-[14px] font-semibold text-foreground">
          {tr("conversations")}
          {total > 0 && <span className="ml-1.5 text-[12px] font-normal text-muted-foreground tabular-nums">{total}</span>}
        </h2>
        <Tip content={tr("newChat")}>
          <button
            type="button"
            data-action="new"
            onClick={() => {
              void c.select(null);
              onPicked?.();
            }}
            aria-label={tr("newChat")}
            className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg bg-gradient-to-br from-brand-violet to-[color-mix(in_oklab,var(--brand-violet),var(--brand-cyan))] text-white shadow-[0_8px_24px_-10px_var(--brand-violet)] outline-none transition-[filter] hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SquarePen className="size-4" />
          </button>
        </Tip>
      </div>
      <div className="flex gap-2 px-4 pb-3">
        <SearchField value={query} onChange={search} placeholder={tr("search")} label={tr("search")} className="min-w-0 flex-1" />
        <Select value={sort} onChange={(e) => c.setSort(e.target.value as Sort)} aria-label={tr("sortBy")} className="w-[104px] shrink-0">
          <option value="newest">{tr("newest")}</option>
          <option value="oldest">{tr("oldest")}</option>
        </Select>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 scrollbar-thin [mask-image:linear-gradient(to_bottom,transparent,black_12px)]" aria-labelledby="panel-list-title">
        {!ready ? (
          listError ? (
            <LoadError compact title={tr("listFailed")} detail={say(lang, listError)} onRetry={() => void c.loadList(false)} />
          ) : (
            <Delayed>
              <ListSkeleton rows={6} lines={2} className="pt-1" />
            </Delayed>
          )
        ) : conversations.length === 0 ? (
          c.state.query ? (
            <NoResults compact noun={{ one: tr("chatNoun"), other: tr("chatNoun") }} onClear={() => search("")} className={cn(searching && "opacity-50")} />
          ) : (
            <Text variant="caption" className="px-2 py-6 text-center" data-empty>
              {tr("empty")}
            </Text>
          )
        ) : (
          <div className={cn("space-y-4 pb-2 transition-opacity", searching && "opacity-50")} aria-busy={searching || undefined}>
            {listError && <InlineError message={say(lang, listError)} onRetry={() => void c.loadList(false)} className="px-2" />}
            {groups.map(([label, items]) => (
              <section key={label} aria-label={tr(label)}>
                <p className="px-2 pb-1 text-[11px] font-medium text-muted-foreground/80">{tr(label)}</p>
                <ul className="space-y-0.5">
                  {items.map((conv) => (
                    <Row key={conv.conversation_id} c={conv} active={conv.conversation_id === selected} busy={chat.answering?.conversation_id === conv.conversation_id} queued={queued.has(conv.conversation_id)} />
                  ))}
                </ul>
              </section>
            ))}
            {hasMore && <More />}
          </div>
        )}
      </div>
    </div>
  );
}
