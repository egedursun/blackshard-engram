import type { SequenceState } from "./anim/sequence";
import { room } from "./layout";

const PHASE: Record<SequenceState["phase"], { tr: string; en: string }> = {
  idle: { tr: "Duruyor", en: "Idle" },
  walking: { tr: "Daktiloya yürüyor", en: "Walking to the typewriter" },
  teleporting: { tr: "Daktiloya ışınlanıyor", en: "Teleporting to the typewriter" },
  sitting: { tr: "Masaya oturuyor", en: "Sitting down" },
  working: { tr: "Belge yazıyor · artifact_create", en: "Writing a document · artifact_create" },
};

export function label(state: SequenceState): string {
  const p = PHASE[state.phase];
  return `${room.name.tr} / ${room.name.en} — ${p.tr} / ${p.en}`;
}

export const HINT = {
  tr: "Sürükle: kaydır · Tekerlek: yakınlaştır · Çift tık: takibe dön",
  en: "Drag: pan · Wheel: zoom · Double-click: follow",
};

export function hint(): string {
  return `${HINT.tr}\n${HINT.en}`;
}

const DEMO_PHASE: Record<string, { tr: string; en: string }> = {
  idle: { tr: "Duruyor", en: "Idle" },
  walking: { tr: "Yürüyor", en: "Walking" },
  enter: { tr: "Giriş", en: "Enter" },
  loop: { tr: "Döngü", en: "Loop" },
  exit: { tr: "Çıkış", en: "Exit" },
  done: { tr: "Bitti", en: "Done" },
};

export function demoLabel(id: string, phase: string): string {
  const p = DEMO_PHASE[phase] ?? DEMO_PHASE.idle;
  return `${id} — ${p.tr} / ${p.en}`;
}

export function show(hud: HTMLElement | null, text: string): void {
  if (hud && hud.textContent !== text) hud.textContent = text;
}
