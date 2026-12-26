import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlarmClock, Check, Footprints, Ghost, HeartPulse, Loader2, MessagesSquare, Network, Palette, RotateCcw, Timer, Undo2, Volume2, type LucideIcon } from "lucide-react";

import type { AnswerSettings, AnswerSettingsPatch, Effort, PersonSettings, Preferences, PreferencesPatch, SettingsPatch, WakeUnit } from "../protocol";
import { Alert } from "../ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { InlineError } from "../ui/inline-error";
import { Tip } from "../ui/tip";
import { Button } from "../ui/button";
import { ValueRow } from "../ui/copy-value";
import { Choice, Field, Group, Note, NumberControl, Row, Stepper, ToggleRow } from "../ui/fields";
import { LanguageSelect } from "../ui/language-select";
import { Select } from "../ui/select";
import { PanelError } from "../ui/load-error";
import { Delayed, PanelSkeleton } from "../ui/skeleton";
import { Segmented } from "../ui/segmented";
import { SettingsShell, type SettingsTab } from "../ui/settings-shell";
import { cn } from "../ui/utils";
import { band, lifePatch, needStep, shortDuration } from "../life/settings";
import { Progress, TONE } from "../ui/progress";
import { label as lifeLabel } from "../life/words";
import { character } from "../settings/character";
import { useController, usePanel, useTr } from "./hooks";
import { AnsweringTab } from "./answering";
import { Connections } from "./setup";
import { modKey } from "./keys";
import { sounds } from "./sound";
import { MixField, MusicField } from "./mix";
import { voiceOf } from "./voice";
import { ReadAloud } from "../ui/chat/read-aloud";
import { problemText } from "./problem";
import { type Key } from "./strings";
import type { Autostart } from "./desktop";

type Person = PersonSettings;
type Edits = { settings: Person; prefs: Preferences; answering: AnswerSettings };

type Tab = "movement" | "needs" | "life" | "memory" | "answer" | "look" | "connections";

type Section = "life" | "chat" | "server";

const GROUP_LABEL: Record<Section, Key> = { life: "groupLife", chat: "groupChat", server: "sectionServer" };

const TABS: { key: Tab; label: Key; body: Key; icon: LucideIcon; group: Section }[] = [
  { key: "movement", label: "tabMovement", body: "tabMovementBody", icon: Footprints, group: "life" },
  { key: "needs", label: "tabNeeds", body: "tabNeedsBody", icon: HeartPulse, group: "life" },
  { key: "life", label: "tabLife", body: "tabLifeBody", icon: AlarmClock, group: "life" },
  { key: "memory", label: "tabMemory", body: "tabMemoryBody", icon: MessagesSquare, group: "chat" },
  { key: "answer", label: "tabAnswer", body: "tabAnswerBody", icon: Ghost, group: "chat" },
  { key: "look", label: "tabLook", body: "tabLookBody", icon: Palette, group: "chat" },
  { key: "connections", label: "tabServer", body: "tabServerBody", icon: Network, group: "server" },
];

export const TAB_ALIAS: Record<string, Tab> = { items: "movement", wake: "life", chats: "memory", sound: "look", character: "look", language: "look", listen: "connections", notifications: "look", thinking: "memory", specter: "answer", research: "answer", permissions: "answer" };

const UNITS: [WakeUnit, Key][] = [
  ["minute", "unitMinute"],
  ["hour", "unitHour"],
  ["day", "unitDay"],
  ["week", "unitWeek"],
  ["month", "unitMonth"],
];

const EVERY: Record<WakeUnit, [Key, Key]> = {
  minute: ["everyMinute", "everyMinuteOne"],
  hour: ["everyHour", "everyHourOne"],
  day: ["everyDay", "everyDayOne"],
  week: ["everyWeek", "everyWeekOne"],
  month: ["everyMonth", "everyMonthOne"],
};

export const HOUSE_SPAN_SECONDS_AT = { seconds: 30, speed: 2 };
export const COPIES_MAX = 4;
export const WALK_SPEED = { min: 0.5, max: 4.8 };

