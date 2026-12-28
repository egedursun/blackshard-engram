import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { LangContext } from "../ui/i18n";
import { setOpener } from "../ui/chat/blackshard/api";
import { setLanguage } from "../ui/chat/blackshard/i18n";
import { NowProvider } from "../ui/chat/clock";
import { BrandLoader } from "../ui/brand-loader";
import { AvatarSeedContext } from "../ui/engram-avatar";
import { panelReady } from "../boot";
import { OpenerProvider } from "../ui/chat/open-link";
import { Toaster } from "../ui/toast";
import { cn } from "../ui/utils";
import type { PanelController } from "./controller";
import { ConversationList } from "./conversation-list";
import { DeleteChat } from "./delete-chat";
import { Conversation } from "./conversation";
import { PanelHeader } from "./header";
import { avatarSeed } from "./engram";
import { ControllerContext, useController, usePanel, useTr } from "./hooks";
import { Login, NoConnections } from "./login";
import { Offline } from "./offline";
import { useSounds } from "./sound";
import { useAutoSpeak } from "./voice";
import { ShortcutSheet } from "./help";
import { HELP_EVENT, INFO_EVENT, SHOW_LIST_EVENT, useShortcuts } from "./shortcuts";
import type { InfoTab } from "./info-copy";
import { PresenceContext } from "./presence-context";
import { StatusLayer } from "./status";
import type { PresenceStore } from "../presence/store";
import { StageLabel } from "./stage";
import { GameContext, GameStore, useGame } from "./games/store";

export const DOCK_QUERY = "(min-width: 2560px)";

const loadSettings = () => import("./settings");
const loadActivity = () => import("./activity");
const loadInfo = () => import("./info");
const GamePaneView = lazy(() => import("./games/pane").then((m) => ({ default: m.GamePane })));
const SettingsDialog = lazy(() => loadSettings().then((m) => ({ default: m.SettingsDialog })));
const ActivityWindow = lazy(() => loadActivity().then((m) => ({ default: m.ActivityWindow })));
const InfoWindow = lazy(() => loadInfo().then((m) => ({ default: m.InfoWindow })));
const FirstRun = lazy(() => import("./setup").then((m) => ({ default: m.FirstRun })));

function Later() {
  const c = useController();
  const settings = usePanel((p) => p.ui.settingsOpen);
  const activity = usePanel((p) => p.ui.activityOpen);
  const phase = usePanel((p) => p.state.phase);
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (phase === "checking" || warm) return;
    const win = c.doc.defaultView as (Window & { requestIdleCallback?: (f: () => void) => number; cancelIdleCallback?: (id: number) => void }) | null;
    let live = true;
    const go = () => {
      if (!live) return;
      void loadSettings();
      if (phase === "open") void loadActivity();
      setWarm(true);
    };
    const idle = win?.requestIdleCallback ? win.requestIdleCallback(go) : null;
    const timer = idle === null ? setTimeout(go, 200) : null;
    return () => {
      live = false;
      if (idle !== null) win?.cancelIdleCallback?.(idle);
      if (timer !== null) clearTimeout(timer);
    };
  }, [c, phase, warm]);
  return (
    <Suspense fallback={null}>
      {(settings || warm) && <SettingsDialog />}
      {activity && <ActivityWindow />}
    </Suspense>
  );
}

function useMedia(query: string): boolean {
  const c = useController();
  const media = c.doc.defaultView?.matchMedia?.(query);
  const [on, setOn] = useState(media?.matches ?? false);
  useEffect(() => {
    if (!media) return;
    const change = () => setOn(media.matches);
    media.addEventListener?.("change", change);
    return () => media.removeEventListener?.("change", change);
  }, [media]);
  return on;
}

type ToastPlace = "top" | "bottom" | "low";

