export const WINDOW_EVENT = "engram-window";

export const GAME_CANVAS_EVENT = "engram-game-canvas";

export type GameCanvas = { open: boolean; busy: boolean };

export type Shown = { visible: boolean };

export function watchVisibility(doc: Document, onChange: (visible: boolean) => void): () => void {
  let shown = true;
  const win = doc.defaultView;
  const fire = () => onChange(doc.visibilityState === "visible" && shown);
  const onWindow = (e: Event) => {
    const detail = (e as CustomEvent<Shown>).detail;
    shown = detail?.visible !== false;
    fire();
  };
  doc.addEventListener("visibilitychange", fire);
  win?.addEventListener(WINDOW_EVENT, onWindow);
  win?.addEventListener("pagehide", fire);
  win?.addEventListener("pageshow", fire);
  fire();
  return () => {
    doc.removeEventListener("visibilitychange", fire);
    win?.removeEventListener(WINDOW_EVENT, onWindow);
    win?.removeEventListener("pagehide", fire);
    win?.removeEventListener("pageshow", fire);
  };
}

export function watchFocus(doc: Document, onChange: (focused: boolean) => void): () => void {
  const win = doc.defaultView;
  const on = () => onChange(true);
  const off = () => onChange(false);
  win?.addEventListener("focus", on);
  win?.addEventListener("blur", off);
  onChange(typeof doc.hasFocus === "function" ? doc.hasFocus() : true);
  return () => {
    win?.removeEventListener("focus", on);
    win?.removeEventListener("blur", off);
  };
}
