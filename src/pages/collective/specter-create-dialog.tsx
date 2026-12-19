import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ChevronDown, Loader2, Plus, Shapes, ShieldAlert } from "lucide-react";

import type { SpecterMode, SpecterSchema } from "@/lib/api";
import { locale, t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchField } from "@/components/ui/search-field";
import { Textarea } from "@/components/ui/textarea";
import { Segmented } from "@/components/ui/segmented";
import { ModePicker } from "./specter-mode";
import { localized, useSpecterSchema } from "./use-specters";
import { RULES } from "@/lib/rules.generated";

type Template = "none" | "legacy" | "bond" | "expert" | "probe";
const TEMPLATES: Template[] = ["none", "legacy", "bond", "expert", "probe"];

function Check({ state, label, onChange, size = "md" }: { state: "all" | "some" | "none"; label: string; onChange: (on: boolean) => void; size?: "md" | "sm" }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={state === "all"}
      ref={(el) => {
        if (el) el.indeterminate = state === "some";
      }}
      onChange={(e) => onChange(e.target.checked)}
      className={cn("shrink-0 cursor-pointer accent-[var(--brand-violet)]", size === "md" ? "size-4" : "size-3.5")}
    />
  );
}

function Sections({ schema, chosen, setChosen, query }: { schema: SpecterSchema; chosen: Set<number>; setChosen: (next: Set<number>) => void; query: string }) {
  const C = t.collective.specters.create;
  const [open, setOpen] = useState<Set<string>>(new Set());
  const tag = locale();
  const needle = query.trim().toLocaleLowerCase(tag);
  const shown = schema.sections
    .map((section) => {
      const title = localized(section.title);
      const titleHit = needle !== "" && title.toLocaleLowerCase(tag).includes(needle);
      const fields = needle && !titleHit ? section.fields.filter((f) => localized(f.label).toLocaleLowerCase(tag).includes(needle) || (f.note && localized(f.note).toLocaleLowerCase(tag).includes(needle))) : section.fields;
      return { section, title, fields, expanded: open.has(section.key) || (needle !== "" && !titleHit) };
    })
    .filter((s) => s.fields.length > 0);

  const flip = (ids: number[], on: boolean) => {
    const next = new Set(chosen);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    setChosen(next);
  };

  if (shown.length === 0) return <p className="px-4 py-8 text-center text-[12.5px] text-muted-foreground">{C.noMatch}</p>;

  return (
    <ul className="divide-y divide-border/50">
      {shown.map(({ section, title, fields, expanded }) => {
        const ids = section.fields.map((f) => f.id);
        const count = ids.filter((id) => chosen.has(id)).length;
        const state = count === 0 ? "none" : count === ids.length ? "all" : "some";
        const panel = `specter-section-${section.key}`;
        return (
          <li key={section.key}>
            <div className="flex items-center gap-3 px-4 py-2.5">
              <Check state={state} label={title} onChange={(on) => flip(ids, on)} />
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={panel}
                aria-label={expanded ? C.hideFields(title) : C.showFields(title)}
                onClick={() =>
                  setOpen((o) => {
                    const next = new Set(o);
                    if (next.has(section.key)) next.delete(section.key);
                    else next.add(section.key);
                    return next;
                  })
                }
                className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className={cn("min-w-0 flex-1 truncate text-[13px]", count > 0 ? "font-medium text-foreground" : "text-foreground/80")}>{title}</span>
                <span className={cn("shrink-0 text-[11.5px] tabular-nums", count > 0 ? "text-brand-lavender" : "text-muted-foreground")}>{C.sectionCount(count, ids.length)}</span>
                <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
              </button>
            </div>
            {expanded && (
              <ul id={panel} className="space-y-0.5 pb-2.5 pl-11 pr-4">
                {fields.map((f) => {
                  const label = localized(f.label);
                  return (
                    <li key={f.id}>
                      <label className="flex cursor-pointer items-start gap-2.5 rounded-md px-2 py-1.5 hover:bg-accent/40">
                        <span className="pt-0.5">
                          <Check size="sm" state={chosen.has(f.id) ? "all" : "none"} label={label} onChange={(on) => flip([f.id], on)} />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[12.5px] text-foreground/90">{label}</span>
                          {f.note && <span className="block text-[11.5px] leading-4 text-muted-foreground">{localized(f.note)}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export const ABOUT_MIN = RULES.descriptionMinChars;
export const ABOUT_MAX = RULES.descriptionMaxChars;

export function SpecterCreateDialog({ open, maxName, onClose, onCreate }: { open: boolean; maxName: number; onClose: () => void; onCreate: (name: string, description: string, fields: number[], mode: SpecterMode) => void }) {
  const C = t.collective.specters.create;
  const schema = useSpecterSchema();
  const [name, setName] = useState("");
  const [about, setAbout] = useState("");
  const [template, setTemplate] = useState<Template>("none");
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<SpecterMode>("soft");
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const action = useAction();
  const { clear } = action;
  const total = useMemo(() => schema?.sections.reduce((n, s) => n + s.fields.length, 0) ?? 0, [schema]);

  useEffect(() => {
    if (!open) return;
    setName("");
    setAbout("");
    setTemplate("none");
    setChosen(new Set());
    setMode("soft");
    setQuery("");
    setProblem(null);
    clear();
  }, [open, clear]);

  function pick(next: Template) {
    setTemplate(next);
    setChosen(new Set(next === "none" || !schema ? [] : schema.presets[next]));
    setProblem(null);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setProblem(C.needName);
      return document.getElementById("specter-create-name")?.focus();
    }
    if ([...about.trim()].length < ABOUT_MIN) {
      setProblem(C.needAbout(ABOUT_MIN));
      return document.getElementById("specter-create-about")?.focus();
    }
    if (chosen.size === 0) return setProblem(C.needFields);
    setProblem(null);
    onCreate(name.trim(), about.trim(), [...chosen].sort((a, b) => a - b), mode);
  }

  const message = problem ?? action.error;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !action.busy && onClose()}>
      <DialogContent className="max-w-[720px]" onInteractOutside={(e) => action.busy && e.preventDefault()}>
        <form onSubmit={submit} className="flex min-h-0 flex-col">
          <div className="min-h-0 overflow-y-auto px-7 pt-7 pb-4 scrollbar-thin">
            <div className="flex items-start gap-4 pr-8">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
                <Shapes className="size-5" />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[18px]">{C.title}</DialogTitle>
                <DialogDescription className="mt-1">{C.description}</DialogDescription>
              </div>
            </div>

            <div className="mt-6 space-y-5">
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="specter-create-name" className="text-[12.5px] font-medium text-muted-foreground">
                    {C.name}
                  </label>
                  <span className="text-[11px] text-muted-foreground tabular-nums">{C.nameCount([...name].length, maxName)}</span>
                </div>
                <Input id="specter-create-name" autoFocus value={name} maxLength={maxName} placeholder={C.namePlaceholder} disabled={action.busy} onChange={(e) => setName(e.target.value)} className="h-10" />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <label htmlFor="specter-create-about" className="text-[12.5px] font-medium text-muted-foreground">
                    {C.about}
                  </label>
                  <span className={cn("text-[11px] tabular-nums", [...about.trim()].length < ABOUT_MIN ? "text-muted-foreground" : "text-success")}>{C.aboutCount([...about.trim()].length, ABOUT_MIN, ABOUT_MAX)}</span>
                </div>
                <Textarea id="specter-create-about" value={about} maxLength={ABOUT_MAX} rows={3} placeholder={C.aboutPlaceholder} disabled={action.busy} onChange={(e) => setAbout(e.target.value.replace(/\n/g, " "))} className="resize-none text-[13.5px] leading-[1.55]" />
                <p className="text-[11.5px] leading-4 text-muted-foreground">{C.aboutHint}</p>
              </div>

              <div className="space-y-2">
                <p className="text-[12.5px] font-medium text-muted-foreground">{C.template}</p>
                <Segmented<Template> label={C.template} value={template} disabled={!schema || action.busy} options={TEMPLATES.map((v) => ({ value: v, label: C.templates[v] }))} onChange={pick} />
                <p className="text-[11.5px] leading-4 text-muted-foreground">{C.templateBody}</p>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[12.5px] font-medium text-muted-foreground">{C.sections}</p>
                  <span className={cn("text-[12px] tabular-nums", chosen.size > 0 ? "text-brand-lavender" : "text-muted-foreground")}>{C.selected(chosen.size, total)}</span>
                </div>
                <SearchField value={query} onChange={setQuery} placeholder={C.search} label={C.search} />
                <div className="max-h-[42vh] min-h-[200px] overflow-y-auto rounded-xl ring-1 ring-inset ring-border/70 scrollbar-thin">
                  {schema ? (
                    <Sections schema={schema} chosen={chosen} setChosen={setChosen} query={query} />
                  ) : (
                    <p className="flex items-center gap-2 px-4 py-8 text-[12.5px] text-muted-foreground">
                      <Loader2 className="size-4 animate-spin" /> {t.common.loading}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex gap-3 rounded-xl bg-warning/[0.06] px-4 py-3 ring-1 ring-inset ring-warning/25">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
                <p className="text-[12.5px] leading-5 text-foreground/85">{C.sensitive}</p>
              </div>

              <div className="space-y-2">
                <p className="text-[12.5px] font-medium text-muted-foreground">{C.mode}</p>
                <ModePicker value={mode} disabled={action.busy} onChange={setMode} />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-border/60 px-7 py-4">
            {message && (
              <p role="alert" className="basis-full text-[12.5px] leading-5 text-destructive md:min-w-0 md:flex-1 md:basis-auto">
                {message}
              </p>
            )}
            <Button type="button" variant="ghost" onClick={onClose} disabled={action.busy} className="ml-auto">
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={action.busy || !schema}>
              {action.busy ? <Loader2 className="animate-spin" /> : <Plus />} {C.submit}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
