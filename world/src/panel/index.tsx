import { createRoot, type Root } from "react-dom/client";

import { PanelApp } from "./app";
import { httpApi, socketUrl, webSocketDial } from "./client";
import { PanelController, type Deps } from "./controller";

export const PANEL_CLASS = "fixed inset-y-0 right-0 z-10 flex w-[var(--panel-w)] flex-col border-l border-border/60 bg-card/80 text-foreground shadow-[-24px_0_60px_-30px_rgb(0_0_0/0.9)] backdrop-blur-xl";

export type Mounted = { controller: PanelController; root: Root; host: HTMLElement };

export function wantsPanel(search: string): boolean {
  return new URLSearchParams(search).get("panel") !== "0";
}

export function mountPanel(parent: HTMLElement, deps: Deps): Mounted {
  const doc = deps.doc ?? parent.ownerDocument;
  const host = doc.createElement("aside");
  host.id = "panel";
  host.setAttribute("aria-label", "Engram World");
  host.className = PANEL_CLASS;
  parent.appendChild(host);
  const controller = new PanelController({ ...deps, doc });
  const root = createRoot(host);
  root.render(<PanelApp controller={controller} />);
  void controller.start();
  return { controller, root, host };
}

export function startPanel(doc: Document = document): Mounted | null {
  const win = doc.defaultView;
  if (!win || !wantsPanel(win.location.search)) return null;
  doc.body.classList.add("has-panel");
  return mountPanel(doc.body, { api: httpApi(), dial: webSocketDial(socketUrl(win.location)) });
}
