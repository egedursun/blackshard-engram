import { useState, type KeyboardEvent } from "react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Brain, Check, ChevronDown, CircleDot, Compass, Heart, History, Loader2, Pencil, Plus, Repeat, SlidersHorizontal, Telescope, Trash2, type LucideIcon } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type InnerDraft, type InnerKind, type InnerState, type ProactiveView } from "@/lib/api";
import { LOCAL_RULES as LR } from "@/lib/rules.generated";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/chat/shared";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useFloatingContainer } from "@/components/ui/floating-layer";
import { Segmented } from "@/components/ui/segmented";
import { Textarea } from "@/components/ui/textarea";
import { Tip } from "@/components/ui/tip";

const KINDS: InnerKind[] = ["thought", "feeling", "intent", "curiosity", "action"];

const LOOK: Record<InnerKind, { icon: LucideIcon; tone: string }> = {
  thought: { icon: Brain, tone: "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/30" },
  feeling: { icon: Heart, tone: "bg-brand-pink/10 text-brand-pink ring-brand-pink/30" },
  intent: { icon: Compass, tone: "bg-brand-violet/12 text-brand-lavender ring-brand-violet/35" },
  curiosity: { icon: Telescope, tone: "bg-warning/10 text-warning ring-warning/30" },
  action: { icon: History, tone: "bg-success/10 text-success ring-success/30" },
};

const length = (text: string) => Array.from(text).length;

function KindMark({ kind, small }: { kind: InnerKind; small?: boolean }) {
  const { icon: Icon, tone } = LOOK[kind];
  return (
    <span aria-hidden="true" className={cn("grid shrink-0 place-items-center ring-1 ring-inset", small ? "size-6 rounded-md" : "size-8 rounded-lg", tone)}>
      <Icon className={small ? "size-3.5" : "size-4"} />
    </span>
  );
}

