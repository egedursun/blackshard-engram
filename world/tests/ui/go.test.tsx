import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import { cuesFor } from "../../src/panel/games/cues";
import "../../src/panel/games/pane";
import type { GameOptions, GamePane, GameView, GoCount, GoFrame, GoView } from "../../src/protocol";
import { hoshi, pointName } from "../../src/ui/go-board";
import { seriousViolations } from "./axe";
import { named, rig, settle, snapshot } from "./rig";

const N = 9;
const at = (name: string) => (Number(name.slice(1)) - 1) * N + "ABCDEFGHJ".indexOf(name[0]);

function cellsOf(stones: Record<string, "b" | "w">): string[] {
  const cells: string[] = Array(N * N).fill("");
  for (const [name, c] of Object.entries(stones)) cells[at(name)] = c;
  return cells;
}

function stone(by: "owner" | "engram", name: string, taken: string[] = []): GoFrame {
  return { by, text: name, at: at(name), taken: taken.map(at) };
}

function passed(by: "owner" | "engram"): GoFrame {
  return { by, text: "pass", at: null, taken: [] };
}

function goView(over: Partial<GoView> = {}): GoView {
  const cells = over.cells ?? Array(N * N).fill("");
  return {
    size: N,
    cells,
    last: null,
    ko: null,
    legal: cells.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0),
    captures: [0, 0],
    passes: 0,
    komi: 7.5,
    moves: (over.history ?? []).map((f) => f.text),
    scoring: null,
    count: null,
    history: [],
    ...over,
  };
}

function game(view: GoView, over: Partial<GameView> = {}, options: GameOptions = { size: 9 }): GameView {
  return {
    game_id: 1,
    kind: "go",
    status: "playing",
    owner_color: "black",
    started_by: "owner",
    turn: "owner",
    thinking: false,
    stalled: false,
    draw: null,
    declined: null,
    can_offer_draw: false,
    level: null,
    level_from: null,
    pause: null,
    outcome: null,
    score: { owner: 0, engram: 0, draws: 0 },
    chess: null,
    dama: null,
    tavla: null,
    go: view,
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
    never: null,
    pong: null,
    options,
    created_at: 1,
    ...over,
  };
}

function fakeApi(first: GamePane) {
  let now = first;
  return {
    pane: vi.fn(async () => now),
    start: vi.fn(async () => now),
    move: vi.fn(async () => now),
    act: vi.fn(async () => now),
    answer: vi.fn(async () => now),
    discard: vi.fn(async () => ({ game: null, offer: null }) as GamePane),
  };
}

async function open(lang: "tr" | "en", pane: GamePane) {
  const games = fakeApi(pane);
  const r = await rig({ deps: { games: games as unknown as GameApi, lang } });
  r.push(snapshot(named("Deniz")));
  await settle();
  if (pane.game || pane.offer) await vi.waitFor(() => expect(document.querySelector("[data-game-pane]")).not.toBeNull(), { timeout: 10_000 });
  return { r, games };
}

const pt = (name: string) => document.querySelector(`[data-name="${name}"]`) as HTMLElement;
const CELL = 400 / (N + 1);

function centre(name: string): { clientX: number; clientY: number } {
  const p = at(name);
  return { clientX: ((p % N) + 1) * CELL, clientY: (N - Math.floor(p / N)) * CELL };
}

function rect(x: number, y: number, w: number, h: number): DOMRect {
  return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) } as DOMRect;
}

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const el = this as HTMLElement;
    if (el.matches?.("[data-board]")) return rect(0, 0, 400, 400);
    if (el.matches?.("[data-bowl]")) return rect(180, 420, 40, 40);
    return rect(0, 0, 0, 0);
  });
});

afterEach(() => vi.restoreAllMocks());

