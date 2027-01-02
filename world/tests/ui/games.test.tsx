import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { ArcheryView, ArrowView, DartView, DartsView, GamePane, GameView, WindView } from "../../src/protocol";
import { LAZY, present } from "./present";
import { named, rig, settle, snapshot } from "./rig";

const START = ["wr", "wn", "wb", "wq", "wk", "wb", "wn", "wr", "wp", "wp", "wp", "wp", "wp", "wp", "wp", "wp", ...Array(32).fill(""), "bp", "bp", "bp", "bp", "bp", "bp", "bp", "bp", "br", "bn", "bb", "bq", "bk", "bb", "bn", "br"];

function chess(over: Partial<GameView> = {}): GameView {
  return {
    game_id: 1,
    kind: "chess",
    status: "playing",
    owner_color: "white",
    started_by: "owner",
    turn: "owner",
    thinking: false,
    stalled: false,
    draw: null,
    declined: null,
    can_offer_draw: true,
    level: null,
    level_from: null,
    pause: null,
    outcome: null,
    options: {},
    score: { owner: 2, engram: 1, draws: 0 },
    chess: {
      cells: START,
      check: null,
      last: null,
      moves: [],
      legal: [
        { from: 12, to: 20, promo: null },
        { from: 12, to: 28, promo: null },
        { from: 6, to: 21, promo: null },
      ],
      taken_by_owner: [],
      taken_by_engram: [],
      start: START,
      history: [],
    },
    dama: null,
    tavla: null,
    go: null,
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
    never: null,
    pong: null,
    created_at: 1,
    ...over,
  };
}

function fakeApi(first: GamePane) {
  let now = first;
  const api = {
    pane: vi.fn(async () => now),
    start: vi.fn(async () => now),
    move: vi.fn(async () => now),
    act: vi.fn(async () => now),
    answer: vi.fn(async () => now),
    discard: vi.fn(async () => ({ game: null, offer: null }) as GamePane),
    set(p: GamePane) {
      now = p;
    },
  };
  return api;
}

function dart(over: Partial<DartView> = {}): DartView {
  return { x: 0, y: 0, points: 0, ring: "single", number: 0, at: 0, aim_x: 0, aim_y: 0, speed: 6, pitch: 0.36, yaw: 0, flight: 0.34, ...over };
}

function dartsView(over: Partial<DartsView> = {}): DartsView {
  return { start: 301, left: [301, 301], darts: [0, 0], averages: [0, 0], visit: [], visits: [], last: null, release: [2.37, 1.9, 1.68, 1.73, 9.81], ...over };
}

function archeryView(): ArcheryView {
  const wind: WindView = { speed: 3.4, from: 90, gust: 0.25, phases: [0, 1, 2], periods: [3.1, 5.3, 8.7], weights: [0.5, 0.3, 0.2], wobble: 8, elapsed: 0 };
  const arrow: ArrowView = { x: 1, y: 1, points: 10, inner: true, at: 1, aim_x: 0, aim_y: 0, draw: 1, speed: 56, wind: 0, flight: 0.93, head: 0, push_x: 0, push_y: 0 };
  return { sets: [{ first: "owner", owner: [arrow], engram: [], totals: [10, 0], points: null, wind }], points: [0, 0], totals: [10, 0], shoot_off: null, wind, last: { by: "owner", arrow }, arrows: 3, to_win: 6, distance: 50, face: 122 };
}

async function open(lang: "tr" | "en", pane: GamePane) {
  const games = fakeApi(pane);
  const r = await rig({ deps: { games: games as unknown as GameApi, lang } });
  r.push(snapshot(named("Deniz")));
  await settle();
  if (pane.game || pane.offer) await vi.waitFor(() => expect(document.querySelector("[data-game-pane]")).not.toBeNull(), { timeout: 10_000 });
  return { r, games };
}

function square(name: string): HTMLElement {
  return document.querySelector(`[data-square="${name}"]`) as HTMLElement;
}

