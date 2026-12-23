import { useEffect, useMemo, useState } from "react";
import { AlarmClock, BookText, Boxes, Cable, Check, Coffee, Footprints, HeartPulse, Languages, Loader2, MessagesSquare, Network, UserRound, Volume2, type LucideIcon } from "lucide-react";

import type { PersonSettings, Preferences, PreferencesPatch, SettingsPatch, WakeUnit } from "../protocol";
import { Alert } from "../ui/alert";
import { Button } from "../ui/button";
import { ValueRow } from "../ui/copy-value";
import { Choice, Field, Stepper } from "../ui/fields";
import { LoadError } from "../ui/load-error";
import { Delayed, PanelSkeleton } from "../ui/skeleton";
import { SettingsShell, type SettingsTab } from "../ui/settings-shell";
import { Toggle } from "../ui/toggle";
import { cn } from "../ui/utils";
import { falls } from "../life/format";
import { band, lifePatch } from "../life/settings";
import { label as lifeLabel } from "../life/words";
import { character } from "../settings/character";
import { ApiError } from "./client";
import { useController, usePanel, useTr } from "./hooks";
import { Connections } from "./setup";
import { say, type Key } from "./strings";

type Person = PersonSettings;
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

function settingsChange(before: Person, after: Person): SettingsPatch {
  const pick = (p: Person) => ({ show_app_chats: p.show_app_chats, walk_mode: p.walk_mode, walk_speed: p.walk_speed, copies: p.copies, summary_every: p.summary_every, context_tokens: p.context_tokens, body: p.body });
  const patch: SettingsPatch = diff(pick(before), pick(after));
  const wake = diff(before.wake, after.wake);
  if (Object.keys(wake).length) patch.wake = wake;
  if (!before.needs || !after.needs) return patch;
  const minutes = Object.fromEntries(after.needs.map((n) => [n.need, n.minutes]));
  return { ...patch, ...lifePatch(before, minutes, after.forced_below, after.leisure, after.leisure_gap_min, after.leisure_gap_max) };
}

function diff<T extends object>(before: T, after: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[]) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) out[k] = after[k];
  return out;
}

const METER = { ok: "bg-gradient-to-r from-brand-violet to-brand-cyan", mid: "bg-warning", low: "bg-destructive" };
const METER_TEXT = { ok: "text-muted-foreground", mid: "text-warning", low: "text-destructive" };

function NeedMeter({ label, value }: { label: string; value: number }) {
  const tone = band(value);
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div data-need-meter={tone}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] text-muted-foreground">{label}</span>
        <span className={cn("text-[12px] font-medium tabular-nums", METER_TEXT[tone])}>{Math.round(value)} / 100</span>
      </div>
      <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full transition-[width] duration-500 ease-out", METER[tone])} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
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
                  label={tr("needMinutes", { need: lifeLabel("need", n.need, lang) })}
                  hint={falls(n.minutes, lang)}
                  top={<NeedMeter label={lifeLabel("need", n.need, lang)} value={n.value} />}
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
  const [tab, setTab] = useState<Tab>("movement");
  const person = usePerson(open && signed);
  const [edits, setEdits] = useState<Edits | null>(null);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const lifeMissing = edits !== null && edits.settings.needs === undefined;
  const tabs: SettingsTab<Tab>[] = useMemo(
    () =>
      TABS.filter((t) => (t.group === "you" ? signed : local)).map((t) => ({
        key: t.key,
        label: tr(t.label),
        icon: t.icon,
        group: t.group,
        dot: (t.key === "needs" || t.key === "life") && lifeMissing ? ("muted" as const) : undefined,
      })),
    [signed, local, tr, lifeMissing],
  );

  useEffect(() => {
    if (!open) return;
    const pick = tabs.find((t) => t.key === wanted) ?? tabs[0];
    if (pick) setTab(pick.key);
    setJustSaved(false);
    setSaveError(null);
  }, [open, wanted]);
  useEffect(() => setEdits(person.loaded), [person.loaded]);

  const current = tabs.find((t) => t.key === tab) ?? tabs[0];
  const settingsPatch = edits && person.loaded ? settingsChange(person.loaded.settings, edits.settings) : {};
  const prefsPatch = edits && person.loaded ? diff(person.loaded.prefs, edits.prefs) : {};
  const dirty = Object.keys(settingsPatch).length + Object.keys(prefsPatch).length > 0;

  const save = async () => {
    if (!edits || !person.loaded) return;
    setSaving(true);
    setSaveError(null);
    try {
      const settings = Object.keys(settingsPatch).length ? await c.api.changeSettings(settingsPatch) : person.loaded.settings;
      const prefs = Object.keys(prefsPatch).length ? await c.api.changePreferences(prefsPatch as PreferencesPatch) : person.loaded.prefs;
      if ("body" in settingsPatch) character.apply({ body: settings.body ?? null }, { gender: settings.gender ?? null });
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
    <SettingsShell
      open={open}
      onOpenChange={(next) => !next && !saving && c.closeSettings()}
      title={tr("settingsTitle")}
      description={tr("settingsBody")}
      tabs={tabs}
      groupLabel={(g) => (g === "you" ? tr("sectionYou") : tr("sectionServer"))}
      active={current}
      onSelect={setTab}
      footer={
        <>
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
        </>
      }
    >
      {isServer && current ? (
        <ServerTab tab={current.key} />
      ) : person.error ? (
        <LoadError compact title={tr("settingsFailed")} detail={person.error} onRetry={person.reload} />
      ) : !edits ? (
        <Delayed>
          <PanelSkeleton lines={4} />
        </Delayed>
      ) : current ? (
        <PersonTab
          tab={current.key}
          edits={edits}
          setEdits={(next) => {
            setEdits(next);
            setJustSaved(false);
          }}
        />
      ) : null}
      {saveError && !isServer && (
        <Alert tone="destructive" className="mt-5 px-3.5 py-2.5">
          {saveError}
        </Alert>
      )}
    </SettingsShell>
  );
}
