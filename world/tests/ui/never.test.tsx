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
    pong: null,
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

const NO = false;

describe("Never have I ever's pane", () => {
  it("opens on the owner's turn to write: the scoreboard on top, the first-statement card and the statement box as the footer", async () => {
    const { r, games } = await open("tr", { game: never(), offer: null });
    expect(r.$("[data-game-pane] h2")!.textContent).toBe("Ben hiç");
    expect(r.$("[data-score]")).toBeNull();
    expect(r.$("[data-seat]")).toBeNull();
    const pane = present(r.$("[data-game-pane]"), "the pane");
    const scores = present(r.$("[data-never-scores]"), "the scoreboard");
    expect(scores.parentElement).toBe(pane);
    expect(scores.closest("[data-game-scroll]")).toBeNull();
    const owner = present(scores.querySelector('[data-side="owner"]'), "the owner's side");
    const engram = present(scores.querySelector('[data-side="engram"]'), "the engram's side");
    expect(owner.textContent).toContain("Sen");
    expect(engram.textContent).toContain("Deniz");
    expect(owner.getAttribute("data-writer")).toBe("true");
    expect(owner.getAttribute("data-lit")).toBe("true");
    expect(engram.getAttribute("data-writer")).toBeNull();
    expect(owner.querySelector("[data-turn-chip]")!.textContent).toContain("Sıra sende");
    expect(owner.querySelectorAll('[data-shot="empty"]')).toHaveLength(5);
    expect(r.$("[data-never-first]")!.textContent).toContain("İlk cümle senden");
    expect(r.$("[data-game-status]")!.textContent).toBe("Cümle yazma sırası sende");
    expect(r.$("[data-game-status]")!.closest(".sr-only")).not.toBeNull();
    const footer = present(r.$("[data-never-write]"), "the statement box");
    expect(footer.tagName).toBe("FOOTER");
    expect(footer.parentElement).toBe(pane);
    expect(footer.textContent).toContain("Hiç yapmadığın bir şeyi yaz");
    expect(footer.textContent).toContain("8/200");
    const input = present(r.$("[data-never-input]") as HTMLInputElement | null, "the input");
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

  it("shows the engram writing in the footer, with the last round still in the spotlight, in English", async () => {
    const rounds = [{ by: "owner" as const, text: "Never have I ever gone diving.", owner: true, engram: NO }];
    const { r } = await open("en", { game: never({ rounds, owner_shots: 1, writer: "engram", can_say: false }, { turn: "engram", thinking: true }), offer: null });
    expect(r.$("[data-never-write]")).toBeNull();
    expect(present(r.$("[data-never-waiting]"), "the writing line").textContent).toBe("Deniz is writing…");
    expect(r.$('[data-side="engram"]')!.getAttribute("data-writer")).toBe("true");
    expect(r.$('[data-side="engram"] [data-turn-chip]')!.textContent).toContain("Writing");
    const spot = present(r.$("[data-never-spot]"), "the spotlight");
    expect(spot.hasAttribute("data-never-open")).toBe(false);
    expect(spot.textContent).toContain("Round 1");
    expect(spot.textContent).toContain("You wrote");
    expect(spot.querySelector("[data-statement]")!.textContent).toBe("“Never have I ever gone diving.”");
    expect(spot.querySelector('[data-answer="owner"]')!.getAttribute("aria-label")).toBe("You: done it");
    expect(spot.querySelector('[data-answer="engram"]')!.getAttribute("aria-label")).toBe("Deniz: never");
    expect(spot.querySelector("[data-drinks]")).toBeNull();
    expect(r.$('[data-side="owner"] [data-shots="owner"]')!.getAttribute("aria-label")).toBe("You: 1 shot");
    expect(r.$('[data-side="owner"] [data-shots="owner"]')!.textContent).toBe("1shot");
    expect(r.$('[data-side="engram"] [data-shots="engram"]')!.textContent).toBe("0shots");
    expect(r.$('[data-side="owner"]')!.querySelectorAll('[data-shot="full"]')).toHaveLength(1);
    expect(r.$('[data-side="owner"]')!.querySelectorAll('[data-shot="empty"]')).toHaveLength(4);
    expect(r.$("[data-never-history]")).toBeNull();
  });

  it("puts an open statement in the spotlight and answers it with the two big buttons while the engram thinks", async () => {
    const round = { by: "engram" as const, text: "Ben hiç Japonya'ya gitmedim.", owner: null, engram: null };
    const { r, games } = await open("tr", { game: never({ rounds: [round], writer: "owner", can_say: false, can_answer: true }, { turn: "engram", thinking: true }), offer: null });
    expect(r.$("[data-never-input]")).toBeNull();
    expect(r.$("[data-never-waiting]")).toBeNull();
    const spot = present(r.$("[data-never-open]"), "the open statement");
    expect(spot.querySelector("[data-statement]")!.textContent).toBe("“Ben hiç Japonya'ya gitmedim.”");
    expect(spot.textContent).toContain("1. tur");
    expect(spot.textContent).toContain("Deniz yazdı");
    expect(spot.textContent).toContain("Sen yaptın mı?");
    expect(r.$('[data-answer="owner"]')).toBeNull();
    const theirs = present(r.$('[data-answer="engram"]'), "the engram's answer");
    expect(theirs.getAttribute("data-did")).toBe("waiting");
    expect(theirs.textContent).toContain("anılarına bakıyor…");
    expect(theirs.querySelector("[data-thinking]")).not.toBeNull();
    // While the statement is open nobody writes: the next writer carries a quiet chip, not the lit side.
    expect(r.$('[data-side="owner"]')!.getAttribute("data-writer")).toBe("true");
    expect(r.$('[data-side="owner"]')!.getAttribute("data-lit")).toBeNull();
    expect(r.$('[data-side="owner"] [data-turn-chip]')!.textContent).toContain("Sıradaki");
    expect(r.$("[data-game-status]")!.textContent).toBe("İkinizin de cevabı bekleniyor");
    const did = present(r.$('[data-action="never-did"]') as HTMLButtonElement | null, "I have");
    expect(did.textContent).toBe("Yaptım");
    expect(did.querySelector('[data-shot="full"]')).not.toBeNull();
    expect(did.getAttribute("aria-label")).toBe("Yaptım: bir shot içerim");
    expect(r.$('[data-action="never-didnt"]')!.textContent).toBe("Yapmadım");
    games.set({ game: never({ rounds: [{ ...round, owner: true }], owner_shots: 1, writer: "owner", can_say: false, can_answer: false }, { turn: "engram", thinking: true }), offer: null });
    fireEvent.click(did);
    await settle();
    expect(games.move).toHaveBeenCalledWith({ did: true });
    // The owner's answer takes the buttons' place and drinks its shot there.
    const mine = present(r.$('[data-answer="owner"]'), "the owner's answer");
    expect(mine.getAttribute("data-did")).toBe("yes");
    expect(present(mine.querySelector("[data-drinks]"), "the owner's +1").textContent).toBe("+1 shot");
    expect(mine.querySelector(".animate-shot-tip")).not.toBeNull();
    expect(r.$('[data-action="never-did"]')).toBeNull();
  });

  it("waits for the engram's answer, then turns it face up and drinks its shot on the spot", async () => {
    const round = { by: "owner" as const, text: "Ben hiç maratona katılmadım.", owner: true, engram: null };
    const { r } = await open("tr", { game: never({ rounds: [round], owner_shots: 1, writer: "engram", can_say: false, can_answer: false }, { turn: "engram" }), offer: null });
    expect(r.$('[data-action="never-did"]')).toBeNull();
    expect(r.$("[data-never-waiting]")).toBeNull();
    const mine = present(r.$('[data-answer="owner"]'), "the owner's answer");
    expect(mine.getAttribute("data-did")).toBe("yes");
    expect(mine.textContent).toContain("Yaptın");
    expect(mine.querySelector("[data-drinks]")).toBeNull();
    const theirs = present(r.$('[data-answer="engram"]'), "the engram's answer");
    expect(theirs.getAttribute("data-did")).toBe("waiting");
    expect(theirs.textContent).toContain("düşünüyor…");
    expect(r.$("[data-game-status]")!.textContent).toBe("Deniz cevabını düşünüyor");
    const count = () => r.$('[data-side="engram"] [data-shots="engram"] span')!;
    expect(count().className).not.toContain("animate-count-bump");
    act(() => r.push({ type: "game", game: never({ rounds: [{ ...round, engram: true }], owner_shots: 1, engram_shots: 1, writer: "engram", can_say: false }, { turn: "engram" }), offer: null }));
    await settle();
    const revealed = present(r.$('[data-answer="engram"]'), "the engram's answer");
    expect(revealed.getAttribute("data-did")).toBe("yes");
    expect(revealed.getAttribute("aria-label")).toBe("Deniz: yaptı");
    expect(revealed.textContent).toContain("Yaptı");
    expect(present(revealed.querySelector("[data-drinks]"), "the +1").textContent).toBe("+1 shot");
    expect(revealed.querySelector(".animate-verdict-in")).not.toBeNull();
    expect(revealed.querySelector(".animate-shot-tip")).not.toBeNull();
    expect(r.$('[data-answer="owner"] [data-drinks]')).toBeNull();
    expect(count().className).toContain("animate-count-bump");
    expect(count().className).toContain("motion-reduce:animate-none");
    expect(r.$('[data-side="engram"]')!.querySelectorAll('[data-shot="full"]')).toHaveLength(1);
    expect(present(r.$("[data-never-waiting]"), "the writing line").textContent).toBe("Deniz yazıyor…");
  });

  it("lists the earlier rounds newest first as compact rows with a tick or a glass per player, and folds them", async () => {
    const rounds = [
      { by: "owner" as const, text: "Never have I ever sung karaoke.", owner: NO, engram: true },
      { by: "engram" as const, text: "Never have I ever been to Japan.", owner: true, engram: NO },
      { by: "owner" as const, text: "Never have I ever gone diving.", owner: true, engram: true },
    ];
    const { r } = await open("en", { game: never({ rounds, owner_shots: 2, engram_shots: 2, writer: "engram", can_say: false }, { turn: "engram" }), offer: null });
    expect(r.$("[data-never-spot] [data-statement]")!.textContent).toBe("“Never have I ever gone diving.”");
    const history = present(r.$("[data-never-history]"), "the earlier rounds");
    expect(history.textContent).toContain("Earlier rounds· 2");
    const items = history.querySelectorAll("[data-round]");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("Never have I ever been to Japan.");
    expect(items[1].textContent).toContain("Never have I ever sung karaoke.");
    expect(items[1].querySelector('[data-answer="owner"]')!.textContent).toBe("You: never");
    expect(items[1].querySelector('[data-answer="engram"]')!.textContent).toBe("Deniz: done it");
    expect(items[1].querySelector('[data-answer="engram"] [data-shot="full"]')).not.toBeNull();
    expect(history.querySelector("li")!.className).not.toMatch(/\bring-1\b/);
    const fold = history.querySelector("button")!;
    expect(fold.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(fold);
    await settle();
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    expect(history.querySelectorAll("[data-round]")).toHaveLength(0);
    expect(r.$('[data-action="resign"]')!.getAttribute("aria-label")).toBe("End the game");
  });

  it("asks before it ends the game, from the header flag or the end button, and ends it with the resign call", async () => {
    const { r, games } = await open("en", { game: never({ rounds: [{ by: "owner", text: "Never have I ever flown.", owner: true, engram: false }], owner_shots: 1, writer: "engram", can_say: false }, { turn: "engram" }), offer: null });
    fireEvent.click(present(r.$('[data-action="never-end"]'), "the end button"));
    await settle();
    const dialog = await vi.waitFor(() => present(document.querySelector('[role="alertdialog"]'), "the confirm"), LAZY);
    expect(dialog.textContent).toContain("Had enough?");
    const yes = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Enough")!;
    fireEvent.click(yes);
    await vi.waitFor(() => expect(games.act).toHaveBeenCalledWith("resign"));
  });

  it("ends on a designed summary: the shots each drank, who said enough, the most daring statement, a rematch", async () => {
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
    expect(r.$('[data-never-tally="owner"]')!.querySelectorAll('[data-shot="full"]')).toHaveLength(2);
    expect(r.$("[data-never-history] button")!.textContent).toContain("Turlar");
    expect(r.$("[data-never-more]")!.textContent).toBe("Sen daha çok içtin");
    const daring = present(r.$("[data-never-daring]"), "the most daring statement");
    expect(daring.textContent).toContain("En cesur cümle");
    expect(daring.textContent).toContain("“Ben hiç dalış yapmadım.”");
    expect(daring.textContent).toContain("Sen yazdın · 2 shot içirdi");
    expect(r.$("[data-never-scores]")).toBeNull();
    expect(r.$("[data-never-write]")).toBeNull();
    expect(r.$("[data-never-waiting]")).toBeNull();
    expect(r.$("[data-never-spot]")).toBeNull();
    expect(r.$('[data-action="never-end"]')).toBeNull();
    expect(r.$("[data-never-history]")!.querySelectorAll("[data-round]")).toHaveLength(2);
    expect(r.$('[data-action="rematch"]')!.textContent).toBe("Rövanş");
    fireEvent.click(r.$('[data-action="rematch"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "never_have_i_ever" }));
  });

  it("lists the game beside beer pong under the bar games in the picker, with who writes first", async () => {
    const { r } = await open("en", { game: never(), offer: null });
    act(() => r.push({ type: "game", game: never({ enough: "owner" }, { status: "over", outcome: { winner: null, end: "enough", points: 0 }, turn: null }), offer: null }));
    fireEvent.click(await vi.waitFor(() => present(r.$('[data-action="new-game"]'), "new game"), LAZY));
    await settle();
    const card = present(r.$('[data-kind="never_have_i_ever"]'), "the card");
    expect(card.textContent).toContain("Never have I ever");
    expect(card.parentElement!.querySelector('[data-kind="beer_pong"]')).not.toBeNull();
    expect(card.className).not.toContain("col-span-2");
    fireEvent.click(card);
    await settle();
    expect(r.$("[data-picker-bar]")!.textContent).toContain("First statement");
  });
});
