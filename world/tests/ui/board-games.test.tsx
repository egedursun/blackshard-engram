import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { ChessFrame, DamaFrame, GamePane, GameView, TavlaFrame } from "../../src/protocol";
import { seriousViolations } from "./axe";
import { named, rig, settle, snapshot } from "./rig";

const START = ["wr", "wn", "wb", "wq", "wk", "wb", "wn", "wr", "wp", "wp", "wp", "wp", "wp", "wp", "wp", "wp", ...Array(32).fill(""), "bp", "bp", "bp", "bp", "bp", "bp", "bp", "bp", "br", "bn", "bb", "bq", "bk", "bb", "bn", "br"];

function moved(cells: string[], from: number, to: number): string[] {
  const next = [...cells];
  next[to] = next[from];
  next[from] = "";
  return next;
}

function frame(by: "owner" | "engram", san: string, piece: string, from: number, to: number, cells: string[], over: Partial<ChessFrame> = {}): ChessFrame {
  return { by, san, piece, from, to, taken: null, captured: null, rook: null, promo: null, check: null, cells, ...over };
}

const AFTER_E4 = moved(START, 12, 28);
const AFTER_E5 = moved(AFTER_E4, 52, 36);
const AFTER_NF3 = moved(AFTER_E5, 6, 21);
const HISTORY = [frame("owner", "e4", "p", 12, 28, AFTER_E4), frame("engram", "e5", "p", 52, 36, AFTER_E5), frame("owner", "Nf3", "n", 6, 21, AFTER_NF3)];

function base(over: Partial<GameView> = {}): GameView {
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
    score: { owner: 2, engram: 1, draws: 0 },
    chess: null,
    dama: null,
    tavla: null,
    go: null,
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
    never: null,
    pong: null,
    options: {},
    created_at: 1,
    ...over,
  };
}

function chess(over: Partial<GameView> = {}, history: ChessFrame[] = [], cells: string[] = START): GameView {
  return base({
    chess: {
      cells,
      check: null,
      last: null,
      moves: history.map((f) => f.san),
      legal: [
        { from: 12, to: 20, promo: null },
        { from: 12, to: 28, promo: null },
        { from: 6, to: 21, promo: null },
      ],
      taken_by_owner: [],
      taken_by_engram: [],
      start: START,
      history,
    },
    ...over,
  });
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
    set(p: GamePane) {
      now = p;
    },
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

const square = (name: string) => document.querySelector(`[data-square="${name}"]`) as HTMLElement;
const point = (n: number) => document.querySelector(`[data-point="${n}"]`) as HTMLElement;
const FILES = "abcdefgh";

function rect(x: number, y: number, w: number, h: number): DOMRect {
  return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) } as DOMRect;
}

function center(name: string): { clientX: number; clientY: number } {
  const col = FILES.indexOf(name[0]);
  const row = 8 - Number(name[1]);
  return { clientX: col * 50 + 25, clientY: row * 50 + 25 };
}

function pointCenter(n: number): { clientX: number; clientY: number } {
  return { clientX: n * 20 + 10, clientY: 50 };
}

function drag(from: HTMLElement, a: { clientX: number; clientY: number }, b: { clientX: number; clientY: number }) {
  fireEvent.pointerDown(from, { ...a, button: 0, pointerId: 1, pointerType: "mouse" });
  fireEvent.pointerMove(from, { clientX: a.clientX + 6, clientY: a.clientY - 6, pointerId: 1, pointerType: "mouse" });
  fireEvent.pointerMove(from, { ...b, pointerId: 1, pointerType: "mouse" });
}

function release(from: HTMLElement, b: { clientX: number; clientY: number }) {
  fireEvent.pointerUp(from, { ...b, button: 0, pointerId: 1, pointerType: "mouse" });
  fireEvent.click(from);
}

beforeEach(() => {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const el = this as HTMLElement;
    if (el.matches?.("[data-board]")) return rect(0, 0, 400, 400);
    if (el.matches?.("[data-tavla]")) return rect(0, 0, 520, 400);
    const p = el.dataset?.point;
    if (p !== undefined) return rect(Number(p) * 20, 0, 20, 100);
    return rect(0, 0, 0, 0);
  });
});

