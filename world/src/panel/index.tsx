import { createRoot, type Root } from "react-dom/client";

import { probing, record } from "../probe";
import type { ServerEnvelope } from "../protocol";
import { sidePanel } from "../ui/side-panel";
import { PanelApp } from "./app";
import { httpApi, socketUrl, webSocketDial, type Dial } from "./client";
import { PanelController, type Deps } from "./controller";
import { openRequests, permissionWords, platformOf, shellFor, withKeyCleanup, words, type KeyTrouble } from "./desktop";
import { PresenceStore } from "../presence/store";
import { GameStore } from "./games/store";
import { wantsPanel } from "./wants";
import type { Lang } from "./strings";

export type Mounted = { controller: PanelController; root: Root; host: HTMLElement; presence: PresenceStore; games: GameStore };

export { wantsPanel } from "./wants";

export function mountPanel(parent: HTMLElement, deps: Deps): Mounted {
  const doc = deps.doc ?? parent.ownerDocument;
  const host = sidePanel(parent, "Engram World");
  const presence = new PresenceStore();
  const games = new GameStore(deps.games);
  const controller = new PanelController({
    ...deps,
    doc,
    onEvent: (e) => {
      presence.apply(e);
      games.apply(e);
      deps.onEvent?.(e);
    },
  });
  gameSounds(games);
  const root = createRoot(host);
  root.render(<PanelApp controller={controller} presence={presence} games={games} />);
  void controller.start();
  return { controller, root, host, presence, games };
}

export function gameSounds(games: GameStore, load: () => Promise<typeof import("./games/cue-sound")> = () => import("./games/cue-sound")): () => void {
  let primed = false;
  const off = games.subscribe(() => {
    if (primed || !games.get().pane.game) return;
    primed = true;
    void load().then((m) => m.preloadGameCues());
  });
  const quiet = games.onTurn((before, after) => {
    if (primed) void load().then((m) => m.playTurn(before, after));
  });
  return () => {
    off();
    quiet();
  };
}

export function worldOf(env: ServerEnvelope): number | null | undefined {
  const e = env.event as { type: string; world?: { world_id?: number }; world_id?: number };
  if (e.type === "snapshot") return e.world?.world_id ?? null;
  if (e.type === "world_state") return e.world_id ?? null;
  return undefined;
}

export function wireShell(win: Window, mounted: Mounted, world?: (world: number | null) => void, language?: (lang: Lang) => void): () => void {
  const c = mounted.controller;
  let wanted: number | null = null;
  const tryOpen = () => {
    if (wanted === null || c.state.phase !== "open") return;
    const id = wanted;
    wanted = null;
    void c.select(id);
  };
  const stopOpen = openRequests(win, (id) => {
    wanted = id;
    tryOpen();
  });
  language?.(c.ui.lang);
  const stopWatch = c.subscribe(() => {
    if (c.state.phase !== "open") world?.(null);
    language?.(c.ui.lang);
    tryOpen();
  });
  return () => {
    stopOpen();
    stopWatch();
  };
}

export function startPanel(doc: Document = document, shared: { dial: Dial } | null = null): Mounted | null {
  const win = doc.defaultView;
  if (!win || !wantsPanel(win.location.search)) return null;
  let mounted: Mounted | null = null;
  const say = (key: "permissionOff" | "permissionOffWindows" | "permissionOffLinux" | "keyNotKept" | KeyTrouble) => {
    if (!mounted) return;
    const text = words(mounted.controller.ui.lang, key);
    mounted.controller.toast({ tone: "info", title: text.title, body: text.body, ttl: 8_000 });
  };
  const { admin, world, language, ...shell } = shellFor(win, () => say(permissionWords(platformOf(win.navigator.userAgent))));
  const api = withKeyCleanup(httpApi(undefined, "", admin), shell.keys, say);
  const probe = probing(win.location.search);
  const onEvent = (env: ServerEnvelope) => {
    if (probe) record(win, env);
    const id = worldOf(env);
    if (id !== undefined) world?.(id);
  };
  const deps = { api, ...shell, onEvent, onKeyNotKept: () => say("keyNotKept"), onKeyTrouble: say };
  mounted = shared
    ? mountPanel(doc.body, { ...deps, dial: shared.dial, frame: (run) => queueMicrotask(run) })
    : mountPanel(doc.body, { ...deps, dial: webSocketDial(socketUrl(win.location)) });
  wireShell(win, mounted, world, language);
  return mounted;
}
