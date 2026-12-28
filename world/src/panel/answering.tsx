import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Ban, Brain, FilePen, FileSearch, Laptop, MessagesSquare, Repeat2, ShieldCheck, SquareTerminal, Wrench, type LucideIcon } from "lucide-react";

import type { AnswerSettings, ChatTuning } from "../protocol";
import type { Noun } from "../ui/i18n";
import { Alert } from "../ui/alert";
import { Choice, Field, Group, Note, Stepper, ToggleRow } from "../ui/fields";
import { EmptyState } from "../ui/empty-state";
import { IconTile } from "../ui/icon-tile";
import { LoadError } from "../ui/load-error";
import { NoResults } from "../ui/no-results";
import { ShowMoreButton } from "../ui/show-more";
import { SearchField } from "../ui/search-field";
import { Delayed, ListSkeleton } from "../ui/skeleton";
import { cn } from "../ui/utils";
import { controls, type PermissionRule, type Permissions, type Specter, type SpecterBook } from "./controls-api";
import { useControlWords, type ControlWords } from "./controls-words";
import { usePanel } from "./hooks";
import { problemText } from "./problem";

const SpecterArt = lazy(() => import("../ui/chat/engram/specter-art").then((m) => ({ default: m.SpecterArt })));

export const RULES_PAGE = 8;

const RULE_ICON: Record<string, LucideIcon> = { shell: SquareTerminal, read: FileSearch, write: FilePen, app: ShieldCheck };

export function specterName(s: Specter, w: ControlWords): string {
  return s.kind === "custom" ? (s.name?.trim() || w.specter.kinds.custom.name) : (w.specter.kinds[s.kind]?.name ?? s.kind);
}

function Thumb({ dim = false, children }: { dim?: boolean; children: ReactNode }) {
  return (
    <span data-specter-art aria-hidden="true" className={cn("relative aspect-[16/10] w-[72px] shrink-0 overflow-hidden rounded-lg ring-1 ring-inset ring-white/10", dim && "opacity-45 grayscale-[0.6]")}>
      {children}
    </span>
  );
}

function DefaultArt() {
  return (
    <span className="absolute inset-0 grid place-items-center bg-[radial-gradient(120%_120%_at_30%_20%,color-mix(in_oklab,var(--brand-violet),transparent_55%),transparent_60%),radial-gradient(120%_120%_at_80%_90%,color-mix(in_oklab,var(--brand-cyan),transparent_65%),transparent_60%)] bg-[var(--art-06070f)]">
      <MessagesSquare className="size-5 text-foreground/85" aria-hidden="true" />
    </span>
  );
}

function Point({ icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <IconTile icon={icon} className="mt-0.5 size-7" />
      <span className="min-w-0 text-[12.5px] leading-5 text-muted-foreground">{children}</span>
    </li>
  );
}

function WhileOn({ specter, w, workspace }: { specter: Specter; w: ControlWords; workspace: boolean }) {
  return (
    <section data-specter-while className="space-y-3 rounded-2xl bg-brand-violet/[0.05] p-4 ring-1 ring-inset ring-brand-violet/25">
      <h3 className="text-[13.5px] font-semibold [overflow-wrap:anywhere] text-foreground">{w.specter.whileOn(specterName(specter, w))}</h3>
      <ul className="space-y-2.5">
        <Point icon={Brain}>{w.specter.memory}</Point>
        <Point icon={Wrench}>{workspace ? w.specter.toolsOn : w.specter.toolsOff}</Point>
        <Point icon={Laptop}>{w.specter.local}</Point>
        <Point icon={Repeat2}>{w.specter.midway}</Point>
      </ul>
    </section>
  );
}

