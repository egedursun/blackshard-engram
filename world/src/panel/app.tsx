import { useEffect, useState, type ReactNode } from "react";

import { ActivityWindow } from "./activity";
import { LangContext } from "../ui/i18n";
import { Delayed, ListSkeleton } from "../ui/skeleton";
import { Toaster } from "../ui/toast";
import { cn } from "../ui/utils";
import type { PanelController } from "./controller";
import { ConversationList } from "./conversation-list";
import { Conversation } from "./conversation";
import { PanelHeader } from "./header";
import { ControllerContext, useController, usePanel, useTr } from "./hooks";
import { Login, NoConnections } from "./login";
import { Offline } from "./offline";
import { SettingsDialog } from "./settings";
import { useSounds } from "./sound";
import { PresenceContext, StatusLayer } from "./status";
import type { PresenceStore } from "../presence/store";
import { FirstRun } from "./setup";

export const DOCK_QUERY = "(min-width: 1800px)";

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

function Toasts() {
  const c = useController();
  const tr = useTr();
  const items = usePanel((p) => p.ui.toasts);
  return <Toaster items={items} onDismiss={c.dismissToast} label={tr("notifications")} className="absolute inset-x-4 top-[132px] z-30 mx-auto max-w-[420px]" />;
}

function Chat() {
  const tr = useTr();
  const docked = useMedia(DOCK_QUERY);
  const [listOpen, setListOpen] = useState(false);
  const show = docked || listOpen;
  return (
    <div className="relative flex min-h-0 flex-1">
      {docked && (
        <aside className="flex w-[320px] shrink-0 flex-col border-r border-border/60 bg-background/20" aria-label={tr("conversations")}>
          <ConversationList />
        </aside>
      )}
      <Conversation docked={docked} listOpen={show} onToggleList={() => setListOpen((v) => !v)} />
      {!docked && (
        <div className={cn("absolute inset-y-0 left-0 z-20 flex w-[min(340px,88%)] flex-col border-r border-border/70 bg-popover shadow-2xl transition-[transform,opacity] duration-200 motion-reduce:transition-none", listOpen ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-4 opacity-0")} aria-hidden={!listOpen} inert={!listOpen}>
          <ConversationList onPicked={() => setListOpen(false)} />
        </div>
      )}
      {!docked && listOpen && <div aria-hidden="true" className="absolute inset-0 z-10 bg-black/40" onClick={() => setListOpen(false)} />}
    </div>
  );
}

function Body() {
  const phase = usePanel((p) => p.state.phase);
  const connections = usePanel((p) => p.ui.connections);
  const local = usePanel((p) => p.ui.local);
  if (phase === "checking")
    return (
      <div className="flex-1 px-4 pt-6">
        <Delayed ms={250}>
          <ListSkeleton rows={5} lines={2} />
        </Delayed>
      </div>
    );
  if (phase === "missing") return <Offline />;
  if (phase === "login") {
    if (connections.length === 0) return local ? <FirstRun /> : local === false ? <NoConnections /> : null;
    return <Login />;
  }
  return <Chat />;
}

function Lang({ children }: { children: ReactNode }) {
  const lang = usePanel((p) => p.ui.lang);
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

export function PanelApp({ controller, presence }: { controller: PanelController; presence?: PresenceStore }) {
  useSounds(controller);
  return (
    <ControllerContext.Provider value={controller}>
      <PresenceContext.Provider value={presence ?? null}>
      <Lang>
        <PanelHeader />
        <Body />
        <Toasts />
        <SettingsDialog />
        <ActivityWindow />
        <StatusLayer />
      </Lang>
      </PresenceContext.Provider>
    </ControllerContext.Provider>
  );
}
