export const SIDE_PANEL_CLASS =
  "fixed inset-y-0 right-0 z-10 flex w-[var(--panel-w)] flex-col border-l border-border/60 bg-card/80 text-foreground shadow-[-24px_0_60px_-30px_rgb(0_0_0/0.9)] backdrop-blur-xl";

export function sidePanel(parent: HTMLElement, label: string): HTMLElement {
  const doc = parent.ownerDocument;
  const host = doc.createElement("aside");
  host.id = "panel";
  host.setAttribute("aria-label", label);
  host.className = SIDE_PANEL_CLASS;
  parent.appendChild(host);
  doc.body.classList.add("has-panel");
  return host;
}
