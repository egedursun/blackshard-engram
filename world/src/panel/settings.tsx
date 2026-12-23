import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AlarmClock, BookText, Boxes, Cable, Check, Coffee, Footprints, HeartPulse, Languages, Loader2, MessagesSquare, Network, UserRound, Volume2, type LucideIcon } from "lucide-react";

import type { PersonSettings, Preferences, PreferencesPatch, SettingsPatch, WakePatch, WakeUnit } from "../protocol";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { ValueRow } from "../ui/copy-value";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { Choice, Field, Stepper } from "../ui/fields";
import { LoadError } from "../ui/load-error";
import { Delayed, PanelSkeleton } from "../ui/skeleton";
import { Toggle } from "../ui/toggle";
import { cn } from "../ui/utils";
import { character } from "../settings/character";
import { ApiError } from "./client";
import { useController, usePanel, useTr } from "./hooks";
import { Connections } from "./setup";
import { say, type Key } from "./strings";

type NeedSetting = { need: string; minutes: number; value: number };
type LifeLimits = { minutes_min: number; minutes_max: number; forced_below_max: number; gap_min: number; gap_max: number };
type Life = { needs?: NeedSetting[]; forced_below?: number; leisure?: boolean; leisure_gap_min?: number; leisure_gap_max?: number; life_limits?: LifeLimits };
type Person = PersonSettings & Life;
type Edits = { settings: Person; prefs: Preferences };

type Tab = "movement" | "items" | "needs" | "life" | "wake" | "memory" | "chats" | "sound" | "character" | "language" | "listen" | "connections";

const TABS: { key: Tab; label: Key; icon: LucideIcon; group: "you" | "server" }[] = [
  { key: "movement", label: "tabMovement", icon: Footprints, group: "you" },
  { key: "items", label: "tabItems", icon: Boxes, group: "you" },
  { key: "needs", label: "tabNeeds", icon: HeartPulse, group: "you" },
  { key: "life", label: "tabLife", icon: Coffee, group: "you" },
  { key: "wake", label: "tabWake", icon: AlarmClock, group: "you" },
  { key: "memory", label: "tabMemory", icon: BookText, group: "you" },
  { key: "chats", label: "tabChats", icon: MessagesSquare, group: "you" },
  { key: "sound", label: "tabSound", icon: Volume2, group: "you" },
  { key: "character", label: "tabCharacter", icon: UserRound, group: "you" },
  { key: "language", label: "tabLanguage", icon: Languages, group: "you" },
  { key: "listen", label: "tabListen", icon: Network, group: "server" },
  { key: "connections", label: "connections", icon: Cable, group: "server" },
];

const UNITS: [WakeUnit, Key][] = [
  ["minute", "unitMinute"],
  ["hour", "unitHour"],
  ["day", "unitDay"],
  ["week", "unitWeek"],
  ["month", "unitMonth"],
];

const READ_ONLY = ["life_limits", "continuity_limits", "gender", "shown_body"] as const;

function diff<T extends object>(before: T, after: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[]) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out[k] = after[k];
  return out;
}

function LifePending() {
  const tr = useTr();
  return (
    <Alert tone="info" data-life-pending className="px-3.5 py-3">
      {tr("lifePending")}
    </Alert>
  );
}

