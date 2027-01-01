import { createContext, useContext, useSyncExternalStore } from "react";

import type { AimIn, GameKind, GameMove, GameOptions, GamePane, GameView, ServerEnvelope, Text } from "../../protocol";
import { GameError, gameApi, type GameApi, type GameVerb } from "./api";

export type Turn = (before: GameView | null, after: GameView | null) => void;

export type GameState = {
  pane: GamePane;
  open: boolean;
  busy: boolean;
  error: Text | null;
  picking: GameKind | null;
  review: number | null;
  screen: "game" | "picker";
  replay: number;
  reviewFrom: number;
};

const EMPTY: GamePane = { game: null, offer: null };

export class GameStore {
  state: GameState = { pane: EMPTY, open: false, busy: false, error: null, picking: null, review: null, screen: "game", replay: 0, reviewFrom: 0 };
  private listeners = new Set<() => void>();
  private turnListeners = new Set<Turn>();
  private seenOffer: number | null = null;
  private loaded = false;
  private inflight: Promise<unknown> = Promise.resolve();

  constructor(private api: GameApi = gameApi) {}

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  get = (): GameState => this.state;

  // The game before and after each change once the pane has loaded: the board sounds work out their cues from it in
  // their own lazily loaded module (panel/index.tsx gameSounds, games/cue-sound.ts), so none of that loads at startup.
  onTurn(fn: Turn): () => void {
    this.turnListeners.add(fn);
    return () => this.turnListeners.delete(fn);
  }

  private set(next: Partial<GameState>): void {
    this.state = { ...this.state, ...next };
    for (const fn of this.listeners) fn();
  }

  private take(pane: GamePane): void {
    const offer = pane.offer?.offer_id ?? null;
    const fresh = offer !== null && offer !== this.seenOffer;
    this.seenOffer = offer;
    const live = pane.game !== null && (pane.game.status === "playing" || pane.game.status === "paused");
    const first = !this.loaded;
    const before = this.state.pane.game;
    const other = before?.game_id !== pane.game?.game_id;
    const ended = !!before && !other && (before.status === "playing" || before.status === "paused") && pane.game?.status === "over";
    const drafting = pane.game?.status === "ready" && !first;
    const screen = live || ended || drafting ? "game" : other && this.loaded ? "picker" : this.state.screen;
    const review = other || (this.state.review !== null && this.state.review > plies(pane)) ? null : this.state.review;
    const told = this.loaded;
    this.set({ pane, open: this.state.open || fresh || (live && !this.loaded), screen, review });
    this.loaded = true;
    if (told) for (const fn of this.turnListeners) fn(before, pane.game);
    if (first && pane.game?.status === "ready") void this.discard();
  }

  apply(env: ServerEnvelope): void {
    const e = env.event as { type: string };
    if (e.type === "game") {
      const { game, offer } = env.event as unknown as GamePane;
      this.take({ game, offer });
    } else if (e.type === "snapshot") {
      void this.refresh();
    }
  }

  async refresh(): Promise<void> {
    try {
      this.take(await this.api.pane());
    } catch {
      return;
    }
  }

  setOpen(open: boolean): void {
    const was = this.state.open;
    const game = this.state.pane.game;
    const over = !!game && game.status !== "playing" && game.status !== "paused";
    this.set({ open, error: null, ...(open && !was && over ? { screen: "picker" as const, review: null } : {}) });
    if (was !== open && game?.status === "ready") void this.discard();
  }

  async discard(): Promise<boolean> {
    await this.inflight.catch(() => undefined);
    const game = this.state.pane.game;
    if (game?.status !== "ready") return false;
    try {
      this.take(await this.api.discard(game.game_id));
      this.set({ screen: "picker", review: null });
      return true;
    } catch {
      return false;
    }
  }

  show(screen: "game" | "picker"): void {
    this.set({ screen, review: null });
  }

  see(review: number | null): void {
    const most = plies(this.state.pane);
    const next = review === null || review >= most ? null : Math.max(0, review);
    this.set({ review: next, reviewFrom: this.state.review === null ? most : this.state.reviewFrom });
  }

  step(by: number): void {
    const most = plies(this.state.pane);
    const now = this.state.review ?? most;
    this.see(now + by);
  }

  replayLast(): void {
    this.set({ review: null, replay: this.state.replay + 1 });
  }

  path(points: number[]): Promise<boolean> {
    return this.run(() => this.api.move({ path: points }));
  }

  toggle(): void {
    this.setOpen(!this.state.open);
  }

  pick(kind: GameKind | null): void {
    this.set({ picking: kind });
  }

  private async run(work: () => Promise<GamePane>): Promise<boolean> {
    if (this.state.busy) return false;
    this.set({ busy: true, error: null });
    try {
      const now = work();
      this.inflight = now;
      this.take(await now);
      this.set({ busy: false });
      return true;
    } catch (err) {
      this.set({ busy: false, error: err instanceof GameError ? err.text : null });
      return false;
    }
  }

  start(kind: GameKind, color: "white" | "black" | null, conversation: number | null, options?: GameOptions): Promise<boolean> {
    return this.run(() => this.api.start({ kind, ...(color ? { color } : {}), ...(conversation !== null ? { conversation_id: conversation } : {}), ...(options ? { options } : {}) })).then((ok) => {
      if (ok) this.set({ picking: null });
      return ok;
    });
  }

  chess(from: number, to: number, promo: string | null): Promise<boolean> {
    return this.run(() => this.api.move({ from, to, ...(promo ? { promo } : {}) }));
  }

  dama(path: number[]): Promise<boolean> {
    return this.run(() => this.api.move({ path }));
  }

  go(text: string): Promise<boolean> {
    return this.run(() => this.api.move({ text }));
  }

  hop(from: number, to: number): Promise<boolean> {
    return this.run(() => this.api.move({ from, to }));
  }

  // Never have I ever: the owner's statement (`text`) or answer to the open one (`did`).
  never(asked: GameMove): Promise<boolean> {
    return this.run(() => this.api.move(asked));
  }

  shoot(aim: AimIn, target?: string): Promise<boolean> {
    return this.run(() => this.api.move({ aim, ...(target ? { text: target } : {}) }));
  }

  act(verb: GameVerb): Promise<boolean> {
    return this.run(() => this.api.act(verb));
  }

  answer(accept: boolean, conversation: number | null): Promise<boolean> {
    const id = this.state.pane.offer?.offer_id;
    if (id === undefined) return Promise.resolve(false);
    return this.run(() => this.api.answer(id, accept, conversation));
  }
}

export function plies(pane: GamePane): number {
  const g = pane.game;
  return g?.chess?.history.length ?? g?.dama?.history.length ?? g?.tavla?.history.length ?? g?.go?.history.length ?? 0;
}

export const GameContext = createContext<GameStore | null>(null);

export function useGameStore(): GameStore {
  const store = useContext(GameContext);
  if (!store) throw new Error("GameContext missing");
  return store;
}

export function useGame<T>(pick: (s: GameState) => T): T {
  const store = useGameStore();
  return useSyncExternalStore(store.subscribe, () => pick(store.get()), () => pick(store.get()));
}
