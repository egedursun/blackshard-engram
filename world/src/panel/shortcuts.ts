import { useEffect } from "react";

import type { PanelController } from "./controller";
import { isMac, modKey, shiftKey } from "./keys";

export type ShortcutId = "newChat" | "focus" | "search" | "activity" | "settings" | "stop" | "help";

type Press = { key: string; mod?: boolean; shift?: boolean; bare?: boolean };

const PRESSES: Record<ShortcutId, Press[]> = {
  newChat: [{ key: "o", mod: true, shift: true }],
  focus: [{ key: "/", bare: true }],
  search: [{ key: "k", mod: true }],
  activity: [{ key: "l", mod: true, shift: true }],
  settings: [{ key: ",", mod: true }],
  stop: [{ key: ".", mod: true }],
  help: [{ key: "?", bare: true }, { key: "/", mod: true }],
};

export const SHOW_LIST_EVENT = "engram-world:show-list";
export const HELP_EVENT = "engram-world:help";
export const INFO_EVENT = "engram-world:info";

export function keysOf(id: ShortcutId, mac = isMac()): string[] {
  const p = PRESSES[id][0];
  const key = p.key === "," ? "," : p.key.length === 1 ? p.key.toUpperCase() : p.key;
  return [...(p.mod ? [modKey(mac)] : []), ...(p.shift ? [shiftKey(mac)] : []), key];
}

function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

export function matchShortcut(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "target">, mac = isMac()): ShortcutId | null {
  if (e.altKey) return null;
  const mod = mac ? e.metaKey : e.ctrlKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  for (const [id, presses] of Object.entries(PRESSES) as [ShortcutId, Press[]][]) {
    for (const p of presses) {
      if (p.bare) {
        if (!mod && !e.metaKey && !e.ctrlKey && !typing(e.target) && e.key === p.key) return id;
        continue;
      }
      if (mod && !!p.shift === e.shiftKey && (key === p.key || (p.shift && e.key.toLowerCase() === p.key))) return id;
    }
  }
  return null;
}

export function useShortcuts(c: PanelController, openHelp: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || c.state.phase !== "open") return;
      const id = matchShortcut(e);
      if (!id) return;
      const modal = c.doc.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"], [data-lightbox]');
      if (modal && id !== "stop") return;
      e.preventDefault();
      if (id === "newChat") {
        void c.select(null);
        requestAnimationFrame(() => c.focusComposer());
      } else if (id === "focus") c.focusComposer();
      else if (id === "search") c.doc.dispatchEvent(new Event(SHOW_LIST_EVENT));
      else if (id === "activity") c.toggleActivity();
      else if (id === "settings") c.openSettings();
      else if (id === "stop") c.stop();
      else openHelp();
    };
    c.doc.addEventListener("keydown", onKey);
    return () => c.doc.removeEventListener("keydown", onKey);
  }, [c, openHelp]);
}