describe("go: the board", () => {
  it("draws the grid with its star points and coordinates and names every point for a screen reader", async () => {
    const view = goView({ cells: cellsOf({ E5: "b", C3: "w" }) });
    const { r } = await open("tr", { game: game(view), offer: null });
    expect(r.$("[data-go-board]")!.getAttribute("data-go-board")).toBe("9");
    expect(document.querySelectorAll("[data-go-point]").length).toBe(81);
    expect([...document.querySelectorAll("[data-hoshi]")].map((e) => Number(e.getAttribute("data-hoshi")))).toEqual(hoshi(9));
    expect(hoshi(19).length).toBe(9);
    expect(hoshi(13)).toContain(6 * 13 + 6);
    expect(r.$("[data-go-board] svg")!.textContent).toContain("ABCDEFGHJ");
    expect(r.$("[data-go-board] svg")!.textContent).not.toContain("I");
    expect(pt("E5").getAttribute("aria-label")).toBe("E5 noktası, siyah taş");
    expect(pt("C3").getAttribute("aria-label")).toBe("C3 noktası, beyaz taş");
    expect(pt("D4").getAttribute("aria-label")).toBe("D4 noktası");
    expect(r.$('[data-go-seat="engram"]')!.textContent).toContain("+7,5 komi");
    expect(r.$('[data-go-seat="owner"]')!.textContent).toBe("0 esir");
    expect(pointName(360, 19)).toBe("T19");
  });

  it("places a stone by click and by dragging one from the bowl, previews it on hover, and ignores a taken point", async () => {
    const view = goView({ cells: cellsOf({ E5: "b", C3: "w" }) });
    const { r, games } = await open("en", { game: game(view), offer: null });
    fireEvent.pointerMove(r.$("[data-go-board]")!, centre("G7"));
    await settle(2);
    expect(r.$("[data-go-preview]")!.getAttribute("data-go-preview")).toBe(String(at("G7")));
    fireEvent.click(pt("G7"));
    await settle();
    expect(games.move).toHaveBeenCalledWith({ text: "G7" });
    fireEvent.click(pt("C3"));
    await settle();
    expect(games.move).toHaveBeenCalledTimes(1);
    const bowl = r.$("[data-bowl]")!;
    expect(bowl.getAttribute("aria-label")).toBe("Stone bowl: drag a stone onto a point, or click the point");
    fireEvent.pointerDown(bowl, { clientX: 200, clientY: 440, button: 0, pointerId: 1, pointerType: "mouse" });
    fireEvent.pointerMove(bowl, { clientX: 206, clientY: 434, pointerId: 1, pointerType: "mouse" });
    fireEvent.pointerMove(bowl, { ...centre("D4"), pointerId: 1, pointerType: "mouse" });
    await settle(2);
    expect(r.$("[data-ghost]")).not.toBeNull();
    expect(pt("D4").dataset.over).toBe("true");
    fireEvent.pointerUp(bowl, { ...centre("D4"), button: 0, pointerId: 1, pointerType: "mouse" });
    fireEvent.click(bowl);
    await settle();
    expect(games.move).toHaveBeenLastCalledWith({ text: "D4" });
    fireEvent.pointerDown(bowl, { clientX: 200, clientY: 440, button: 0, pointerId: 2, pointerType: "mouse" });
    fireEvent.pointerMove(bowl, { clientX: 206, clientY: 434, pointerId: 2, pointerType: "mouse" });
    fireEvent.pointerMove(bowl, { ...centre("E5"), pointerId: 2, pointerType: "mouse" });
    fireEvent.pointerUp(bowl, { ...centre("E5"), button: 0, pointerId: 2, pointerType: "mouse" });
    await settle();
    expect(games.move).toHaveBeenCalledTimes(2);
  });

  it("moves its cursor with the arrow keys and places with Enter, and passes from the button", async () => {
    const { r, games } = await open("en", { game: game(goView()), offer: null });
    const centreBtn = pt("E5");
    expect(centreBtn.tabIndex).toBe(0);
    centreBtn.focus();
    fireEvent.keyDown(centreBtn, { key: "ArrowUp" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    await settle(2);
    expect((document.activeElement as HTMLElement).dataset.name).toBe("D6");
    fireEvent.click(document.activeElement!);
    await settle();
    expect(games.move).toHaveBeenCalledWith({ text: "D6" });
    fireEvent.click(r.$('[data-action="go-pass"]')!);
    await settle();
    expect(games.move).toHaveBeenLastCalledWith({ text: "pass" });
    expect(r.$('[data-action="go-pass"]')!.textContent).toBe("Pass");
  });
});

describe("go: the engram's stones and the history", () => {
  it("brings the engram's stone in from its side, marks it, says it in words with a replay and fades what it took", async () => {
    const before = goView({ cells: cellsOf({ E5: "b", D4: "w", E3: "w", F4: "w" }), history: [] });
    const { r } = await open("tr", { game: game({ ...before, cells: cellsOf({ E4: "b", D4: "w", E3: "w", F4: "w" }), history: [stone("owner", "E4")] }, { turn: "engram" }), offer: null });
    const history = [stone("owner", "E4"), stone("engram", "E5", ["E4"])];
    const after = goView({ cells: cellsOf({ E5: "w", D4: "w", E3: "w", F4: "w" }), history, last: at("E5"), captures: [0, 1] });
    act(() => r.push({ type: "game", game: game(after), offer: null }));
    await settle(1);
    await vi.waitFor(() => expect(r.$("[data-moving]")).not.toBeNull());
    expect(r.$("[data-moving]")!.getAttribute("data-stone")).toBe("w");
    await vi.waitFor(() => expect(r.$("[data-moving]")).toBeNull(), { timeout: 3000 });
    expect(pt("E5").dataset.marks).toContain("last");
    expect(r.$("[data-move-line]")!.textContent).toContain("Deniz E5 noktasına taş koydu. Bir taşını aldı.");
    expect(r.$('[data-go-seat="engram"]')!.textContent).toContain("1 esir");
    fireEvent.click(r.$('[data-action="replay"]')!);
    await settle(1);
    expect(r.$("[data-moving]")).not.toBeNull();
    expect(cuesFor(game(before), game(after))).toEqual(["stone", "stones"]);
    expect(cuesFor(game(after), game({ ...after, history: [...history, passed("owner")] }))).toEqual([]);
  });

  it("lists the moves, steps back through them with the board locked, and returns to live", async () => {
    const history = [stone("owner", "E5"), stone("engram", "C3"), stone("owner", "G7"), passed("engram")];
    const view = goView({ cells: cellsOf({ E5: "b", C3: "w", G7: "b" }), history, passes: 1 });
    const { r } = await open("tr", { game: game(view), offer: null });
    expect([...document.querySelectorAll("[data-ply]")].map((e) => e.textContent)).toEqual(["E5", "C3", "G7", "pas"]);
    expect(r.$("[data-game-status]")!.textContent).toBe("Sıra sende · Deniz pas geçti; sen de pas geçersen sayıma geçilir");
    expect(r.$("[data-move-line]")!.textContent).toContain("Deniz pas geçti.");
    expect(r.$('[data-action="replay"]')).toBeNull();
    fireEvent.click(r.$('[data-ply="2"]')!);
    await settle(2);
    expect(r.$("[data-review-banner]")!.textContent).toContain("İnceleme · 2. hamle");
    expect(pt("G7").getAttribute("aria-label")).toBe("G7 noktası");
    expect(pt("C3").getAttribute("aria-label")).toBe("C3 noktası, beyaz taş");
    expect(pt("C3").dataset.marks).toContain("last");
    expect(pt("D4").getAttribute("aria-disabled")).toBe("true");
    fireEvent.keyDown(r.$("[data-game-pane]")!, { key: "ArrowLeft" });
    await settle(2);
    expect(pt("C3").getAttribute("aria-label")).toBe("C3 noktası");
    fireEvent.click(r.$('[data-action="live"]')!);
    await settle(2);
    expect(r.$("[data-review-banner]")).toBeNull();
    expect(pt("G7").getAttribute("aria-label")).toBe("G7 noktası, siyah taş");
  });
});

function counted(over: Partial<GoCount> = {}): GoCount {
  const territory = Array(N * N).fill("b");
  territory[at("C3")] = "b";
  return { owner: 81, engram: 7.5, owner_area: 81, engram_area: 0, komi: 7.5, winner: "owner", margin: 73.5, territory, dead: [at("C3")], ...over };
}

describe("go: counting and the end", () => {
  it("marks dead stones by click, shows the territory and the count, and accepts or goes back to play", async () => {
    const view = goView({ cells: cellsOf({ E5: "b", C3: "w" }), legal: [], passes: 2, scoring: { dead: [at("C3")], owner_accepted: false, engram_accepted: true }, count: counted(), history: [stone("owner", "E5"), stone("engram", "C3"), passed("owner"), passed("engram")] });
    const { r, games } = await open("tr", { game: game(view), offer: null });
    expect(r.$("[data-game-status]")!.textContent).toBe("Sayım: ölü taşları işaretle ve onayla");
    expect(r.$("[data-go-count]")!.textContent).toBe("Sen 81 · Deniz 7,5 (komi 7,5 dahil)");
    expect(r.$("[data-go-lead]")!.textContent).toBe("73,5 puan öndesin");
    expect(r.$('[data-go-accepted="engram"]')!.textContent).toBe("Deniz sayımı onayladı");
    expect(pt("C3").dataset.marks).toContain("dead");
    expect(pt("C3").getAttribute("aria-label")).toBe("C3 noktası, beyaz taş, ölü işaretli, senin alanın");
    expect(pt("A1").dataset.area).toBe("b");
    expect(pt("E5").dataset.area).toBeUndefined();
    expect(r.$('[data-action="go-pass"]')).toBeNull();
    fireEvent.click(pt("C3"));
    await settle();
    expect(games.move).toHaveBeenLastCalledWith({ text: "alive C3" });
    fireEvent.click(pt("E5"));
    await settle();
    expect(games.move).toHaveBeenLastCalledWith({ text: "dead E5" });
    fireEvent.click(pt("A1"));
    await settle();
    expect(games.move).toHaveBeenCalledTimes(2);
    fireEvent.click(r.$('[data-action="go-accept"]')!);
    await settle();
    expect(games.move).toHaveBeenLastCalledWith({ text: "accept" });
    fireEvent.click(r.$('[data-action="go-resume"]')!);
    await settle();
    expect(games.move).toHaveBeenLastCalledWith({ text: "resume" });
    act(() => r.push({ type: "game", game: game({ ...view, scoring: { ...view.scoring!, owner_accepted: true, engram_accepted: false } }, { turn: "engram", thinking: true }), offer: null }));
    await settle(2);
    expect(r.$("[data-game-status]")!.textContent).toBe("Deniz düşünüyor…");
    expect(r.$('[data-action="go-accept"]')!.hasAttribute("disabled")).toBe(true);
    expect(await seriousViolations(r.$("[data-game-pane]")!)).toEqual([]);
  });

  it("ends on the count with the margin, the territory left on the board and a prominent New game", async () => {
    const history = [stone("owner", "E5"), stone("engram", "C3"), passed("owner"), passed("engram")];
    const view = goView({ cells: cellsOf({ E5: "b", C3: "w" }), legal: [], passes: 2, scoring: { dead: [at("C3")], owner_accepted: true, engram_accepted: true }, count: counted(), history });
    const { r, games } = await open("tr", { game: game({ ...view, scoring: { ...view.scoring!, engram_accepted: false } }, { turn: "engram" }), offer: null });
    act(() => r.push({ type: "game", game: game(view, { status: "over", turn: null, outcome: { winner: "owner", end: "score", points: 1 }, score: { owner: 1, engram: 0, draws: 0 } }), offer: null }));
    await settle(2);
    const result = r.$("[data-result]")!;
    expect(result.textContent).toContain("Kazandın");
    expect(result.textContent).toContain("Sayım · 73,5 puan farkla");
    expect(r.$('[data-action="new-game"]')!.textContent).toBe("Yeni oyun");
    expect(r.$("[data-go-final]")!.textContent).toContain("Sen 81 · Deniz 7,5 (komi 7,5 dahil)");
    expect(pt("A1").dataset.area).toBe("b");
    expect(r.$("[data-bowl]")).toBeNull();
    fireEvent.click(r.$('[data-action="rematch"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "go", options: { size: 9 } }));
    expect(await seriousViolations(r.$("[data-game-pane]")!)).toEqual([]);
  });

  it("speaks the count and a resignation in English", async () => {
    const view = goView({ cells: cellsOf({ E5: "b" }), history: [stone("owner", "E5")] });
    const { r } = await open("en", { game: game(view), offer: null });
    act(() => r.push({ type: "game", game: game(view, { status: "over", turn: null, outcome: { winner: "engram", end: "resign", points: 1 } }), offer: null }));
    await settle(2);
    expect(r.$("[data-result]")!.textContent).toContain("Deniz won");
    expect(r.$("[data-result]")!.textContent).toContain("Resignation");
    expect(r.$("[data-go-final]")).toBeNull();
  });
});

describe("go: picking and offers", () => {
  it("picks Go with its board size and starts it, and shows the size the engram offered", async () => {
    const { r, games } = await open("tr", { game: null, offer: null });
    act(() => r.mounted.games.setOpen(true));
    await settle(2);
    fireEvent.click(r.$('[data-kind="go"]')!);
    await settle(2);
    expect(r.$('[data-kind="go"]')!.textContent).toContain("9×9, 13×13 ya da 19×19; alan sayımı, 7,5 komi.");
    expect(r.$("[data-go-size]")).not.toBeNull();
    fireEvent.click([...document.querySelectorAll("[data-go-size] button")].find((b) => b.textContent === "13×13")!);
    await settle(2);
    fireEvent.click(r.$('[data-action="start-game"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "go", options: { size: 13 } }));
    act(() => r.push({ type: "game", game: null, offer: { offer_id: 4, kind: "go", options: { size: 19 }, created_at: 1 } }));
    await settle(2);
    expect(r.$("[data-offer]")!.textContent).toContain("Deniz seninle go oynamak istiyor.");
    expect(r.$("[data-offer-size]")!.textContent).toBe("(19×19)");
  });
});