function PersonTab({ tab, edits, setEdits }: { tab: Tab; edits: Edits; setEdits: (next: Edits) => void }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const s = edits.settings;
  const p = edits.prefs;
  const L = s.continuity_limits;
  const setS = (patch: Partial<Person>) => setEdits({ ...edits, settings: { ...s, ...patch } });
  const setP = (patch: Partial<Preferences>) => setEdits({ ...edits, prefs: { ...p, ...patch } });
  switch (tab) {
    case "movement":
      return (
        <div className="space-y-7">
          <Field title={tr("walkMode")} description={tr("walkModeHint")}>
            <div role="radiogroup" aria-label={tr("walkMode")} className="grid grid-cols-2 gap-2.5">
              <Choice selected={s.walk_mode === "walk"} onSelect={() => setS({ walk_mode: "walk" })} title={tr("walk")} note={tr("walkNote")} />
              <Choice selected={s.walk_mode === "teleport"} onSelect={() => setS({ walk_mode: "teleport" })} title={tr("teleport")} note={tr("teleportNote")} />
            </div>
          </Field>
          <Stepper label={tr("walkSpeed")} hint={tr("walkSpeedHint")} unit={tr("walkSpeedUnit")} value={s.walk_speed} min={0.5} max={5} step={0.1} decimals={1} onChange={(v) => setS({ walk_speed: v })} />
        </div>
      );
    case "items":
      return <Stepper label={tr("copies")} hint={tr("copiesHint")} value={s.copies} min={1} max={4} onChange={(v) => setS({ copies: v })} />;
    case "needs":
      if (!s.needs || !s.life_limits) return <LifePending />;
      return (
        <div className="space-y-7">
          <Field title={tr("tabNeeds")} description={tr("needsHint")}>
            <div className="grid gap-2.5">
              {s.needs.map((n) => (
                <Stepper
                  key={n.need}
                  label={tr("needMinutes", { need: n.need })}
                  hint={`${Math.round(n.value)} / 100`}
                  value={n.minutes}
                  min={s.life_limits!.minutes_min}
                  max={s.life_limits!.minutes_max}
                  onChange={(v) => setS({ needs: s.needs!.map((x) => (x.need === n.need ? { ...x, minutes: v } : x)) })}
                />
              ))}
            </div>
          </Field>
          <Stepper label={tr("forcedBelow")} hint={tr("forcedBelowHint")} value={s.forced_below ?? 0} min={0} max={s.life_limits.forced_below_max} onChange={(v) => setS({ forced_below: v })} />
        </div>
      );
    case "life":
      if (s.leisure === undefined || !s.life_limits) return <LifePending />;
      return (
        <div className="space-y-5">
          <Toggle checked={s.leisure} onChange={(v) => setS({ leisure: v })} label={tr("leisure")} description={tr("leisureHint")} />
          <div className="grid gap-2.5">
            <Stepper label={tr("leisureGapMin")} value={s.leisure_gap_min ?? 1} min={s.life_limits.gap_min} max={s.life_limits.gap_max} disabled={!s.leisure} onChange={(v) => setS({ leisure_gap_min: v })} />
            <Stepper label={tr("leisureGapMax")} value={s.leisure_gap_max ?? 3} min={s.life_limits.gap_min} max={s.life_limits.gap_max} disabled={!s.leisure} onChange={(v) => setS({ leisure_gap_max: v })} />
          </div>
        </div>
      );
    case "wake": {
      const w = s.wake;
      const setW = (patch: Partial<typeof w>) => setS({ wake: { ...w, ...patch } });
      return (
        <div className="space-y-7">
          <Toggle checked={w.enabled} onChange={(v) => setW({ enabled: v })} label={tr("wake")} description={tr("wakeHint")} />
          <Stepper label={tr("wakeEvery")} value={w.every} min={1} max={L.wake_every_max} disabled={!w.enabled} onChange={(v) => setW({ every: v })} />
          <Field title={tr("wakeUnit")}>
            <div role="radiogroup" aria-label={tr("wakeUnit")} className="grid grid-cols-5 gap-2.5">
              {UNITS.map(([unit, label]) => (
                <Choice key={unit} selected={w.unit === unit} onSelect={() => setW({ unit })} title={tr(label)} />
              ))}
            </div>
          </Field>
          <Field title={tr("quietHours")} description={tr("quietHoursHint")}>
            <div className="grid gap-2.5">
              <Stepper label={tr("quietFrom")} value={w.quiet_from} min={0} max={L.hour_max} onChange={(v) => setW({ quiet_from: v })} />
              <Stepper label={tr("quietTo")} value={w.quiet_to} min={0} max={L.hour_max} onChange={(v) => setW({ quiet_to: v })} />
            </div>
            <p className="text-[12px] text-muted-foreground tabular-nums">{tr("hours", { from: String(w.quiet_from).padStart(2, "0"), to: String(w.quiet_to).padStart(2, "0") })}</p>
          </Field>
        </div>
      );
    }
    case "memory":
      return (
        <div className="grid gap-2.5">
          <Stepper label={tr("summaryEvery")} hint={tr("summaryEveryHint")} value={s.summary_every} min={L.summary_every_min} max={L.summary_every_max} onChange={(v) => setS({ summary_every: v })} />
          <Stepper label={tr("contextSize")} hint={tr("contextSizeHint")} value={s.context_tokens} min={L.context_tokens_min} max={L.context_tokens_max} step={50_000} onChange={(v) => setS({ context_tokens: v })} />
        </div>
      );
    case "chats":
      return <Toggle checked={s.show_app_chats} onChange={(v) => setS({ show_app_chats: v })} label={tr("showAppChats")} description={tr("showAppChatsHint")} />;
    case "sound":
      return <Toggle checked={p.sound} onChange={(v) => setP({ sound: v })} label={tr("sound")} description={tr("soundHint")} />;
    case "character":
      return (
        <Field title={tr("character")} description={tr("characterHint")}>
          <div role="radiogroup" aria-label={tr("character")} className="grid gap-2.5">
            <Choice selected={s.body === null} onSelect={() => setS({ body: null })} title={tr("fromProfile")} note={tr("fromProfileNote")} />
            <Choice selected={s.body === "female"} onSelect={() => setS({ body: "female" })} title={tr("female")} />
            <Choice selected={s.body === "male"} onSelect={() => setS({ body: "male" })} title={tr("male")} />
          </div>
        </Field>
      );
    case "language":
      return (
        <Field title={tr("tabLanguage")} description={tr("languageHint")}>
          <div role="radiogroup" aria-label={tr("tabLanguage")} className="grid grid-cols-2 gap-2.5">
            <Choice selected={lang === "tr"} onSelect={() => c.setLang("tr")} title="Türkçe" />
            <Choice selected={lang === "en"} onSelect={() => c.setLang("en")} title="English" />
          </div>
        </Field>
      );
    default:
      return null;
  }
}

