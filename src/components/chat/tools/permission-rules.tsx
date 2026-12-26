import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Ban, Check, FilePen, FileSearch, Loader2, Plus, ShieldCheck, SquareTerminal, X, type LucideIcon } from "lucide-react";

import { locale, t } from "@/i18n";
import { api, toBackendError, type Permissions, type RuleKind } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ErrorNote } from "@/components/chat/shared";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Fold } from "@/components/chat/tools/fold";
import { formatCredits } from "@/lib/format";
import { MICRO_PER_CREDIT, RULES } from "@/lib/rules.generated";
import { PriceInput } from "@/pages/collective/specter-price";
import { LoadError } from "@/components/ui/load-error";
import { Delayed, PanelSkeleton } from "@/components/ui/skeleton";

const PRICE_STEP_MICRO = (MICRO_PER_CREDIT * RULES.priceStepHundredths) / 100;

const PAGE = 8;
const KIND_ICON: Record<RuleKind, LucideIcon> = { shell: SquareTerminal, read: FileSearch, write: FilePen, app: ShieldCheck };

type Tone = "allow" | "block";

const TONE: Record<Tone, { row: string }> = {
  allow: { row: "text-success" },
  block: { row: "text-destructive/85" },
};

type Item = { key: string; label: string; tag?: string; icon?: LucideIcon; mono?: boolean };

function usePermissions() {
  const [data, setData] = useState<Permissions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback((fn: () => Promise<Permissions>) => {
    fn()
      .then((next) => {
        setData(next);
        setError(null);
      })
      .catch((err) => setError(toBackendError(err).message));
  }, []);
  useEffect(() => run(api.permissions), [run]);
  return { data, error, run };
}

function AddRow({ placeholder, label, mono, onAdd }: { placeholder: string; label: string; mono?: boolean; onAdd: (value: string) => void }) {
  const [value, setValue] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = value.trim();
    if (!clean) return;
    onAdd(clean);
    setValue("");
  };
  return (
    <form onSubmit={submit} className="flex items-center gap-2 border-t border-border/50 px-3 py-2.5">
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        className={cn(
          "h-8 min-w-0 flex-1 rounded-md bg-background/70 px-2.5 max-md:h-11 text-[12.5px] text-foreground ring-1 ring-inset ring-border/60 outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring",
          mono && "font-mono text-[12px]",
        )}
      />
      <Button size="sm" variant="outline" type="submit" disabled={!value.trim()}>
        <Plus /> {label}
      </Button>
    </form>
  );
}

