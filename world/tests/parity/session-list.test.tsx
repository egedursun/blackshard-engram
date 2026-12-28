import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import type { ChatSession } from "@/lib/api";
import { SessionList as BlackshardList } from "@/pages/chat/session-list";
import { SessionList, type SessionRow } from "../../src/ui/chat/session-list";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { shape } from "./side";

const user = userEvent.setup({ delay: null });
const ignore = (name: string) => name.startsWith("data-") || name === "id" || name.startsWith("aria-controls") || name === "aria-labelledby";
const engram = (s: string) => s.replaceAll("your digital clone", "your engram").replaceAll("dijital ikizin", "engramın");

const MIN = 60_000;
const DAY = 86_400_000;

type Row = { id: number; title: string; preview: string | null; ago: number; unread?: boolean; proactive?: boolean; speaker?: string; learned?: boolean };

const ROWS: Row[] = [
  { id: 1, title: "Deniz feneri", preview: "Fener 1856'da yapıldı.", ago: 5 * MIN, unread: true, speaker: "Deniz", learned: true },
  { id: 2, title: "Kendiliğinden", preview: "Günaydın!", ago: 3 * 60 * MIN, proactive: true },
  { id: 3, title: "Plan", preview: null, ago: 40 * MIN, speaker: "Ayşe" },
];

const OLDER: Row[] = [
  { id: 5, title: "Dünkü", preview: "Görüşürüz", ago: DAY + 2 * 60 * MIN },
  { id: 4, title: "Eski", preview: "Selam", ago: 40 * DAY },
];

const theirs = (rows: Row[], now: number): ChatSession[] =>
  rows.map((r) => ({ id: String(r.id), title: r.title, preview: r.preview, updatedAt: now - r.ago, createdAt: now - r.ago, unread: r.unread ?? false, proactive: r.proactive ?? false, speaker: r.speaker ?? null, speakerSource: r.speaker ? (r.learned ? "agent" : "user") : null }) as unknown as ChatSession);

const ours = (rows: Row[], now: number): SessionRow[] => rows.map((r) => ({ id: r.id, title: r.title, preview: r.preview ?? "", updatedAt: now - r.ago, unread: r.unread ?? false, proactive: r.proactive ?? false, speaker: r.speaker ?? null, speakerLearned: r.learned ?? false, canSpeaker: true, queued: false }));

type Seen = string[];

type State = { ready?: boolean; error?: string | null; searching?: boolean; query?: string; hasMore?: boolean; active?: number | null; running?: number; waiting?: number };

function lists(rows: Row[], state: State = {}, lang: Lang = "en") {
  const now = Date.now();
  const seen: Seen = [];
  const b = render(
    <div data-side="blackshard">
      <BlackshardList
        sessions={theirs(rows, now)}
        hasMore={state.hasMore ?? false}
        onMore={() => seen.push("b:more")}
        query={state.query ?? ""}
        activeId={state.active == null ? null : String(state.active)}
        isRunning={(id) => id === String(state.running)}
        isWaiting={(id) => id === String(state.waiting)}
        onSelect={(id) => seen.push(`b:select:${id}`)}
        onRename={(id, title) => seen.push(`b:rename:${id}:${title}`)}
        onSpeaker={(id, name) => seen.push(`b:speaker:${id}:${name}`)}
        onDelete={(s) => seen.push(`b:delete:${s.id}`)}
        ready={state.ready ?? true}
        searching={state.searching ?? false}
        error={state.error ?? null}
        onRetry={() => seen.push("b:retry")}
        onClearQuery={() => seen.push("b:clear")}
      />
    </div>,
  );
  const w = render(
    <LangContext.Provider value={lang}>
      <div data-side="world">
        <SessionList
          sessions={ours(rows, now)}
          hasMore={state.hasMore ?? false}
          onMore={() => seen.push("w:more")}
          query={state.query ?? ""}
          activeId={state.active ?? null}
          isRunning={(id) => id === state.running}
          isWaiting={(id) => id === state.waiting}
          onSelect={(id) => seen.push(`w:select:${id}`)}
          onRename={(id, title) => seen.push(`w:rename:${id}:${title}`)}
          onSpeaker={(id, name) => seen.push(`w:speaker:${id}:${name}`)}
          onDelete={(id) => seen.push(`w:delete:${id}`)}
          lang={lang}
          now={now}
          ready={state.ready ?? true}
          searching={state.searching ?? false}
          error={state.error ?? null}
          onRetry={() => seen.push("w:retry")}
          onClearQuery={() => seen.push("w:clear")}
        />
      </div>
    </LangContext.Provider>,
  );
  const blackshard = () => b.container.querySelector("[data-side]")!.firstElementChild!.firstElementChild;
  const world = () => w.container.querySelector("[data-side]")!.firstElementChild;
  return { blackshard, world, seen, b: b.container, w: w.container };
}

