import { useEffect, useState } from "react";
import { Dices, Footprints, History, Info, Keyboard, LogOut, Settings2 } from "lucide-react";
import { ENTER_WORLD_EVENT, FIRST_PERSON_EVENT, LEAVE_WORLD_EVENT, isFirstPerson } from "../live/mode";
import { useGame, useGameStore } from "./games/store";

import { WorldMark } from "../ui/icons";
import { LanguageSelect } from "../ui/language-select";
import { HeaderButton, HeaderMenu } from "../ui/header-button";
import { TipLabel } from "../ui/kbd";
import { HELP_EVENT, INFO_EVENT, keysOf } from "./shortcuts";
import { Tip } from "../ui/tip";
import { cn } from "../ui/utils";
import { useHeaderFold } from "../ui/header-fold";
import { useController, usePanel, useTr } from "./hooks";
import { nameOf } from "./engram";
import { say } from "./strings";
import { blackshardOf, COPY, stepsOf } from "./blackshard";

type Tone = "ok" | "warn" | "bad" | "idle";

const DOT: Record<Tone, string> = {
  ok: "bg-success shadow-[0_0_0_3px_color-mix(in_oklab,var(--success)_18%,transparent)]",
  warn: "bg-warning shadow-[0_0_0_3px_color-mix(in_oklab,var(--warning)_18%,transparent)]",
  bad: "bg-destructive shadow-[0_0_0_3px_color-mix(in_oklab,var(--destructive)_18%,transparent)]",
  idle: "bg-muted-foreground/60 animate-pulse motion-reduce:animate-none",
};

function Status({ textRef }: { textRef?: (el: HTMLElement | null) => void }) {
  const tr = useTr();
  const phase = usePanel((p) => p.state.phase);
  const socket = usePanel((p) => p.state.socket);
  const netOff = usePanel((p) => p.ui.netOff);
  const connection = usePanel((p) => p.state.connection);
  const lang = usePanel((p) => p.ui.lang);
  if (phase !== "open")
    return (
      <p ref={textRef} className="truncate text-[11.5px] leading-tight text-muted-foreground">
        <span className="brand-text font-semibold">BlackShard</span>
      </p>
    );
  const socketKey = socket === "open" ? "socketOpen" : netOff ? "socketNetOff" : socket === "connecting" ? "socketConnecting" : "socketClosed";
  const shortKey = socket === "open" ? "socketOpenShort" : netOff ? "socketNetOffShort" : socket === "connecting" ? "socketConnectingShort" : "socketClosedShort";
  const hooks = connection?.hooks ?? "unknown";
  const blackshard = blackshardOf(connection);
  const copy = blackshard === "ready" || stepsOf(connection) ? null : COPY[blackshard];
  const trouble = hooks === "setup" || hooks === "reconnect" ? hooks : null;
  const troubleFull = trouble && (connection?.warning ? say(lang, connection.warning) : tr(trouble === "setup" ? "stepHooks" : "stepHooksReconnect"));
  const tone: Tone = socket !== "open" ? (socket === "connecting" ? "idle" : "bad") : !connection ? "idle" : copy ? copy.tone : hooks === "linked" ? "ok" : "warn";
  const state = connection && socket === "open" ? (copy ? tr(copy.short) : hooks === "unknown" ? tr("hooksUnknownShort") : trouble ? tr(trouble === "setup" ? "hooksSetupShort" : "hooksReconnectShort") : tr("online")) : tr(shortKey);
  const full = connection && socket === "open" ? (copy ? tr(copy.full) : hooks === "unknown" ? tr("hooksUnknown") : (troubleFull ?? tr("online"))) : tr(socketKey);
  return (
    <Tip content={connection ? tr("statusTip", { conn: connection.name, state: full }) : full} align="start" className="min-w-0 max-w-full">
      <p ref={textRef} data-status role="status" aria-live="polite" className="flex min-w-0 items-center gap-2 text-[11.5px] leading-tight text-muted-foreground">
        <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", DOT[tone])} />
        <span aria-hidden="true" data-status-text className="flex min-w-0 items-baseline gap-1">
          <span data-status-state className={cn("min-w-0 truncate font-medium", tone === "ok" ? "text-foreground/85" : tone === "bad" ? "text-destructive" : tone === "warn" ? "text-warning" : "")}>{state}</span>
          {connection && socket === "open" && <span className="min-w-0 shrink-[2] truncate">· {connection.name}</span>}
        </span>
        <span className="sr-only">{connection && socket === "open" ? `${full} · ${connection.name}` : full}</span>
      </p>
    </Tip>
  );
}

// "Dünyaya gir" / "Çık" (DUNYAYA-GIRIS.md): asks the scene to bring the person's own body in or take it out, and
// shows which one the scene is in.
function useInside(): boolean {
  const [inside, setInside] = useState(isFirstPerson);
  useEffect(() => {
    const on = (e: Event) => setInside(!!(e as CustomEvent<{ on?: boolean }>).detail?.on);
    window.addEventListener(FIRST_PERSON_EVENT, on);
    return () => window.removeEventListener(FIRST_PERSON_EVENT, on);
  }, []);
  return inside;
}