function RuleCard({
  id,
  tone,
  icon: Icon,
  title,
  hint,
  items,
  empty,
  search,
  noMatch,
  removeLabel,
  onRemove,
  add,
  footer,
}: {
  id: string;
  tone: Tone;
  icon: LucideIcon;
  title: string;
  hint: string;
  items: Item[];
  empty: string;
  search: string;
  noMatch: string;
  removeLabel: string;
  onRemove: (key: string) => void;
  add: { placeholder: string; label: string; mono?: boolean; onAdd: (value: string) => void };
  footer?: React.ReactNode;
}) {
  const style = TONE[tone];
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale());
    return q ? items.filter((i) => i.label.toLocaleLowerCase(locale()).includes(q) || i.tag?.toLocaleLowerCase(locale()).includes(q)) : items;
  }, [items, query]);
  const pageCount = Math.max(1, Math.ceil(shown.length / PAGE));
  const current = Math.min(page, pageCount);
  const visible = shown.slice((current - 1) * PAGE, current * PAGE);

  useEffect(() => setPage(1), [query]);

  const preview = items.slice(0, 3).map((i) => i.label).join(", ") + (items.length > 3 ? "…" : "");

  return (
    <Fold id={id} icon={Icon} tone={tone} title={title} count={items.length} summary={preview}>
      <p className="px-3.5 pb-2.5 text-[11.5px] leading-5 text-muted-foreground">{hint}</p>
      {items.length > 0 && (
        <div className="px-3 pb-2">
          <SearchField value={query} onChange={setQuery} placeholder={search} label={search} inputClassName="h-8 text-[12.5px] max-md:h-11" />
        </div>
      )}
      {items.length === 0 ? (
        <p className="mx-3 mb-3 rounded-lg bg-background/40 px-3 py-3 text-center text-[12px] text-muted-foreground ring-1 ring-inset ring-border/40">{empty}</p>
      ) : shown.length === 0 ? (
        <p className="mx-3 mb-3 rounded-lg bg-background/40 px-3 py-3 text-center text-[12px] text-muted-foreground ring-1 ring-inset ring-border/40">{noMatch}</p>
      ) : (
        <ul className="mx-3 mb-2 divide-y divide-border/40 overflow-hidden rounded-lg bg-background/50 ring-1 ring-inset ring-border/50">
          {visible.map((item) => {
            const RowIcon = item.icon ?? Icon;
            return (
              <li key={item.key} className="group flex h-9 items-center gap-2.5 pr-1 pl-3">
                <RowIcon className={cn("size-3.5 shrink-0", style.row)} />
                <span className={cn("min-w-0 flex-1 truncate text-[12.5px] text-foreground/90", item.mono && "font-mono text-[12px]")} title={item.label}>
                  {item.label}
                </span>
                {item.tag && <span className="shrink-0 rounded-md bg-accent/60 px-1.5 py-px text-[10.5px] text-muted-foreground">{item.tag}</span>}
                <button
                  type="button"
                  aria-label={`${removeLabel}: ${item.label}`}
                  title={removeLabel}
                  onClick={() => onRemove(item.key)}
                  className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground opacity-60 max-md:size-11 max-md:opacity-100 outline-none transition-opacity group-hover:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {pageCount > 1 && <Pagination page={current} pageCount={pageCount} onPageChange={setPage} className="mb-2 scale-90" />}
      <AddRow {...add} />
      {footer && <div className="border-t border-border/50 px-3.5 py-2">{footer}</div>}
    </Fold>
  );
}

export function CommandRules() {
  const L = t.chat.tools.rules;
  const { data, error, run } = usePermissions();
  const items: Item[] = (data?.rules.filter((r) => r.kind !== "app") ?? []).map((rule) => ({ key: rule.id, label: rule.pattern, tag: L.kinds[rule.kind], icon: KIND_ICON[rule.kind], mono: true }));
  return (
    <div className="space-y-2">
      <RuleCard
        id="rules.commands"
        tone="allow"
        icon={ShieldCheck}
        title={L.title}
        hint={L.hint}
        items={items}
        empty={L.empty}
        search={L.search}
        noMatch={L.noMatch}
        removeLabel={L.remove}
        onRemove={(id) => run(() => api.permissionRuleRemove(id))}
        add={{ placeholder: L.placeholder, label: L.add, mono: true, onAdd: (pattern) => run(() => api.permissionRuleAdd("shell", pattern)) }}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

export function AppRules() {
  const L = t.chat.tools.apps;
  const { data, error, run } = usePermissions();
  const allowed: Item[] = (data?.rules.filter((r) => r.kind === "app") ?? []).map((rule) => ({ key: rule.id, label: rule.pattern }));
  const blocked = data?.apps.blocked ?? [];
  const missingDefaults = data ? data.blockedDefault.filter((d) => !blocked.some((b) => b.toLowerCase() === d.toLowerCase())) : [];
  return (
    <div className="space-y-2.5">
      <RuleCard
        id="rules.apps.allowed"
        tone="allow"
        icon={ShieldCheck}
        title={L.allowedTitle}
        hint={L.allowedHint}
        items={allowed}
        empty={L.allowedEmpty}
        search={L.searchAllowed}
        noMatch={L.noMatch}
        removeLabel={L.remove}
        onRemove={(id) => run(() => api.permissionRuleRemove(id))}
        add={{ placeholder: L.appPlaceholder, label: L.allow, onAdd: (name) => run(() => api.permissionRuleAdd("app", name)) }}
      />
      <RuleCard
        id="rules.apps.blocked"
        tone="block"
        icon={Ban}
        title={L.blockedTitle}
        hint={L.blockedHint}
        items={blocked.map((name) => ({ key: name, label: name }))}
        empty={L.blockedEmpty}
        search={L.searchBlocked}
        noMatch={L.noMatch}
        removeLabel={L.unblock}
        onRemove={(name) => run(() => api.blockedAppsSave(blocked.filter((b) => b !== name)))}
        add={{ placeholder: L.appPlaceholder, label: L.block, onAdd: (name) => run(() => api.blockedAppsSave([...blocked, name])) }}
        footer={
          missingDefaults.length > 0 ? (
            <button type="button" onClick={() => run(() => api.blockedAppsSave([...blocked, ...missingDefaults]))} className="cursor-pointer text-[11.5px] text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:underline">
              {L.restoreDefaults(missingDefaults.length)}
            </button>
          ) : undefined
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

export function PayLimitRule() {
  const L = t.chat.tools.payLimit;
  const [limit, setLimit] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    api.collectivePayLimit().then(setLimit, (err) => setError(toBackendError(err).message));
  }, [attempt]);
  if (limit === null)
    return error ? (
      <LoadError
        compact
        title={t.ui.loadError.section}
        detail={error}
        onRetry={() => {
          setError(null);
          setAttempt((n) => n + 1);
        }}
        className="py-4"
      />
    ) : (
      <Delayed>
        <PanelSkeleton lines={2} />
      </Delayed>
    );
  const commit = (micro: number | null) => {
    const next = micro ?? 0;
    setSaving(true);
    setSaved(false);
    setError(null);
    api.collectiveSetPayLimit(next).then(
      (value) => {
        setLimit(value);
        setSaved(true);
      },
      (err) => setError(toBackendError(err).message),
    ).finally(() => setSaving(false));
  };
  return (
    <div className="space-y-2 rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-56">
          <label htmlFor="collective-pay-limit" className="block text-[13px] font-medium text-foreground">
            {L.title}
          </label>
          <p id="collective-pay-limit-hint" className="mt-0.5 text-[12px] leading-5 text-muted-foreground">
            {limit > 0 ? L.on(formatCredits(limit)) : L.off}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PriceInput id="collective-pay-limit" micro={limit} step={PRICE_STEP_MICRO} label={L.title} describedBy={bad ? "collective-pay-limit-hint collective-pay-limit-status" : "collective-pay-limit-hint"} disabled={saving} onInvalid={setBad} onCommit={commit} />
          <span className="text-[12.5px] text-muted-foreground">{L.unit}</span>
        </div>
      </div>
      <p className="text-[11.5px] leading-4 text-muted-foreground">{L.note}</p>
      <div id="collective-pay-limit-status" aria-live="polite" className={cn("text-[11.5px] leading-4", !bad && !saving && !saved && "sr-only")}>
        {bad ? (
          <span className="text-destructive">{L.bad}</span>
        ) : saving ? (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> {L.saving}
          </span>
        ) : saved ? (
          <span className="flex items-center gap-1.5 text-success">
            <Check className="size-3" /> {L.saved}
          </span>
        ) : null}
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
