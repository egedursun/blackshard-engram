import "./panel.css";
import { httpApi, socketUrl, webSocketDial } from "./client";
import { mountPanel, type Panel } from "./panel";

export function wantsPanel(search: string): boolean {
  return new URLSearchParams(search).get("panel") !== "0";
}

export function startPanel(doc: Document = document): Panel | null {
  const win = doc.defaultView;
  if (!win || !wantsPanel(win.location.search)) return null;
  doc.body.classList.add("has-panel");
  return mountPanel(doc.body, { api: httpApi(), dial: webSocketDial(socketUrl(win.location)) });
}
