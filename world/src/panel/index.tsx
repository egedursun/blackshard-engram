import { createRoot, type Root } from "react-dom/client";

import { sidePanel } from "../ui/side-panel";
import { PanelApp } from "./app";
import { httpApi, socketUrl, webSocketDial } from "./client";
import { PanelController, type Deps } from "./controller";
import { shellFor } from "./desktop";

export type Mounted = { controller: PanelController; root: Root; host: HTMLElement };

export function wantsPanel(search: string): boolean {
  return new URLSearchParams(search).get("panel") !== "0";
}

export function mountPanel(parent: HTMLElement, deps: Deps): Mounted {
  const doc = deps.doc ?? parent.ownerDocument;
  const host = sidePanel(parent, "Engram World");
  const controller = new PanelController({ ...deps, doc });
  const root = createRoot(host);
  root.render(<PanelApp controller={controller} />);
  void controller.start();
  return { controller, root, host };
}

export function startPanel(doc: Document = document): Mounted | null {
  const win = doc.defaultView;
  if (!win || !wantsPanel(win.location.search)) return null;
  const { admin, ...shell } = shellFor(win);
  return mountPanel(doc.body, { api: httpApi(undefined, "", admin), dial: webSocketDial(socketUrl(win.location)), ...shell });
}