export function PanelHeader() {
  const c = useController();
  const tr = useTr();
  const world = usePanel(nameOf);
  const local = usePanel((p) => p.ui.local);
  const phase = usePanel((p) => p.state.phase);
  const activity = usePanel((p) => p.ui.activityOpen);
  const canSettings = phase === "open" || (local === true && phase !== "missing" && phase !== "checking");
  const lang = usePanel((p) => p.ui.lang);
  const socket = usePanel((p) => p.state.socket);
  const connection = usePanel((p) => p.state.connection?.name ?? "");
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const [title, setTitle] = useState<HTMLElement | null>(null);
  const [status, setStatus] = useState<HTMLElement | null>(null);
  const open = phase === "open";
  const fold = useHeaderFold(header, [title, status], open, canSettings, `${world}|${lang}|${socket}|${connection}`, 2);
  const inside = useInside();
  const narrow = fold > 0;
  const games = useGameStore();
  const gameOpen = useGame((s) => s.open);
  const actions = [
    ...(fold === 2 && open ? [{ icon: Dices, label: tr("gamesTitle"), action: "games", onSelect: () => games.toggle() }] : []),
    ...(fold === 2 && open ? [{ icon: History, label: tr("activityTitle"), action: "activity", onSelect: () => c.toggleActivity() }] : []),
    ...(fold === 2 && canSettings ? [{ icon: Settings2, label: tr("settings"), action: "settings", onSelect: () => c.openSettings() }] : []),
    ...(open ? [{ icon: Keyboard, label: tr("shortcutsButton"), action: "shortcuts", onSelect: () => c.doc.dispatchEvent(new Event(HELP_EVENT)) }] : []),
    { icon: Info, label: tr("infoButton"), action: "info", onSelect: () => c.doc.dispatchEvent(new CustomEvent(INFO_EVENT)) },
  ];
  return (
    <header ref={setHeader} data-panel-header data-narrow={narrow || undefined} data-fold={fold} className="relative flex h-16 shrink-0 items-center gap-3 border-b border-border/60 bg-gradient-to-b from-foreground/[0.03] to-transparent px-4">
      <span className="relative grid size-10 shrink-0 place-items-center rounded-2xl bg-background/60 shadow-[inset_0_1px_0_color-mix(in_oklab,var(--foreground)_8%,transparent)] ring-1 ring-inset ring-white/10">
        <WorldMark className="h-7 w-auto" />
      </span>
      <div className="min-w-0 flex-1">
        <h1 ref={setTitle} data-world-title className="truncate text-[15px] leading-tight font-semibold tracking-[-0.01em] text-foreground">
          Engram World{world && <span className="font-normal text-foreground/70"> · {world}</span>}
        </h1>
        <div className="mt-1 flex min-w-0">
          <Status textRef={setStatus} />
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {open && <HeaderButton icon={inside ? LogOut : Footprints} label={tr(inside ? "leaveWorld" : "enterWorld")} hint={tr(inside ? "leaveWorldHint" : "enterWorldHint")} onClick={() => c.doc.dispatchEvent(new Event(inside ? LEAVE_WORLD_EVENT : ENTER_WORLD_EVENT))} pressed={inside} data-action="enter-world" />}
        {fold < 2 && phase === "open" && <HeaderButton icon={Dices} label={tr("gamesTitle")} hint={tr("gamesHint")} onClick={() => games.toggle()} pressed={gameOpen} data-action="games" />}
        {fold < 2 && phase === "open" && <HeaderButton icon={History} label={tr("activityTitle")} hint={<TipLabel label={tr("activityHint")} keys={keysOf("activity")} />} onClick={() => c.toggleActivity()} pressed={activity} data-action="activity" />}
        {fold < 2 && canSettings && <HeaderButton icon={Settings2} label={tr("settings")} hint={<TipLabel label={tr("settings")} keys={keysOf("settings")} />} onClick={() => c.openSettings()} data-action="settings" />}
        {narrow ? (
          <HeaderMenu items={actions} onLang={(next) => c.setLang(next)} />
        ) : (
          <>
            {phase === "open" && <HeaderButton icon={Keyboard} label={tr("shortcutsButton")} hint={<TipLabel label={tr("shortcutsButton")} keys={["?"]} />} onClick={() => c.doc.dispatchEvent(new Event(HELP_EVENT))} data-action="shortcuts" />}
            <HeaderButton icon={Info} label={tr("infoButton")} onClick={() => c.doc.dispatchEvent(new CustomEvent(INFO_EVENT))} data-action="info" />
            <LanguageSelect compact short onChange={(lang) => c.setLang(lang)} className="shrink-0" />
          </>
        )}
      </div>
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 -bottom-px h-px bg-gradient-to-r from-transparent via-brand-violet/30 to-transparent" />
    </header>
  );
}
