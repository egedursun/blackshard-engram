import { useEffect, useState } from "react";
import { ArrowUpRight, CalendarDays, Pencil, Plus, Save, ShieldCheck } from "lucide-react";
import { parseMemo } from "@/lib/human-text";
import { MemoView } from "./memo-view";

import { WRITING_CATEGORIES, api, toBackendError, type PersonRecord, type PostInput, type PostItem, type PostKind, type WritingCategory } from "@/lib/api";
import { t } from "@/i18n";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SaveBar, isSaveShortcut } from "@/components/ui/save-bar";
import { DateField } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { WhenDialog } from "@/pages/memories/when-dialog";

import { Field, PersonFields, type PersonDraft } from "./post-fields";
import { humanWhen, visibility } from "./post-meta";

export const FORM_WIDTH = "max-w-[680px]";
const NARROW = "w-full max-w-[280px]";
const PIECE_CATEGORIES = WRITING_CATEGORIES.filter((c) => c !== "not");
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TEXTAREA = "min-h-44 rounded-xl bg-input px-4 py-3 text-[14px] leading-6";

type Draft = PostInput;

function draftOf(kind: PostKind, item: PostItem | null): Draft {
  if (!item) return { kind, body: "", title: null, when: null, category: kind === "writing" ? "not" : null, personId: null, name: null, relation: null, rol: null, yakinlik: null, jobTitle: null, organization: null, tellerPersonId: null, tellerName: null, summary: "" };
  return {
    kind,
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

function missing(kind: PostKind, draft: Draft, piece: boolean, short = false): string | null {
  const N = short ? t.post.fields.needShort : t.post.fields.need;
  const has = (v: string | null | undefined) => Boolean(v?.trim());
  switch (kind) {
    case "person":
      return draft.personId || has(draft.name) ? null : N.person;
    case "experience":
      return has(draft.summary) ? null : N.summary;
    case "anecdote":
      if (!has(draft.body)) return N.body;
      return draft.tellerPersonId || has(draft.tellerName) ? null : N.teller;
    case "writing":
      return piece || has(draft.body) ? null : N.body;
    default:
      return has(draft.body) ? null : N.body;
  }
}

export interface FormProps {
  kind: PostKind;
  item: PostItem | null;
  people: PersonRecord[];
  birthDate: string | null;
  today: string;
  onSaved: (item: PostItem) => void;
  onCancel: () => void;
  onRemove?: () => void;
  onOpenArchive?: (artifactId: string) => void;
  onOpenSnapshot?: (personId: string) => void;
  dock?: HTMLElement | null;
}

export function WhenControl({ value, birthDate, today, busy, onChange, label }: { value: string | null; birthDate: string | null; today: string; busy: boolean; onChange: (spec: string) => void; label?: boolean }) {
  const [open, setOpen] = useState(false);
  const F = t.post.fields;
  const shown = value ?? today;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        {label && <span className="text-[15px] font-medium text-foreground tabular-nums">{humanWhen(shown)}</span>}
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} disabled={busy || !birthDate} className="gap-2">
          <CalendarDays className="text-brand-cyan" /> {F.changeWhen}
        </Button>
      </div>
      {birthDate && <WhenDialog open={open} onOpenChange={setOpen} value={shown} birthDate={birthDate} today={today} onSubmit={(spec) => onChange(spec)} />}
    </>
  );
}

