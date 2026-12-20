import type { ReactNode } from "react";

import { CLOSENESS, ROLES, type PersonRecord, type Rol, type Yakinlik } from "@/lib/api";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export function Field({ label, optional, tag, hint, className, children }: { label: string; optional?: boolean; tag?: ReactNode; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn("relative min-w-0", className)}>
      <label className="block">
        <span className="mb-1.5 block pr-20 text-[12.5px] font-medium text-muted-foreground">
          {label}
          {optional && <span className="font-normal text-muted-foreground/75"> ({t.post.fields.optional})</span>}
        </span>
        {children}
      </label>
      {tag && <span className="absolute top-0 right-0">{tag}</span>}
      {hint && <p className="mt-1.5 text-[12px] leading-5 text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ChangedTag() {
  return <span className="rounded-full px-2 py-px text-[11px] leading-4 font-medium text-brand-lavender ring-1 ring-inset ring-brand-violet/40">{t.post.fields.changed}</span>;
}

export interface PersonDraft {
  relation: string | null;
  rol: Rol | null;
  yakinlik: Yakinlik | null;
  jobTitle: string | null;
  organization: string | null;
}

type TextKey = "relation" | "jobTitle" | "organization";

function snapshotValue(person: PersonRecord, key: keyof PersonDraft): string | null {
  switch (key) {
    case "relation":
      return person.relation;
    case "jobTitle":
      return person.title;
    case "organization":
      return person.organization;
    case "rol":
      return person.rol ? t.people.roles[person.rol] : null;
    case "yakinlik":
      return person.yakinlik ? t.people.closeness[person.yakinlik] : null;
  }
}

function rawSnapshot(person: PersonRecord, key: keyof PersonDraft): string | null {
  switch (key) {
    case "jobTitle":
      return person.title;
    case "rol":
      return person.rol ?? null;
    case "yakinlik":
      return person.yakinlik ?? null;
    default:
      return person[key];
  }
}

export function PersonFields({ draft, snapshot, busy, onChange }: { draft: PersonDraft; snapshot: PersonRecord | null; busy: boolean; onChange: (next: Partial<PersonDraft>) => void }) {
  const F = t.post.fields;
  const hint = (key: keyof PersonDraft) => (snapshot ? <span className="text-muted-foreground/90">{F.inSnapshot(snapshotValue(snapshot, key) ?? F.snapshotEmpty)}</span> : undefined);
  const tag = (key: keyof PersonDraft) => {
    if (!snapshot) return undefined;
    const value = draft[key];
    return value !== null && value !== "" && value !== rawSnapshot(snapshot, key) ? <ChangedTag /> : undefined;
  };
  const text = (key: TextKey, label: string, placeholder?: string, max = 120) => (
    <Field label={label} optional tag={tag(key)} hint={hint(key)}>
      <Input value={draft[key] ?? ""} onChange={(e) => onChange({ [key]: e.target.value || null })} placeholder={snapshot ? F.inherit : placeholder} maxLength={max} disabled={busy} />
    </Field>
  );
  const first = (key: "rol" | "yakinlik") => {
    const value = snapshot ? snapshotValue(snapshot, key) : null;
    return snapshot ? (value ? F.inheritWith(value) : F.inherit) : F.unset;
  };
  return (
    <div className="space-y-5">
      {text("relation", F.relation, F.relationPlaceholder, 80)}
      <div className="grid gap-5 sm:grid-cols-[repeat(2,minmax(0,280px))]">
        <Field label={F.rol} optional tag={tag("rol")} hint={hint("rol")}>
          <Select value={draft.rol ?? ""} onChange={(e) => onChange({ rol: (e.target.value || null) as Rol | null })} disabled={busy}>
            <option value="">{first("rol")}</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {t.people.roles[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={F.yakinlik} optional tag={tag("yakinlik")} hint={hint("yakinlik")}>
          <Select value={draft.yakinlik ?? ""} onChange={(e) => onChange({ yakinlik: (e.target.value || null) as Yakinlik | null })} disabled={busy}>
            <option value="">{first("yakinlik")}</option>
            {CLOSENESS.map((c) => (
              <option key={c} value={c}>
                {t.people.closeness[c]}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {text("jobTitle", F.jobTitle)}
        {text("organization", F.organization)}
      </div>
    </div>
  );
}