function useToastPlace(): ToastPlace {
  const c = useController();
  const place = useCallback((): ToastPlace => (c.modalOpen() ? "bottom" : c.doc.querySelector("[data-list-overlay][data-open]") ? "low" : "top"), [c]);
  const [now, setNow] = useState<ToastPlace>(place);
  useEffect(() => {
    const win = c.doc.defaultView;
    if (!win?.MutationObserver) return;
    const check = () => setNow(place());
    const observer = new win.MutationObserver(check);
    observer.observe(c.doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-state", "data-open"] });
    check();
    return () => observer.disconnect();
  }, [c, place]);
  return now;
}

const TOAST_PLACE: Record<ToastPlace, string> = {
  top: "top-[136px] right-0 w-[var(--panel-w)]",
  bottom: "inset-x-0 bottom-4",
  low: "bottom-20 right-0 w-[var(--panel-w)]",
};

function Toasts() {
  const c = useController();
  const tr = useTr();
  const items = usePanel((p) => p.ui.toasts);
  const place = useToastPlace();
  return createPortal(
    <div data-toasts data-place={place} className={cn("pointer-events-none fixed z-[60] flex justify-center px-4", TOAST_PLACE[place])}>
      <Toaster items={items} onDismiss={c.dismissToast} label={tr("notifications")} className="w-full max-w-[420px]" />
    </div>,
    c.doc.body,
  );
}

function Chat() {
  const tr = useTr();
  const docked = useMedia(DOCK_QUERY);
  const c = useController();
  const [listOpen, setListOpen] = useState(false);
  const show = docked || listOpen;
  useEffect(() => {
    const open = () => {
      setListOpen(true);
      requestAnimationFrame(() => c.doc.querySelector<HTMLInputElement>('[data-list] input[type="search"]')?.focus());
    };
    c.doc.addEventListener(SHOW_LIST_EVENT, open);
    return () => c.doc.removeEventListener(SHOW_LIST_EVENT, open);
  }, [c]);
  const overlay = !docked && listOpen;
  const close = useCallback(() => {
    setListOpen(false);
    requestAnimationFrame(() => c.focusComposer());
  }, [c]);
  useEffect(() => {
    if (!overlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || c.modalOpen()) return;
      e.preventDefault();
      close();
    };
    c.doc.addEventListener("keydown", onKey);
    return () => c.doc.removeEventListener("keydown", onKey);
  }, [c, overlay, close]);
  return (
    <div className="relative flex min-h-0 flex-1">
      {docked && (
        <aside className="flex w-[320px] shrink-0 flex-col border-r border-border/60 bg-background/20" aria-label={tr("conversations")}>
          <ConversationList />
        </aside>
      )}
      <Conversation docked={docked} listOpen={show} onToggleList={() => (listOpen ? setListOpen(false) : c.doc.dispatchEvent(new Event(SHOW_LIST_EVENT)))} inert={overlay} />
      {!docked && (
        <div data-list-overlay data-open={listOpen || undefined} className={cn("absolute inset-0 z-20 flex flex-col bg-popover", listOpen ? "animate-overlay-in motion-reduce:animate-none" : "hidden")} aria-hidden={!listOpen} inert={!listOpen}>
          <ConversationList onPicked={() => setListOpen(false)} onClose={close} />
        </div>
      )}
      <DeleteChat />
    </div>
  );
}

function Games() {
  const open = useGame((s) => s.open);
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <GamePaneView />
    </Suspense>
  );
}

function Booting() {
  const tr = useTr();
  return (
    <div data-booting className="grid flex-1 place-items-center px-6 pb-16">
      <BrandLoader label={tr("booting")} />
    </div>
  );
}