function KindPicker({ value, onChange }: { value: InnerKind; onChange: (kind: InnerKind) => void }) {
  const L = t.automation.proactive.inner;
  const container = useFloatingContainer();
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <button
          type="button"
          aria-label={`${L.kindLabel}: ${L.kinds[value]}`}
          className="flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-input pr-2.5 pl-1.5 text-[13px] font-medium text-foreground ring-1 ring-border ring-inset outline-none transition-[box-shadow] hover:ring-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:ring-ring"
        >
          <KindMark kind={value} small />
          {L.kinds[value]}
          <ChevronDown aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </button>
      </Menu.Trigger>
      <Menu.Portal container={container}>
        <Menu.Content align="start" sideOffset={6} collisionPadding={12} className="z-[150] w-72 max-w-[calc(100vw-2rem)] rounded-xl bg-popover p-1.5 shadow-lg ring-1 ring-border/70 outline-none">
          <Menu.RadioGroup value={value} onValueChange={(v) => onChange(v as InnerKind)}>
            {KINDS.map((kind) => (
              <Menu.RadioItem
                key={kind}
                value={kind}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 outline-none select-none data-[highlighted]:bg-accent/70 data-[state=checked]:bg-brand-violet/[0.08]"
              >
                <KindMark kind={kind} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-medium text-foreground">{L.kinds[kind]}</span>
                  <span className="block text-[11.5px] leading-4 text-muted-foreground">{L.kindHints[kind]}</span>
                </span>
                <Menu.ItemIndicator>
                  <Check className="size-4 text-brand-lavender" />
                </Menu.ItemIndicator>
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

function Editor({ start, fresh, onSave, onCancel }: { start: InnerDraft; fresh: boolean; onSave: (draft: InnerDraft) => Promise<void>; onCancel: () => void }) {
  const L = t.automation.proactive.inner;
  const [draft, setDraft] = useState<InnerDraft>(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const used = length(draft.text);
  const near = used >= LR.innerStateChars * 0.9;
  const [wakesText, setWakesText] = useState(String(start.wakes ?? 1));
  const counted = draft.wakes !== null;
  const wakesValid = !counted || (Number.isInteger(draft.wakes) && (draft.wakes ?? 0) >= 1 && (draft.wakes ?? 0) <= LR.innerStateWakes);
  const ready = draft.text.trim().length > 0 && used <= LR.innerStateChars && wakesValid && !busy;
  const setWakes = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, String(LR.innerStateWakes).length);
    setWakesText(digits);
    setDraft({ ...draft, wakes: digits === "" ? 0 : Number(digits) });
  };

  const submit = () => {
    if (!ready) return;
    setBusy(true);
    setError(null);
    onSave({ ...draft, text: draft.text.trim() })
      .catch((err) => setError(toBackendError(err).message))
      .finally(() => setBusy(false));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    }
  };

  return (
    <div className="rounded-xl bg-card/60 p-3.5 shadow-sm ring-1 ring-brand-violet/35 ring-inset">
      <p className="mb-3 text-[12px] font-medium text-muted-foreground">{fresh ? L.adding : L.editing}</p>
      <div className="flex flex-wrap items-center gap-2">
        <KindPicker value={draft.kind} onChange={(kind) => setDraft({ ...draft, kind })} />
        <Segmented
          label={L.lifetimeLabel}
          value={counted ? "count" : "repeat"}
          options={[
            { value: "count", label: L.lifetimes.count },
            { value: "repeat", label: L.lifetimes.repeat },
          ]}
          onChange={(v) => setDraft({ ...draft, wakes: v === "count" ? Number(wakesText) || 1 : null })}
        />
        {counted && (
          <label className="flex h-9 items-center gap-2 text-[12.5px] text-muted-foreground">
            {L.wakesLabel}
            <Input
              inputMode="numeric"
              aria-label={L.wakesLabel}
              aria-invalid={!wakesValid}
              value={wakesText}
              onChange={(e) => setWakes(e.target.value)}
              onBlur={() => wakesText === "" && setWakes("1")}
              className="h-9 w-20 text-center tabular-nums"
            />
          </label>
        )}
      </div>
      <p className="mt-2 text-[11.5px] leading-4 text-muted-foreground">{counted ? L.lifetimeHints.count : L.lifetimeHints.repeat}</p>
      {!wakesValid && <p className="mt-1 text-[11.5px] text-warning">{L.wakesRange}</p>}
      <div className="relative mt-3">
        <Textarea
          autoFocus
          aria-label={L.textLabel}
          placeholder={L.placeholders[draft.kind]}
          value={draft.text}
          onChange={(e) => setDraft({ ...draft, text: Array.from(e.target.value).slice(0, LR.innerStateChars).join("") })}
          onKeyDown={onKeyDown}
          className="min-h-28 resize-y px-3.5 pt-2.5 pb-7 text-[13.5px] leading-6"
        />
        <span aria-live="polite" className={cn("pointer-events-none absolute right-3 bottom-2 text-[11px] tabular-nums", near ? "text-warning" : "text-muted-foreground/80")}>
          {L.chars(used)}
        </span>
      </div>
      {used >= LR.innerStateChars && <p className="mt-1.5 text-[11.5px] text-warning">{L.tooLong}</p>}
      {error && (
        <div className="mt-2">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>
          {t.common.cancel}
        </Button>
        <Button size="sm" onClick={submit} disabled={!ready}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} {fresh ? L.create : t.common.save}
        </Button>
      </div>
    </div>
  );
}

function Item({ item, onEdit, onDelete }: { item: InnerState; onEdit: () => void; onDelete: () => void }) {
  const L = t.automation.proactive.inner;
  const Life = item.wakes !== null ? CircleDot : Repeat;
  return (
    <div className="group flex gap-3 rounded-xl bg-muted/15 px-3.5 py-3 ring-1 ring-border/60 ring-inset transition-[box-shadow] hover:ring-border">
      <KindMark kind={item.kind} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[12.5px] font-medium text-foreground">{L.kinds[item.kind]}</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-foreground/[0.05] px-2 py-0.5 text-[11px] text-muted-foreground ring-1 ring-border/60 ring-inset">
            <Life aria-hidden="true" className="size-3" />
            {item.wakes !== null ? L.wakesLeft(item.wakes) : L.lifetimes.repeat}
          </span>
        </div>
        <p className="mt-1 text-[13px] leading-5 whitespace-pre-wrap text-foreground/85 [overflow-wrap:anywhere]">{item.text}</p>
      </div>
      <div className="-mt-0.5 -mr-1 flex shrink-0 items-start gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
        <Tip content={L.edit}>
          <Button size="icon-sm" variant="ghost" aria-label={L.edit} onClick={onEdit}>
            <Pencil />
          </Button>
        </Tip>
        <Tip content={L.delete}>
          <Button size="icon-sm" variant="ghost" aria-label={L.delete} onClick={onDelete} className="hover:bg-destructive/10 hover:text-destructive">
            <Trash2 />
          </Button>
        </Tip>
      </div>
    </div>
  );
}

function InnerStates({ name, items, onView }: { name: string; items: InnerState[]; onView: (view: ProactiveView) => void }) {
  const L = t.automation.proactive.inner;
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [deleting, setDeleting] = useState<InnerState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const full = items.length >= LR.innerStates;

  const save = async (draft: InnerDraft) => {
    const view = editing === "new" || editing === null ? await api.innerAdd(draft) : await api.innerEdit(editing, draft);
    onView(view);
    setEditing(null);
  };

  const remove = (item: InnerState) => {
    api
      .innerDelete(item.id)
      .then((view) => {
        onView(view);
        setError(null);
        if (editing === item.id) setEditing(null);
      })
      .catch((err) => setError(toBackendError(err).message));
  };

  return (
    <div className="space-y-3 px-3 pt-1 pb-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[13.5px] font-semibold text-foreground">{L.title}</h3>
          <p className="mt-0.5 max-w-[68ch] text-[12px] leading-5 text-muted-foreground">{L.hint(name)}</p>
        </div>
        <span
          className={cn(
            "mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ring-1 ring-inset",
            full ? "bg-warning/10 text-warning ring-warning/25" : "bg-foreground/[0.04] text-muted-foreground ring-border/70",
          )}
        >
          {L.count(items.length)}
        </span>
      </div>
      {items.length === 0 && editing !== "new" && (
        <p className="rounded-xl px-4 py-5 text-center text-[12.5px] leading-5 text-muted-foreground ring-1 ring-border/70 ring-inset [background-image:repeating-linear-gradient(135deg,transparent_0_10px,color-mix(in_oklab,var(--foreground)_3%,transparent)_10px_11px)]">
          {L.empty}
        </p>
      )}
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id}>
              {editing === item.id ? (
                <Editor start={{ kind: item.kind, text: item.text, wakes: item.wakes }} fresh={false} onSave={save} onCancel={() => setEditing(null)} />
              ) : (
                <Item item={item} onEdit={() => setEditing(item.id)} onDelete={() => setDeleting(item)} />
              )}
            </li>
          ))}
        </ul>
      )}
      {editing === "new" ? (
        <Editor start={{ kind: "thought", text: "", wakes: null }} fresh onSave={save} onCancel={() => setEditing(null)} />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" variant="tinted" onClick={() => setEditing("new")} disabled={full}>
            <Plus /> {L.add}
          </Button>
          {full && <span className="text-[11.5px] text-muted-foreground">{L.full}</span>}
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{L.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{L.deleteBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive-deep text-white hover:bg-destructive-deep/90"
              onClick={() => {
                if (deleting) remove(deleting);
                setDeleting(null);
              }}
            >
              {L.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function Advanced({ name, items, onView }: { name: string; items: InnerState[]; onView: (view: ProactiveView) => void }) {
  const L = t.automation.proactive.inner;
  return (
    <div className="border-t border-border/50 py-2">
      <Accordion type="single" collapsible className="-mx-3">
        <AccordionItem value="advanced" className="border-b-0">
          <AccordionTrigger className="items-center">
            <span className="flex min-w-0 flex-1 items-center gap-3">
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted/40 text-muted-foreground ring-1 ring-border/70 ring-inset">
                <SlidersHorizontal className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] font-medium text-foreground">{L.advanced}</span>
                <span className="block text-[12px] leading-5 text-muted-foreground">{L.advancedHint}</span>
              </span>
              {items.length > 0 && (
                <span className="flex shrink-0 items-center gap-1">
                  {KINDS.filter((k) => items.some((i) => i.kind === k)).map((k) => (
                    <KindMark key={k} kind={k} small />
                  ))}
                </span>
              )}
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <InnerStates name={name} items={items} onView={onView} />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