describe("the game pane", () => {
  it("opens beside the chat with the live game, shows the score and legal targets, and moves a piece by clicking", async () => {
    const { r, games } = await open("tr", { game: chess(), offer: null });
    expect(r.$("[data-game-pane]")).not.toBeNull();
    expect(r.$("[data-chat], [data-composer]")).not.toBeNull();
    expect(r.$("[data-game-pane] h2")!.textContent).toBe("Satranç");
    expect(r.$("[data-score]")!.textContent).toContain("Sen");
    expect(r.$("[data-score]")!.textContent).toContain("Deniz");
    expect(r.$("[data-game-status]")!.textContent).toBe("Sıra sende");
    fireEvent.click(square("e2"));
    await settle(2);
    expect(square("e2").dataset.marks).toContain("pick");
    expect(square("e3").dataset.marks).toBe("target");
    expect(square("e4").dataset.marks).toBe("target");
    expect(square("d4").dataset.marks).toBeUndefined();
    fireEvent.click(square("e4"));
    await settle();
    expect(games.move).toHaveBeenCalledWith({ from: 12, to: 28 });
    expect(square("e2").getAttribute("aria-label")).toBe("e2 karesi, Beyaz Piyon");
  });

  it("speaks English, shows the engram thinking, the last move and a check, and flips the board for black", async () => {
    const cells = [...START];
    cells[28] = "wp";
    cells[12] = "";
    const frame = { by: "engram" as const, san: "e4", piece: "p", from: 12, to: 28, taken: null, captured: null, rook: null, promo: null, check: 60, cells };
    const view = chess({ owner_color: "black", turn: "engram", thinking: true, chess: { ...chess().chess!, cells, last: [12, 28], moves: ["e4"], legal: [], check: 60, history: [frame] } });
    const { r } = await open("en", { game: view, offer: null });
    expect(r.$("[data-game-status]")!.textContent).toBe("Deniz is thinking…");
    expect(square("e2").dataset.marks).toBe("last");
    expect(square("e4").dataset.marks).toBe("last");
    expect(square("e8").dataset.marks).toBe("check");
    const all = [...document.querySelectorAll("[data-square]")].map((e) => (e as HTMLElement).dataset.square);
    expect(all[0]).toBe("h1");
    expect(all[63]).toBe("a8");
    expect(r.$("[data-moves]")!.textContent).toContain("e4");
    expect(square("e4").getAttribute("aria-label")).toBe("Square e4, White Pawn");
  });

  it("shows the engram's offer with accept and decline, and both answer the server for the open conversation", async () => {
    const { r, games } = await open("tr", { game: null, offer: { offer_id: 9, kind: "tavla", options: {}, created_at: 1 } });
    expect(r.$("[data-game-pane]")).not.toBeNull();
    expect(r.$("[data-offer]")!.textContent).toContain("Deniz seninle tavla oynamak istiyor.");
    fireEvent.click(r.$('[data-action="accept"]')!);
    await settle();
    expect(games.answer).toHaveBeenCalledWith(9, true, 1);
    fireEvent.click(r.$('[data-action="decline"]')!);
    await settle();
    expect(games.answer).toHaveBeenCalledWith(9, false, 1);
  });

  it("pauses and resumes from the header, and an urgent need shows why with no resume button", async () => {
    const { r, games } = await open("tr", { game: chess(), offer: null });
    fireEvent.click(r.$('[data-action="pause"]')!);
    await settle();
    expect(games.act).toHaveBeenCalledWith("pause");
    act(() => r.push({ type: "game", game: chess({ status: "paused", turn: null, pause: { by: "owner", need: null } }), offer: null }));
    await settle(2);
    expect(r.$("[data-game-status]")!.textContent).toBe("Oyunu duraklattın.");
    fireEvent.click(r.$('[data-action="resume"]')!);
    await settle();
    expect(games.act).toHaveBeenCalledWith("resume");
    act(() => r.push({ type: "game", game: chess({ status: "paused", turn: null, pause: { by: "need", need: "hunger" } }), offer: null }));
    await settle(2);
    expect(r.$("[data-game-status]")!.textContent).toBe("Deniz bir ihtiyacını gideriyor: açlık. Döndüğünde oyun kaldığı yerden sürecek.");
    expect(r.$('[data-action="resume"]')).toBeNull();
    expect(r.$('[data-action="pause"]')).toBeNull();
  });

  for (const lang of ["tr", "en"] as const) {
    it(`starts a new game from the picker in ${lang}`, async () => {
      const { r, games } = await open(lang, { game: null, offer: null });
      expect(r.$("[data-game-pane]")).toBeNull();
      act(() => r.mounted.games.setOpen(true));
      await vi.waitFor(() => expect(document.querySelector("[data-game-picker]")).not.toBeNull(), { timeout: 10_000 });
      expect(r.$("[data-game-picker]")).not.toBeNull();
      const names = [...document.querySelectorAll("[data-game-picker] [data-kind]")].map((e) => e.querySelector("span")!.textContent);
      expect(names).toEqual(lang === "tr" ? ["Satranç", "Dama", "Tavla", "Go", "Dart", "Bilardo", "Bowling", "Okçuluk", "Ben hiç", "Beer pong"] : ["Chess", "Turkish draughts", "Backgammon", "Go", "Darts", "Pool", "Bowling", "Archery", "Never have I ever", "Beer pong"]);
      expect(r.$('[data-action="start-game"]')!.textContent).toBe(lang === "tr" ? "Başlat" : "Start");
      expect(r.$('[data-action="start-game"]')!.getAttribute("aria-label")).toBe(lang === "tr" ? "Oyunu başlat · Satranç" : "Start the game · Chess");
      fireEvent.click(r.$('[data-kind="dama"]')!);
      fireEvent.click(r.$('[data-action="start-game"]')!);
      await settle();
      expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "dama" }));
      expect((games.start.mock.calls as unknown as [Record<string, unknown>][])[0][0]).not.toHaveProperty("color");
    });
  }

  it("keeps the picked game, its options and Start in a bar outside the scrolling cards, for every game", async () => {
    const seen: Element[] = [];
    const had = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", {
      configurable: true,
      value(this: Element) {
        seen.push(this);
      },
    });
    try {
      const { r, games } = await open("en", { game: null, offer: null });
      act(() => r.mounted.games.setOpen(true));
      await vi.waitFor(() => present(document.querySelector("[data-game-picker]"), "the picker"), LAZY);
      const pane = present(r.$("[data-game-pane]"), "the pane");
      const bar = present(r.$("[data-picker-bar]"), "the picker bar");
      // The bar is the pane's own footer, beside the scroller rather than in it, so no scroll position can hide it.
      expect(bar.parentElement).toBe(pane);
      expect(bar.closest("[data-game-scroll]")).toBeNull();
      expect(bar.className).toContain("shrink-0");
      expect(r.$("[data-game-scroll] [data-action='start-game']")).toBeNull();
      const kinds = [...document.querySelectorAll("[data-game-picker] [data-kind]")].map((e) => e.getAttribute("data-kind")!);
      expect(kinds).toHaveLength(10);
      for (const k of kinds) {
        const card = r.$(`[data-kind="${k}"]`)!;
        fireEvent.click(card);
        await settle();
        expect(seen[seen.length - 1], k).toBe(card);
        const now = present(r.$("[data-picker-bar]"), "the picker bar");
        expect(now.getAttribute("data-picker-bar")).toBe(k);
        const name = card.querySelector("span")!.textContent!;
        expect(now.querySelector("[data-picked]")!.textContent).toBe(name);
        const start = now.querySelector('[data-action="start-game"]')!;
        expect(start.getAttribute("aria-label")).toBe(`Start the game · ${name}`);
        expect(start.closest("[data-game-scroll]")).toBeNull();
      }
      // The options fold into a one-line summary and open again.
      fireEvent.click(r.$('[data-kind="darts"]')!);
      await settle();
      expect(r.$("[data-picker-bar] [data-dart-start]")).not.toBeNull();
      fireEvent.click(r.$('[data-action="picker-options"]')!);
      await settle();
      expect(r.$("[data-picker-options]")).toBeNull();
      expect(r.$('[data-action="picker-options"]')!.textContent).toBe("First shot: Take turns · 301");
      expect(r.$('[data-action="picker-options"]')!.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(r.$('[data-action="picker-options"]')!);
      await settle();
      fireEvent.click([...r.$("[data-dart-start]")!.querySelectorAll("button")].find((b) => b.textContent === "501")!);
      fireEvent.click(r.$('[data-kind="never_have_i_ever"]')!);
      await settle();
      expect(r.$("[data-picker-options]")!.textContent).toContain("First statement");
      fireEvent.click(r.$('[data-action="start-game"]')!);
      await settle();
      expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "never_have_i_ever" }));
    } finally {
      if (had) Object.defineProperty(Element.prototype, "scrollIntoView", had);
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it("starts a short pane's picker bar with the options folded to their summary", async () => {
    const tall = window.innerHeight;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
    try {
      const { r } = await open("tr", { game: null, offer: null });
      act(() => r.mounted.games.setOpen(true));
      await vi.waitFor(() => present(document.querySelector("[data-picker-bar]"), "the picker bar"), LAZY);
      expect(r.$("[data-picker-options]")).toBeNull();
      expect(r.$('[data-action="picker-options"]')!.textContent).toBe("Taşların: Sırayla");
      fireEvent.click(r.$('[data-kind="never_have_i_ever"]')!);
      await settle();
      expect(r.$('[data-action="picker-options"]')!.textContent).toBe("İlk cümle: Sırayla");
      expect(r.$('[data-action="start-game"]')!.textContent).toBe("Başlat");
    } finally {
      Object.defineProperty(window, "innerHeight", { configurable: true, value: tall });
    }
  });

  it("rolls the dice in tavla, offers only the points with a legal hop and moves one checker", async () => {
    const owner = Array(26).fill(0);
    owner[24] = 2;
    owner[13] = 5;
    owner[8] = 3;
    owner[6] = 5;
    const view: GameView = {
      ...chess(),
      kind: "tavla",
      chess: null,
      tavla: { owner, engram: [...owner], dice: null, left: [], opening: null, hops: [], pending: [], last: null, pips: [167, 167], off: [0, 0], can_roll: true, can_confirm: false, chains: [], start: { owner, engram: [...owner] }, history: [] },
    };
    const { r, games } = await open("tr", { game: view, offer: null });
    fireEvent.click(r.$('[data-action="roll"]')!);
    await settle();
    expect(games.act).toHaveBeenCalledWith("roll");
    const rolled: GameView = { ...view, tavla: { ...view.tavla!, dice: [6, 5], left: [6, 5], can_roll: false, hops: [{ from: 24, to: 18, die: 6, hit: false }, { from: 13, to: 8, die: 5, hit: false }] } };
    act(() => r.push({ type: "game", game: rolled, offer: null }));
    await settle(2);
    expect(document.querySelectorAll("[data-dice] svg").length).toBe(2);
    const point = (n: number) => document.querySelector(`[data-point="${n}"]`) as HTMLButtonElement;
    expect(point(24).dataset.marks).toBe("from");
    expect(point(6).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(point(24));
    await settle(2);
    expect(point(18).dataset.marks).toContain("target");
    fireEvent.click(point(18));
    await settle();
    expect(games.move).toHaveBeenCalledWith({ from: 24, to: 18 });
    expect(point(13).getAttribute("aria-label")).toBe("13. nokta, Sen: 5 pul");
    expect(r.$("[data-score-label]")!.textContent).toBe("Puan");
    expect(point(12).getAttribute("aria-label")).toBe("12. nokta, Deniz: 5 pul");
  });

  it("throws darts in Turkish: the 3D oche, the visit, points left and a keyboard throw released in the power meter's green band", async () => {
    const view: GameView = { ...chess(), kind: "darts", chess: null, darts: dartsView({ left: [241, 301], darts: [1, 0], visit: [dart({ x: 0, y: 103, points: 60, ring: "triple", number: 20 })] }) };
    const { r, games } = await open("tr", { game: view, offer: null });
    await vi.waitFor(() => expect(r.$('[data-skill="darts"]')).not.toBeNull());
    expect(r.$("[data-game-pane] h2")!.textContent).toBe("Dart");
    fireEvent.click(r.$("[data-game-pane] [data-disclosure] button")!);
    await settle(2);
    expect(r.$('[data-rules="darts"]')!.textContent).toContain("son dart bir ikili halkaya");
    expect(r.$("[data-game-status]")!.textContent).toBe("Atış sırası sende");
    expect(r.$('[data-seat="owner"] [data-seat-score]')!.textContent).toBe("241");
    expect(r.$("[data-visit]")!.textContent).toContain("T20 · 60");
    const canvas = r.$('[data-skill-canvas="darts"]') as HTMLCanvasElement;
    expect(canvas.getAttribute("aria-label")).toContain("Dart tahtası");
    fireEvent.keyDown(canvas, { key: "ArrowUp" });
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(2000);
    fireEvent.keyDown(canvas, { key: " " });
    now.mockReturnValue(2550);
    fireEvent.keyUp(canvas, { key: " " });
    now.mockRestore();
    await settle();
    expect(games.move).toHaveBeenCalledTimes(1);
    const aim = (vi.mocked(games.move).mock.calls[0] as unknown as [{ aim: { x: number; y: number; power: number } }])[0].aim;
    expect(aim.power).toBeGreaterThan(0.38);
    expect(aim.power).toBeLessThan(0.62);
    expect(Math.abs(aim.y - 107)).toBeLessThan(40);
  });

  it("shoots arrows in English: the set table, the wind, and a keyboard draw that lets down when released early", async () => {
    const view: GameView = { ...chess(), kind: "archery", chess: null, archery: archeryView() };
    const { r, games } = await open("en", { game: view, offer: null });
    expect(r.$('[data-skill-loading="archery"], [data-skill="archery"]')).not.toBeNull();
    await vi.waitFor(() => expect(r.$('[data-skill="archery"]')).not.toBeNull());
    expect(r.$("[data-skill-loading]")).toBeNull();
    const pane = r.$('[data-skill="archery"]')!;
    expect(pane.textContent).toContain("Set 1 · arrow 2/3");
    expect(pane.textContent).toContain("First to 6 set points wins");
    expect(r.$("[data-sets]")!.textContent).toContain("X");
    expect(r.$("[data-wind]")!.textContent).toContain("m/s");
    expect(r.$('[data-seat="engram"] [data-seat-score]')!.textContent).toBe("0");
    const canvas = r.$('[data-skill-canvas="archery"]') as HTMLCanvasElement;
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(1000);
    fireEvent.keyDown(canvas, { key: " " });
    now.mockReturnValue(1100);
    fireEvent.keyUp(canvas, { key: " " });
    await settle();
    expect(games.move).not.toHaveBeenCalled();
    now.mockReturnValue(5000);
    fireEvent.keyDown(canvas, { key: " " });
    now.mockReturnValue(6400);
    fireEvent.keyUp(canvas, { key: " " });
    await settle();
    now.mockRestore();
    expect(games.move).toHaveBeenCalledTimes(1);
    expect((vi.mocked(games.move).mock.calls[0] as unknown as [{ aim: { power: number } }])[0].aim.power).toBe(1);
  });

  it("keeps a picked game as a draft: the board waits for the first move, and closing the pane or going back discards it", async () => {
    const ready = chess({ status: "ready" });
    const { r, games } = await open("tr", { game: null, offer: null });
    act(() => r.mounted.games.setOpen(true));
    await vi.waitFor(() => expect(document.querySelector("[data-game-picker]")).not.toBeNull(), { timeout: 10_000 });
    games.set({ game: ready, offer: null });
    fireEvent.click(r.$('[data-action="start-game"]')!);
    await settle();
    expect(r.$("[data-game-status]")!.textContent).toBe("Sıra sende; oyun ilk hamlenle başlar.");
    expect(r.$('[data-action="resign"]')).toBeNull();
    expect(r.$('[data-action="pause"]')).toBeNull();
    fireEvent.click(r.$('[data-action="close-game"]')!);
    await settle();
    expect(games.discard).toHaveBeenCalledWith(1);
    act(() => r.mounted.games.setOpen(true));
    await settle();
    expect(r.$("[data-game-picker]")).not.toBeNull();
    expect(r.$("[data-board]")).toBeNull();
    games.set({ game: ready, offer: null });
    fireEvent.click(r.$('[data-action="start-game"]')!);
    await settle();
    fireEvent.click(r.$('[data-action="back-to-games"]')!);
    await settle();
    expect(games.discard).toHaveBeenCalledTimes(2);
    expect(r.$("[data-game-picker]")).not.toBeNull();
  });

  it("drops a draft left over from before instead of resuming it", async () => {
    const games = fakeApi({ game: chess({ status: "ready" }), offer: null });
    const r = await rig({ deps: { games: games as unknown as GameApi, lang: "en" } });
    r.push(snapshot(named("Deniz")));
    await settle();
    await vi.waitFor(() => expect(games.discard).toHaveBeenCalledWith(1));
    expect(r.$("[data-game-pane]")).toBeNull();
    act(() => r.mounted.games.setOpen(true));
    await settle();
    expect(r.$("[data-board]")).toBeNull();
    expect(r.$("[data-game-picker]")).not.toBeNull();
  });

  it("never discards a game whose first move was sent just before the pane closed", async () => {
    const ready = chess({ status: "ready" });
    const { r, games } = await open("en", { game: null, offer: null });
    act(() => r.mounted.games.setOpen(true));
    await vi.waitFor(() => expect(document.querySelector("[data-game-picker]")).not.toBeNull(), { timeout: 10_000 });
    games.set({ game: ready, offer: null });
    fireEvent.click(r.$('[data-action="start-game"]')!);
    await settle();
    let finish: (p: GamePane) => void = () => undefined;
    games.move.mockImplementationOnce(() => new Promise<GamePane>((ok) => (finish = ok)));
    fireEvent.click(square("e2"));
    await settle(2);
    fireEvent.click(square("e4"));
    await settle(1);
    fireEvent.click(r.$('[data-action="close-game"]')!);
    await settle(1);
    expect(games.discard).not.toHaveBeenCalled();
    finish({ game: chess({ status: "playing", turn: "engram" }), offer: null });
    await settle(4);
    expect(games.discard).not.toHaveBeenCalled();
    expect(r.mounted.games.get().pane.game!.status).toBe("playing");
  });

  it("lets the owner take the first shot of a darts game that is only set up", async () => {
    const draft: GameView = {
      ...chess({ status: "ready" }),
      kind: "darts",
      chess: null,
      darts: dartsView(),
    };
    const { r, games } = await open("tr", { game: null, offer: null });
    act(() => r.mounted.games.setOpen(true));
    await vi.waitFor(() => expect(document.querySelector("[data-game-picker]")).not.toBeNull(), { timeout: 10_000 });
    games.set({ game: draft, offer: null });
    fireEvent.click(r.$('[data-kind="darts"]')!);
    fireEvent.click(r.$('[data-action="start-game"]')!);
    await settle();
    expect(r.$("[data-game-status]")!.textContent).toBe("İlk atış sende; oyun ilk atışınla başlar.");
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "darts", options: { start: 301 } }));
    const canvas = r.$('[data-skill-canvas="darts"]') as HTMLCanvasElement;
    fireEvent.keyDown(canvas, { key: " " });
    fireEvent.keyUp(canvas, { key: " " });
    await settle();
    expect(games.move).toHaveBeenCalled();
  });

  it("goes back to the games from a set-up darts game, and a finished 501 shows one result card whose Rematch keeps 501", async () => {
    const draft: GameView = { ...chess({ status: "ready" }), kind: "darts", chess: null, options: { start: 501 }, darts: dartsView({ start: 501, left: [501, 501] }) };
    const { r, games } = await open("en", { game: null, offer: null });
    act(() => r.mounted.games.setOpen(true));
    await vi.waitFor(() => expect(document.querySelector("[data-game-picker]")).not.toBeNull(), { timeout: 10_000 });
    games.set({ game: draft, offer: null });
    fireEvent.click(r.$('[data-kind="darts"]')!);
    await settle();
    fireEvent.click([...r.$("[data-dart-start]")!.querySelectorAll("button")].find((b) => b.textContent === "501")!);
    fireEvent.click(r.$('[data-action="start-game"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "darts", options: { start: 501 } }));
    expect(r.$('[data-skill-canvas="darts"]')).not.toBeNull();
    expect(r.$('[data-action="resign"]')).toBeNull();
    fireEvent.click(r.$('[data-action="back-to-games"]')!);
    await settle();
    expect(games.discard).toHaveBeenCalled();
    const finish = dart({ x: 0, y: 166, points: 40, ring: "double", number: 20 });
    const won: GameView = {
      ...chess({ status: "over", turn: null, outcome: { winner: "owner", end: "checkout", points: 1 } }),
      kind: "darts",
      chess: null,
      options: { start: 501 },
      darts: dartsView({ start: 501, left: [0, 120], darts: [3, 3], averages: [501, 381], visits: [{ by: "owner", hits: [finish], bust: false, scored: 40, left: 0 }] }),
    };
    act(() => r.push({ type: "game", game: won, offer: null }));
    act(() => r.mounted.games.setOpen(true));
    act(() => r.mounted.games.show("game"));
    await settle(2);
    expect(document.querySelectorAll("[data-result]")).toHaveLength(1);
    expect(r.$("[data-result]")!.textContent).toContain("Double-out checkout");
    expect(document.querySelectorAll('[data-action="new-game"]')).toHaveLength(1);
    expect(r.$("[data-result-detail]")!.textContent).toContain("You checked out 40 with D20");
    fireEvent.click(r.$('[data-action="new-game"]')!);
    await settle(2);
    expect(r.$("[data-game-picker]")).not.toBeNull();
    expect(r.$("[data-last-game]")!.textContent).toContain("Darts");
    fireEvent.click(r.$('[data-action="review-last"]')!);
    await settle(2);
    expect(r.$('[data-skill-canvas="darts"]')).not.toBeNull();
    fireEvent.click(r.$('[data-action="rematch"]')!);
    await settle();
    expect(games.start).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "darts", options: { start: 501 } }));
  });
});