afterEach(() => vi.restoreAllMocks());

describe("board games: drag and drop", () => {
  it("drags a chess piece onto a legal square, lighting the targets while it is held", async () => {
    const { r, games } = await open("tr", { game: chess(), offer: null });
    drag(square("e2"), center("e2"), center("e4"));
    await settle(2);
    expect(r.$("[data-ghost]")).not.toBeNull();
    expect(square("e3").dataset.marks).toContain("target");
    expect(square("e4").dataset.marks).toContain("target");
    expect(square("e4").dataset.over).toBe("true");
    release(square("e2"), center("e4"));
    await settle();
    expect(games.move).toHaveBeenCalledWith({ from: 12, to: 28 });
    expect(square("e2").dataset.marks ?? "").not.toContain("pick");
  });

  it("snaps an illegal drop back to its square and sends nothing", async () => {
    const { r, games } = await open("en", { game: chess(), offer: null });
    drag(square("e2"), center("e2"), center("e5"));
    await settle(2);
    release(square("e2"), center("e5"));
    await settle(1);
    expect(games.move).not.toHaveBeenCalled();
    expect(r.$("[data-ghost]")).not.toBeNull();
    await vi.waitFor(() => expect(r.$("[data-ghost]")).toBeNull());
    expect(square("e2").getAttribute("aria-label")).toBe("Square e2, White Pawn");
  });

  it("still moves by click and by keyboard", async () => {
    const { games } = await open("en", { game: chess(), offer: null });
    square("g1").focus();
    fireEvent.click(square("g1"));
    await settle(2);
    expect(square("g1").dataset.marks).toContain("pick");
    fireEvent.keyDown(square("g1"), { key: "ArrowUp" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    await settle(2);
    expect((document.activeElement as HTMLElement).dataset.square).toBe("f3");
    fireEvent.click(document.activeElement!);
    await settle();
    expect(games.move).toHaveBeenCalledWith({ from: 6, to: 21 });
  });

  it("drags a dama man along a compulsory capture and shows the route and the men it takes", async () => {
    const cells = Array(64).fill("");
    cells[18] = "w";
    cells[26] = "b";
    cells[42] = "b";
    const view = base({
      kind: "dama",
      dama: { cells, last: [], moves: [], legal: [{ path: [18, 34, 50], taken: [26, 42] }], owner: [1, 0], engram: [2, 0], start: cells, history: [] },
    });
    const { r, games } = await open("tr", { game: view, offer: null });
    expect(r.$("[data-game-status]")!.textContent).toContain("Almak zorunlu");
    expect(square("c3").dataset.marks).toContain("must");
    drag(square("c3"), center("c3"), center("c7"));
    await settle(2);
    expect(square("c5").dataset.marks).toContain("path");
    expect(square("c4").dataset.marks).toContain("capture");
    expect(square("c7").dataset.marks).toContain("target");
    release(square("c3"), center("c7"));
    await settle();
    expect(games.move).toHaveBeenCalledWith({ path: [18, 34, 50] });
  });

  it("drags tavla checkers by one die or both, offers bear-off, and waits for Done or a click on the dice", async () => {
    const owner = Array(26).fill(0);
    owner[24] = 2;
    owner[13] = 5;
    owner[8] = 3;
    owner[6] = 5;
    const view = base({
      kind: "tavla",
      tavla: {
        owner,
        engram: [...owner],
        dice: [6, 5],
        left: [6, 5],
        opening: null,
        hops: [
          { from: 24, to: 18, die: 6, hit: false },
          { from: 13, to: 8, die: 5, hit: false },
        ],
        pending: [],
        last: null,
        pips: [167, 167],
        off: [0, 0],
        can_roll: false,
        can_confirm: false,
        chains: [{ from: 24, to: 13, hops: [{ from: 24, to: 18, die: 6, hit: false }, { from: 18, to: 13, die: 5, hit: false }] }],
        start: { owner, engram: [...owner] },
        history: [],
      },
    });
    const { r, games } = await open("en", { game: view, offer: null });
    drag(point(24), pointCenter(24), pointCenter(13));
    await settle(2);
    expect(point(18).dataset.marks).toContain("target");
    expect(point(13).dataset.marks).toContain("target");
    release(point(24), pointCenter(13));
    await settle();
    expect(games.move).toHaveBeenCalledWith({ path: [24, 18, 13] });
    drag(point(24), pointCenter(24), pointCenter(18));
    await settle(2);
    release(point(24), pointCenter(18));
    await settle();
    expect(games.move).toHaveBeenLastCalledWith({ from: 24, to: 18 });
    const done = { ...view, tavla: { ...view.tavla!, pending: [{ from: 24, to: 18, die: 6, hit: false }, { from: 18, to: 13, die: 5, hit: false }], left: [], hops: [], chains: [], can_confirm: true } };
    act(() => r.push({ type: "game", game: done, offer: null }));
    await settle(2);
    expect(r.$('[data-action="confirm"]')!.textContent).toBe("Done");
    fireEvent.click(r.$("[data-dice]")!);
    await settle();
    expect(games.act).toHaveBeenCalledWith("confirm");
    const home = Array(26).fill(0);
    home[3] = 2;
    const off = base({ kind: "tavla", tavla: { ...view.tavla!, owner: home, dice: [4, 3], left: [4, 3], hops: [{ from: 3, to: 0, die: 3, hit: false }], chains: [] } });
    act(() => r.push({ type: "game", game: off, offer: null }));
    await settle(2);
    fireEvent.click(point(3));
    await settle(2);
    expect(point(0).dataset.marks).toContain("target");
  });
});

describe("board games: history and review", () => {
  it("steps through the moves with the list, the buttons and the arrow keys, locks the board, and returns to live", async () => {
    const { r } = await open("tr", { game: chess({}, HISTORY, AFTER_NF3), offer: null });
    expect([...document.querySelectorAll("[data-ply]")].map((e) => e.textContent)).toEqual(["e4", "e5", "Nf3"]);
    fireEvent.click(r.$('[data-ply="1"]')!);
    await settle(2);
    expect(r.$("[data-review-banner]")!.textContent).toContain("İnceleme · 1. hamle");
    expect(square("e4").getAttribute("aria-label")).toBe("e4 karesi, Beyaz Piyon");
    expect(square("e5").getAttribute("aria-label")).toBe("e5 karesi");
    expect(square("e2").getAttribute("aria-disabled")).toBe("true");
    expect(r.$("[data-board]")!.dataset.review).toBe("true");
    fireEvent.keyDown(r.$("[data-game-pane]")!, { key: "ArrowLeft" });
    await settle(2);
    expect(r.$("[data-review-banner]")!.textContent).toContain("başlangıç");
    expect(square("e2").getAttribute("aria-label")).toBe("e2 karesi, Beyaz Piyon");
    fireEvent.keyDown(r.$("[data-game-pane]")!, { key: "ArrowRight" });
    fireEvent.keyDown(r.$("[data-game-pane]")!, { key: "ArrowRight" });
    await settle(2);
    expect(r.$('[data-ply="2"]')!.getAttribute("aria-current")).toBe("step");
    expect(square("e5").getAttribute("aria-label")).toBe("e5 karesi, Siyah Piyon");
    const later = [...HISTORY, frame("engram", "Nc6", "n", 57, 42, moved(AFTER_NF3, 57, 42))];
    act(() => r.push({ type: "game", game: chess({}, later, later[3].cells), offer: null }));
    await settle(2);
    expect(r.$('[data-action="live"]')!.textContent).toBe("Canlıya dön · yeni hamle var");
    expect(r.$('[data-ply="2"]')!.getAttribute("aria-current")).toBe("step");
    fireEvent.click(r.$('[data-action="live"]')!);
    await settle(2);
    expect(r.$("[data-review-banner]")).toBeNull();
    expect(square("c6").getAttribute("aria-label")).toBe("c6 karesi, Siyah At");
    fireEvent.click(r.$('[data-action="first"]')!);
    await settle(2);
    expect(r.$("[data-review-banner]")).not.toBeNull();
    fireEvent.keyDown(r.$("[data-game-pane]")!, { key: "End" });
    await settle(2);
    expect(r.$("[data-review-banner]")).toBeNull();
  });

  it("says the engram's last move in plain words, with a replay, in both languages and all three games", async () => {
    const knight = frame("engram", "Nf6", "n", 62, 45, moved(START, 62, 45));
    const { r } = await open("tr", { game: chess({}, [frame("owner", "e4", "p", 12, 28, AFTER_E4), knight], knight.cells), offer: null });
    expect(r.$("[data-move-line]")!.textContent).toContain("Deniz atını g8'den f6'ya oynadı.");
    expect(r.$('[data-action="replay"]')).not.toBeNull();
    fireEvent.click(r.$('[data-action="replay"]')!);
    await settle(1);
    expect(r.$("[data-moving]")).not.toBeNull();
    const take = frame("engram", "Bxf2+", "b", 26, 13, START, { captured: "p", taken: 13, check: 4 });
    act(() => r.push({ type: "game", game: chess({}, [take], START), offer: null }));
    await settle(2);
    expect(r.$("[data-move-line]")!.textContent).toContain("Deniz filiyle f2'deki piyonunu aldı. Şah çekti.");
    const cells = Array(64).fill("");
    const dama: DamaFrame = { by: "engram", text: "c6xc4xe4", path: [42, 26, 28], taken: [34, 27], crowned: false, cells };
    const start = Array(64).fill("");
    start[42] = "b";
    act(() => r.push({ type: "game", game: base({ kind: "dama", dama: { cells, last: [], moves: [], legal: [], owner: [0, 0], engram: [1, 0], start, history: [dama] } }), offer: null }));
    await settle(2);
    expect(r.$("[data-move-line]")!.textContent).toContain("Deniz c6'dan e4'e giderek 2 taşını aldı.");
    const pos = { owner: Array(26).fill(0), engram: Array(26).fill(0) };
    const tf: TavlaFrame = { by: "engram", dice: [6, 3], hops: [{ from: 24, to: 18, die: 6, hit: false }, { from: 13, to: 10, die: 3, hit: true }], text: "6-3: 24/18 13/10*", after: pos };
    const tavla = base({ kind: "tavla", tavla: { ...pos, dice: null, left: [], opening: null, hops: [], pending: [], last: null, pips: [0, 0], off: [0, 0], can_roll: true, can_confirm: false, chains: [], start: pos, history: [tf] } });
    act(() => r.push({ type: "game", game: tavla, offer: null }));
    await settle(2);
    expect(r.$("[data-move-line]")!.textContent).toContain("Deniz 6-3 attı: 24/18, 13/10*. Bir pulunu kırdı.");
    expect(document.querySelectorAll("[data-dice-last] svg").length).toBe(2);
    expect(point(BAR_POINT).dataset.marks).toContain("hit");
  });

  it("speaks the move line in English", async () => {
    const knight = frame("engram", "Nf6", "n", 62, 45, moved(START, 62, 45));
    const { r } = await open("en", { game: chess({}, [frame("owner", "e4", "p", 12, 28, AFTER_E4), knight], knight.cells), offer: null });
    expect(r.$("[data-move-line]")!.textContent).toContain("Deniz moved the knight from g8 to f6.");
  });
});

const BAR_POINT = 25;

describe("board games: the end and the picker", () => {
  it("puts the result and New game on top when a game ends, and the picker comes first the next time the pane opens", async () => {
    const live = chess({}, HISTORY, AFTER_NF3);
    const { r, games } = await open("tr", { game: live, offer: null });
    fireEvent.click(r.$('[data-action="resign"]')!);
    await settle(2);
    fireEvent.click([...document.querySelectorAll("button")].find((b) => b.textContent === "Bırak")!);
    await settle();
    expect(games.act).toHaveBeenCalledWith("resign");
    const over = chess({ status: "over", turn: null, outcome: { winner: "engram", end: "resign", points: 1 } }, HISTORY, AFTER_NF3);
    act(() => r.push({ type: "game", game: over, offer: null }));
    await settle(2);
    const scroll = r.$("[data-game-scroll]")!;
    const result = r.$("[data-result]")!;
    expect(result.textContent).toContain("Deniz kazandı");
    expect(result.textContent).toContain("Oyun bırakıldı");
    expect(scroll.querySelector("[data-result]")).toBe(scroll.querySelector("[data-game] > *"));
    expect(r.$('[data-action="new-game"]')!.textContent).toBe("Yeni oyun");
    expect(r.$('[data-action="rematch"]')!.textContent).toBe("Rövanş");
    expect(r.$("[data-history-nav]")).not.toBeNull();
    fireEvent.click(r.$('[data-action="new-game"]')!);
    await settle(2);
    expect(r.$("[data-board]")).toBeNull();
    expect(r.$("[data-game-picker]")).not.toBeNull();
    expect(r.$('[data-action="start-game"]')).not.toBeNull();
    expect(r.$("[data-last-game]")!.textContent).toContain("Deniz kazandı");
    act(() => r.mounted.games.setOpen(false));
    await settle(2);
    act(() => r.mounted.games.setOpen(true));
    await settle(2);
    expect(r.$("[data-game-picker]")).not.toBeNull();
    expect(r.$("[data-board]")).toBeNull();
    fireEvent.click(r.$('[data-action="review-last"]')!);
    await settle(2);
    expect(r.$("[data-board]")).not.toBeNull();
    expect(r.$("[data-game-pane] h2")!.textContent).toBe("Satranç");
    fireEvent.click(r.$('[data-action="rematch"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "chess" }));
  });

  it("offers a draw after a confirm, shows the engram's own offer with accept and decline, and says when one is declined", async () => {
    const { r, games } = await open("en", { game: chess({}, HISTORY, AFTER_NF3), offer: null });
    fireEvent.click(r.$('[data-action="offer-draw"]')!);
    await settle(2);
    expect(document.body.textContent).toContain("If Deniz accepts, the game ends in a draw.");
    fireEvent.click([...document.querySelectorAll("button")].find((b) => b.textContent === "Offer")!);
    await settle();
    expect(games.act).toHaveBeenCalledWith("draw");
    act(() => r.push({ type: "game", game: chess({ turn: "engram", draw: { by: "owner", ply: 3 }, can_offer_draw: false }, HISTORY, AFTER_NF3), offer: null }));
    await settle(2);
    expect(r.$("[data-game-status]")!.textContent).toBe("You offered a draw; Deniz is considering it.");
    expect(r.$('[data-action="offer-draw"]')).toBeNull();
    act(() => r.push({ type: "game", game: chess({ draw: { by: "engram", ply: 3 } }, HISTORY, AFTER_NF3), offer: null }));
    await settle(2);
    expect(r.$("[data-draw-offer]")!.textContent).toContain("Deniz offers a draw.");
    fireEvent.click(r.$('[data-action="draw-accept"]')!);
    await settle();
    expect(games.act).toHaveBeenCalledWith("draw-accept");
    act(() => r.push({ type: "game", game: chess({ declined: "engram" }, HISTORY, AFTER_NF3), offer: null }));
    await settle(2);
    expect(r.$("[data-draw-declined]")!.textContent).toBe("Deniz declined the draw.");
  });

  it("has no serious accessibility problems live, in review, and at the end", async () => {
    const { r } = await open("tr", { game: chess({}, HISTORY, AFTER_NF3), offer: null });
    expect(await seriousViolations(r.$("[data-game-pane]")!)).toEqual([]);
    fireEvent.click(r.$('[data-ply="2"]')!);
    await settle(2);
    expect(await seriousViolations(r.$("[data-game-pane]")!)).toEqual([]);
    act(() => r.push({ type: "game", game: chess({ status: "over", turn: null, outcome: { winner: null, end: "agreed", points: 0 } }, HISTORY, AFTER_NF3), offer: null }));
    await settle(2);
    expect(r.$("[data-result]")!.textContent).toContain("Anlaşmalı beraberlik");
    expect(await seriousViolations(r.$("[data-game-pane]")!)).toEqual([]);
  });
});

describe("board games: the engram's own level", () => {
  it("shows the level the engram stated, says where it came from, and shows nothing when none is set", async () => {
    const { r } = await open("tr", { game: chess({ level: "intermediate", level_from: "engram" }, HISTORY, AFTER_NF3), offer: null });
    expect(r.$('[data-seat="engram"] [data-level-chip]')!.textContent).toContain("Orta");
    expect(r.$("[data-level-line]")!.textContent).toBe("Deniz bu oyunda Orta seviyede oynuyor");
    act(() => r.push({ type: "game", game: chess({ level: "master", level_from: "earlier" }, HISTORY, AFTER_NF3), offer: null }));
    await settle(2);
    expect(r.$("[data-level-line]")!.textContent).toBe("Deniz bu oyunda Usta seviyede oynuyor (önceki oyundan)");
    act(() => r.push({ type: "game", game: chess({}, HISTORY, AFTER_NF3), offer: null }));
    await settle(2);
    expect(r.$("[data-level-chip]")).toBeNull();
    expect(r.$("[data-level-line]")).toBeNull();
    expect(await seriousViolations(r.$("[data-game-pane]")!)).toEqual([]);
  });

  it("speaks the level in English", async () => {
    const { r } = await open("en", { game: chess({ level: "casual", level_from: "engram" }, HISTORY, AFTER_NF3), offer: null });
    expect(r.$("[data-level-line]")!.textContent).toBe("Deniz is playing at Casual level in this game");
    expect(r.$('[data-seat="engram"] [data-level-chip]')!.getAttribute("title")).toBe("Level: Casual");
  });
});

describe("board games: the engram's moves play out", () => {
  it("flies each tavla checker die by die and glides a chess piece", async () => {
    const side = Array(26).fill(0);
    side[24] = 2;
    side[13] = 5;
    side[8] = 3;
    side[6] = 5;
    const pos = { owner: [...side], engram: [...side] };
    const base0 = base({ kind: "tavla", turn: "engram", tavla: { ...pos, dice: [2, 4], left: [2, 4], opening: null, hops: [], pending: [], last: null, pips: [167, 167], off: [0, 0], can_roll: false, can_confirm: false, chains: [], start: pos, history: [] } });
    const { r } = await open("tr", { game: base0, offer: null });
    const after = { owner: [...side], engram: [...side] };
    after.engram[24] = 1;
    after.engram[22] = 1;
    after.engram[13] = 4;
    after.engram[9] = 1;
    const tf: TavlaFrame = { by: "engram", dice: [2, 4], hops: [{ from: 24, to: 22, die: 2, hit: false }, { from: 13, to: 9, die: 4, hit: false }], text: "", after };
    act(() => r.push({ type: "game", game: base({ kind: "tavla", turn: "owner", tavla: { ...base0.tavla!, ...after, dice: null, left: [], can_roll: true, history: [tf] } }), offer: null }));
    await settle(1);
    await vi.waitFor(() => expect(r.$("[data-flying]")).not.toBeNull());
    await vi.waitFor(() => expect(r.$("[data-flying]")).toBeNull(), { timeout: 3000 });
    expect(point(3).dataset.marks).toContain("last");
    expect(point(16).dataset.marks).toContain("last");
    const knight = frame("engram", "Nf6", "n", 62, 45, moved(START, 62, 45));
    act(() => r.push({ type: "game", game: chess({ game_id: 2 }, [], START), offer: null }));
    await settle(2);
    act(() => r.push({ type: "game", game: chess({ game_id: 2 }, [knight], knight.cells), offer: null }));
    await settle(1);
    await vi.waitFor(() => expect(r.$("[data-moving]")).not.toBeNull());
  });
});
