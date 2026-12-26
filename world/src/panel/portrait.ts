import { useSyncExternalStore } from "react";
import { lookFor } from "../character/outfit";
import { character } from "../settings/character";

type Draw = (look: ReturnType<typeof lookFor>) => string | null;

let url: string | null = null;
let started = false;
let draw: Draw | null = null;
const listeners = new Set<() => void>();

function refresh(): void {
  const next = draw ? draw(lookFor(character.get())) : null;
  if (next === url) return;
  url = next;
  for (const f of listeners) f();
}

function start(): void {
  if (started) return;
  started = true;
  character.subscribe(() => refresh());
  void import("../character/portrait").then(
    (m) => {
      draw ??= m.portraitOf;
      refresh();
    },
    () => {},
  );
}

export function drawPortraitsWith(drawWith: Draw | null): void {
  if (!started) {
    started = true;
    character.subscribe(() => refresh());
  }
  draw = drawWith;
  refresh();
}

function subscribe(f: () => void): () => void {
  start();
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

export function useLookPortrait(): string | null {
  return useSyncExternalStore(subscribe, () => url, () => null);
}