function ServerTab({ tab }: { tab: Tab }) {
  const tr = useTr();
  const setup = usePanel((p) => p.ui.setup);
  if (!setup) return null;
  if (tab === "listen")
    return (
      <div className="space-y-3">
        <ValueRow label={tr("listenAddress")} value={setup.listen} />
        <ValueRow label={tr("mcpAddress")} value={setup.mcp_url} />
        <p className="text-[12.5px] leading-5 text-muted-foreground">{tr("listenHint")}</p>
      </div>
    );
  return <Connections />;
}

function usePerson(open: boolean) {
  const c = useController();
  const [loaded, setLoaded] = useState<Edits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    Promise.all([c.api.settings(), c.api.preferences()]).then(
      ([settings, prefs]) => live && setLoaded({ settings, prefs }),
      (e) => live && setError(e instanceof ApiError ? say(c.ui.lang, e.text) : String(e)),
    );
    return () => {
      live = false;
    };
  }, [c, open, round]);
  return { loaded, setLoaded, error, reload: () => setRound((n) => n + 1) };
}

export function SettingsDialog() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const open = usePanel((p) => p.ui.settingsOpen);
  const wanted = usePanel((p) => p.ui.settingsTab);
  const signed = usePanel((p) => p.state.phase === "open");
  const local = usePanel((p) => p.ui.local === true);
  const tabs = useMemo(() => TABS.filter((t) => (t.group === "you" ? signed : local)), [signed, local]);
  const [tab, setTab] = useState<Tab>("movement");
  const person = usePerson(open && signed);
  const [edits, setEdits] = useState<Edits | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const pick = tabs.find((t) => t.key === wanted) ?? tabs[0];
    if (pick) setTab(pick.key);
    setJustSaved(false);
    setSaveError(null);
  }, [open, wanted, tabs]);
  useEffect(() => setEdits(person.loaded), [person.loaded]);

  const current = tabs.find((t) => t.key === tab) ?? tabs[0];
  const settingsPatch = edits && person.loaded ? diff(person.loaded.settings, edits.settings) : {};
  const prefsPatch = edits && person.loaded ? diff(person.loaded.prefs, edits.prefs) : {};
  const dirty = Object.keys(settingsPatch).length + Object.keys(prefsPatch).length > 0;

  const save = async () => {
    if (!edits || !person.loaded) return;
    setSaving(true);
    setSaveError(null);
    try {
      const sPatch: SettingsPatch & Life & { need_minutes?: { need: string; minutes: number }[] } = { ...(settingsPatch as SettingsPatch) };
      const life = settingsPatch as Life;
      if (life.needs) {
        delete (sPatch as Life).needs;
        sPatch.need_minutes = life.needs.map(({ need, minutes }) => ({ need, minutes }));
      }
      for (const k of READ_ONLY) delete (sPatch as Record<string, unknown>)[k];
      if (sPatch.wake) sPatch.wake = diff(person.loaded.settings.wake, edits.settings.wake) as WakePatch;
      const settings = Object.keys(sPatch).length ? ((await c.api.changeSettings(sPatch as SettingsPatch)) as Person) : person.loaded.settings;
      const prefs = Object.keys(prefsPatch).length ? await c.api.changePreferences(prefsPatch as PreferencesPatch) : person.loaded.prefs;
      if ("body" in sPatch) character.apply({ body: settings.body ?? null }, { gender: settings.gender ?? null });
      person.setLoaded({ settings, prefs });
      setJustSaved(true);
    } catch (e) {
      setSaveError(e instanceof ApiError ? say(lang, e.text) : tr("saveFailed"));
    } finally {
      setSaving(false);
    }
  };

  const isServer = current?.group === "server";
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !saving && c.closeSettings()}>
      <DialogContent
        className="max-w-[900px]"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          requestAnimationFrame(() => navRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true }));
        }}
      >
        <div data-settings className="grid h-[min(660px,calc(100vh-6rem))] grid-cols-[208px_minmax(0,1fr)]">
          <nav ref={navRef} className="flex min-h-0 flex-col gap-1 overflow-y-auto border-r border-border/70 bg-background/30 p-3 scrollbar-none" aria-label={tr("settingsTitle")}>
            <div className="px-2.5 pt-2 pb-4">
              <DialogTitle>{tr("settingsTitle")}</DialogTitle>
              <DialogDescription className="mt-1 text-[12px]">{tr("settingsBody")}</DialogDescription>
            </div>
            <div role="tablist" aria-orientation="vertical" className="contents">
              {tabs.map((item, index) => {
                const Icon = item.icon;
                const active = current?.key === item.key;
                const opens = index === 0 || tabs[index - 1].group !== item.group;
                return (
                  <Fragment key={item.key}>
                    {opens && (
                      <div role="presentation" aria-hidden="true" className={cn("px-2.5 pb-1 text-[10.5px] font-medium tracking-[0.08em] text-muted-foreground/60 uppercase", index === 0 ? "pt-0" : "pt-4")}>
                        {item.group === "you" ? tr("sectionYou") : tr("sectionServer")}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => setTab(item.key)}
                      role="tab"
                      aria-selected={active}
                      className={cn(
                        "flex h-9 shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                        active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className="min-w-0 flex-1 truncate text-left">{tr(item.label)}</span>
                      {(item.key === "needs" || item.key === "life") && edits && edits.settings.needs === undefined && <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden="true" />}
                    </button>
                  </Fragment>
                );
              })}
            </div>
          </nav>
          <div className="flex min-h-0 flex-col">
            <div className="flex h-[60px] shrink-0 items-center border-b border-border/70 pr-16 pl-7">
              <h2 className="truncate text-[15px] font-semibold text-foreground">{current ? tr(current.label) : ""}</h2>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-7 pt-6 pb-6 scrollbar-thin" role="tabpanel" aria-label={current ? tr(current.label) : ""}>
              {isServer ? (
                <ServerTab tab={current.key} />
              ) : person.error ? (
                <LoadError compact title={tr("settingsFailed")} detail={person.error} onRetry={person.reload} />
              ) : !edits ? (
                <Delayed>
                  <PanelSkeleton lines={4} />
                </Delayed>
              ) : current ? (
                <PersonTab tab={current.key} edits={edits} setEdits={(next) => { setEdits(next); setJustSaved(false); }} />
              ) : null}
              {saveError && !isServer && (
                <Alert tone="destructive" className="mt-5 px-3.5 py-2.5">
                  {saveError}
                </Alert>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-7 py-4">
              <p className="min-w-0 text-[12px] text-muted-foreground">{isServer ? tr("serverApplied") : dirty ? tr("unsaved") : tr("personApplied")}</p>
              <div className="flex shrink-0 gap-2">
                <Button variant="ghost" onClick={() => c.closeSettings()} disabled={saving}>
                  {tr("close")}
                </Button>
                {!isServer && signed && (
                  <Button onClick={() => void save()} disabled={saving || !dirty} className={cn(justSaved && !dirty && "disabled:opacity-100")}>
                    {saving ? <Loader2 className="animate-spin" /> : justSaved && !dirty ? <Check className="text-success" /> : null} {justSaved && !dirty ? tr("saved") : tr("save")}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
