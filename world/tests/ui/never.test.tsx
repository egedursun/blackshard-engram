import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { GamePane, GameView, NeverView } from "../../src/protocol";
import { LAZY, present } from "./present";
import { named, rig, settle, snapshot } from "./rig";

function never(view: Partial<NeverView> = {}, over: Partial<GameView> = {}): GameView {
  return {
    game_id: 9,
    kind: "never_have_i_ever",
    status: "playing",
    owner_color: "white",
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
    options: {},
    score: { owner: 0, engram: 0, draws: 3 },
    chess: null,
    dama: null,
    tavla: null,
    go: null,
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
    never: { rounds: [], owner_shots: 0, engram_shots: 0, writer: "owner", can_say: true, can_answer: false, enough: null, ...view },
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
  await vi.waitFor(() => present(document.querySelector("[data-game-pane] [data-never]"), "the Never have I ever pane"), LAZY);
  return { r, games };
}

describe("Never have I ever's pane", () => {
  it("opens the statement box with its opening words, sends a statement with Enter and clears it with Esc", async () => {
    const { r, games } = await open("tr", { game: never(), offer: null });
    expect(r.$("[data-game-pane] h2")!.textContent).toBe("Ben hiç");
    expect(r.$("[data-score]")).toBeNull();
    expect(r.$("[data-game-status]")!.textContent).toBe("Cümle yazma sırası sende");
    const input = present(r.$("[data-never-input]") as HTMLInputElement | null, "the statement box");
    expect(input.value).toBe("Ben hiç ");
    const send = present(r.$('[data-action="never-send"]') as HTMLButtonElement | null, "send");
    expect(send.disabled).toBe(true);
    fireEvent.change(input, { target: { value: "Ben hiç yamaç paraşütü yapmadım." } });
    await settle();
    expect(send.disabled).toBe(false);
    fireEvent.keyDown(input, { key: "Escape" });
    await settle();
    expect((r.$("[data-never-input]") as HTMLInputElement).value).toBe("Ben hiç ");
    fireEvent.change(r.$("[data-never-input]")!, { target: { value: "  Ben hiç yamaç paraşütü yapmadım.  " } });
    fireEvent.keyDown(r.$("[data-never-input]")!, { key: "Enter" });
    await settle();
    expect(games.move).toHaveBeenCalledWith({ text: "Ben hiç yamaç paraşütü yapmadım." });
  });

  it("shows the open statement with both answers and answers it with the buttons, even while the engram thinks", async () => {
    const round = { by: "engram" as const, text: "Ben hiç Japonya'ya gitmedim.", owner: null, engram: null };
    const { r, games } = await open("tr", { game: never({ rounds: [round], writer: "owner", can_say: false, can_answer: true }, { turn: "engram", thinking: true }), offer: null });
    expect(r.$("[data-never-input]")).toBeNull();
    const card = present(r.$("[data-never-open]"), "the open statement");
    expect(card.textContent).toContain("“Ben hiç Japonya'ya gitmedim.”");
    expect(card.textContent).toContain("Deniz yazdı");
    expect(r.$('[data-answer="owner"]')!.getAttribute("data-did")).toBe("waiting");
    expect(r.$('[data-answer="engram"]')!.getAttribute("data-did")).toBe("waiting");
    expect(r.$("[data-game-status]")!.textContent).toBe("İkinizin de cevabı bekleniyor");
    expect(r.$('[data-seat="engram"] [data-thinking]')).not.toBeNull();
    const did = present(r.$('[data-action="never-did"]') as HTMLButtonElement | null, "I have");
    expect(did.textContent).toContain("Yaptım");
    expect(did.getAttribute("aria-label")).toBe("Yaptım: bir shot içerim");
    expect(r.$('[data-action="never-didnt"]')!.textContent).toBe("Yapmadım");
    fireEvent.click(did);
    await settle();
    expect(games.move).toHaveBeenCalledWith({ did: true });
  });

  it("keeps the statements with both answers and each side's shots as turned glasses, in English", async () => {
    const rounds = [
      { by: "owner" as const, text: "Never have I ever sung karaoke.", owner: false, engram: true },
      { by: "engram" as const, text: "Never have I ever been to Japan.", owner: true, engram: false },
      { by: "owner" as const, text: "Never have I ever gone diving.", owner: true, engram: true },
    ];
    const { r } = await open("en", { game: never({ rounds, owner_shots: 2, engram_shots: 2, writer: "engram", can_say: false }, { turn: "engram" }), offer: null });
    expect(r.$("[data-never-write]")).toBeNull();
    expect(r.$("[data-never-waiting]")!.textContent).toBe("Deniz is thinking of a statement");
    const history = present(r.$("[data-never-history]"), "the statements");
    const items = history.querySelectorAll("[data-round]");
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toContain("Never have I ever gone diving.");
    expect(items[2].querySelector('[data-answer="engram"]')!.getAttribute("data-did")).toBe("yes");
    expect(items[2].querySelector('[data-answer="owner"]')!.textContent).toContain("You·haven't");
    expect(r.$('[data-seat="owner"] [data-shots="owner"]')!.getAttribute("aria-label")).toBe("You: 2 shots");
    expect(r.$('[data-seat="engram"] [data-shots="engram"]')!.getAttribute("aria-label")).toBe("Deniz: 2 shots");
    expect(r.$('[data-seat="owner"] [data-shots="owner"]')!.querySelectorAll('[data-shot="over"]')).toHaveLength(2);
    expect(r.$('[data-action="resign"]')!.getAttribute("aria-label")).toBe("End the game");
  });

  it("asks before it ends the game and ends it with the resign call", async () => {
    const { r, games } = await open("en", { game: never({ rounds: [{ by: "owner", text: "Never have I ever flown.", owner: true, engram: false }], owner_shots: 1, writer: "engram", can_say: false }, { turn: "engram" }), offer: null });
    fireEvent.click(r.$('[data-action="resign"]')!);
    await settle();
    const dialog = await vi.waitFor(() => present(document.querySelector('[role="alertdialog"]'), "the confirm"), LAZY);
    expect(dialog.textContent).toContain("Had enough?");
    const yes = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Enough")!;
    fireEvent.click(yes);
    await vi.waitFor(() => expect(games.act).toHaveBeenCalledWith("resign"));
  });

  it("ends on a summary of the shots each drank and who said enough, with a new game and another round", async () => {
    const rounds = [
      { by: "owner" as const, text: "Ben hiç dalış yapmadım.", owner: true, engram: true },
      { by: "engram" as const, text: "Ben hiç kamp yapmadım.", owner: true, engram: false },
    ];
    const over = never({ rounds, owner_shots: 2, engram_shots: 1, writer: "owner", can_say: false, enough: "engram" }, { status: "over", turn: null, outcome: { winner: null, end: "enough", points: 0 } });
    const { r, games } = await open("tr", { game: never({ rounds, owner_shots: 2, engram_shots: 1, writer: "owner", can_say: true }), offer: null });
    act(() => r.push({ type: "game", game: over, offer: null }));
    const result = await vi.waitFor(() => present(r.$('[data-result="never"]'), "the summary"), LAZY);
    expect(result.textContent).toContain("Oyun bitti");
    expect(result.textContent).toContain("Deniz yeter dedi · 2 cümle");
    expect(r.$('[data-never-tally="owner"]')!.textContent).toContain("2shot");
    expect(r.$('[data-never-tally="engram"]')!.textContent).toContain("1shot");
    expect(r.$("[data-never-more]")!.textContent).toBe("Sen daha çok içtin");
    expect(r.$("[data-never-write]")).toBeNull();
    expect(r.$("[data-never-open]")).toBeNull();
    expect(r.$("[data-never-history]")!.querySelectorAll("[data-round]")).toHaveLength(2);
    fireEvent.click(r.$('[data-action="rematch"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "never_have_i_ever" }));
  });

  it("lists the game on its own in the picker, with who writes first", async () => {
    const { r } = await open("en", { game: never(), offer: null });
    act(() => r.push({ type: "game", game: never({ enough: "owner" }, { status: "over", outcome: { winner: null, end: "enough", points: 0 }, turn: null }), offer: null }));
    fireEvent.click(await vi.waitFor(() => present(r.$('[data-action="new-game"]'), "new game"), LAZY));
    await settle();
    const card = present(r.$('[data-kind="never_have_i_ever"]'), "the card");
    expect(card.textContent).toContain("Never have I ever");
    expect(card.className).toContain("col-span-2");
    fireEvent.click(card);
    await settle();
    expect(r.$("[data-game-picker]")!.textContent).toContain("First statement");
  });
});