export function SpecterPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const w = useControlWords();
  const lang = usePanel((p) => p.ui.lang);
  const [book, setBook] = useState<SpecterBook | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let on = true;
    setError(null);
    controls.specters().then(
      (found) => on && setBook(found),
      (err) => on && setError(problemText(lang, err)),
    );
    return () => {
      on = false;
    };
  }, [round, lang]);
  const chosen = value ? (book?.specters.find((s) => s.id === value) ?? null) : null;
  const missing = book !== null && value !== null && chosen === null;
  return (
    <div className="space-y-5">
      <Field title={w.specter.title} description={w.specter.body}>
        {error ? (
          <LoadError compact title={w.specter.failed} hint={error} onRetry={() => setRound((n) => n + 1)} />
        ) : book === null ? (
          <Delayed>
            <ListSkeleton rows={3} lines={2} lead />
          </Delayed>
        ) : (
          <>
            {!book.engraved && (
              <Alert tone="warning" data-specter-no-engrave className="px-3.5 py-2.5">
                {w.specter.noEngrave}
              </Alert>
            )}
            {missing && (
              <Alert tone="warning" data-specter-gone className="px-3.5 py-2.5">
                {w.specter.gone}
              </Alert>
            )}
            <div role="radiogroup" aria-label={w.specter.title} data-specters className="grid gap-2">
              <Choice selected={!chosen} onSelect={() => onChange(null)} title={w.specter.defaultName} note={w.specter.defaultBody} meta={
                  <Thumb>
                    <DefaultArt />
                  </Thumb>
                } />
              {book.specters.map((s) => {
                const ready = s.ready && book.engraved;
                return (
                  <div key={s.id} data-specter={s.kind} data-specter-ready={ready || undefined}>
                    <Choice
                      selected={chosen?.id === s.id}
                      disabled={!ready}
                      onSelect={() => onChange(s.id)}
                      title={specterName(s, w)}
                      note={
                        <>
                          <span className="block">{s.kind === "custom" && s.description ? s.description : (w.specter.kinds[s.kind]?.who ?? "")}</span>
                          {!ready && book.engraved && <span className="mt-1 inline-flex rounded-md bg-accent/70 px-1.5 py-px text-[10.5px] font-medium text-muted-foreground">{w.specter.noCard}</span>}
                        </>
                      }
                      meta={
                        <Thumb dim={!ready}>
                          <Suspense fallback={null}>
                            <SpecterArt kind={s.kind} seed={s.id} label={specterName(s, w)} className="absolute inset-0 size-full" />
                          </Suspense>
                        </Thumb>
                      }
                    />
                  </div>
                );
              })}
            </div>
            {book.engraved && book.specters.some((s) => !s.ready) && <p className="text-[12px] text-muted-foreground">{w.specter.noCardHint}</p>}
          </>
        )}
      </Field>
      {chosen && <WhileOn specter={chosen} w={w} workspace={chosen.workspace} />}
    </div>
  );
}

export function ResearchFields({ prefs, onChange }: { prefs: AnswerSettings; onChange: (chat: ChatTuning | null) => void }) {
  const w = useControlWords().research;
  const L = prefs.chat_limits;
  const D = prefs.chat_defaults;
  const chat = prefs.chat;
  if (!L || !D) return null;
  const set = (patch: Partial<ChatTuning>) => onChange({ ...(chat ?? D), ...patch });
  return (
    <Field title={w.title} description={w.hint}>
      <Group data-research>
        <ToggleRow label={w.own} description={chat === null ? w.ownOn : w.ownOff} checked={chat === null} onChange={(own) => onChange(own ? null : { ...D })} />
        {chat && (
          <>
            <Stepper label={w.queries.label} hint={w.queries.hint} value={chat.query_count} min={L.query_count_min} max={L.query_count_max} onChange={(v) => set({ query_count: v })} />
            <Stepper label={w.results.label} hint={w.results.hint} value={chat.retrieval_size} min={L.retrieval_size_min} max={L.retrieval_size_max} onChange={(v) => set({ retrieval_size: v })} />
            <ToggleRow label={w.association.label} description={w.association.hint} checked={chat.association} onChange={(v) => set({ association: v })} />
            <Stepper label={w.association.size.label} hint={w.association.size.hint} value={chat.association_size} min={L.association_size_min} max={L.association_size_max} disabled={!chat.association} onChange={(v) => set({ association_size: v })} />
            <Stepper label={w.turns.label} hint={w.turns.hint} value={chat.max_turns} min={L.max_turns_min} max={L.max_turns_max} onChange={(v) => set({ max_turns: v })} />
          </>
        )}
      </Group>
    </Field>
  );
}

type Item = { key: string; label: string; tag?: string; icon: LucideIcon; mono?: boolean };

