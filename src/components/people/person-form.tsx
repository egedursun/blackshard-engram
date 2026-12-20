import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AtSign, CalendarHeart, Camera, Check, ChevronRight, Loader2, MapPin, MessageSquarePlus, Phone, Plus, Save, Trash2, Undo2, X } from "lucide-react";

import { CLOSENESS, ROLES, api, toBackendError, type Rol, type Yakinlik, type AnecdoteDto, type Contact, type ContactKind, type Photo, type PersonDate, type PersonInput, type PersonRecord } from "@/lib/api";
import { EMPTY_PERSON, anecdoteText, cleanInput, monthNames, sameInput, toInput, validDate } from "@/lib/people";
import { whenLabel } from "@/lib/memory-when";
import { formatDateTime, formatMemoryDate } from "@/lib/format";
import { shortcutLabel } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { MetricChip } from "@/components/ui/stat";
import { Textarea } from "@/components/ui/textarea";
import { Text } from "@/components/ui/typography";
import { ConfirmDialog } from "@/components/writing-editor/editor-dialogs";

import { PersonAvatar } from "./person-avatar";
import { SpecterVisibility } from "@/components/specter-visibility";

const CONTACT_ICON: Record<ContactKind, typeof Phone> = { phone: Phone, email: AtSign, address: MapPin };
const IMAGE_TYPES = "image/jpeg,image/png,image/webp";
const ROW_REMOVE =
  "grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const CARD = "overflow-hidden rounded-xl bg-card/40 ring-1 ring-inset ring-border/70";

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="block text-[12.5px] font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

