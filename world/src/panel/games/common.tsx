import { useState } from "react";

import type { Mark } from "../../ui/game-board";
import type { PieceShade } from "../../ui/game-pieces";
import { usePanel } from "../hooks";
import { agentOf } from "../engram";
import { GAME_WORDS, type GameLang, type GameWords } from "./words";

// The engram thinking: three dots, still when motion is reduced.
export function Thinking() {
  return (
    <span aria-hidden="true" data-thinking className="flex gap-0.5">
      {[0, 1, 2].map((d) => (
        <span key={d} className="size-1 animate-think bg-brand-violet motion-reduce:animate-none" style={{ animationDelay: `${d * 0.18}s` }} />
      ))}
    </span>
  );
}

export function useWords(): GameWords {
  const lang = usePanel((c) => c.ui.lang);
  return GAME_WORDS[lang] ?? GAME_WORDS.en;
}

export function useLang(): GameLang {
  return usePanel((c) => c.ui.lang) === "tr" ? "tr" : "en";
}

export function useName(): string {
  return usePanel(agentOf);
}

export function shadeOf(color: "white" | "black"): PieceShade {
  return color === "white" ? "light" : "dark";
}

export type Fresh = { at: number; tick: string; again: boolean } | null;

export function useFresh(count: number, id: number, live: boolean, replay: number): Fresh {
  const [mem, setMem] = useState<{ id: number; count: number; replay: number; live: boolean; fresh: Fresh }>({ id, count, replay, live, fresh: null });
  if (mem.id !== id || mem.count !== count || mem.replay !== replay || mem.live !== live) {
    const grew = mem.id === id && count > mem.count;
    const again = mem.id === id && replay !== mem.replay;
    const fresh: Fresh = live && count > 0 && (grew || again) ? { at: count - 1, tick: `${id}-${count}-${replay}`, again: again && !grew } : live ? mem.fresh : null;
    setMem({ id, count, replay, live, fresh });
    return fresh;
  }
  return mem.fresh;
}

export function addMark<K, M = Mark>(m: Map<K, Set<M>>, key: K, mark: M): void {
  const set = m.get(key) ?? new Set<M>();
  set.add(mark);
  m.set(key, set);
}
