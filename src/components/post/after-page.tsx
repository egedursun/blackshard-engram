import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ChevronDown, Plus } from "lucide-react";

import { api, toBackendError, type Experience, type ExperienceSegment, type ExperienceSpeaker, type PersonRecord, type PostCounts, type PostItem, type PostKind, type PostSort, type PostSourceFilter } from "@/lib/api";
import { Dialogue } from "@/components/experience/dialogue";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { SubTabs } from "@/components/ui/sub-tabs";
import { Select } from "@/components/ui/select";
import { DetailSkeleton, ListSkeleton } from "@/components/ui/skeleton";
import { Text } from "@/components/ui/typography";
import { ListToolbar } from "@/components/list-toolbar";
import { OpensDetail, SplitPage } from "@/components/layout/page";
import { ConfirmDialog } from "@/components/writing-editor/editor-dialogs";
import { useToday } from "@/pages/memories/dates";
import { useIsPhone } from "@/lib/use-phone";

import { ForgottenDialog } from "./forgotten-dialog";
import { FORM_WIDTH, PostForm, WhenControl } from "./post-form";
import { DetailHeader, RecordAvatar, RecordHeader, dated, dayLabel, rowLead, rowText, rowWho, shortDate } from "./post-meta";
import { displayName, sourceTag } from "@/lib/human-text";
import { LoadError } from "@/components/ui/load-error";

export { headline } from "./post-meta";

export const PAGE_SIZE = 20;
const NEW = "new";
const OWNER = "\u0001owner";

export interface AfterProps {
  kinds: PostKind[];
  people: PersonRecord[];
  birthDate?: string | null;
  onOpenChat?: (sessionId: string) => void;
  onOpenArchive?: (artifactId: string) => void;
  onOpenSnapshot?: (personId: string) => void;
  initialKey?: string | null;
}

interface ListState {
  items: PostItem[];
  total: number;
}