export const NEED_DEFAULT_MINUTES: Record<string, number> = { hunger: 120, thirst: 60, sleep: 480, hygiene: 360, oral: 180, toilet: 60, movement: 240 };

export const DEFAULTS = {
  walk_mode: "walk" as const,
  walk_speed: 2,
  copies: COPIES_MAX,
  forced_below: 10,
  leisure: true,
  leisure_gap_min: 1,
  leisure_gap_max: 3,
  wake: { enabled: true, every: 5, unit: "minute" as WakeUnit, quiet_from: 22, quiet_to: 9 },
  summary_every: 5,
  context_tokens: 1_000_000,
  show_app_chats: false,
  body: null,
  sound: true,
  auto_speak: false,
  alerts: { waiting: true, triggers: true, proactive: true, robots: true },
  effort: null as Effort | null,
};

export const EFFORTS: { value: Effort | "auto"; label: Key; note: Key }[] = [
  { value: "auto", label: "effortAuto", note: "effortAutoNote" },
  { value: "low", label: "effortLow", note: "effortLowNote" },
  { value: "medium", label: "effortMedium", note: "effortMediumNote" },
  { value: "high", label: "effortHigh", note: "effortHighNote" },
  { value: "xhigh", label: "effortXhigh", note: "effortXhighNote" },
  { value: "max", label: "effortMax", note: "effortMaxNote" },
];

export function effortShown(effort: Effort | null | undefined): Effort | "auto" {
  if (!effort) return "auto";
  return effort === "minimal" ? "low" : effort;
}

const RESETTABLE: Tab[] = ["movement", "needs", "life", "memory", "answer", "look"];

export function restored(tab: Tab, e: Edits): Edits {
  const s = e.settings;
  const D = DEFAULTS;
  switch (tab) {
    case "movement":
      return { ...e, settings: { ...s, walk_mode: D.walk_mode, walk_speed: D.walk_speed, copies: D.copies } };
    case "needs":
      return { ...e, settings: { ...s, forced_below: D.forced_below, needs: s.needs?.map((n) => ({ ...n, minutes: NEED_DEFAULT_MINUTES[n.need] ?? n.minutes })) } };
    case "life":
      return { ...e, settings: { ...s, leisure: D.leisure, leisure_gap_min: D.leisure_gap_min, leisure_gap_max: D.leisure_gap_max, wake: { ...D.wake } } };
    case "memory":
      return { ...e, settings: { ...s, summary_every: D.summary_every, context_tokens: D.context_tokens, show_app_chats: D.show_app_chats }, prefs: { ...e.prefs, effort: D.effort } };
    case "answer":
      return { ...e, answering: { ...e.answering, chat: null, specter: null } };
    case "look":
      return { ...e, settings: { ...s, body: D.body }, prefs: { ...e.prefs, sound: D.sound, auto_speak: D.auto_speak, alerts: { ...D.alerts } } };
    default:
      return e;
  }
}

export function problems(e: Edits): Partial<Record<Tab, Key>> {
  const out: Partial<Record<Tab, Key>> = {};
  const s = e.settings;
  if (s.leisure_gap_min !== undefined && s.leisure_gap_max !== undefined && s.leisure_gap_min > s.leisure_gap_max) out.life = "gapOrder";
  return out;
}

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

