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