function same(pair: ReturnType<typeof lists>) {
  const theirs = pair.blackshard();
  const ours = pair.world();
  expect(Boolean(ours)).toBe(Boolean(theirs));
  if (theirs && ours) expect(engram(shape(ours, ignore).join("\n"))).toBe(engram(shape(theirs, ignore).join("\n")));
}

async function menu(root: Element, title: string, item: string) {
  const row = within(root as HTMLElement).getByText(title).closest("li")!;
  await user.click(within(row).getByRole("button", { name: /Chat options|Sohbet seçenekleri/ }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
  return row;
}

afterEach(() => {
  setDeviceLanguage("en");
  document.body.innerHTML = "";
});

describe("the chat list looks the same in World as in BlackShard", () => {
  it("rows grouped by day, with unread, reached out, speaker, active, running and waiting", () => {
    same(lists(ROWS, { active: 2, running: 3 }));
    document.body.innerHTML = "";
    same(lists(ROWS, { waiting: 1, running: 1 }));
  });

  it("reads the same in Turkish, older dates included", () => {
    setDeviceLanguage("tr");
    same(lists([...ROWS, ...OLDER], {}, "tr"));
  });

  it("loading, a failed load, an empty list and a search with no match", async () => {
    const loading = lists([], { ready: false });
    await act(async () => new Promise((r) => setTimeout(r, 200)));
    same(loading);
    document.body.innerHTML = "";
    const failed = lists([], { ready: false, error: "network down" });
    same(failed);
    await user.click(within(failed.w as HTMLElement).getByRole("button", { name: "Try again" }));
    expect(failed.seen).toEqual(["w:retry"]);
    document.body.innerHTML = "";
    same(lists([]));
    document.body.innerHTML = "";
    const none = lists([], { query: "yok", searching: true });
    same(none);
    await user.click(within(none.w as HTMLElement).getByRole("button", { name: "Clear search" }));
    expect(none.seen).toEqual(["w:clear"]);
  });

  it("a refresh that fails above the rows, and more rows coming", () => {
    same(lists(ROWS, { error: "network down", hasMore: true }));
  });
});

describe("the chat list behaves the same in World as in BlackShard", () => {
  it("a click opens the chat", async () => {
    const pair = lists(ROWS);
    await user.click(within(pair.b as HTMLElement).getByText("Plan"));
    await user.click(within(pair.w as HTMLElement).getByText("Plan"));
    expect(pair.seen).toEqual(["b:select:3", "w:select:3"]);
  });

  it("the menu offers the same items, and renames in place", async () => {
    const pair = lists(ROWS);
    for (const side of [pair.b, pair.w]) {
      await menu(side, "Plan", "Rename");
      const box = within(side as HTMLElement).getByRole("textbox", { name: "Chat name" });
      await user.clear(box);
      await user.type(box, "  Yeni   plan {Enter}");
    }
    expect(pair.seen).toEqual(["b:rename:3:Yeni plan", "w:rename:3:Yeni plan"]);
  });

  it("the rename field looks the same, and Escape cancels it", async () => {
    const pair = lists(ROWS);
    const field: string[] = [];
    for (const side of [pair.b, pair.w]) {
      const row = await menu(side, "Plan", "Rename");
      field.push(shape(row, ignore).join("\n"));
      await user.type(within(side as HTMLElement).getByRole("textbox", { name: "Chat name" }), "x{Escape}");
    }
    expect(field[1]).toBe(field[0]);
    expect(pair.seen).toEqual([]);
    same(pair);
  });

  it("the writer's name is set from the menu, and cleared to anonymous", async () => {
    const pair = lists(ROWS);
    for (const side of [pair.b, pair.w]) {
      await menu(side, "Kendiliğinden", "Name of the person writing");
      await user.type(within(side as HTMLElement).getByRole("textbox", { name: "Full name of the person writing" }), "Elif{Enter}");
    }
    for (const side of [pair.b, pair.w]) {
      await menu(side, "Plan", "Ayşe · set by you");
      await user.clear(within(side as HTMLElement).getByRole("textbox", { name: "Full name of the person writing" }));
      await user.keyboard("{Enter}");
    }
    expect(pair.seen).toEqual(["b:speaker:2:Elif", "w:speaker:2:Elif", "b:speaker:3:null", "w:speaker:3:null"]);
  });

  it("delete asks the host", async () => {
    const pair = lists(ROWS);
    for (const side of [pair.b, pair.w]) await menu(side, "Deniz feneri", "Delete");
    expect(pair.seen).toEqual(["b:delete:1", "w:delete:1"]);
  });
});