function RuleList({ id, title, hint, items, empty, search, noun, tone, icon }: { id: string; title: string; hint: string; items: Item[]; empty: string; search: string; noun: Noun; tone: "allow" | "block"; icon: LucideIcon }) {
  const w = useControlWords().rules;
  const lang = usePanel((p) => p.ui.lang);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(RULES_PAGE);
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale);
    return q ? items.filter((i) => i.label.toLocaleLowerCase(locale).includes(q) || i.tag?.toLocaleLowerCase(locale).includes(q)) : items;
  }, [items, query, locale]);
  useEffect(() => setCount(RULES_PAGE), [query]);
  const visible = shown.slice(0, count);
  const Icon = icon;
  return (
    <section data-rules={id} className="space-y-2.5 rounded-2xl bg-background/30 p-3.5 ring-1 ring-inset ring-border/60">
      <div className="flex items-start gap-2.5">
        <Icon className={cn("mt-0.5 size-4 shrink-0", tone === "allow" ? "text-success" : "text-destructive/85")} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h4 className="text-[13px] font-semibold text-foreground">
            {title} <span className="font-normal text-muted-foreground tabular-nums">· {items.length.toLocaleString(locale)}</span>
          </h4>
          <p className="mt-0.5 text-[11.5px] leading-5 text-muted-foreground">{hint}</p>
        </div>
      </div>
      {items.length > RULES_PAGE && <SearchField value={query} onChange={setQuery} placeholder={search} label={search} />}
      {items.length === 0 ? (
        <EmptyState compact data-rules-empty icon={icon} title={empty} className="py-5" />
      ) : shown.length === 0 ? (
        <NoResults compact noun={noun} onClear={() => setQuery("")} className="py-5" />
      ) : (
        <ul className="divide-y divide-border/40 overflow-hidden rounded-lg bg-background/50 ring-1 ring-inset ring-border/50">
          {visible.map((item) => {
            const RowIcon = item.icon;
            return (
              <li key={item.key} data-rule className="flex min-h-9 items-center gap-2.5 px-3 py-1.5">
                <RowIcon className={cn("size-3.5 shrink-0", tone === "allow" ? "text-success" : "text-destructive/85")} aria-hidden="true" />
                <span className={cn("min-w-0 flex-1 text-[12.5px] [overflow-wrap:anywhere] text-foreground/90", item.mono && "font-mono text-[12px]")}>{item.label}</span>
                {item.tag && <span className="shrink-0 rounded-md bg-accent/60 px-1.5 py-px text-[10.5px] text-muted-foreground">{item.tag}</span>}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length > visible.length && (
        <div className="flex justify-center">
          <ShowMoreButton data-rules-more expanded={false} onClick={() => setCount((n) => n + RULES_PAGE)}>
            {w.more(Math.min(RULES_PAGE, shown.length - visible.length))}
          </ShowMoreButton>
        </div>
      )}
    </section>
  );
}

export function PermissionRules() {
  const w = useControlWords().rules;
  const lang = usePanel((p) => p.ui.lang);
  const [data, setData] = useState<Permissions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let on = true;
    setError(null);
    controls.permissions().then(
      (found) => on && setData(found),
      (err) => on && setError(problemText(lang, err)),
    );
    return () => {
      on = false;
    };
  }, [round, lang]);
  const item = (r: PermissionRule): Item => ({ key: r.id, label: r.pattern, tag: w.kinds[r.kind] ?? r.kind, icon: RULE_ICON[r.kind] ?? ShieldCheck, mono: r.kind !== "app" });
  return (
    <Field title={w.title} description={w.hint}>
      <div data-permissions className="space-y-3">
        <Note icon={<ShieldCheck />} data-permissions-note="">
          {w.readOnly}
        </Note>
        {error ? (
          <LoadError compact title={w.failed} hint={error} onRetry={() => setRound((n) => n + 1)} />
        ) : data === null ? (
          <Delayed>
            <ListSkeleton rows={3} lines={1} />
          </Delayed>
        ) : (
          <>
            <RuleList id="commands" tone="allow" icon={ShieldCheck} title={w.title} hint={w.hint} items={data.rules.filter((r) => r.kind !== "app").map(item)} empty={w.empty} search={w.search} noun={w.noun} />
            <RuleList id="apps" tone="allow" icon={ShieldCheck} title={w.appsTitle} hint={w.appsHint} items={data.rules.filter((r) => r.kind === "app").map(item)} empty={w.appsEmpty} search={w.search} noun={w.noun} />
            <RuleList id="blocked" tone="block" icon={Ban} title={w.blockedTitle} hint={w.blockedHint} items={data.blocked_apps.map((name) => ({ key: name, label: name, icon: Ban }))} empty={w.blockedEmpty} search={w.searchBlocked} noun={w.blockedNoun} />
          </>
        )}
      </div>
    </Field>
  );
}

export function AnsweringTab({ answering, setAnswering }: { answering: AnswerSettings; setAnswering: (patch: Partial<AnswerSettings>) => void }) {
  return (
    <div data-answering className="space-y-8">
      <SpecterPicker value={answering.specter ?? null} onChange={(specter) => setAnswering({ specter })} />
      <ResearchFields prefs={answering} onChange={(chat) => setAnswering({ chat })} />
      <PermissionRules />
    </div>
  );
}
