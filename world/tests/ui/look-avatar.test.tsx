import { act } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SERVED, serveLooks, type Look } from "../../src/character/outfit";
import { drawPortraitsWith } from "../../src/panel/portrait";
import { COACH_KEY } from "../../src/panel/status";
import { character } from "../../src/settings/character";
import { msg, rig, settle, snapshot } from "./rig";

const card = () => document.querySelector("[data-status-card] [data-engram-photo] img")?.getAttribute("src") ?? null;

const drawn = (look: Look) => `data:image/png;look,${look.body},${look.build ?? "medium"},${look.outfit.hair.style},${look.outfit.dress?.top?.piece ?? "legacy"}`;

afterEach(() => {
  act(() => {
    serveLooks(null);
    drawPortraitsWith(null);
  });
});

describe("the engram's own avatar shows its current look", () => {
  it("draws the status card, the chat header and its messages from the look, and redraws when the look or body changes", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ messages: [msg({ message_id: 2, text: "Merhaba." })] });
    r.push(snapshot());
    act(() => drawPortraitsWith(drawn));
    await settle();
    const first = card();
    expect(first).toMatch(/^data:image\/png;look,/);
    expect(document.querySelectorAll(`[data-engram-photo] img[src="${first}"]`).length).toBeGreaterThanOrEqual(2);
    const bun = { ...SERVED.male, top: { piece: "sweater", colour: "red", pattern: "plain", tone: null }, outer: null, hair: { style: "bun", colour: "brown", tone: null } };
    act(() => character.serve({ male: bun, female: bun }));
    await settle();
    expect(card()).toContain("bun,sweater");
    expect(card()).not.toBe(first);
    act(() => character.apply({ body: character.get() === "male" ? "female" : "male" }));
    await settle();
    expect(card()).toMatch(new RegExp(`look,${character.get()},`));
    expect(document.querySelectorAll(`[data-engram-photo] img[src="${card()}"]`).length).toBeGreaterThanOrEqual(2);
  });

  it("falls back to the BlackShard photo when the look can't be drawn", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: { name: "Deniz", birth_date: null, photo: "/api/engram-photo" } } }));
    act(() => drawPortraitsWith(() => null));
    await settle();
    expect(card()).toBe("/api/engram-photo");
  });
});