function Body() {
  const c = useController();
  const phase = usePanel((p) => p.state.phase);
  const connections = usePanel((p) => p.ui.connections);
  const local = usePanel((p) => p.ui.local);
  const joining = usePanel((p) => p.state.phase === "open" && p.state.world === null && p.state.socket !== "closed");
  const waiting = phase === "checking" || (phase === "login" && connections.length === 0 && local === null);
  useEffect(() => {
    if (!waiting && !joining) panelReady(c.doc.defaultView);
  }, [waiting, joining, c]);
  if (waiting) return <Booting />;
  if (phase === "missing") return <Offline />;
  if (phase === "login") {
    if (connections.length === 0)
      return local ? (
        <Suspense fallback={<Booting />}>
          <FirstRun />
        </Suspense>
      ) : (
        <NoConnections />
      );
    return <Login />;
  }
  return <Chat />;
}

function Info() {
  const c = useController();
  const [state, setState] = useState<{ open: boolean; tab: InfoTab; seen: boolean }>({ open: false, tab: "intro", seen: false });
  useEffect(() => {
    const show = (e: Event) => {
      const tab = (e as CustomEvent<InfoTab | undefined>).detail;
      setState((s) => ({ open: true, tab: tab ?? s.tab, seen: true }));
    };
    c.doc.addEventListener(INFO_EVENT, show);
    return () => c.doc.removeEventListener(INFO_EVENT, show);
  }, [c]);
  if (!state.seen) return null;
  return (
    <Suspense fallback={null}>
      <InfoWindow open={state.open} onOpenChange={(open) => setState((s) => ({ ...s, open }))} tab={state.tab} onTab={(tab) => setState((s) => ({ ...s, tab }))} />
    </Suspense>
  );
}

function Lang({ children }: { children: ReactNode }) {
  const c = useController();
  const lang = usePanel((p) => p.ui.lang);
  const now = useCallback(() => c.now(), [c]);
  setLanguage(lang);
  setOpener(c.opener);
  const seed = usePanel((p) => avatarSeed(p.state.world?.world_id, p.state.connection?.connection_id ?? (p.ui.connections.length === 1 ? p.ui.connections[0].connection_id : null)));
  return (
    <LangContext.Provider value={lang}>
      <AvatarSeedContext.Provider value={seed}>
        <OpenerProvider value={c.opener}>
          <NowProvider value={now}>{children}</NowProvider>
        </OpenerProvider>
      </AvatarSeedContext.Provider>
    </LangContext.Provider>
  );
}

export function useUnreadTitle(c: PanelController, unread: number): void {
  const base = useRef<string | null>(null);
  useEffect(() => {
    if (base.current === null) base.current = c.doc.title.replace(/^\(\d+\+?\)\s*/, "");
    const plain = base.current;
    if (!plain) return;
    c.doc.title = unread > 0 ? `(${unread > 99 ? "99+" : unread}) ${plain}` : plain;
  }, [c, unread]);
}

function Title() {
  const c = useController();
  const unread = usePanel((p) => (p.state.phase === "open" ? p.state.unread : 0));
  useUnreadTitle(c, unread);
  return null;
}

export function PanelApp({ controller, presence, games }: { controller: PanelController; presence?: PresenceStore; games?: GameStore }) {
  const [gameStore] = useState(() => games ?? new GameStore());
  useSounds(controller);
  useAutoSpeak(controller);
  const [help, setHelp] = useState(false);
  const openHelp = useCallback(() => setHelp(true), []);
  useShortcuts(controller, openHelp);
  useEffect(() => {
    controller.doc.addEventListener(HELP_EVENT, openHelp);
    return () => controller.doc.removeEventListener(HELP_EVENT, openHelp);
  }, [controller, openHelp]);
  return (
    <ControllerContext.Provider value={controller}>
      <PresenceContext.Provider value={presence ?? null}>
      <GameContext.Provider value={gameStore}>
      <Lang>
        <PanelHeader />
        <Title />
        <Body />
        <Toasts />
        <Later />
        <StatusLayer />
        <ShortcutSheet open={help} onOpenChange={setHelp} />
        <Info />
        <StageLabel />
        <Games />
      </Lang>
      </GameContext.Provider>
      </PresenceContext.Provider>
    </ControllerContext.Provider>
  );
}