function NeedRow({ label, value, now, rate, children }: { label: string; value: number; now: string; rate: string; children: ReactNode }) {
  const tone = band(value);
  return (
    <div data-stepper data-need-row className="grid grid-cols-[132px_minmax(0,1fr)_164px] items-center gap-x-6 px-4 py-3">
      <div className="min-w-0">
        <p className="truncate text-[13px] font-medium text-foreground/90">{label}</p>
        <p className={cn("text-[11.5px] tabular-nums", TONE[tone].text)}>{now}</p>
      </div>
      <div className="min-w-0">
        <Progress data-need-meter={tone} role="meter" aria-label={label} value={value} tone={tone} />
        <p data-effect className="mt-1.5 text-[11.5px] text-muted-foreground tabular-nums">{rate}</p>
      </div>
      {children}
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

function hour(n: number): string {
  return `${String(n).padStart(2, "0")}:00`;
}

function PersonTab({ tab, edits, setEdits }: { tab: Tab; edits: Edits; setEdits: (next: Edits) => void }) {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const langSaving = usePanel((p) => p.ui.langSaving);
  const langError = usePanel((p) => p.ui.langError);
  const s = edits.settings;
  const p = edits.prefs;
  const L = s.continuity_limits;
  const locale = lang === "tr" ? "tr-TR" : "en-US";
  const num = (n: number) => n.toLocaleString(locale);
  const setS = (patch: Partial<Person>) => setEdits({ ...edits, settings: { ...s, ...patch } });
  const setP = (patch: Partial<Preferences>) => setEdits({ ...edits, prefs: { ...p, ...patch } });
  const setAnswering = (patch: Partial<AnswerSettings>) => setEdits({ ...edits, answering: { ...edits.answering, ...patch } });
  switch (tab) {
    case "movement": {
      const span = Math.round((HOUSE_SPAN_SECONDS_AT.seconds * HOUSE_SPAN_SECONDS_AT.speed) / s.walk_speed);
      const rest = COPIES_MAX - s.copies;
      return (
        <div className="space-y-8">
          <Field title={tr("walkMode")} description={tr("walkModeHint")}>
            <div role="radiogroup" aria-label={tr("walkMode")} className="grid grid-cols-2 gap-2.5">
              <Choice selected={s.walk_mode === "walk"} onSelect={() => setS({ walk_mode: "walk" })} title={tr("walk")} note={tr("walkNote")} meta={<Footprints className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />} />
              <Choice selected={s.walk_mode === "teleport"} onSelect={() => setS({ walk_mode: "teleport" })} title={tr("teleport")} note={tr("teleportNote")} meta={<Timer className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />} />
            </div>
          </Field>
          <Field title={tr("speedItems")} description={tr("speedItemsHint")}>
            <Group>
              <Stepper label={tr("walkSpeed")} hint={tr("walkSpeedHint")} unit={tr("walkSpeedUnit")} effect={tr("walkSpeedEffect", { s: span })} value={s.walk_speed} min={WALK_SPEED.min} max={WALK_SPEED.max} step={0.1} decimals={1} disabled={s.walk_mode === "teleport"} onChange={(v) => setS({ walk_speed: v })} />
              <Stepper label={tr("copies")} hint={tr("copiesHint")} unit={tr("copiesUnit")} effect={rest === 0 ? tr("copiesAll") : s.copies === 1 ? tr("copiesOne") : tr("copiesEffect", { n: s.copies, rest })} value={s.copies} min={1} max={COPIES_MAX} onChange={(v) => setS({ copies: v })} />
            </Group>
          </Field>
        </div>
      );
    }
    case "needs": {
      if (!s.needs || !s.life_limits) return <LifePending />;
      const limits = s.life_limits;
      const forced = s.forced_below ?? 0;
      const words = { day: tr("durDay"), hour: tr("durHour"), minute: tr("durMinute") };
      const rate = (minutes: number) => (6000 / minutes).toLocaleString(locale, { maximumFractionDigits: minutes > 600 ? 1 : 0 });
      return (
        <div className="space-y-8">
          <Field title={tr("needsRunDown")} description={tr("needsHint")}>
            <Group data-needs>
              <div aria-hidden="true" className="grid grid-cols-[132px_minmax(0,1fr)_164px] gap-x-6 bg-foreground/[0.02] px-4 py-2 text-[11px] font-medium tracking-[0.04em] text-muted-foreground uppercase">
                <span>{tr("needCol")}</span>
                <span>{tr("needNowCol")}</span>
                <span className="text-center">{tr("needFallCol")}</span>
              </div>
              {s.needs.map((n) => {
                const name = lifeLabel("need", n.need, lang);
                return (
                  <NeedRow key={n.need} label={name} value={n.value} now={tr("needNow", { n: Math.round(n.value) })} rate={tr("needRate", { n: rate(n.minutes) })}>
                    <NumberControl
                      label={name}
                      format={(v) => shortDuration(v, words)}
                      move={needStep}
                      value={n.minutes}
                      min={limits.minutes_min}
                      max={limits.minutes_max}
                      onChange={(v) => setS({ needs: s.needs!.map((x) => (x.need === n.need ? { ...x, minutes: v } : x)) })}
                    />
                  </NeedRow>
                );
              })}
              <Note icon={<Timer />}>{tr("needRange", { min: shortDuration(limits.minutes_min, words), max: shortDuration(limits.minutes_max, words) })}</Note>
            </Group>
          </Field>
          <Field title={tr("urgentTitle")} description={tr("urgentHint")}>
            <Group>
              <Stepper label={tr("forcedBelow")} hint={tr("forcedBelowHint")} unit={tr("pointsUnit")} effect={forced === 0 ? tr("forcedOff") : tr("forcedEffect", { n: forced })} value={forced} min={0} max={limits.forced_below_max} onChange={(v) => setS({ forced_below: v })} />
            </Group>
          </Field>
        </div>
      );
    }
    case "life": {
      const w = s.wake;
      const setW = (patch: Partial<typeof w>) => setS({ wake: { ...w, ...patch } });
      const bad = problems(edits).life !== undefined;
      const [many, one] = EVERY[w.unit];
      const hours = Array.from({ length: L.hour_max + 1 }, (_, h) => h);
      return (
        <div className="space-y-8">
          <Field title={tr("leisureTitle")} description={tr("leisureTitleHint")}>
            {s.leisure === undefined || !s.life_limits ? (
              <LifePending />
            ) : (
              <>
                <Group data-leisure>
                  <ToggleRow checked={s.leisure} onChange={(v) => setS({ leisure: v })} label={tr("leisure")} description={tr("leisureHint")} />
                  <Stepper label={tr("leisureGapMin")} hint={tr("gapMinHint")} unit={tr("minutesUnit")} value={s.leisure_gap_min ?? 1} min={s.life_limits.gap_min} max={s.life_limits.gap_max} disabled={!s.leisure} invalid={bad} onChange={(v) => setS({ leisure_gap_min: v })} />
                  <Stepper label={tr("leisureGapMax")} hint={tr("gapMaxHint")} unit={tr("minutesUnit")} value={s.leisure_gap_max ?? 3} min={s.life_limits.gap_min} max={s.life_limits.gap_max} disabled={!s.leisure} invalid={bad} onChange={(v) => setS({ leisure_gap_max: v })} />
                  {s.leisure && !bad && <Note icon={<Timer />}>{tr("gapEffect", { min: s.leisure_gap_min ?? 1, max: s.leisure_gap_max ?? 3 })}</Note>}
                </Group>
                <InlineError message={bad ? tr("gapOrder") : null} className="mt-2" />
              </>
            )}
          </Field>
          <Field title={tr("wakeTitle")} description={tr("wakeTitleHint")}>
            <Group data-wake>
              <ToggleRow checked={w.enabled} onChange={(v) => setW({ enabled: v })} label={tr("wake")} description={tr("wakeRule", { days: L.wake_recent_days })} />
              <Row label={tr("wakeEvery")} hint={tr("wakeEveryHint")} disabled={!w.enabled}>
                <div data-wake-every className="flex items-center gap-2">
                  <NumberControl label={tr("wakeEvery")} value={w.every} min={1} max={L.wake_every_max} disabled={!w.enabled} onChange={(v) => setW({ every: v })} />
                  <Select aria-label={tr("wakeUnit")} className="w-32" value={w.unit} disabled={!w.enabled} onChange={(e) => setW({ unit: e.target.value as WakeUnit })}>
                    {UNITS.map(([unit, label]) => (
                      <option key={unit} value={unit}>
                        {tr(label)}
                      </option>
                    ))}
                  </Select>
                </div>
              </Row>
              <Row label={tr("quietHours")} hint={<span data-quiet="">{w.enabled ? tr("quietHoursHint") : tr("quietOff")}</span>} disabled={!w.enabled}>
                <div data-quiet-hours className="flex items-center gap-2">
                  <Select aria-label={tr("quietFrom")} className="w-24" value={w.quiet_from} disabled={!w.enabled} onChange={(e) => setW({ quiet_from: Number(e.target.value) })}>
                    {hours.map((h) => (
                      <option key={h} value={h}>
                        {hour(h)}
                      </option>
                    ))}
                  </Select>
                  <span className="text-muted-foreground" aria-hidden="true">
                    –
                  </span>
                  <Select aria-label={tr("quietTo")} className="w-24" value={w.quiet_to} disabled={!w.enabled} onChange={(e) => setW({ quiet_to: Number(e.target.value) })}>
                    {hours.map((h) => (
                      <option key={h} value={h}>
                        {hour(h)}
                      </option>
                    ))}
                  </Select>
                </div>
              </Row>
              <Note icon={<AlarmClock />}>{w.enabled ? tr(w.every === 1 ? one : many, { n: w.every }) : tr("wakeOff")}</Note>
            </Group>
          </Field>
        </div>
      );
    }
    case "memory":
      return (
        <div className="space-y-8">
          <Field title={tr("memoryTitle")} description={tr("memoryTitleHint")}>
            <Group>
              <Stepper
                label={tr("summaryEvery")}
                hint={tr("summaryEveryHint")}
                unit={tr("answersUnit")}
                effect={tr(s.summary_every === 1 ? "summaryEffectOne" : "summaryEffect", { n: s.summary_every, idle: L.summary_idle_minutes })}
                value={s.summary_every}
                min={L.summary_every_min}
                max={L.summary_every_max}
                onChange={(v) => setS({ summary_every: v })}
              />
              <Stepper
                label={tr("contextSize")}
                hint={tr("contextSizeHint")}
                unit={tr("tokenUnit")}
                effect={tr("contextEffect", { at: num(Math.round((s.context_tokens * L.compaction_percent) / 100)), cut: L.compact_percent })}
                value={s.context_tokens}
                min={L.context_tokens_min}
                max={L.context_tokens_max}
                step={50_000}
                onChange={(v) => setS({ context_tokens: v })}
              />
            </Group>
          </Field>
          <Field title={tr("effortTitle")} description={tr("effortHint")}>
            <div data-effort className="space-y-2">
              <Segmented<Effort | "auto">
                fill
                label={tr("effortTitle")}
                value={effortShown(p.effort)}
                onChange={(v) => setP({ effort: v === "auto" ? null : v })}
                options={EFFORTS.map((o) => ({ value: o.value, label: tr(o.label), hint: tr(o.note) }))}
              />
              <p data-effort-note className="text-[12px] leading-5 text-muted-foreground">
                {tr(EFFORTS.find((o) => o.value === effortShown(p.effort))?.note ?? "effortAutoNote")}
              </p>
            </div>
          </Field>
          <Field title={tr("appChatsTitle")} description={tr("appChatsTitleHint")}>
            <Group>
              <ToggleRow checked={s.show_app_chats} onChange={(v) => setS({ show_app_chats: v })} label={tr("showAppChats")} description={tr("showAppChatsHint")} />
            </Group>
          </Field>
          {s.database_bytes !== undefined && (
            <Field title={tr("storageTitle")} description={tr("storageHint")}>
              <Group>
                <Row label={tr("storageSize")} hint={tr("storageSizeHint")}>
                  <span data-database-bytes className="inline-flex h-9 w-[164px] items-center justify-center rounded-lg bg-foreground/[0.04] text-[13px] font-medium tabular-nums text-foreground ring-1 ring-inset ring-border/60">
                    {tr("megabytes", { n: (s.database_bytes / 1_048_576).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}
                  </span>
                </Row>
              </Group>
            </Field>
          )}
        </div>
      );
    case "answer":
      return <AnsweringTab answering={edits.answering} setAnswering={setAnswering} />;
    case "look": {
      const alerts = p.alerts ?? DEFAULTS.alerts;
      const setA = (patch: Partial<typeof alerts>) => setP({ alerts: { ...alerts, ...patch } });
      return (
        <div className="space-y-8">
          <Field title={tr("character")} description={tr("characterHint")}>
            <div role="radiogroup" aria-label={tr("character")} className="grid grid-cols-3 gap-2.5">
              <Choice selected={s.body === null} onSelect={() => setS({ body: null })} title={tr("fromProfile")} note={tr("fromProfileNote")} />
              <Choice selected={s.body === "female"} onSelect={() => setS({ body: "female" })} title={tr("female")} />
              <Choice selected={s.body === "male"} onSelect={() => setS({ body: "male" })} title={tr("male")} />
            </div>
          </Field>
          <Field title={tr("soundTitle")} description={tr("soundTitleHint")}>
            <Group>
              <ToggleRow checked={p.sound} onChange={(v) => setP({ sound: v })} label={tr("sound")} description={tr("soundHint")} />
              <Row label={tr("soundSample")} hint={tr("soundSampleHint")} disabled={!p.sound}>
                <Button variant="secondary" size="sm" disabled={!p.sound} onClick={() => sounds.preview("received")} className="w-[164px]">
                  <Volume2 /> {tr("soundTest")}
                </Button>
              </Row>
            </Group>
          </Field>
          <Field title={tr("voiceTitle")} description={tr("voiceTitleHint")}>
            <ReadAloud checked={p.auto_speak ?? false} onChange={(v) => setP({ auto_speak: v })} />
          </Field>
          <MixField />
          <MusicField />
          <Field title={tr("tabNotifications")} description={tr("alertsHint")}>
            <Group data-alerts>
              <ToggleRow checked={alerts.waiting} onChange={(v) => setA({ waiting: v })} label={tr("alertWaiting")} description={tr("alertWaitingHint")} />
              <ToggleRow checked={alerts.triggers} onChange={(v) => setA({ triggers: v })} label={tr("alertTriggers")} description={tr("alertTriggersHint")} />
              <ToggleRow checked={alerts.proactive} onChange={(v) => setA({ proactive: v })} label={tr("alertProactive")} description={tr("alertProactiveHint")} />
              <ToggleRow checked={alerts.robots} onChange={(v) => setA({ robots: v })} label={tr("alertRobots")} description={tr("alertRobotsHint")} />
            </Group>
          </Field>
          <Field title={tr("tabLanguage")} description={tr("languageHint")}>
            <div data-language className="flex items-center gap-3">
              <LanguageSelect onChange={(next) => c.setLang(next)} disabled={langSaving} className="w-full max-w-xs" />
              {langSaving && (
                <span className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {tr("saving")}
                </span>
              )}
            </div>
            {langError && <InlineError data-language-error message={`${tr("languageSaveFailed")}: ${langError}`} />}
          </Field>
        </div>
      );
    }
    default:
      return null;
  }
}

function ServerTab() {
  const tr = useTr();
  const setup = usePanel((p) => p.ui.setup);
  if (!setup) return null;
  return (
    <div className="space-y-8">
      <Field title={tr("tabListen")} description={tr("listenTitleHint")}>
        <div data-listen className="space-y-2">
          <ValueRow label={tr("listenAddress")} value={setup.listen} />
          <ValueRow label={tr("mcpAddress")} value={setup.mcp_url} />
          <p className="pt-1 text-[12px] leading-5 text-muted-foreground">{tr("listenHint")}</p>
        </div>
      </Field>
      <Field title={tr("connections")} description={tr("connectionsHint")}>
        <Connections />
      </Field>
      <AutostartField />
    </div>
  );
}

const AUTOSTART_TEXT: Record<Autostart["state"], Key> = {
  on: "autostartOn",
  needs_approval: "autostartNeedsApproval",
  off_in_system: "autostartOffInSystem",
  failed: "autostartFailed",
  signed_only: "autostartSignedOnly",
  not_in_dev: "autostartNotInDev",
  unsupported: "autostartUnsupported",
};

function AutostartField() {
  const tr = useTr();
  const c = useController();
  const [state, setState] = useState<Autostart | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void c.autostart().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, [c]);
  if (!state) return null;
  const retry = () => {
    setBusy(true);
    setFailed(false);
    void c.autostart(true).then((s) => {
      if (s) setState(s);
      setFailed(s === null);
      setBusy(false);
    });
  };
  return (
    <Field title={tr("autostartTitle")} description={tr("autostartHint")}>
      <Group data-autostart={state.state}>
        <Row
          label={tr(AUTOSTART_TEXT[state.state], { reason: state.reason ?? "" })}
          hint={
            failed ? (
              <span data-autostart-error role="alert" className="text-destructive">
                {tr("autostartRetryFailed")}
              </span>
            ) : undefined
          }
        >
          {state.state === "failed" && (
            <Button variant="outline" size="sm" disabled={busy} onClick={retry}>
              {busy ? <Loader2 className="animate-spin" /> : <RotateCcw />} {tr("autostartRetry")}
            </Button>
          )}
        </Row>
      </Group>
    </Field>
  );
}

function usePerson(open: boolean, onLoad: (loaded: Edits) => void) {
  const c = useController();
  const [loaded, setLoaded] = useState<Edits | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    Promise.all([c.api.settings(), c.api.preferences(), c.api.answering()]).then(
      ([settings, prefs, answering]) => {
        if (!live) return;
        setLoaded({ settings, prefs, answering });
        onLoad({ settings, prefs, answering });
      },
      (e) => live && setError(problemText(c.ui.lang, e)),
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
  const [edits, setEdits] = useState<Edits | null>(null);
  const person = usePerson(open && signed, setEdits);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const lifeMissing = edits !== null && edits.settings.needs === undefined;
  const issues = edits ? problems(edits) : {};
  const tabs: SettingsTab<Tab>[] = useMemo(
    () =>
      TABS.filter((t) => (t.group === "server" ? local : signed)).map((t) => ({
        key: t.key,
        label: tr(t.label),
        description: tr(t.body),
        icon: t.icon,
        group: t.group,
        dot: issues[t.key] ? ("warning" as const) : (t.key === "needs" || t.key === "life") && lifeMissing ? ("muted" as const) : undefined,
      })),
    [signed, local, tr, lifeMissing, issues.life],
  );

  useEffect(() => {
    if (!open) return;
    const want = wanted ? (TAB_ALIAS[wanted] ?? wanted) : null;
    const pick = tabs.find((t) => t.key === want) ?? tabs[0];
    if (pick) setTab(pick.key);
    setJustSaved(false);
    setSaveError(null);
    setNote(null);
  }, [open, wanted]);

  const current = tabs.find((t) => t.key === tab) ?? tabs[0];
  const settingsPatch = edits && person.loaded ? settingsChange(person.loaded.settings, edits.settings) : {};
  const prefsPatch = edits && person.loaded ? diff(person.loaded.prefs, edits.prefs) : {};
  const answeringPatch: AnswerSettingsPatch = edits && person.loaded ? diff({ chat: person.loaded.answering.chat, specter: person.loaded.answering.specter }, { chat: edits.answering.chat, specter: edits.answering.specter }) : {};
  const dirty = Object.keys(settingsPatch).length + Object.keys(prefsPatch).length + Object.keys(answeringPatch).length > 0;
  const blocked = Object.keys(issues).length > 0;

  const save = async () => {
    if (!edits || !person.loaded || !dirty || blocked || saving) return;
    setSaving(true);
    setSaveError(null);
    let done = person.loaded;
    try {
      if (Object.keys(settingsPatch).length) {
        const settings = await c.api.changeSettings(settingsPatch);
        done = { ...done, settings };
        if ("body" in settingsPatch) character.apply({ body: settings.body ?? null }, { gender: settings.gender ?? null });
        if (settings.looks) character.serve(settings.looks);
      }
      if (Object.keys(prefsPatch).length) {
        const prefs = await c.api.changePreferences(prefsPatch as PreferencesPatch);
        done = { ...done, prefs };
        sounds.enabled = prefs.sound;
        voiceOf(c).took(prefs);
        if (prefs.alerts) c.alerts = { ...prefs.alerts };
      }
      if (Object.keys(answeringPatch).length) done = { ...done, answering: await c.api.changeAnswering(answeringPatch) };
      person.setLoaded(done);
      setEdits(done);
      setJustSaved(true);
      setNote(null);
    } catch (e) {
      person.setLoaded(done);
      setSaveError(problemText(lang, e));
    } finally {
      setSaving(false);
    }
  };

  const close = () => {
    if (saving) return;
    if (dirty) setLeaving(true);
    else c.closeSettings();
  };
  const discard = () => {
    setEdits(person.loaded);
    setNote(null);
    setSaveError(null);
  };

  const isServer = current?.group === "server";
  const canReset = !isServer && signed && edits !== null && current !== undefined && RESETTABLE.includes(current.key);
  const failed = !isServer && saveError !== null && dirty;
  const status = isServer ? tr("serverApplied") : blocked ? tr("invalid") : failed ? tr("saveFailed") : dirty ? tr("unsaved") : justSaved ? tr("saved") : tr("personApplied");
  return (
    <>
      <SettingsShell
        open={open}
        onOpenChange={(next) => !next && close()}
        title={tr("settingsTitle")}
        description={tr("settingsBody")}
        tabs={tabs}
        groupLabel={(g) => tr(GROUP_LABEL[g as Section] ?? "sectionYou")}
        active={current}
        onSelect={setTab}
        footer={
          <div className="flex w-full flex-col gap-3">
          {failed && (
            <Alert tone="destructive" data-save-error className="px-3.5 py-2.5">
              {tr("saveFailedWhy", { reason: saveError })}
            </Alert>
          )}
          <div
            data-settings-footer
            className="flex w-full items-center justify-between gap-3"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                void save();
              }
            }}
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              {canReset && (
                <Tip content={tr("restoreHint")} align="start">
                  <Button
                    variant="ghost"
                    size="sm"
                    data-action="restore"
                    className="-ml-2 gap-1.5 text-muted-foreground"
                    onClick={() => {
                      setEdits(restored(current.key, edits));
                      setJustSaved(false);
                      setNote(tr("restored"));
                    }}
                  >
                    <RotateCcw /> {tr("restoreDefaults")}
                  </Button>
                </Tip>
              )}
              <p data-save-state className="flex min-w-0 items-center gap-2 text-[12px] whitespace-nowrap text-muted-foreground" aria-live="polite">
                {!isServer && (blocked || dirty) && <span className={cn("size-2 shrink-0 rounded-full", blocked || failed ? "bg-destructive" : "bg-warning")} aria-hidden="true" />}
                {!isServer && !dirty && justSaved && <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />}
                <span className={cn("truncate leading-tight", blocked || failed ? "text-destructive" : dirty ? "text-warning" : "")}>{note && dirty && !failed ? note : status}</span>
              </p>
            </div>
            <div className="flex shrink-0 gap-2">
              {!isServer && dirty ? (
                <Button variant="outline" onClick={discard} disabled={saving}>
                  <Undo2 /> {tr("discard")}
                </Button>
              ) : (
                <Button variant="outline" onClick={close} disabled={saving}>
                  {tr("close")}
                </Button>
              )}
              {!isServer && signed && (
                <Tip content={tr("saveShortcut", { key: `${modKey()}S` })}>
                  <Button data-action="save-settings" onClick={() => void save()} disabled={saving || !dirty || blocked} className="min-w-[96px] disabled:bg-linear-to-br disabled:text-primary-foreground disabled:opacity-45">
                    {saving ? <Loader2 className="animate-spin" /> : null} {tr("save")}
                  </Button>
                </Tip>
              )}
            </div>
          </div>
          </div>
        }
      >
        <div
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              void save();
            }
          }}
        >
          {isServer && current ? (
            <ServerTab />
          ) : person.error ? (
            <PanelError title={tr("settingsFailed")} hint={person.error} onRetry={person.reload} className="min-h-[360px]" />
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
                setNote(null);
              }}
            />
          ) : null}
        </div>
      </SettingsShell>
      <AlertDialog open={leaving} onOpenChange={setLeaving}>
        <AlertDialogContent data-discard-dialog>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("discardTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("discardBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("keepEditing")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setLeaving(false);
                setEdits(person.loaded);
                c.closeSettings();
              }}
            >
              {tr("discard")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