function Row({ item, active, onSelect }: { item: PostItem; active: boolean; onSelect: (key: string) => void }) {
  const who = rowWho(item);
  const lead = rowLead(item);
  const text = rowText(item);
  return (
    <li>
      <button
        type="button"
        role="option"
        aria-selected={active}
        onClick={() => onSelect(item.key)}
        className={cn("group relative flex w-full cursor-pointer items-start gap-3 px-3.5 py-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", active ? "bg-accent" : "hover:bg-accent/50")}
      >
        {active && <span className="absolute inset-y-3 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
        <RecordAvatar item={item} className="mt-0.5 size-8 text-[12px]" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex items-baseline gap-2">
            <span className="max-w-[72%] shrink-0 truncate text-[13.5px] font-medium text-foreground">{who}</span>
            <span className="min-w-0 truncate text-[11.5px] text-muted-foreground">
              {sourceTag(item)}
              {item.sessionGone && <span className="text-muted-foreground/80"> · {t.post.meta.sessionGone}</span>}
            </span>
            <span className="ml-auto shrink-0 pl-1 text-[12px] text-muted-foreground">{shortDate(item)}</span>
          </span>
          {(lead || text) && (
            <span className={cn("line-clamp-2 text-[13px] leading-5 break-words", active ? "text-foreground/85" : "text-muted-foreground")}>
              {lead && <span className="font-medium text-foreground/90">{lead}</span>}
              {lead && text ? " · " : null}
              {text}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

const LINE = /^\[(\d{1,2}):(\d{2})\]\s([^:]+):\s?(.*)$/;

export function conversation(item: PostItem): { experience: Experience; segments: ExperienceSegment[] } {
  const rows: { label: string; isSelf: boolean; at: number; text: string }[] = [];
  if (item.segments?.length) {
    for (const s of item.segments) {
      const d = new Date(s.atMs);
      rows.push({ label: s.isSelf ? s.label : displayName(s.label, item.speaker), isSelf: s.isSelf, at: (d.getHours() * 60 + d.getMinutes()) * 60_000, text: s.text });
    }
  } else {
    for (const line of (item.transcript ?? "").split("\n")) {
      const m = LINE.exec(line);
      if (m) rows.push({ label: displayName(m[3].trim(), item.speaker), isSelf: false, at: (Number(m[1]) * 60 + Number(m[2])) * 60_000, text: m[4] });
      else if (rows.length && line.trim()) rows[rows.length - 1].text += `\n${line}`;
    }
  }
  const labels = [...new Set(rows.map((r) => r.label))];
  const speakers: ExperienceSpeaker[] = labels.map((label) => {
    const self = rows.some((r) => r.label === label && r.isSelf);
    return { key: label, name: label, label, personId: null, isSelf: self, automatic: false, segments: rows.filter((r) => r.label === label).length, speakMs: 0, hasVoice: false };
  });
  const segments: ExperienceSegment[] = rows.map((r, i) => ({ seq: i, startMs: r.at, endMs: r.at, speaker: r.label, text: r.text }));
  const experience: Experience = {
    id: item.id,
    occurredOn: item.occurredOn ?? "",
    startTime: "00:00",
    source: "text",
    sourceName: null,
    hasAudio: false,
    durationMs: 0,
    status: "processing",
    stage: null,
    processedMs: 0,
    error: null,
    wordCount: item.wordCount,
    segmentCount: segments.length,
    preview: null,
    speakers,
    photoCount: 0,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
  return { experience, segments };
}

function Transcript({ item }: { item: PostItem }) {
  const [open, setOpen] = useState(false);
  const F = t.post.fields;
  const { experience, segments } = useMemo(() => conversation(item), [item]);
  const long = segments.length > 12;
  return (
    <section className={cn(FORM_WIDTH, "space-y-3 border-t border-border/60 pt-6")} aria-label={F.transcript}>
      <div className="flex items-center justify-between gap-3">
        <Text as="h3" variant="h3">
          {F.transcript} <span className="text-[12px] font-normal text-muted-foreground tabular-nums">· {t.experiences.dialogue.lineCount(segments.length)}</span>
        </Text>
        {long && (
          <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? F.transcriptLess : F.transcriptMore}
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
          </Button>
        )}
      </div>
      {segments.length > 0 ? (
        <div className={cn(long && !open && "max-h-80 overflow-hidden [mask-image:linear-gradient(to_bottom,black_70%,transparent)]")}>
          <Dialogue readOnly selfName={F.clone} experience={experience} segments={segments} loading={false} processing={false} activeSeq={null} playing={false} onSeek={null} onChanged={() => undefined} onReload={() => undefined} />
        </div>
      ) : (
        <Text variant="small">{F.noTranscript}</Text>
      )}
    </section>
  );
}

function AddButton({ label, pressed, onClick, className }: { label: string; pressed?: boolean; onClick: () => void; className?: string }) {
  return (
    <OpensDetail>
      <Button variant="outline" onClick={onClick} aria-pressed={pressed} aria-label={label} title={label} className={cn("shrink-0", pressed && "bg-accent ring-brand-violet/40", className)}>
        <Plus /> {t.post.list.add}
      </Button>
    </OpensDetail>
  );
}

const LIST_FADE = "[mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]";

function countOf(c: PostCounts, kind: PostKind): number {
  return { memory: c.memories, writing: c.writings, anecdote: c.anecdotes, person: c.people, experience: c.experiences }[kind];
}

export function AfterPage({ kinds, people, birthDate = null, onOpenChat, onOpenArchive, onOpenSnapshot, initialKey = null }: AfterProps) {
  const today = useToday();
  const phone = useIsPhone();
  const [dock, setDock] = useState<HTMLDivElement | null>(null);
  const [kind, setKind] = useState<PostKind>(kinds[0]);
  const K = t.post.kinds[kind];
  const L = t.post.list;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<PostSort>("newest");
  const [who, setWho] = useState("");
  const [source, setSource] = useState<PostSourceFilter | "">("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListState | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [speakers, setSpeakers] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(initialKey);
  const [detail, setDetail] = useState<PostItem | null>(null);
  const [removing, setRemoving] = useState(false);
  const [forgotten, setForgotten] = useState(false);
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [forgottenCount, setForgottenCount] = useState(0);
  const [counts, setCounts] = useState<PostCounts | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const turn = useRef(0);

  const filtersActive = query.trim() !== "" || who !== "" || source !== "";

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const speaker = who && who !== OWNER ? who : null;
    const from: PostSourceFilter | null = who === OWNER ? "owner" : source || null;
    try {
      const next = await api.postPage(kind, query, (page - 1) * PAGE_SIZE, PAGE_SIZE, { sort, speaker, source: from });
      if (mine !== turn.current) return;
      setData(next);
      setFailed(null);
    } catch (err) {
      if (mine === turn.current) setFailed(toBackendError(err).message);
    }
    void api.postSpeakers(kind).then((list) => mine === turn.current && setSpeakers(list), () => undefined);
    void api.postForgotten(0, 1).then((f) => mine === turn.current && setForgottenCount(f.total), () => undefined);
    if (kinds.length > 1) void api.postCounts().then((c) => mine === turn.current && setCounts(c), () => undefined);
  }, [kind, kinds.length, query, page, sort, who, source]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let live = true;
    void api.onPostChanged(() => void load()).then((off) => {
      if (live) stop = off;
      else off();
    });
    return () => {
      live = false;
      stop?.();
    };
  }, [load]);

  useEffect(() => {
    if (!selected || selected === NEW) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetail((now) => (now?.key === selected ? now : null));
    void api.postGet(selected).then(
      (item) => {
        if (!live) return;
        setDetail(item);
        if (item.key !== selected) setSelected(item.key);
      },
      () => {
        if (!live) return;
        setGone((now) => new Set(now).add(selected));
        setSelected(null);
      },
    );
    return () => {
      live = false;
    };
  }, [selected]);

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const items = data?.items ?? [];
  const empty = data !== null && data.total === 0 && !filtersActive;
  const first = data?.items.find((i) => !gone.has(i.key))?.key ?? null;
  const showNew = selected === NEW || (selected === null && !phone && data !== null && first === null);

  useEffect(() => {
    if (!phone && selected === null && first !== null) setSelected(first);
  }, [phone, selected, first]);

  function resetPage<T>(set: (v: T) => void) {
    return (v: T) => {
      set(v);
      setPage(1);
    };
  }

  function changeKind(next: PostKind) {
    setKind(next);
    setSelected(null);
    setPage(1);
    setWho("");
    setSource("");
  }

  async function remove() {
    if (!detail) return;
    try {
      await api.postRemove(detail.key);
      setSelected(null);
      await load();
    } catch (err) {
      setActionError(toBackendError(err).message);
    }
  }

  async function changeWhen(item: PostItem, spec: string) {
    try {
      setDetail(await api.postUpdate(item.key, { kind: item.kind, body: item.body, when: spec }));
      await load();
    } catch (err) {
      setActionError(toBackendError(err).message);
    }
  }

  const newLabel = K.newTitle;
  const few = (data?.total ?? 0) <= 5 && !filtersActive && sort === "newest" && page === 1;
  const status = failed || empty || !data ? "\u00a0" : K.count(data.total);

  const forgottenRow = (frame: string) => (
    <button type="button" onClick={() => setForgotten(true)} className={cn("flex w-full cursor-pointer items-center gap-2 px-3.5 py-2.5 text-left text-[12.5px] text-muted-foreground outline-none transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", frame)}>
      <Archive className="size-3.5 shrink-0" aria-hidden="true" />
      {L.forgotten(forgottenCount)}
    </button>
  );

  const aside = (
    <>
      {kinds.length > 1 && <SubTabs value={kind} onChange={changeKind} label={t.post.kesit.after} tabs={kinds.map((k) => ({ value: k, label: t.post.kinds[k].title, count: counts ? countOf(counts, k) : undefined }))} />}
      <ListToolbar
        action={<AddButton label={newLabel} pressed={showNew} onClick={() => setSelected(NEW)} />}
        query={query}
        onQueryChange={resetPage(setQuery)}
        placeholder={L.search}
        searchLabel={L.searchLabel}
        sort={few ? undefined : { value: sort, options: (["newest", "oldest"] as const).map((key) => ({ key, label: L.sorts[key] })), onChange: resetPage(setSort), label: L.sort }}
        filters={few ? undefined : {
          active: (who ? 1 : 0) + (source ? 1 : 0),
          children: (
            <div className="grid grid-cols-1 gap-2">
              <label className="space-y-1">
                <span className="block text-[11.5px] text-muted-foreground">{L.who}</span>
                <Select aria-label={L.who} value={who} onChange={(e) => resetPage(setWho)(e.target.value)} className="h-9 text-[13px]">
                  <option value="">{L.whoAll}</option>
                  <option value={OWNER}>{L.whoOwner}</option>
                  {speakers.map((s) => (
                    <option key={s} value={s}>
                      {displayName(s)}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="space-y-1">
                <span className="block text-[11.5px] text-muted-foreground">{L.source}</span>
                <Select aria-label={L.source} value={source} onChange={(e) => resetPage(setSource)(e.target.value as PostSourceFilter | "")} className="h-9 text-[13px]">
                  <option value="">{L.sourceAll}</option>
                  {(["chat", "owner", "gone"] as const).map((s) => (
                    <option key={s} value={s}>
                      {L.sources[s]}
                    </option>
                  ))}
                </Select>
              </label>
            </div>
          ),
        }}
        status={status}
        onClear={filtersActive ? () => {
          setQuery("");
          setWho("");
          setSource("");
          setPage(1);
        } : null}
      />
      <div className={cn("-mx-2 min-h-0 overflow-y-auto px-2 pb-4 scrollbar-thin", LIST_FADE)}>
        {failed ? (
          <LoadError compact title={L.error} detail={failed} onRetry={() => void load()} />
        ) : !data ? (
          <ListSkeleton />
        ) : empty ? (
          <div className="flex flex-col items-start gap-3 rounded-xl px-3.5 py-5 ring-1 ring-inset ring-border/60">
            <Text as="h3" variant="h3">
              {K.emptyTitle}
            </Text>
            <Text variant="small">{K.emptyBody}</Text>
            {phone && <AddButton label={newLabel} onClick={() => setSelected(NEW)} />}
          </div>
        ) : items.length === 0 ? (
          <Text variant="small" className="py-8 text-center">
            {L.noMatches}
          </Text>
        ) : (
          <div className="overflow-hidden rounded-xl bg-card/30 ring-1 ring-inset ring-border/60">
            <ul className="divide-y divide-border/50" role="listbox" aria-label={K.title}>
              {items.map((item) => (
                <Row key={item.key} item={item} active={selected === item.key} onSelect={setSelected} />
              ))}
            </ul>
            {forgottenRow("border-t border-border/50")}
          </div>
        )}
        {!failed && data !== null && items.length === 0 && forgottenRow("mt-2 rounded-xl ring-1 ring-inset ring-border/60")}
      </div>
      {pageCount > 1 && (
        <div className="flex shrink-0 items-center border-t border-border/60 pt-2">
          <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />
        </div>
      )}
    </>
  );

  const main = showNew ? (
    <div className="space-y-6">
      <RecordHeader title={newLabel} purpose={K.purpose} />
      <PostForm
        dock={dock}
        key={`new-${kind}`}
        kind={kind}
        item={null}
        people={people}
        birthDate={birthDate}
        today={today}
        onSaved={(item) => void load().then(() => setSelected(item.key))}
        onCancel={() => setSelected(null)}
      />
    </div>
  ) : selected && detail ? (
    <div className="space-y-6">
      <DetailHeader
        item={detail}
        title={dated(detail.kind) ? (dayLabel(detail) ?? undefined) : undefined}
        onOpenChat={onOpenChat}
        action={dated(detail.kind) ? <WhenControl value={detail.dateSpec} birthDate={birthDate} today={today} busy={false} onChange={(spec) => void changeWhen(detail, spec)} /> : undefined}
      />
      <PostForm dock={dock} key={detail.key} kind={kind} item={detail} people={people} birthDate={birthDate} today={today} onSaved={(item) => setDetail(item)} onCancel={() => undefined} onRemove={() => setRemoving(true)} onOpenArchive={onOpenArchive} onOpenSnapshot={onOpenSnapshot} />
      {detail.kind === "experience" && <Transcript item={detail} />}
    </div>
  ) : selected ? (
    <DetailSkeleton fields={kind === "person" ? ["w-full", "w-[280px]", "w-full"] : dated(kind) ? ["w-[240px]", "w-full h-44"] : ["w-full", "w-full h-44"]} />
  ) : data ? (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
      <Text variant="small">{L.pickPhone}</Text>
      <AddButton label={newLabel} onClick={() => setSelected(NEW)} />
    </div>
  ) : (
    <DetailSkeleton />
  );

  return (
    <SplitPage fade footer={<div ref={setDock} />} title={t.post.kinds[kinds[0]].title} description={K.description} mainKey={selected ? `${kind}:${selected}` : "none"} aside={aside}>
      {actionError && (
        <Alert tone="destructive" onDismiss={() => setActionError(null)} className={cn(FORM_WIDTH, "mb-5")}>
          {actionError}
        </Alert>
      )}
      {main}
      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={t.post.actions.removeTitle} body={t.post.actions.removeBody} confirmLabel={t.post.actions.remove} onConfirm={() => void remove()} />
      <ForgottenDialog open={forgotten} onOpenChange={setForgotten} />
    </SplitPage>
  );
}
