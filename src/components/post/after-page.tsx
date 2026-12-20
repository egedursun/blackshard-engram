import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Archive, CalendarDays, Link2, Loader2, MessageSquare, Plus, Save, ShieldCheck, Trash2, UserRound } from "lucide-react";

import { CLOSENESS, ROLES, WRITING_CATEGORIES, api, toBackendError, type PersonRecord, type PostInput, type PostItem, type PostKind, type Rol, type WritingCategory, type Yakinlik } from "@/lib/api";
import { formatDateTime, formatMemoryDate, formatRelative } from "@/lib/format";
import { whenLabel } from "@/lib/memory-when";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/typography";
import { ListToolbar } from "@/components/list-toolbar";
import { OpensDetail, SplitPage } from "@/components/layout/page";
import { ConfirmDialog } from "@/components/writing-editor/editor-dialogs";

export const PAGE_SIZE = 20;
const NEW = "new";
const PIECE_CATEGORIES = WRITING_CATEGORIES.filter((c) => c !== "not");

export interface AfterProps {
  kinds: PostKind[];
  people: PersonRecord[];
  onOpenChat?: (sessionId: string) => void;
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="block text-[12.5px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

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

function dayOf(item: PostItem): string | null {
  return item.dateFrom ?? item.occurredOn ?? null;
}

function actorLabel(actor: string): string {
  const A = t.post.provenance.actors;
  if (actor.startsWith("subagent:")) return A.subagent;
  return (A as Record<string, string>)[actor] ?? A.clone;
}

export function Provenance({ item, onOpenChat }: { item: PostItem; onOpenChat?: (sessionId: string) => void }) {
  const P = t.post.provenance;
  const owner = item.source === "owner";
  return (
    <section aria-label={P.title} className="space-y-2 rounded-xl bg-muted/30 p-3.5 ring-1 ring-inset ring-border/60">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={owner ? "violet" : "cyan"}>{P.sources[item.source] ?? item.source}</Badge>
        {!owner && item.actor !== "auto" && item.actor !== "migration" && <Badge variant="outline">{actorLabel(item.actor)}</Badge>}
        <Badge variant="outline" className="gap-1">
          <UserRound className="size-3" aria-hidden="true" />
          {item.speaker ? P.with(item.speaker) : P.nobody}
        </Badge>
        {item.sessionGone && <Badge variant="warning">{P.sessionGone}</Badge>}
        {item.sessionId && !item.sessionGone && onOpenChat && (
          <Button variant="ghost" size="sm" onClick={() => onOpenChat(item.sessionId as string)} className="h-6 gap-1 px-2 text-[12px]">
            <MessageSquare className="size-3.5" /> {P.openChat}
          </Button>
        )}
      </div>
      <p className="flex items-start gap-1.5 text-[12px] leading-5 text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
        {item.speaker ? P.personHint(item.speaker) : P.nobodyHint}
      </p>
      <p className="text-[12px] leading-5 text-muted-foreground tabular-nums">
        {item.ownerEditedAt && !owner ? P.edited(formatRelative(item.ownerEditedAt)) : P.added(formatDateTime(item.createdAt))}
      </p>
    </section>
  );
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

type Draft = PostInput & { mode: "engram" | "new" };

function draftOf(kind: PostKind, item: PostItem | null): Draft {
  if (!item) return { kind, mode: "engram", body: "", title: "", when: null, category: kind === "writing" ? "not" : null };
  return {
    kind,
    mode: item.personId ? "engram" : "new",
    body: item.kind === "experience" ? null : item.body,
    title: item.title,
    when: item.dateSpec ?? item.occurredOn,
    category: item.category,
    personId: item.personId,
    name: item.name,
    relation: item.relation,
    rol: item.rol,
    yakinlik: item.yakinlik,
    jobTitle: item.jobTitle,
    organization: item.organization,
    tellerPersonId: item.tellerPersonId,
    tellerName: item.tellerName,
    summary: item.summary,
  };
}

function PostForm({ kind, item, people, onSaved, onRemove }: { kind: PostKind; item: PostItem | null; people: PersonRecord[]; onSaved: (item: PostItem) => void; onRemove?: () => void }) {
  const F = t.post.fields;
  const [draft, setDraft] = useState<Draft>(() => draftOf(kind, item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const patch = (next: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setSaved(false);
    setDirty(true);
  };
  const version = item?.updatedAt;
  useEffect(() => {
    if (!dirty) setDraft(draftOf(kind, item));
  }, [version]);
  const piece = item?.artifactId != null;
  const engramPerson = people.find((p) => p.id === draft.personId) ?? null;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const input: PostInput = { ...draft, kind: draft.kind };
      if (kind === "person" && draft.mode === "new") input.personId = null;
      if (kind === "person" && draft.mode === "engram") input.name = null;
      const next = item ? await api.postUpdate(item.key, input) : await api.postAdd(input);
      setSaved(true);
      setDirty(false);
      onSaved(next);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  const ready = (() => {
    switch (kind) {
      case "person":
        return draft.mode === "engram" ? Boolean(draft.personId) : Boolean(draft.name?.trim());
      case "experience":
        return Boolean(draft.summary?.trim());
      case "anecdote":
        return Boolean(draft.body?.trim()) && Boolean(draft.tellerPersonId || draft.tellerName?.trim());
      case "writing":
        return piece || Boolean(draft.body?.trim());
      default:
        return Boolean(draft.body?.trim());
    }
  })();

  const peopleOptions = people.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
      {p.relation ? ` · ${p.relation}` : ""}
    </option>
  ));

  return (
    <div className="space-y-5">
      {error && (
        <Alert tone="destructive" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}
      {(kind === "memory" || kind === "anecdote" || (kind === "experience" && !item)) && (
        <div className="max-w-xs space-y-1.5">
          <span className="block text-[12.5px] font-medium text-muted-foreground">{F.when}</span>
          <DateField label={F.when} value={draft.when && DAY_RE.test(draft.when) ? draft.when : ""} onChange={(v) => patch({ when: v || null })} clearable disabled={busy} />
          {draft.when && !DAY_RE.test(draft.when) && <p className="text-[12px] text-muted-foreground">{F.whenCurrent(whenLabel(draft.when))}</p>}
        </div>
      )}
      {kind === "person" && (
        <div className="space-y-4">
          {!item && (
            <Segmented
              value={draft.mode}
              onChange={(mode) => patch({ mode })}
              label={F.person}
              options={[
                { value: "engram", label: F.engramPerson },
                { value: "new", label: F.newPerson },
              ]}
            />
          )}
          {draft.mode === "engram" ? (
            <Field label={F.person}>
              <Select value={draft.personId ?? ""} onChange={(e) => patch({ personId: e.target.value || null })} disabled={busy || Boolean(item)}>
                <option value="">{F.pickPerson}</option>
                {peopleOptions}
              </Select>
            </Field>
          ) : (
            <Field label={F.name}>
              <Input value={draft.name ?? ""} onChange={(e) => patch({ name: e.target.value })} maxLength={120} disabled={busy} />
            </Field>
          )}
          {engramPerson && (
            <p className="text-[12px] leading-5 text-muted-foreground">
              {F.overrides} {[engramPerson.relation, engramPerson.rol && t.people.roles[engramPerson.rol], engramPerson.yakinlik && t.people.closeness[engramPerson.yakinlik], engramPerson.title, engramPerson.organization].filter(Boolean).join(" · ") || "—"}
            </p>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label={F.relation}>
              <Input value={draft.relation ?? ""} onChange={(e) => patch({ relation: e.target.value || null })} placeholder={F.relationPlaceholder} maxLength={80} disabled={busy} />
            </Field>
            <Field label={F.rol}>
              <Select value={draft.rol ?? ""} onChange={(e) => patch({ rol: (e.target.value || null) as Rol | null })} disabled={busy}>
                <option value="">{F.unset}</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t.people.roles[r]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={F.yakinlik}>
              <Select value={draft.yakinlik ?? ""} onChange={(e) => patch({ yakinlik: (e.target.value || null) as Yakinlik | null })} disabled={busy}>
                <option value="">{F.unset}</option>
                {CLOSENESS.map((c) => (
                  <option key={c} value={c}>
                    {t.people.closeness[c]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={F.jobTitle}>
              <Input value={draft.jobTitle ?? ""} onChange={(e) => patch({ jobTitle: e.target.value || null })} maxLength={120} disabled={busy} />
            </Field>
            <Field label={F.organization} className="md:col-span-2">
              <Input value={draft.organization ?? ""} onChange={(e) => patch({ organization: e.target.value || null })} maxLength={120} disabled={busy} />
            </Field>
          </div>
        </div>
      )}
      {kind === "anecdote" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={F.teller}>
            <Select value={draft.tellerPersonId ?? ""} onChange={(e) => patch({ tellerPersonId: e.target.value || null })} disabled={busy || Boolean(item)}>
              <option value="">{F.someoneElse}</option>
              {peopleOptions}
            </Select>
          </Field>
          {!draft.tellerPersonId && (
            <Field label={F.tellerName}>
              <Input value={draft.tellerName ?? ""} onChange={(e) => patch({ tellerName: e.target.value })} maxLength={120} disabled={busy || Boolean(item)} />
            </Field>
          )}
        </div>
      )}
      {(kind === "writing" || kind === "experience") && (
        <Field label={F.title}>
          <Input value={draft.title ?? ""} onChange={(e) => patch({ title: e.target.value || null })} maxLength={kind === "writing" ? 300 : 200} disabled={busy} />
        </Field>
      )}
      {kind === "writing" && (
        <Field label={F.category}>
          <Select value={draft.category ?? ""} onChange={(e) => patch({ category: (e.target.value || null) as WritingCategory | null })} disabled={busy}>
            {piece && !draft.category && <option value="">{F.uncategorized}</option>}
            {(piece ? PIECE_CATEGORIES : WRITING_CATEGORIES).map((c) => (
              <option key={c} value={c}>
                {t.writings.categories[c].label}
              </option>
            ))}
          </Select>
          {piece && !item?.category && <span className="block pt-1 text-[12px] text-muted-foreground">{F.uncategorizedHint}</span>}
        </Field>
      )}
      {kind === "experience" ? (
        <Field label={F.summary}>
          <Textarea value={draft.summary ?? ""} onChange={(e) => patch({ summary: e.target.value })} disabled={busy} className="min-h-40 rounded-xl bg-input px-4 py-3 text-[14px] leading-6" />
        </Field>
      ) : piece ? (
        <div className="space-y-2">
          <p className="flex items-start gap-2 text-[12.5px] leading-5 text-muted-foreground">
            <Archive className="mt-0.5 size-3.5 shrink-0 text-brand-cyan" aria-hidden="true" /> {F.fromPiece}
          </p>
          <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-input px-4 py-3 font-sans text-[14px] leading-6 text-foreground/85 scrollbar-thin">{item?.body || item?.transcript || ""}</pre>
        </div>
      ) : (
        <Field label={kind === "person" ? F.note : F.body}>
          <Textarea value={draft.body ?? ""} onChange={(e) => patch({ body: e.target.value })} placeholder={kind === "person" ? F.notePlaceholder : F.bodyPlaceholder} disabled={busy} className="min-h-40 rounded-xl bg-input px-4 py-3 text-[14px] leading-6" />
        </Field>
      )}
      <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-4 max-md:flex-col-reverse max-md:items-stretch">
        {onRemove ? (
          <Button variant="ghost" onClick={onRemove} disabled={busy} className="text-destructive hover:text-destructive">
            <Trash2 /> {t.post.actions.remove}
          </Button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-3 max-md:justify-end">
          {saved && <span className="text-[12.5px] text-success">{t.post.actions.saved}</span>}
          <Button onClick={() => void save()} disabled={busy || !ready}>
            {busy ? <Loader2 className="animate-spin" /> : <Save />} {busy ? t.post.actions.saving : t.post.actions.save}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Transcript({ item }: { item: PostItem }) {
  return (
    <section className="space-y-2">
      <Text variant="label">{t.post.fields.transcript}</Text>
      {item.transcript ? (
        <pre className="max-h-[28rem] overflow-y-auto whitespace-pre-wrap rounded-xl bg-muted/30 px-4 py-3 font-sans text-[13.5px] leading-6 text-foreground/85 ring-1 ring-inset ring-border/60 scrollbar-thin">{item.transcript}</pre>
      ) : (
        <Text variant="small">{t.post.fields.noTranscript}</Text>
      )}
    </section>
  );
}

export function ForgottenDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: { recordKey: string; summary: string; speaker: string | null; actor: string; forgottenAt: number }[]; total: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    void api.postForgotten((page - 1) * PAGE_SIZE, PAGE_SIZE).then((next) => live && setData(next)).catch(() => live && setData({ items: [], total: 0 }));
    return () => {
      live = false;
    };
  }, [open, page]);
  const F = t.post.forgotten;
  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <div className="space-y-4">
          <div className="space-y-1">
            <Text variant="h2">{F.title}</Text>
            <Text variant="small">{F.description}</Text>
          </div>
          {data && data.items.length === 0 ? (
            <Text variant="small" className="py-6 text-center">
              {F.empty}
            </Text>
          ) : (
            <ul className="max-h-96 space-y-2 overflow-y-auto scrollbar-thin">
              {(data?.items ?? []).map((f) => (
                <li key={`${f.recordKey}-${f.forgottenAt}`} className="space-y-1 rounded-lg bg-muted/30 px-3 py-2 ring-1 ring-inset ring-border/60">
                  <p className="line-clamp-2 text-[13px] text-foreground/85">{f.summary}</p>
                  <p className="text-[11.5px] text-muted-foreground tabular-nums">
                    {f.actor === "owner" ? F.by.owner : F.by.clone} · {f.speaker ? t.post.provenance.with(f.speaker) : t.post.provenance.nobody} · {formatDateTime(f.forgottenAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {pageCount > 1 && <Pagination page={page} pageCount={pageCount} onPageChange={setPage} />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AfterPage({ kinds, people, onOpenChat }: AfterProps) {
  const [kind, setKind] = useState<PostKind>(kinds[0]);
  const K = t.post.kinds[kind];
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: PostItem[]; total: number } | null>(null);
  const [selected, setSelected] = useState<string>(NEW);
  const [detail, setDetail] = useState<PostItem | null>(null);
  const [removing, setRemoving] = useState(false);
  const [forgotten, setForgotten] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await api.postPage(kind, query, (page - 1) * PAGE_SIZE, PAGE_SIZE);
      if (mine === turn.current) setData(next);
    } catch (err) {
      if (mine === turn.current) setError(toBackendError(err).message);
    }
  }, [kind, query, page]);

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
    if (selected === NEW) {
      setDetail(null);
      return;
    }
    let live = true;
    void api.postGet(selected).then((item) => live && setDetail(item)).catch(() => live && setSelected(NEW));
    return () => {
      live = false;
    };
  }, [selected]);

  const pageCount = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE));
  const items = data?.items ?? [];
  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  function changeKind(next: PostKind) {
    setKind(next);
    setSelected(NEW);
    setPage(1);
  }

  async function remove() {
    if (!detail) return;
    try {
      await api.postRemove(detail.key);
      setSelected(NEW);
      await load();
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  const aside = (
    <>
      {kinds.length > 1 && <Segmented value={kind} onChange={changeKind} label={t.post.kesit.after} options={kinds.map((k) => ({ value: k, label: t.post.kinds[k].title }))} className="w-full" />}
      <ListToolbar
        action={
          <OpensDetail>
            <Button variant={selected === NEW ? "secondary" : "default"} onClick={() => setSelected(NEW)} aria-pressed={selected === NEW} aria-label={t.post.actions.newTitle(K.one)} title={t.post.actions.newTitle(K.one)} className="shrink-0">
              <Plus /> {t.post.list.add}
            </Button>
          </OpensDetail>
        }
        query={query}
        onQueryChange={(v) => {
          setQuery(v);
          setPage(1);
        }}
        placeholder={t.post.list.search}
        searchLabel={t.post.list.searchLabel}
        status={data ? t.post.list.count(data.total) : t.post.list.loading}
        onClear={query ? () => setQuery("") : null}
      />
      <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-2 scrollbar-thin">
        {data && items.length === 0 ? (
          <Text variant="small" className="py-8 text-center">
            {query ? t.post.list.noMatches : K.empty}
          </Text>
        ) : (
          <ul className="space-y-1" role="listbox" aria-label={K.title}>
            {items.map((item) => {
              const day = dayOf(item);
              const person = item.personId ? peopleById.get(item.personId) : null;
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={selected === item.key}
                    onClick={() => setSelected(item.key)}
                    className={cn("w-full cursor-pointer space-y-1 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring", selected === item.key && "bg-accent/70")}
                  >
                    <span className="line-clamp-2 block text-[13.5px] leading-5 text-foreground/90">{headline(item)}</span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted-foreground tabular-nums">
                      {day && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="size-3" aria-hidden="true" />
                          {item.dateSpec ? whenLabel(item.dateSpec) : formatMemoryDate(day)}
                        </span>
                      )}
                      <span>{item.source === "owner" ? t.post.provenance.sources.owner : item.speaker ? t.post.provenance.with(item.speaker) : t.post.provenance.nobody}</span>
                      {item.kind === "writing" && item.category && <span>{t.writings.categories[item.category].label}</span>}
                      {person && (
                        <span className="inline-flex items-center gap-1">
                          <Link2 className="size-3" aria-hidden="true" />
                          {person.name}
                        </span>
                      )}
                      {item.sessionGone && <span className="text-warning">{t.post.provenance.sessionGone}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {pageCount > 1 && <Pagination page={page} pageCount={pageCount} onPageChange={setPage} className="shrink-0 border-t border-border/60 pt-2" />}
      <div className="flex items-center justify-end border-t border-border/60 pt-3">
        <Button variant="ghost" size="sm" onClick={() => setForgotten(true)} className="text-[12.5px]">
          <Archive /> {t.post.list.forgotten}
        </Button>
      </div>
    </>
  );

  const titleOf = selected === NEW ? t.post.actions.newTitle(K.one) : detail ? headline(detail) : t.post.list.loading;

  return (
    <SplitPage title={t.post.kinds[kinds[0]].title} description={K.description} mainKey={`${kind}:${selected}`} aside={aside}>
      <div className="space-y-6">
        {error && (
          <Alert tone="destructive" onDismiss={() => setError(null)}>
            {error}
          </Alert>
        )}
        <header className="space-y-2 pt-2">
          <Text variant="caption">{K.one}</Text>
          <Text as="h2" variant="question" className="line-clamp-3">
            {titleOf}
          </Text>
        </header>
        {selected !== NEW && detail && <Provenance item={detail} onOpenChat={onOpenChat} />}
        {selected === NEW ? (
          <PostForm key={`new-${kind}`} kind={kind} item={null} people={people} onSaved={(item) => void load().then(() => setSelected(item.key))} />
        ) : detail ? (
          <>
            <PostForm key={detail.key} kind={kind} item={detail} people={people} onSaved={(item) => setDetail(item)} onRemove={() => setRemoving(true)} />
            {detail.kind === "experience" && <Transcript item={detail} />}
          </>
        ) : (
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        )}
      </div>
      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={t.post.actions.removeTitle} body={t.post.actions.removeBody} confirmLabel={t.post.actions.remove} onConfirm={() => void remove()} />
      <ForgottenDialog open={forgotten} onOpenChange={setForgotten} />
    </SplitPage>
  );
}
