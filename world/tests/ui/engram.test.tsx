import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { httpApi } from "../../src/panel/client";
import { aboutEngram } from "../../src/panel/engram";
import { COACH_KEY } from "../../src/panel/status";
import { fill, t } from "../../src/panel/strings";
import type { EngramView } from "../../src/protocol";
import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot } from "./rig";
import { character } from "../../src/settings/character";
import { BODY_KEY_PREFIX, LAST_CONNECTION_KEY } from "../../src/panel/desktop";

const DENIZ: EngramView = { name: "Deniz", age: 36, photo: "/api/engram/7/photo?v=5", body: "female" };
const signedIn = (engram: EngramView | null) => snapshot({ connection: { connection_id: 7, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram } });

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
    r.push({ type: "connection", connection_id: 7, name: "Ev", alive: true, blackshard: "ready", hooks: "linked", warning: null, engram: { ...DENIZ, photo: "/api/engram/7/photo?v=9" } });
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

  it("describes the engram with the age the server sends in both languages", () => {
    expect(aboutEngram(DENIZ, "tr")).toBe("BlackShard engramı · 36 yaşında");
    expect(aboutEngram(DENIZ, "en")).toBe("BlackShard engram · 36 years old");
    expect(aboutEngram({ ...DENIZ, age: null }, "en")).toBe("BlackShard engram");
    expect(aboutEngram(null, "tr")).toBe("BlackShard engramı");
  });

  it("asks for the sign-in list with the desktop's admin token so the photo comes along", async () => {
    const seen: [string, Record<string, string>][] = [];
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
      seen.push([input, { ...((init?.headers as Record<string, string>) ?? {}) }]);
      return new Response(JSON.stringify([{ connection_id: 7, name: "Ev", engram: DENIZ }]), { status: 200, headers: { "content-type": "application/json" } });
    });
    const listed = await httpApi(fetcher, "", async () => ({ "x-engram-world-admin": "tok" })).connections();
    expect(listed[0].engram).toEqual(DENIZ);
    expect(seen).toEqual([["/api/connections", { "x-engram-world-admin": "tok" }]]);
    seen.length = 0;
    await httpApi(fetcher).connections();
    expect(seen).toEqual([["/api/connections", {}]]);
  });

  it("fills every copy of a placeholder", () => {
    expect(fill("{n} of {n}, {m}", { n: 2, m: "x" })).toBe("2 of 2, x");
    expect(t("en", "engramAge", { n: 3 })).toBe("3 years old");
    expect(t("tr", "statusTip", { conn: "Ev", state: "açık" })).toBe("Ev bağlantısı · açık");
  });
});

describe("the body in the pod", () => {
  afterEach(() => character.apply({ body: null }, { gender: null }));

  it("is the engram's own on the sign-in, the same one the world shows once signed in", async () => {
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ signed: false, connections: [{ connection_id: 7, name: "Ev", engram: DENIZ }], settings: { gender: "female", body: null, shown_body: "female" } });
    await settle();
    expect(r.c.state.phase).toBe("login");
    expect(character.get()).toBe("female");
    await act(async () => r.c.login(7, "bsk_ev"));
    await settle();
    expect(character.get()).toBe("female");
    expect(localStorage.getItem(`${BODY_KEY_PREFIX}7`)).toBe("female");
  });

  it("keeps the body this screen last showed for the connection, even when it was chosen in settings", async () => {
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    localStorage.setItem(`${BODY_KEY_PREFIX}7`, "male");
    await rig({ signed: false, connections: [{ connection_id: 7, name: "Ev", engram: DENIZ }] });
    await settle();
    expect(character.get()).toBe("male");
  });
});
