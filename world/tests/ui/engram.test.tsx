import { act, fireEvent } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { aboutEngram, ageOf } from "../../src/panel/engram";
import { COACH_KEY } from "../../src/panel/status";
import { fill, t } from "../../src/panel/strings";
import type { EngramView } from "../../src/protocol";
import { seriousViolations } from "./axe";
import { msg, rig, snapshot } from "./rig";

const DENIZ: EngramView = { name: "Deniz", birth_date: "1990-04-02", photo: "/api/engram/7/photo?v=5" };
const NOW = new Date(2026, 11, 24).getTime();
const signedIn = (engram: EngramView | null) => snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, hooks: "linked", warning: null, engram } });

describe("the engram's identity", () => {
  it("names the engram in the header, the status card, the chat header and every answer, with its photo", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ messages: [msg({ message_id: 1, seq: 1, role: "person", text: "merhaba" }), msg({ message_id: 2, seq: 2, role: "agent", text: "selam" })] });
    r.push(signedIn(DENIZ));
    expect(r.$("[data-world-title]")!.textContent).toBe("Engram World · Deniz");
    const card = r.$("[data-status-card]")!;
    expect(card.querySelector("[data-engram-name]")!.textContent).toBe("Deniz");
    expect(card.querySelector("[data-engram-photo] img")!.getAttribute("src")).toBe(DENIZ.photo);
    expect(card.textContent).toContain("BlackShard engramı");
    const answer = r.$('li[data-role="agent"]')!;
    expect(answer.textContent).toContain("Deniz");
    expect(answer.querySelector("[data-engram-photo] img")!.getAttribute("src")).toBe(DENIZ.photo);
    expect(r.$("header [data-engram-photo] img")).not.toBeNull();
    expect(await seriousViolations(document.body)).toEqual([]);
  });

  it("opens a new conversation with the engram's photo, name and what it is", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(signedIn(DENIZ));
    await act(() => r.c.select(null));
    expect(r.$("[data-fresh-name]")!.textContent).toBe("Deniz");
    expect(r.$("[data-fresh] [data-engram-photo] img")!.getAttribute("src")).toBe(DENIZ.photo);
    expect(r.$("[data-fresh]")!.textContent).toContain("BlackShard engramı");
  });

  it("follows a new photo or name from BlackShard without a reload", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(signedIn(null));
    expect(r.$("[data-world-title]")!.textContent).toBe("Engram World");
    expect(r.$("[data-status-card] [data-engram-photo]")).toBeNull();
    r.push({ type: "connection", connection_id: 7, name: "Ev", alive: true, hooks: "linked", warning: null, engram: { ...DENIZ, photo: "/api/engram/7/photo?v=9" } });
    expect(r.$("[data-world-title]")!.textContent).toBe("Engram World · Deniz");
    expect(r.$("[data-status-card] [data-engram-photo] img")!.getAttribute("src")).toBe("/api/engram/7/photo?v=9");
  });

  it("falls back to the letter avatar when the photo can't be loaded", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(signedIn(DENIZ));
    const img = r.$("[data-status-card] [data-engram-photo] img")!;
    act(() => {
      fireEvent.error(img);
    });
    expect(r.$("[data-status-card] [data-engram-photo]")).toBeNull();
    expect(r.$("[data-status-card]")!.textContent).toContain("D");
  });

  it("shows who you are signing in to and says in one line what Engram World is", async () => {
    const r = await rig({ signed: false, connections: [{ connection_id: 7, name: "Ev", engram: DENIZ }] });
    expect(r.$("[data-login-name]")!.textContent).toBe("Deniz");
    expect(r.$("[data-login-engram] [data-engram-photo] img")!.getAttribute("src")).toBe(DENIZ.photo);
    expect(r.$("[data-login-engram]")!.textContent).toContain(t("tr", "worldWhat"));
    expect(r.$("[data-world-title]")!.textContent).toBe("Engram World · Deniz");
    expect(await seriousViolations(document.body)).toEqual([]);
  });

  it("without a known engram the sign-in screen still says what Engram World is", async () => {
    const r = await rig({ signed: false, connections: [{ connection_id: 7, name: "Ev", engram: null }] });
    expect(r.$("[data-login-engram]")).toBeNull();
    expect(r.$("form[data-login]")!.textContent).toContain(t("tr", "worldWhat"));
    expect(r.$("[data-world-title]")!.textContent).toBe("Engram World");
  });

  it("counts one world in the singular on a connection card", async () => {
    const one = { connection_id: 7, name: "Ev", base_url: "http://127.0.0.1:7731", created_at: 1, worlds: 1, engram: DENIZ };
    const r = await rig({ setup: { listen: "127.0.0.1:7740", mcp_url: "http://127.0.0.1:7740/mcp", default_base_url: "http://127.0.0.1:7731", hook_protocol: 1, connections: [one] } });
    r.push(signedIn(DENIZ));
    act(() => r.c.setLang("en"));
    await act(async () => r.c.openSettings("connections"));
    await vi.waitFor(() => expect(r.$("[data-connection]")).not.toBeNull(), { timeout: 5000 });
    const card = r.$("[data-connection]");
    expect(card?.textContent).toContain("1 world");
    expect(card?.textContent).not.toContain("1 worlds");
    expect(card?.querySelector("[data-connection-engram]")?.textContent).toContain("Deniz");
  });

  it("describes the engram with its age in both languages", () => {
    expect(ageOf("1990-04-02", NOW)).toBe(36);
    expect(ageOf("1990-12-25", NOW)).toBe(35);
    expect(ageOf("not a date", NOW)).toBeNull();
    expect(aboutEngram(DENIZ, "tr", NOW)).toBe("BlackShard engramı · 36 yaşında");
    expect(aboutEngram(DENIZ, "en", NOW)).toBe("BlackShard engram · 36 years old");
    expect(aboutEngram({ ...DENIZ, birth_date: null }, "en", NOW)).toBe("BlackShard engram");
  });

  it("fills every copy of a placeholder", () => {
    expect(fill("{n} of {n}, {m}", { n: 2, m: "x" })).toBe("2 of 2, x");
    expect(t("en", "engramAge", { n: 3 })).toBe("3 years old");
    expect(t("tr", "statusTip", { conn: "Ev", state: "açık" })).toBe("Ev bağlantısı · açık");
  });
});
