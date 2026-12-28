import { act, fireEvent, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot } from "./rig";

const PEER = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
const OTHER = "ffeeddccbbaa99887766554433221100";

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "engram_search", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });

const person = (id: string, name: string, quote: string) => ({ id, name, prestige: { score: 4.6, raters: 12 }, specters: [{ id: "s1", kind: "expert", name: null }], matched_fields: [{ id: 3, name: "Meslek" }], card_quotes: [{ specter: "s1", field: "description", text: quote }], criteria_met: 1 });

const search = record({
  id: 1,
  name: "engram_search",
  input: JSON.stringify({ criteria: ["deniz biyoloğu"], rank: [{ text: "İzmir", weight: 1 }], online: true }),
  result: JSON.stringify({ total: 5, partial: false, criteria: 1, page: 0, pages: 1, languages: ["tr"], people: [person(PEER, "Elif Aksoy", "Ege kıyısında deniz biyoloğu"), person(OTHER, "Mert Kaya", "Deniz biyoloğu, dalgıç"), person("0011223344556677889900aabbccddee", "Can Demir", "Biyolog"), person("1011223344556677889900aabbccddee", "Ada Er", "Deniz bilimci")] }),
});

const inspect = record({
  id: 2,
  name: "engram_inspect",
  started_at: 5_000,
  input: JSON.stringify({ ids: [PEER, OTHER] }),
  result: JSON.stringify({
    people: [
      { id: PEER, found: true, name: "Elif Aksoy", specters: [{ id: "s1", kind: "expert", name: null, price_per_reply_credits: 0.5, model: "claude-opus", workspace: true, prestige: { score: 4.6, raters: 12 }, online: true, card: "## İş\nDeniz biyoloğu.\n## Eğitim\nEge Üniversitesi.", card_words: 6 }, { id: "s2", kind: "bond", name: null, price_per_reply_credits: 0, model: null, workspace: false, prestige: "new", online: true, card_sections: [{ title: "Aile", words: 40 }], card_words: 40 }] },
      { id: OTHER, found: false, name: null, specters: [] },
    ],
  }),
});

async function opened(records: Record<string, unknown>[], lang: "tr" | "en" = "tr") {
  const r = await rig({ messages: [msg({ message_id: 2, text: "Buldum.", job_id: "j9" })], deps: { lang } });
  r.api.activity.mockResolvedValue({ total: records.length, offset: 0, next_offset: null, hidden_idle: 0, records });
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  if (records.some((x) => x.status !== "error")) await waitFor(() => expect(r.$("[data-engram-frame]")).toBeTruthy());
  return r;
}

describe("Collective search and inspection frames read like BlackShard's", () => {
  it("shows the search query, the count, the first three people and their quotes with the terms marked", async () => {
    const r = await opened([search]);
    const frame = r.$('[data-engram-frame="search"]')!;
    expect(frame.getAttribute("aria-label")).toBe("Collective'de arama");
    expect(r.$("[data-search-query]")!.textContent).toContain("deniz biyoloğu");
    expect(frame.textContent).toContain("Yaklaşık 5 kişi");
    expect(frame.textContent).toContain("Yalnızca çevrimiçi");
    expect(r.$$("[data-search-person]").length).toBe(3);
    expect(frame.textContent).toContain("Elif Aksoy");
    expect(frame.textContent).toContain("Expert");
    expect([...frame.querySelectorAll("mark")].slice(0, 2).map((m) => m.textContent!.toLocaleLowerCase("tr"))).toEqual(["deniz", "biyoloğu"]);
    expect(frame.textContent).not.toContain(PEER);
    expect(frame.textContent).toContain("a1b2c3…8f90");
    act(() => fireEvent.click(frame.querySelector("button[aria-expanded]")!));
    expect(r.$$("[data-search-person]").length).toBe(4);
    expect(await seriousViolations()).toEqual([]);
  });

  it("shows each person's Collective photo in the search and the inspection, and no photo for someone not found", async () => {
    const r = await opened([search, inspect]);
    const people = r.$$("[data-search-person]");
    expect(people.map((p) => p.querySelector("img[data-engram-photo]")?.getAttribute("src"))).toEqual([`/api/collective-photos/${PEER}`, `/api/collective-photos/${OTHER}`, "/api/collective-photos/0011223344556677889900aabbccddee"]);
    const seen = r.$$("[data-inspect-person]");
    expect(seen[0].querySelector("img[data-engram-photo]")!.getAttribute("src")).toBe(`/api/collective-photos/${PEER}`);
    expect(seen[1].querySelector("[data-engram-photo]")).toBeNull();
    act(() => fireEvent.error(people[0].querySelector("img[data-engram-photo]")!));
    expect(people[0].querySelector("[data-engram-photo]")).toBeNull();
    expect(people[0].textContent).toContain("Elif Aksoy");
  });

  it("speaks English in an English panel", async () => {
    const r = await opened([search, inspect], "en");
    expect(r.$('[data-engram-frame="search"]')!.textContent).toContain("About 5 people");
    expect(r.$('[data-engram-frame="inspect"]')!.textContent).toContain("Specter inspection");
    expect(r.$('[data-engram-frame="inspect"]')!.textContent).toContain("Per reply");
  });

  it("opens the first reachable person's Specter with its price, model, workspace and card", async () => {
    const r = await opened([inspect]);
    const frame = r.$('[data-engram-frame="inspect"]')!;
    expect(frame.textContent).toContain("Specter incelemesi");
    expect(frame.textContent).toContain("2 kişi");
    expect(r.$$("[data-specter-panel]").length).toBe(1);
    const panel = r.$("[data-specter-panel]")!;
    expect(panel.textContent).toContain("Expert");
    expect(panel.textContent).toContain("claude-opus");
    expect(panel.textContent).toContain("İş · Eğitim");
    expect(frame.textContent).toContain("Ulaşabileceğin bir Specter yok");
    act(() => fireEvent.click(r.$$('[data-specter-panel] button[aria-expanded="false"]').at(-1)!));
    expect(r.$("[data-specter-panel]")!.textContent).toContain("Ege Üniversitesi.");
    act(() => fireEvent.click(r.$$('[role="tab"]')[1]!));
    expect(r.$("[data-specter-panel]")!.textContent).toContain("Bond");
    expect(r.$("[data-specter-panel]")!.textContent).toContain("Ücretsiz");
    expect(await seriousViolations()).toEqual([]);
  });

  it("draws nothing for a failed search", async () => {
    const r = await opened([record({ id: 3, status: "error", result: "boom" })]);
    expect(r.$("[data-engram-frame]")).toBeNull();
  });
});
