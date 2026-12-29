import { useEffect, useState } from "react";

import type { ChoreView, MopsView } from "../protocol";
import { Chores, type ChoreRow, type MopRow } from "../ui/chores";
import { ROOMS } from "./story";
import { choreLabel, word as t } from "./chores-words";
import { useController } from "./hooks";
import type { Lang } from "./strings";

export const CHORES_TICK_MS = 30_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAYS_FROM = 48 * HOUR;
const DAY = 24 * HOUR;

export function stageOf(c: ChoreView, now: number): number {
  return c.stages.filter((at) => at <= now).length;
}

export function waitedText(ms: number, lang: Lang): string {
  if (ms < MINUTE) return t(lang, "choreWaitedNow");
  if (ms < HOUR) {
    const n = Math.floor(ms / MINUTE);
    return n === 1 ? t(lang, "choreWaitedMinute") : t(lang, "choreWaitedMinutes", { n });
  }
  if (ms < DAYS_FROM) {
    const n = Math.floor(ms / HOUR);
    return n === 1 ? t(lang, "choreWaitedHour") : t(lang, "choreWaitedHours", { n });
  }
  return t(lang, "choreWaitedDays", { n: Math.floor(ms / DAY) });
}

export function leftText(ms: number, lang: Lang): string {
  if (ms < MINUTE) return t(lang, "choreLeftNow");
  if (ms < HOUR) {
    const n = Math.ceil(ms / MINUTE);
    return n === 1 ? t(lang, "choreLeftMinute") : t(lang, "choreLeftMinutes", { n });
  }
  const hours = Math.ceil(ms / HOUR);
  if (hours * HOUR < DAYS_FROM) return hours === 1 ? t(lang, "choreLeftHour") : t(lang, "choreLeftHours", { n: hours });
  return t(lang, "choreLeftDays", { n: Math.max(2, Math.round(ms / DAY)) });
}

export function choreRows(chores: ChoreView[], now: number, lang: Lang): ChoreRow[] {
  const rows = chores.map((c): ChoreRow => {
    const stage = stageOf(c, now);
    const due = stage > 0;
    const part = c.done ? t(lang, "chorePart", { n: c.done }) : undefined;
    return { chore: c.chore, label: choreLabel(c.chore, lang), when: due ? waitedText(now - c.since, lang) : leftText(c.since - now, lang), due, stage, part };
  });
  const since = new Map(chores.map((c) => [c.chore, c.since] as const));
  return rows.sort((a, b) => (a.due === b.due ? (since.get(a.chore) ?? 0) - (since.get(b.chore) ?? 0) : a.due ? -1 : 1));
}

export function mopRows(view: MopsView | null, now: number, lang: Lang): MopRow[] {
  if (!view) return [];
  const at = view.frozen_at === null ? now : Math.min(now, view.frozen_at);
  return view.robots.map((r) => {
    const out = r.legs.length > 0 && at >= r.legs[0].start && at < r.legs[r.legs.length - 1].start + r.legs[r.legs.length - 1].duration_ms;
    const rooms: string[] = [];
    for (const l of r.legs) {
      if (l.kind !== "mop") continue;
      const name = ROOMS[l.room ?? "koridor"]?.[lang] ?? l.room ?? "";
      if (name && !rooms.includes(name)) rooms.push(name);
    }
    const when = view.frozen_at !== null && now >= view.frozen_at ? t(lang, "mopHeld") : out ? t(lang, "mopRound", { rooms: rooms.join(", ") }) : at < r.ready_at ? t(lang, "mopCharging") : t(lang, "mopReady");
    return { id: r.dock, label: t(lang, "mopName", { n: r.index + 1 }), when, busy: out };
  });
}

export function ChoresSlot({ chores, mops = null, lang }: { chores: ChoreView[]; mops?: MopsView | null; lang: Lang }) {
  const c = useController();
  const [now, setNow] = useState(() => c.now());
  useEffect(() => {
    setNow(c.now());
    const id = setInterval(() => setNow(c.now()), CHORES_TICK_MS);
    return () => clearInterval(id);
  }, [c, chores]);
  const rows = choreRows(chores, now, lang);
  const robots = mopRows(mops, now, lang);
  const due = rows.filter((r) => r.due).length;
  return (
    <Chores
      rows={rows}
      words={{
        title: t(lang, "choresTitle"),
        summary: due ? t(lang, "choresSome", { n: due }) : t(lang, "choresNone"),
        none: t(lang, "choresNone"),
        upcoming: t(lang, "choresUpcoming"),
        stage: (n) => t(lang, "choreStage", { n }),
      }}
      mops={robots.length ? { title: t(lang, "mopsTitle"), summary: t(lang, "mopsBusy", { n: robots.filter((r) => r.busy).length, m: robots.length }), rows: robots } : undefined}
    />
  );
}