export function PostForm({ kind, item, people, birthDate, today, onSaved, onCancel, onRemove, onOpenArchive, onOpenSnapshot, dock = null }: FormProps) {
  const F = t.post.fields;
  const A = t.post.actions;
  const [draft, setDraft] = useState<Draft>(() => draftOf(kind, item));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const version = item?.updatedAt;
  useEffect(() => {
    if (!dirty) setDraft(draftOf(kind, item));
  }, [version]);

  const patch = (next: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...next }));
    setDirty(true);
  };
  const piece = item?.artifactId != null;
  const [editingSummary, setEditingSummary] = useState(false);
  const memo = kind === "experience" && item ? parseMemo(draft.summary) : null;
  const linked = people.find((p) => p.id === draft.personId) ?? null;
  const why = missing(kind, draft, piece);
  const whyShort = missing(kind, draft, piece, true);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const input: PostInput = { ...draft, kind };
      if (kind === "person") input.name = draft.personId ? null : draft.name;
      if (kind === "anecdote" && draft.tellerPersonId) input.tellerName = null;
      const next = item ? await api.postUpdate(item.key, input) : await api.postAdd(input);
      setDirty(false);
      onSaved(next);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setDraft(draftOf(kind, item));
    setDirty(false);
    setError(null);
    onCancel();
  }

  const peopleOptions = people.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
      {p.relation ? ` · ${p.relation}` : ""}
    </option>
  ));

  const body = (label: string, placeholder: string, optional = false) => (
    <Field label={label} optional={optional}>
      <Textarea value={draft.body ?? ""} onChange={(e) => patch({ body: e.target.value })} placeholder={placeholder} disabled={busy} className={TEXTAREA} />
    </Field>
  );

  const when = (dated: boolean) =>
    dated &&
    !item && (
      <Field label={F.when} hint={F.whenHint}>
        <WhenControl value={draft.when ?? null} birthDate={birthDate} today={today} busy={busy} onChange={(spec) => patch({ when: spec })} label />
      </Field>
    );

  const personDraft: PersonDraft = { relation: draft.relation ?? null, rol: draft.rol ?? null, yakinlik: draft.yakinlik ?? null, jobTitle: draft.jobTitle ?? null, organization: draft.organization ?? null };

  return (
    <div
      className={`${FORM_WIDTH} space-y-6`}
      onKeyDown={(e) => {
        if (!isSaveShortcut(e)) return;
        e.preventDefault();
        if (!busy && why === null && (item === null || dirty)) void save();
      }}
    >
      {error && (
        <Alert tone="destructive" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      {kind === "memory" && (
        <>
          {when(true)}
          {body(F.body, F.bodyPlaceholder)}
        </>
      )}

      {kind === "anecdote" && (
        <>
          {when(true)}
          <div className="grid gap-5 sm:grid-cols-2">
            {item ? (
              <Field label={F.teller}>
                <p className="py-2 text-[14px] text-foreground/90">{people.find((p) => p.id === item.tellerPersonId)?.name ?? item.tellerName ?? "—"}</p>
              </Field>
            ) : (
              <>
                <Field label={F.teller}>
                  <Select value={draft.tellerPersonId ?? ""} onChange={(e) => patch({ tellerPersonId: e.target.value || null })} disabled={busy} className={NARROW}>
                    <option value="">{F.tellerOutside}</option>
                    {peopleOptions}
                  </Select>
                </Field>
                {!draft.tellerPersonId && (
                  <Field label={F.tellerName}>
                    <Input value={draft.tellerName ?? ""} onChange={(e) => patch({ tellerName: e.target.value || null })} maxLength={120} disabled={busy} />
                  </Field>
                )}
              </>
            )}
          </div>
          {body(F.body, F.bodyPlaceholder)}
        </>
      )}

      {kind === "experience" && (
        <>
          {!item && (
            <Field label={F.day} optional>
              <DateField label={F.day} value={draft.when && DAY_RE.test(draft.when) ? draft.when : ""} onChange={(v) => patch({ when: v || null })} max={today} clearable disabled={busy} className={NARROW} />
            </Field>
          )}
          <Field label={F.title} optional>
            <Input value={draft.title ?? ""} onChange={(e) => patch({ title: e.target.value || null })} maxLength={200} disabled={busy} />
          </Field>
          {memo && !editingSummary ? (
            <section aria-label={F.summary} className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12.5px] font-medium text-muted-foreground">{F.summary}</span>
                <Button variant="ghost" size="sm" onClick={() => setEditingSummary(true)} disabled={busy}>
                  <Pencil /> {t.human.editSummary}
                </Button>
              </div>
              <MemoView sections={memo} />
            </section>
          ) : (
            <Field label={F.summary}>
              <Textarea value={draft.summary ?? ""} onChange={(e) => patch({ summary: e.target.value })} placeholder={F.summaryPlaceholder} disabled={busy} className={TEXTAREA} />
            </Field>
          )}
        </>
      )}

      {kind === "writing" && (
        <>
          <Field label={F.title} optional={!piece}>
            <Input value={draft.title ?? ""} onChange={(e) => patch({ title: e.target.value || null })} maxLength={300} disabled={busy} />
          </Field>
          <Field label={F.category} hint={piece && !item?.category ? F.uncategorizedHint : undefined}>
            <Select value={draft.category ?? ""} onChange={(e) => patch({ category: (e.target.value || null) as WritingCategory | null })} disabled={busy} className={NARROW}>
              {piece && !draft.category && <option value="">{F.uncategorized}</option>}
              {(piece ? PIECE_CATEGORIES : WRITING_CATEGORIES).map((c) => (
                <option key={c} value={c}>
                  {t.writings.categories[c].label}
                </option>
              ))}
            </Select>
          </Field>
          {piece ? (
            <section className="space-y-2" aria-label={F.piece}>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12.5px] font-medium text-muted-foreground">{F.piece}</span>
                {onOpenArchive && item?.artifactId && (
                  <button type="button" onClick={() => onOpenArchive(item.artifactId as string)} className="inline-flex cursor-pointer items-center gap-0.5 rounded text-[12.5px] font-medium text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                    {F.openInArchive}
                    <ArrowUpRight className="size-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
              <blockquote className="max-h-96 overflow-y-auto border-l-2 border-brand-violet py-1 pl-4 text-[14px] leading-6 whitespace-pre-wrap text-foreground/85 scrollbar-thin">{item?.body || item?.transcript || ""}</blockquote>
              <p className="text-[12px] leading-5 text-muted-foreground">{F.pieceHint}</p>
            </section>
          ) : (
            body(F.body, F.bodyPlaceholder)
          )}
        </>
      )}

      {kind === "person" && (
        <>
          {item ? (
            linked && (
              <div className="space-y-1.5">
                <span className="block text-[12.5px] font-medium text-muted-foreground">{F.linked}</span>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-foreground/90">
                  <span>
                    {linked.name}
                    {linked.relation ? <span className="text-muted-foreground"> · {linked.relation}</span> : null}
                  </span>
                  {onOpenSnapshot && (
                    <button type="button" onClick={() => onOpenSnapshot(linked.id)} className="inline-flex cursor-pointer items-center gap-0.5 rounded text-[12.5px] font-medium text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                      {F.openInSnapshot}
                      <ArrowUpRight className="size-3.5" aria-hidden="true" />
                    </button>
                  )}
                </p>
              </div>
            )
          ) : (
            <Field label={F.linked} optional hint={F.linkedHint}>
              <Select value={draft.personId ?? ""} onChange={(e) => patch({ personId: e.target.value || null })} disabled={busy} className={NARROW}>
                <option value="">{F.notLinked}</option>
                {peopleOptions}
              </Select>
            </Field>
          )}
          {!draft.personId && (
            <Field label={F.name}>
              <Input value={draft.name ?? ""} onChange={(e) => patch({ name: e.target.value })} maxLength={120} disabled={busy} />
            </Field>
          )}
          <PersonFields draft={personDraft} snapshot={linked} busy={busy} onChange={(next) => patch(next)} />
          <Field label={F.note} optional>
            <Textarea value={draft.body ?? ""} onChange={(e) => patch({ body: e.target.value })} placeholder={F.notePlaceholder} disabled={busy} className="min-h-28 rounded-xl bg-input px-4 py-3 text-[14px] leading-6" />
          </Field>
        </>
      )}

      {!item && (
        <p className="flex items-start gap-1.5 text-[13px] leading-5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
          {visibility(null)}
        </p>
      )}

      <SaveBar
        state={item ? (dirty ? "dirty" : "saved") : why ? "waiting" : "dirty"}
        message={why && (dirty || !item) ? why : item && !dirty ? A.allSaved : A.unsaved}
        short={whyShort && (dirty || !item) ? whyShort : item && !dirty ? A.savedShort : A.unsavedShort}
        shortcut={A.shortcut}
        saveLabel={A.save}
        saveIcon={item ? <Save /> : <Plus />}
        saving={busy}
        canSave={why === null && (item === null || dirty)}
        onSave={() => void save()}
        discardLabel={item ? (dirty ? A.discard : undefined) : A.cancel}
        onDiscard={item ? (dirty ? cancel : undefined) : cancel}
        removeLabel={onRemove ? A.remove : undefined}
        onRemove={onRemove}
        dock={dock}
        className={FORM_WIDTH}
      />
    </div>
  );
}