function Block({ title, hint, action, children }: { title: string; hint?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <Text as="h3" variant="h3">
            {title}
          </Text>
          {hint && <Text variant="caption">{hint}</Text>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function EmptyAction({ icon, title, hint, children }: { icon: ReactNode; title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-dashed border-border px-4 py-4">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-violet/10 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">{icon}</span>
        <div className="min-w-0">
          <p className="text-[13.5px] font-medium text-foreground">{title}</p>
          {hint && <p className="text-[12.5px] text-muted-foreground">{hint}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function DateRow({ value, onChange, onRemove, months, disabled }: { value: PersonDate; onChange: (d: PersonDate) => void; onRemove: () => void; months: string[]; disabled: boolean }) {
  const F = t.people.form;
  const invalid = !validDate(value);
  return (
    <div className="flex items-center gap-2 px-3 py-2.5 max-md:flex-wrap">
      <CalendarHeart className="size-4 shrink-0 text-brand-pink" aria-hidden="true" />
      <Input value={value.label} onChange={(e) => onChange({ ...value, label: e.target.value })} placeholder={F.dateLabelPlaceholder} aria-label={F.dateLabel} maxLength={60} disabled={disabled} aria-invalid={!value.label.trim() || undefined} className="h-9 min-w-0 flex-1 text-[13.5px]" />
      <div className="contents max-md:order-2 max-md:flex max-md:basis-full max-md:gap-2 max-md:pl-6">
      <div className="w-[76px] shrink-0">
        <Select value={value.day} onChange={(e) => onChange({ ...value, day: Number(e.target.value) })} aria-label={F.day} disabled={disabled} aria-invalid={invalid || undefined}>
          {Array.from({ length: 31 }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </Select>
      </div>
      <div className="w-36 shrink-0 max-md:w-auto max-md:min-w-0 max-md:flex-1">
        <Select value={value.month} onChange={(e) => onChange({ ...value, month: Number(e.target.value) })} aria-label={F.month} disabled={disabled} aria-invalid={invalid || undefined}>
          {months.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </Select>
      </div>
      <Input
        inputMode="numeric"
        value={value.year ?? ""}
        onChange={(e) => {
          const raw = e.target.value.replace(/\D/g, "").slice(0, 4);
          onChange({ ...value, year: raw ? Number(raw) : null });
        }}
        placeholder={F.year}
        aria-label={F.yearOptional}
        title={F.yearOptional}
        disabled={disabled}
        aria-invalid={(value.year !== null && (value.year < 1800 || value.year > 9999)) || undefined}
        className="h-9 w-20 shrink-0 text-[13.5px] tabular-nums"
      />
      </div>
      <button type="button" onClick={onRemove} disabled={disabled} aria-label={F.remove} title={F.remove} className={ROW_REMOVE}>
        <X className="size-4" />
      </button>
    </div>
  );
}

function ContactRow({ value, onChange, onRemove, disabled }: { value: Contact; onChange: (c: Contact) => void; onRemove: () => void; disabled: boolean }) {
  const F = t.people.form;
  const Icon = CONTACT_ICON[value.kind];
  const address = value.kind === "address";
  return (
    <div className={cn("flex gap-2 px-3 py-2.5", address ? "items-start" : "items-center")}>
      <span className="grid h-9 w-4 shrink-0 place-items-center text-brand-cyan" title={F.kinds[value.kind]}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <Input value={value.label ?? ""} onChange={(e) => onChange({ ...value, label: e.target.value || null })} placeholder={F.contactLabelPlaceholder} aria-label={F.contactLabel} maxLength={40} disabled={disabled} className="h-9 w-36 shrink-0 text-[13px] max-md:w-24" />
      {address ? (
        <Textarea value={value.value} onChange={(e) => onChange({ ...value, value: e.target.value })} placeholder={F.kinds.address} aria-label={F.kinds.address} rows={2} maxLength={500} disabled={disabled} className="min-h-9 min-w-0 flex-1 rounded-lg px-3.5 py-2 text-[13.5px] leading-5" />
      ) : (
        <Input
          type={value.kind === "email" ? "email" : "tel"}
          value={value.value}
          onChange={(e) => onChange({ ...value, value: e.target.value })}
          placeholder={F.kinds[value.kind]}
          aria-label={F.kinds[value.kind]}
          maxLength={500}
          spellCheck={false}
          disabled={disabled}
          className="h-9 min-w-0 flex-1 text-[13.5px]"
        />
      )}
      <button type="button" onClick={onRemove} disabled={disabled} aria-label={F.remove} title={F.remove} className={cn(ROW_REMOVE, address && "mt-0.5")}>
        <X className="size-4" />
      </button>
    </div>
  );
}

function PhotoSlot({ id, name, photo, preview, busy, fresh, onPick, onRemove }: { id: string; name: string; photo: Photo | undefined; preview: string | null; busy: boolean; fresh: boolean; onPick: () => void; onRemove: () => void }) {
  const F = t.people.form;
  const has = Boolean(photo || preview);
  return (
    <div className="group relative shrink-0">
      <button type="button" onClick={onPick} disabled={busy} aria-label={has ? F.changePhotoLabel : F.addPhoto} title={has ? F.changePhotoLabel : F.addPhoto} className="relative block cursor-pointer rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait">
        {preview ? (
          <img src={preview} alt="" className="size-24 rounded-2xl object-cover ring-1 ring-inset ring-white/10" />
        ) : fresh ? (
          <span className="grid size-16 place-items-center rounded-2xl border border-dashed border-border text-muted-foreground transition-colors group-hover:border-brand-lavender/60 group-hover:text-brand-lavender">
            <Camera className="size-5" aria-hidden="true" />
          </span>
        ) : (
          <PersonAvatar id={id} name={name} photo={photo} className="size-24 rounded-2xl text-[30px]" />
        )}
        <span className={cn("pointer-events-none absolute inset-0 grid place-items-center rounded-2xl bg-black/55 text-white transition-opacity", busy ? "opacity-100" : fresh && !has ? "hidden" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}>
          {busy ? (
            <Loader2 className="size-5 animate-spin" />
          ) : (
            <span className="flex flex-col items-center gap-1 text-[11px] font-medium">
              <Camera className="size-5" />
              {has ? F.changePhoto : F.addPhoto}
            </span>
          )}
        </span>
      </button>
      {has && !busy && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={F.removePhotoLabel}
          title={F.removePhotoLabel}
          className="absolute -top-2 -right-2 grid size-7 cursor-pointer place-items-center rounded-full bg-popover text-muted-foreground opacity-0 shadow-md ring-1 ring-border outline-none transition-[opacity,color] group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function PersonForm({
  person,
  photo,
  anecdotes,
  onSaved,
  onDeleted,
  onPhotoChanged,
  onOpenAnecdote,
  onAddAnecdote,
  onDirtyChange,
  onPhotoError,
}: {
  person: PersonRecord | null;
  photo: Photo | undefined;
  anecdotes: AnecdoteDto[];
  onSaved: (person: PersonRecord) => void;
  onDeleted: (id: string) => void;
  onPhotoChanged: (photo: Photo | null, replaced: Photo | undefined) => void;
  onOpenAnecdote: (id: string) => void;
  onAddAnecdote: (personId: string) => void;
  onDirtyChange: (dirty: boolean) => void;
  onPhotoError: (message: string) => void;
}) {
  const F = t.people.form;
  const D = t.people.detail;
  const base = useMemo(() => (person ? toInput(person) : EMPTY_PERSON), [person]);
  const [draft, setDraft] = useState<PersonInput>(base);
  const [shownBase, setShownBase] = useState(base);
  if (shownBase !== base) {
    setShownBase(base);
    setDraft((d) => {
      const next = { ...d } as Record<keyof PersonInput, unknown>;
      for (const key of Object.keys(base) as (keyof PersonInput)[]) {
        if (JSON.stringify(d[key]) === JSON.stringify(shownBase[key])) next[key] = base[key];
      }
      return next as PersonInput;
    });
  }
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const months = useMemo(() => monthNames(), []);

  const cleaned = cleanInput(draft);
  const dirty = !sameInput(cleaned, cleanInput(base)) || pendingPhoto !== null;
  const nameMissing = cleaned.name.length === 0;
  const datesInvalid = cleaned.dates.some((d) => !d.label || !validDate(d));
  const busy = saving || photoBusy;
  const canSave = dirty && !nameMissing && !datesInvalid && !busy;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => {
    if (!pendingPhoto) return setPreview(null);
    const url = URL.createObjectURL(pendingPhoto);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [pendingPhoto]);

  function patch(change: Partial<PersonInput>) {
    setDraft((d) => ({ ...d, ...change }));
  }

  async function save(): Promise<PersonRecord | null> {
    if (!canSave) return person;
    setSaving(true);
    setError(null);
    try {
      const next = person ? await api.personUpdate(person.id, cleaned) : await api.personCreate(cleaned);
      if (pendingPhoto) {
        try {
          onPhotoChanged(await api.personSetPhoto(next.id, pendingPhoto), photo);
        } catch (err) {
          const message = t.people.form.photoFailed(next.name, toBackendError(err).message);
          if (person) setError(message);
          else onPhotoError(message);
        }
        setPendingPhoto(null);
      }
      setDraft(toInput(next));
      onSaved(next);
      return next;
    } catch (err) {
      setError(toBackendError(err).message);
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function addAnecdote() {
    if (!person) return;
    if (dirty && !(await save())) return;
    onAddAnecdote(person.id);
  }

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    if (!person) return setPendingPhoto(file);
    setPhotoBusy(true);
    setError(null);
    try {
      onPhotoChanged(await api.personSetPhoto(person.id, file), photo);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    if (pendingPhoto) return setPendingPhoto(null);
    if (!photo) return;
    setPhotoBusy(true);
    setError(null);
    try {
      await api.deletePhoto(photo.id);
      onPhotoChanged(null, photo);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setPhotoBusy(false);
    }
  }

  async function remove() {
    if (!person) return;
    setSaving(true);
    try {
      await api.personDelete(person.id);
      onDeleted(person.id);
    } catch (err) {
      setError(toBackendError(err).message);
      setSaving(false);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
    }
  }

  const heading = cleaned.name || (person ? person.name : F.newTitle);
  const work = [cleaned.title, cleaned.organization].filter(Boolean).join(" · ");
  const told = person ? anecdotes.filter((a) => a.teller.personId === person.id).sort((a, b) => a.dateFrom.localeCompare(b.dateFrom)) : [];
  const blocked = busy || (dirty && (nameMissing || datesInvalid));
  const addDate = () => patch({ dates: [...draft.dates, { label: draft.dates.length === 0 ? F.dateLabelPlaceholder : "", day: 1, month: 1, year: null }] });
  const addContact = (kind: ContactKind) => patch({ contacts: [...draft.contacts, { kind, label: null, value: "" }] });
  const contactButtons = (variant: "outline" | "ghost") =>
    (["phone", "email", "address"] as const).map((kind) => {
      const Icon = CONTACT_ICON[kind];
      return (
        <Button key={kind} variant={variant} size="sm" onClick={() => addContact(kind)} disabled={busy || draft.contacts.length >= 40}>
          <Icon /> {kind === "phone" ? F.addPhone : kind === "email" ? F.addEmail : F.addAddress}
        </Button>
      );
    });

  return (
    <div className="space-y-8" onKeyDown={onKeyDown}>
      <header className="flex flex-wrap items-start gap-5 pt-2">
        <input ref={fileRef} type="file" accept={IMAGE_TYPES} className="hidden" onChange={(e) => void pickPhoto(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
        <PhotoSlot id={person?.id ?? "new"} name={heading} photo={photo} preview={preview} busy={photoBusy} fresh={!person} onPick={() => fileRef.current?.click()} onRemove={() => void removePhoto()} />
        <div className="min-w-[12rem] flex-1 space-y-2 pt-1">
          {person && <Text variant="caption">{`${D.sources[person.source]} · ${F.added(formatDateTime(person.createdAt))}`}</Text>}
          <Text as="h2" variant="question" className="truncate">
            {heading}
          </Text>
          {(cleaned.relation || cleaned.nickname || work) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {cleaned.relation && <Badge variant="violet">{cleaned.relation}</Badge>}
              {cleaned.nickname && <Badge variant="outline">“{cleaned.nickname}”</Badge>}
              {work && <span className="text-[12.5px] text-muted-foreground">{work}</span>}
            </div>
          )}
        </div>
        {person && (
          <Button variant="outline" size="sm" onClick={() => void addAnecdote()} disabled={blocked} className="mt-1 shrink-0">
            <MessageSquarePlus className="text-brand-cyan" /> {D.toldAdd}
          </Button>
        )}
      </header>

      {person && (
        <div className="flex flex-wrap gap-2">
          <MetricChip label={D.stats.anecdotes} value={told.length} />
          <MetricChip label={D.stats.talks} value={person.experiences > 0 && person.lastTalked ? `${person.experiences} · ${formatMemoryDate(person.lastTalked)}` : person.experiences} />
          {person.hasVoice && (
            <span className="flex items-center gap-1.5 rounded-lg border border-success/30 bg-success/[0.06] px-3 py-2 text-[12px] text-success">
              <Check className="size-3.5" /> {D.stats.voice}
            </span>
          )}
        </div>
      )}

      {error && (
        <Alert tone="destructive" onDismiss={() => setError(null)}>
          {error}
        </Alert>
      )}

      <section className="grid gap-4 md:grid-cols-2">
        <Field label={F.name} className="md:col-span-2">
          <Input autoFocus={!person} value={draft.name} onChange={(e) => patch({ name: e.target.value })} placeholder={F.namePlaceholder} maxLength={120} disabled={busy} aria-invalid={(nameMissing && dirty) || undefined} />
        </Field>
        <Field label={F.relation}>
          <Input value={draft.relation ?? ""} onChange={(e) => patch({ relation: e.target.value || null })} placeholder={F.relationPlaceholder} maxLength={80} disabled={busy} />
        </Field>
        <Field label={F.nickname}>
          <Input value={draft.nickname ?? ""} onChange={(e) => patch({ nickname: e.target.value || null })} placeholder={F.nicknamePlaceholder} maxLength={80} disabled={busy} />
        </Field>
        <Field label={F.rol}>
          <Select value={draft.rol ?? ""} onChange={(e) => patch({ rol: (e.target.value || null) as Rol | null })} disabled={busy}>
            <option value="">{F.axisUnset}</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t.people.roles[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={F.yakinlik}>
          <Select value={draft.yakinlik ?? ""} onChange={(e) => patch({ yakinlik: (e.target.value || null) as Yakinlik | null })} disabled={busy}>
            <option value="">{F.axisUnset}</option>
            {CLOSENESS.map((c) => (
              <option key={c} value={c}>
                {t.people.closeness[c]}
              </option>
            ))}
          </Select>
        </Field>
        <p className="-mt-2 text-[12px] leading-5 text-muted-foreground md:col-span-2">{F.axesHint}</p>
        <Field label={F.title}>
          <Input value={draft.title ?? ""} onChange={(e) => patch({ title: e.target.value || null })} placeholder={F.titlePlaceholder} maxLength={120} disabled={busy} />
        </Field>
        <Field label={F.organization}>
          <Input value={draft.organization ?? ""} onChange={(e) => patch({ organization: e.target.value || null })} placeholder={F.organizationPlaceholder} maxLength={120} disabled={busy} />
        </Field>
        <Field label={F.description} className="md:col-span-2">
          <Textarea value={draft.description ?? ""} onChange={(e) => patch({ description: e.target.value || null })} placeholder={F.descriptionPlaceholder} maxLength={8000} disabled={busy} className="min-h-32 rounded-xl bg-input px-4 py-3 text-[14px] leading-6" />
        </Field>
      </section>

      <Block
        title={F.dates}
        hint={F.datesHint}
        action={
          draft.dates.length > 0 && (
            <Button variant="ghost" size="sm" onClick={addDate} disabled={busy || draft.dates.length >= 20}>
              <Plus /> {F.addDate}
            </Button>
          )
        }
      >
        {draft.dates.length === 0 ? (
          <EmptyAction icon={<CalendarHeart className="size-4" />} title={F.addFirstDate} hint={F.addFirstDateHint}>
            <Button variant="outline" size="sm" onClick={addDate} disabled={busy}>
              <Plus /> {F.addDate}
            </Button>
          </EmptyAction>
        ) : (
          <div className={cn(CARD, "divide-y divide-border/60")}>
            {draft.dates.map((d, i) => (
              <DateRow key={i} value={d} months={months} disabled={busy} onChange={(next) => patch({ dates: draft.dates.map((x, j) => (j === i ? next : x)) })} onRemove={() => patch({ dates: draft.dates.filter((_, j) => j !== i) })} />
            ))}
          </div>
        )}
      </Block>

      <Block title={F.contacts} hint={F.contactsHint} action={draft.contacts.length > 0 && <div className="flex flex-wrap gap-1">{contactButtons("ghost")}</div>}>
        {draft.contacts.length === 0 ? (
          <EmptyAction icon={<Phone className="size-4" />} title={F.addFirstContact}>
            {contactButtons("outline")}
          </EmptyAction>
        ) : (
          <div className={cn(CARD, "divide-y divide-border/60")}>
            {draft.contacts.map((c, i) => (
              <ContactRow key={i} value={c} disabled={busy} onChange={(next) => patch({ contacts: draft.contacts.map((x, j) => (j === i ? next : x)) })} onRemove={() => patch({ contacts: draft.contacts.filter((_, j) => j !== i) })} />
            ))}
          </div>
        )}
      </Block>

      {person && (
        <Block title={D.told}>
          {told.length === 0 ? (
            <EmptyAction icon={<MessageSquarePlus className="size-4" />} title={D.toldEmpty}>
              <Button variant="outline" size="sm" onClick={() => void addAnecdote()} disabled={blocked}>
                <Plus /> {D.toldAdd}
              </Button>
            </EmptyAction>
          ) : (
            <ul className={cn(CARD, "divide-y divide-border/60")}>
              {told.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => onOpenAnecdote(a.id)} className="group flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:bg-accent/40">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12px] text-muted-foreground tabular-nums">{whenLabel(a.when)}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[13.5px] leading-6 text-foreground">{anecdoteText(a) || "…"}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Block>
      )}

      <div className="sticky bottom-0 z-10 -mx-2 bg-gradient-to-t from-background via-background/90 to-transparent px-2 pt-8 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-popover/90 px-4 py-2.5 ring-1 ring-inset ring-border/70 shadow-[0_16px_40px_-20px_rgb(0_0_0/0.9)] backdrop-blur-xl">
          <span className="flex min-w-0 items-center gap-2 text-[12.5px]" aria-live="polite">
            {dirty ? (
              <>
                <span className="size-2 shrink-0 rounded-full bg-warning" />
                <span className="text-warning">{nameMissing ? F.nameRequired : F.unsaved}</span>
              </>
            ) : person ? (
              <>
                <Check className="size-3.5 shrink-0 text-success" />
                <span className="text-muted-foreground">{F.allSaved}</span>
              </>
            ) : (
              <>
                <span className="size-2 shrink-0 rounded-full bg-muted-foreground/50" />
                <span className="text-muted-foreground">{F.nameRequired}</span>
              </>
            )}
            <span className="hidden text-muted-foreground/70 sm:inline">· {F.shortcut(shortcutLabel("S"))}</span>
          </span>
          <div className="flex items-center gap-2">
            {dirty && person && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setDraft(base);
                  setPendingPhoto(null);
                }}
                disabled={busy}
              >
                <Undo2 /> {F.discard}
              </Button>
            )}
            <Button size="sm" onClick={() => void save()} disabled={!canSave}>
              {saving ? <Loader2 className="animate-spin" /> : person ? <Save /> : <Plus />} {person ? F.save : F.create}
            </Button>
          </div>
        </div>
      </div>

      {person && <SpecterVisibility recordKey={`person:${person.id}`} className="border-t border-border pt-5" />}

      {person && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
          <div className="space-y-0.5">
            <Text variant="body" className="font-medium text-foreground">
              {F.deleteHeading}
            </Text>
            <Text variant="small">{F.deleteBody}</Text>
          </div>
          <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)} disabled={busy}>
            <Trash2 /> {F.delete}
          </Button>
        </div>
      )}

      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title={F.deleteConfirmTitle(person?.name ?? "")} body={F.deleteBody} confirmLabel={F.deleteConfirm} onConfirm={() => void remove()} />
    </div>
  );
}
