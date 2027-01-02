import { Suspense, lazy, useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { Coachmark, Needs, NEED_ORDER, StatusCard, type NeedMeter } from "../ui/status-card";
import { needName } from "../names";
import { phraseOf, robotsLine, robotsWaitLine, STATES, tabletLine } from "../presence/phrases";
import type { Presence } from "../presence/store";
import { usePresence } from "./presence-context";
import { useController, usePanel, useTr } from "./hooks";
import type { Lang } from "./strings";
import { aboutEngram, useEngram } from "./engram";
import { SeasonChip, dayOf } from "../ui/season-chip";
import { EnterWorldButton } from "./enter-world";
import type { CalendarView } from "../protocol";

export const COACH_KEY = "engram-world-coach-seen";
const ChoresSlot = lazy(() => import("./chores").then((m) => ({ default: m.ChoresSlot })));
const WAITING_TOOLS = new Set(["agent_wait", "agent_status"]);

export function doingOf(p: Presence, lang: Lang, socket: "open" | "connecting" | "closed" = "open"): { text: string; tone: "calm" | "busy" | "waiting" | "quiet"; robots?: boolean; asking?: boolean } {
  if (socket === "closed") return { text: STATES.offline[lang], tone: "quiet" };
  if (!p.ready || socket === "connecting") return { text: STATES.connecting[lang], tone: "quiet" };
  if (!p.open) return { text: STATES.closed[lang], tone: "quiet" };
  if (p.approval) return { text: STATES.approval[lang], tone: "waiting" };
  if (p.animation === "answer_wait") return { text: STATES.asking[lang], tone: "waiting", asking: true };
  if (p.animation && WAITING_TOOLS.has(p.animation)) return { text: robotsWaitLine(p.robots.length, lang), tone: "waiting", robots: true };
  // The tablet outside: its wait, the robots it waits for, or what its screen shows.
  if (p.tablet) {
    if (p.tablet.waiting === "answer") return { text: STATES.asking[lang], tone: "waiting", asking: true };
    if (p.tablet.tool && WAITING_TOOLS.has(p.tablet.tool)) return { text: robotsWaitLine(p.robots.length, lang), tone: "waiting", robots: true };
    return { text: tabletLine(p.tablet.tool, !!p.animation?.startsWith("tablet_seat."), p.answering, lang), tone: "busy" };
  }
  if (p.robots.length > 0 && (!p.animation || p.animation === "idle") && !p.answering) return { text: robotsWaitLine(p.robots.length, lang), tone: "waiting", robots: true };
  if (p.dressing && (p.animation === "wardrobe" || p.animation === "wardrobe.cabin")) return { text: (p.restyle ? STATES.restyling : STATES.dressing)[lang], tone: "busy" };
  const phrase = phraseOf(p.animation, lang);
  if (phrase) return { text: phrase, tone: p.animation === "sleep" ? "quiet" : "busy" };
  if (p.answering) return { text: STATES.writing[lang], tone: "busy" };
  return { text: STATES.idle[lang], tone: "calm" };
}

export function metersOf(p: Presence, lang: Lang): NeedMeter[] {
  if (!p.needs?.length) return [];
  const by = new Map(p.needs.map((n) => [n.need, n] as const));
  return NEED_ORDER.flatMap((key) => {
    const n = by.get(key);
    if (!n) return [];
    return [{ need: key, label: needName(key)?.[lang] ?? key, sentence: lang === "tr" ? n.tr : n.en, value: n.value }];
  });
}

function seen(doc: Document): boolean {
  try {
    return doc.defaultView?.localStorage.getItem(COACH_KEY) === "1";
  } catch {
    return true;
  }
}

function useCoach() {
  const c = useController();
  const [show, setShow] = useState(() => !seen(c.doc));
  useEffect(() => {
    if (!show) return;
    const canvas = c.doc.getElementById("world");
    const done = () => {
      try {
        c.doc.defaultView?.localStorage.setItem(COACH_KEY, "1");
      } catch {
        void 0;
      }
      setShow(false);
    };
    const used = () => done();
    canvas?.addEventListener("pointerdown", used);
    canvas?.addEventListener("wheel", used, { passive: true });
    return () => {
      canvas?.removeEventListener("pointerdown", used);
      canvas?.removeEventListener("wheel", used);
    };
  }, [c, show]);
  const dismiss = () => {
    try {
      c.doc.defaultView?.localStorage.setItem(COACH_KEY, "1");
    } catch {
      void 0;
    }
    setShow(false);
  };
  return { show, dismiss };
}

export function StatusLayer() {
  const c = useController();
  const tr = useTr();
  const lang = usePanel((p) => p.ui.lang);
  const phase = usePanel((p) => p.state.phase);
  const socket = usePanel((p) => p.state.socket);
  const presence = usePresence();
  const coach = useCoach();
  const engram = useEngram();
  if (phase !== "open") return null;
  const doing = doingOf(presence, lang, socket);
  const meters = metersOf(presence, lang);
  const needs = meters.length ? <Needs meters={meters} title={tr("needsTitle")} showLabel={tr("needsShow")} hideLabel={tr("needsHide")} /> : null;
  const chores = presence.chores ? (
    <Suspense fallback={null}>
      <ChoresSlot chores={presence.chores} mops={presence.mops} lang={lang} />
    </Suspense>
  ) : null;
  const name = engram?.name?.trim() || tr("agent");
  return createPortal(
    <>
      <div data-status-slot className="pointer-events-none fixed top-4 left-4 z-[5] flex flex-col items-start gap-2">
        <StatusCard
          name={name}
          photo={engram?.photo}
          about={engram ? aboutEngram(engram, lang) : undefined}
          doing={doing.text}
          tone={doing.tone}
          waitingIcon={doing.robots ? "bot" : doing.asking ? "question" : "lock"}
          robots={presence.robots.length && !doing.robots ? robotsLine(presence.robots.length, lang) : null}
          robotTitles={presence.robots.map((r) => r.title).filter((t): t is string => !!t)}
          needs={
            needs || chores ? (
              <div data-life-row className="flex items-start gap-1">
                {needs && <div className="min-w-0 flex-1">{needs}</div>}
                {chores}
              </div>
            ) : null
          }
        />
      </div>
      <div data-season-slot className={SEASON_SLOT}>
        <EnterWorldButton />
        {presence.calendar && <Calendar calendar={presence.calendar} lang={lang} />}
      </div>
      {coach.show && (
        <div className="pointer-events-none fixed bottom-4 left-4 z-[5]">
          <Coachmark
            title={tr("coachTitle")}
            items={[
              { icon: "drag", label: tr("coachDrag") },
              { icon: "wheel", label: tr("coachWheel") },
              { icon: "double", label: tr("coachDouble") },
            ]}
            dismiss={tr("coachDismiss")}
            onDismiss={coach.dismiss}
          />
        </div>
      )}
    </>,
    c.doc.body,
  );
}

export const SEASON_SLOT = "pointer-events-none fixed top-4 right-[calc(var(--panel-w)+16px)] z-[5] flex max-w-[calc(100%-var(--panel-w)-376px)] justify-end gap-2 max-[1039px]:top-auto max-[1039px]:bottom-4 max-[1039px]:max-w-[calc(100%-var(--panel-w)-32px)]";

export const SEASON_KEY = { winter: "seasonWinter", spring: "seasonSpring", summer: "seasonSummer", autumn: "seasonAutumn" } as const;
export const PART_KEY = { morning: "partMorning", noon: "partNoon", evening: "partEvening", night: "partNight" } as const;

export function Calendar({ calendar, lang }: { calendar: CalendarView; lang: Lang }) {
  const tr = useTr();
  const seasonName = tr(SEASON_KEY[calendar.season]);
  const partName = tr(PART_KEY[calendar.part]);
  const full = tr("calendarTip", { day: dayOf(calendar.date, lang, true), time: calendar.time, season: seasonName, part: partName.toLocaleLowerCase(lang === "tr" ? "tr-TR" : "en-GB") });
  return <SeasonChip date={calendar.date} time={calendar.time} season={calendar.season} part={calendar.part} lang={lang} seasonName={seasonName} partName={partName} full={full} className="max-w-full min-w-0" />;
}
