import { createRoot, type Root } from "react-dom/client";

import { probing, record } from "../probe";
import type { ServerEnvelope } from "../protocol";
import { sidePanel } from "../ui/side-panel";
import { PanelApp } from "./app";
import { httpApi, socketUrl, webSocketDial, type Dial } from "./client";
import { PanelController, type Deps } from "./controller";
import { shellFor } from "./desktop";
import { PresenceStore } from "../presence/store";

export type Mounted = { controller: PanelController; root: Root; host: HTMLElement; presence: PresenceStore };

export function wantsPanel(search: string): boolean {
  return new URLSearchParams(search).get("panel") !== "0";
}

export function mountPanel(parent: HTMLElement, deps: Deps): Mounted {
  const doc = deps.doc ?? parent.ownerDocument;
  const host = sidePanel(parent, "Engram World");
  const presence = new PresenceStore();
  const controller = new PanelController({
    ...deps,
    doc,
    onEvent: (e) => {
      presence.apply(e);
      deps.onEvent?.(e);
    },
  });
  const root = createRoot(host);
  root.render(<PanelApp controller={controller} presence={presence} />);
  void controller.start();
  return { controller, root, host, presence };
}

export function startPanel(doc: Document = document, shared: { dial: Dial } | null = null): Mounted | null {
  const win = doc.defaultView;
  if (!win || !wantsPanel(win.location.search)) return null;
  const { admin, ...shell } = shellFor(win);
  const api = httpApi(undefined, "", admin);
  const onEvent = probing(win.location.search) ? (env: ServerEnvelope) => record(win, env) : undefined;
  if (shared) return mountPanel(doc.body, { api, dial: shared.dial, frame: (run) => queueMicrotask(run), ...shell, onEvent });
  return mountPanel(doc.body, { api, dial: webSocketDial(socketUrl(win.location)), ...shell, onEvent });
}
