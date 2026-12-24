import { useCallback, useEffect, useState } from "react";
import { AlarmClock, ArrowRight, AudioLines, BookHeart, ChevronRight, File, FileText, Film, Image as ImageIcon, Inbox, ListChecks, Loader2, MessagesSquare, NotebookPen, Package, PenLine, Pencil, Trash2, UserRound, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type AgentMemoryKind, type AgentMemoryRecord, type DataScope, type DataStats } from "@/lib/api";
import { parseHeard } from "@/pages/archive/archive-detail";
import { formatDateTime, formatInteger } from "@/lib/format";
import { useTools } from "@/lib/use-tools";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/chat/shared";
import { Toggle } from "@/components/chat/toggle";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Section } from "@/components/ui/section";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useLatched } from "@/lib/use-latched";
import { Delayed, ListSkeleton, ValueSkeleton } from "@/components/ui/skeleton";
import { ErrorValue, LoadError, LoadNotice } from "@/components/ui/load-error";
import { NoResults } from "@/components/ui/no-results";
import { displayName, informativeTitle, memoPreview } from "@/lib/human-text";

type KindFilter = "all" | AgentMemoryKind;

const KIND_ICON: Record<AgentMemoryKind, LucideIcon> = { summary: MessagesSquare, note: NotebookPen, document: FileText, image: ImageIcon, audio: AudioLines, video: Film, package: Package, file: File };
const KINDS: AgentMemoryKind[] = ["summary", "note", "document", "image", "audio", "video", "package", "file"];
const PAGE = 12;

function recordText(item: AgentMemoryRecord): string {
  if (item.kind === "audio" || item.kind === "video") return parseHeard(item.content).lines.map((l) => l.text).join(" ");
  if (item.kind === "package") return item.content.split("\n").slice(1).join(", ");
  if (item.kind === "summary" || item.kind === "note") return item.content;
  return "";
}

function sentCount(stats: DataStats): number {
  return stats.documents + stats.images + stats.audio + stats.videos + stats.packages + stats.files;
}

function memoryCount(stats: DataStats | null): number {
  return stats ? stats.summaries + stats.notes + sentCount(stats) : 0;
}

export function useDataStats() {
  const [stats, setStats] = useState<DataStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    api
      .dataStats()
      .then((next) => {
        setStats(next);
        setError(null);
      })
      .catch((err) => setError(toBackendError(err).message));
  }, []);
  useEffect(() => {
    refresh();
    let cancelled = false;
    const offs: (() => void)[] = [];
    for (const subscribe of [() => api.onAgentMemoryChanged(refresh), () => api.onDataReset(refresh), () => api.onTasksChanged(refresh), () => api.onTriggersChanged(refresh)]) {
      subscribe()
        .then((fn) => (cancelled ? fn() : offs.push(fn)))
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
      offs.forEach((fn) => fn());
    };
  }, [refresh]);
  return { stats, error, refresh, setStats };
}

function RecordDialog({ item: current, onClose, onSaved, onForget }: { item: AgentMemoryRecord | null; onClose: () => void; onSaved: (r: AgentMemoryRecord) => void; onForget: (r: AgentMemoryRecord) => void }) {
  const L = t.account.memory;
  const item = useLatched(current);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setEditing(false);
    setDraft(item?.content ?? "");
    setError(null);
  }, [item]);
  if (!item) return null;
  const Icon = KIND_ICON[item.kind];
  const editable = item.kind === "note" || item.kind === "summary";
  const save = async () => {
    setSaving(true);
    try {
      onSaved(await api.agentMemoryEdit(item.id, draft));
      setEditing(false);
      setError(null);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open={current !== null} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="w-[min(94vw,40rem)]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
              <Icon className="size-3.5" />
            </span>
            {L.kinds[item.kind]}
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            <span>{formatDateTime(item.lastMessageAt ?? item.createdAt)}</span>
            {item.speaker && (
              <span className="flex items-center gap-1">
                <UserRound className="size-3.5" /> {L.with(item.speaker)}
              </span>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {editing ? (
            <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={Math.min(16, Math.max(6, draft.split("\n").length + 1))} aria-label={L.editLabel} autoFocus />
          ) : (
            <p className="text-[13.5px] leading-6 whitespace-pre-wrap text-foreground/90 [overflow-wrap:anywhere]">{recordText(item) || L.fileOnly}</p>
          )}
          {error && <ErrorNote>{error}</ErrorNote>}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => onForget(item)} disabled={saving}>
            <Trash2 /> {L.forget}
          </Button>
          <div className="flex items-center gap-2">
            {editing ? (
              <>
                <Button variant="ghost" onClick={() => setEditing(false)} disabled={saving}>
                  {t.common.cancel}
                </Button>
                <Button onClick={() => void save()} disabled={saving || !draft.trim() || draft === item.content}>
                  {saving && <Loader2 className="animate-spin" />} {L.save}
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={onClose}>
                  {L.close}
                </Button>
                {editable && (
                  <Button variant="outline" onClick={() => setEditing(true)}>
                    <Pencil /> {L.correct}
                  </Button>
                )}
              </>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MemoryRow({ item, onOpen }: { item: AgentMemoryRecord; onOpen: () => void }) {
  const L = t.account.memory;
  const Icon = KIND_ICON[item.kind];
  const headline = informativeTitle(item.title, [item.speaker]) ?? memoPreview(item.content) ?? L.untitled;
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/40">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-1 text-[13.5px] leading-5 text-foreground/90">{headline}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11.5px] text-muted-foreground tabular-nums">
            <span>{L.kinds[item.kind]}</span>
            <span>{formatDateTime(item.lastMessageAt ?? item.createdAt)}</span>
            {item.speaker && (
              <span className="flex items-center gap-1">
                <UserRound className="size-3" /> {L.with(displayName(item.speaker))}
              </span>
            )}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
      </button>
    </li>
  );
}

export type AfterPageKey = "memories" | "experiences" | "people" | "writings";
const AFTER_PAGES: AfterPageKey[] = ["memories", "experiences", "people", "writings"];

export function MemorySection({ stats, onChanged, onOpenAfter }: { stats: DataStats | null; onChanged: () => void; onOpenAfter?: (page: AfterPageKey) => void }) {
  const L = t.account.memory;
  const tools = useTools();
  const memory = tools.servers?.find((s) => s.id === "memory") ?? null;
  const [kind, setKind] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<AgentMemoryRecord[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [opened, setOpened] = useState<AgentMemoryRecord | null>(null);
  const [removing, setRemoving] = useState<AgentMemoryRecord | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    return api
      .agentMemoryPage(kind === "all" ? null : kind, query, (page - 1) * PAGE, PAGE)
      .then((result) => {
        setItems(result.items);
        setTotal(result.total);
        setError(null);
      })
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => setLoading(false));
  }, [kind, query, page]);

  useEffect(() => setPage(1), [kind, query]);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), query ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [load, query, stats]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE));
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const counts: Record<KindFilter, number> = stats
    ? { all: memoryCount(stats), summary: stats.summaries, note: stats.notes, document: stats.documents, image: stats.images, audio: stats.audio, video: stats.videos, package: stats.packages, file: stats.files }
    : { all: 0, summary: 0, note: 0, document: 0, image: 0, audio: 0, video: 0, package: 0, file: 0 };
  const first = (page - 1) * PAGE + 1;
  const last = Math.min(total, page * PAGE);

  return (
    <Section title={L.title} description={L.description}>
      {memory && (
        <div className="flex items-center justify-between gap-6 border-b border-border/50 pb-4">
          <div className="min-w-0 space-y-1">
            <Text variant="label">{L.use}</Text>
            <Text variant="caption">{memory.enabled ? L.useOn : L.useOff}</Text>
          </div>
          <Toggle checked={memory.enabled} onChange={(on) => void tools.setEnabled("memory", on)} label={L.use} hideLabel />
        </div>
      )}
      {onOpenAfter && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-border/50 py-4">
          <Text variant="caption" className="mr-1">
            {L.afterLinks}
          </Text>
          {AFTER_PAGES.map((key) => (
            <Button key={key} variant="outline" size="sm" onClick={() => onOpenAfter(key)} className="gap-1.5">
              {t.shell.nav[key]}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-4">
        <SearchField value={query} onChange={setQuery} placeholder={L.search} label={L.search} className="min-w-0 flex-1 basis-64" />
        <Select aria-label={L.filter} value={kind} onChange={(e) => setKind(e.target.value as KindFilter)} className="w-48">
          {(["all", ...KINDS] as KindFilter[]).map((value) => (
            <option key={value} value={value}>
              {stats ? `${L.filters[value]} (${formatInteger(counts[value])})` : L.filters[value]}
            </option>
          ))}
        </Select>
      </div>
      {error && items !== null && <LoadNotice title={L.refreshFailed} detail={error} onRetry={() => void load()} className="mt-3" />}
      <div className="mt-3 overflow-hidden rounded-xl bg-background/30 ring-1 ring-inset ring-border/60">
        <div className="flex max-h-[456px] min-h-[180px] flex-col overflow-y-auto scrollbar-thin">
          {items === null && error ? (
            <LoadError compact title={L.loadFailed} detail={error} onRetry={() => void load()} />
          ) : items === null ? (
            <Delayed>
              <ListSkeleton rows={4} lines={2} className="p-1" />
            </Delayed>
          ) : items.length === 0 && (query || kind !== "all") ? (
            <NoResults compact noun={t.common.nouns.record} total={stats ? memoryCount(stats) : undefined} filtered={kind !== "all"} onClear={() => { setQuery(""); setKind("all"); }} />
          ) : items.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-8 text-center">
              <BookHeart className="size-6 text-muted-foreground/60" />
              <p className="text-[13px] text-foreground/80">{L.empty}</p>
              {!query && kind === "all" && <p className="text-[12px] text-muted-foreground">{L.emptyHint}</p>}
            </div>
          ) : (
            <ul className={cn("divide-y divide-border/40 transition-opacity", loading && "opacity-60")}>
              {items.map((item) => (
                <MemoryRow key={item.id} item={item} onOpen={() => setOpened(item)} />
              ))}
            </ul>
          )}
        </div>
        <div className="flex h-12 items-center justify-between gap-3 border-t border-border/50 px-4 max-md:h-auto max-md:flex-col max-md:items-center max-md:gap-2 max-md:py-2.5">
          <span className="text-[12px] text-muted-foreground tabular-nums">{items === null ? (error ? <ErrorValue /> : <ValueSkeleton className="w-24" />) : total > 0 ? L.range(formatInteger(first), formatInteger(last), formatInteger(total)) : ""}</span>
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
        </div>
      </div>
      <RecordDialog
        item={opened}
        onClose={() => setOpened(null)}
        onSaved={(r) => {
          setOpened(r);
          setItems((list) => list?.map((x) => (x.id === r.id ? r : x)) ?? null);
        }}
        onForget={(r) => setRemoving(r)}
      />
      <AlertDialog open={removing !== null} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{L.forgetTitle}</AlertDialogTitle>
            <AlertDialogDescription>{L.forgetBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive-deep text-white hover:bg-destructive-deep/90"
              onClick={() => {
                const target = removing;
                setRemoving(null);
                if (!target) return;
                api
                  .agentMemoryRemove(target.id)
                  .then(() => {
                    setOpened(null);
                    onChanged();
                    void load();
                  })
                  .catch((err) => setError(toBackendError(err).message));
              }}
            >
              {L.forget}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

const CLEAR_ROWS: { scope: Exclude<DataScope, "all">; icon: LucideIcon; count: (s: DataStats) => number }[] = [
  { scope: "memory", icon: BookHeart, count: (s) => s.summaries + s.notes },
  { scope: "sent", icon: Inbox, count: sentCount },
  { scope: "chats", icon: MessagesSquare, count: (s) => s.sessions },
  { scope: "artifacts", icon: PenLine, count: (s) => s.artifacts + (s.drawings ?? 0) + (s.songs ?? 0) },
  { scope: "tasks", icon: ListChecks, count: (s) => s.tasks },
  { scope: "triggers", icon: AlarmClock, count: (s) => s.triggers },
];

function ConfirmClear({ scope, stats, onClose, onDone }: { scope: DataScope | null; stats: DataStats | null; onClose: () => void; onDone: (stats: DataStats) => void }) {
  const L = t.account.cleanup;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setBusy(false);
    setError(null);
  }, [scope]);
  if (!scope) return null;
  const copy = L.confirm[scope];
  const run = async () => {
    setBusy(true);
    try {
      onDone(await api.dataClear(scope));
      onClose();
    } catch (err) {
      setError(toBackendError(err).message);
      setBusy(false);
    }
  };
  return (
    <AlertDialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy.title}</AlertDialogTitle>
          <AlertDialogDescription>{copy.body(stats ?? ({} as DataStats))}</AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-3 text-[12.5px] leading-5 sm:grid-cols-2">
          <div className="rounded-lg bg-destructive/[0.06] px-3 py-2.5 ring-1 ring-inset ring-destructive/20">
            <p className="font-medium text-destructive">{L.removes}</p>
            <ul className="mt-1 space-y-0.5 text-foreground/80">
              {L.lists[scope].removes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-lg bg-background/50 px-3 py-2.5 ring-1 ring-inset ring-border/60">
            <p className="font-medium text-foreground/90">{L.keeps}</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {L.lists[scope].keeps.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive-deep text-white hover:bg-destructive-deep/90"
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              void run();
            }}
          >
            {busy && <Loader2 className="animate-spin" />} {copy.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CleanupSection({ stats, error, onDone }: { stats: DataStats | null; error: string | null; onDone: (stats: DataStats) => void }) {
  const L = t.account.cleanup;
  const [clearing, setClearing] = useState<DataScope | null>(null);
  const anything = stats ? CLEAR_ROWS.some((r) => r.count(stats) > 0) : false;
  return (
    <Section title={L.title} description={L.description}>
      {error && <ErrorNote>{error}</ErrorNote>}
      {CLEAR_ROWS.map(({ scope, icon: Icon, count }) => {
        const n = stats ? count(stats) : null;
        return (
          <div key={scope} className="flex items-center justify-between gap-6 border-b border-border/50 py-4 first:pt-0 max-md:flex-col max-md:items-stretch max-md:gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-accent/60 text-muted-foreground ring-1 ring-inset ring-border/60">
                <Icon className="size-4" />
              </span>
              <div className="min-w-0 space-y-1">
                <Text variant="label">{L.rows[scope].title}</Text>
                <Text variant="caption">{L.rows[scope].note}</Text>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-4 max-md:justify-between max-md:pl-11">
              <span className="text-[13px] text-muted-foreground tabular-nums">{n === null ? "—" : L.count(scope, n)}</span>
              <Button variant="outline" size="sm" className="w-24 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setClearing(scope)} disabled={!n}>
                <Trash2 /> {L.delete}
              </Button>
            </div>
          </div>
        );
      })}
      <div className="flex items-center justify-between gap-6 pt-5 max-md:flex-col max-md:items-stretch max-md:gap-3">
        <div className="min-w-0 space-y-1">
          <Text variant="label">{L.rows.all.title}</Text>
          <Text variant="caption">{anything || !stats ? L.rows.all.note : L.nothing}</Text>
        </div>
        <Button variant="destructive" className="shrink-0" onClick={() => setClearing("all")} disabled={!anything}>
          <Trash2 /> {L.confirm.all.action}
        </Button>
      </div>
      <ConfirmClear scope={clearing} stats={stats} onClose={() => setClearing(null)} onDone={onDone} />
    </Section>
  );
}
