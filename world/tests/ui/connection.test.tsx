import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { webSocketDial } from "../../src/panel/client";
import { errorOf } from "../../src/ui/chat/collective/api";
import { rememberConnection, type Keys } from "../../src/panel/desktop";
import { OUTBOX } from "../../src/panel/rules";
import { msg, rig, settle, snapshot, text, type Rig } from "./rig";

function type(r: Rig, value: string) {
  fireEvent.change(r.$("[data-composer] textarea")!, { target: { value } });
}

function enter(r: Rig) {
  fireEvent.keyDown(r.$("[data-composer] textarea")!, { key: "Enter" });
}

const draft = (r: Rig) => (r.$("[data-composer] textarea") as HTMLTextAreaElement).value;

type Said = { type: string; text?: string; nonce?: string; conversation_id?: number };

const sends = (r: Rig) => (r.sent as Said[]).filter((m) => m.type === "send" || m.type === "send_now");

function keptKey(key: string | null): Keys {
  return { place: "session", read: vi.fn(async () => key), store: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) };
}

function setOnline(on: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => on });
}

afterEach(() => {
  vi.useRealTimers();
  setOnline(true);
});

describe("a message sent as the socket drops is never lost", () => {
  it("goes again on the next connection with the same nonce until the server confirms it, then never again", async () => {
    const r = await rig();
    r.push(snapshot());
    await settle();
    type(r, "kopmadan önce");
    enter(r);
    const first = sends(r).at(-1)!;
    expect(first.nonce).toMatch(/^[0-9a-f]{32}$/);
    r.setSocket("closed");
    r.setSocket("open");
    expect(sends(r)).toEqual([first, first]);
    r.push({ type: "sent", nonce: first.nonce, conversation_id: 1, message_id: 40 });
    r.setSocket("closed");
    r.setSocket("open");
    expect(sends(r)).toHaveLength(2);
  });

  it("comes back into the box with a plain message when the server never confirms it", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const r = await rig();
    r.push(snapshot());
    await settle();
    type(r, "gitmeyen mesaj");
    enter(r);
    expect(draft(r)).toBe("");
    r.setSocket("closed");
    await act(async () => await vi.advanceTimersByTimeAsync(OUTBOX.waitMs + 1));
    expect(draft(r)).toBe("gitmeyen mesaj");
    const toast = r.$('[data-toast="error"]')!;
    expect(toast.textContent).toContain("Mesajın gitmemiş olabilir");
    expect(toast.textContent).toContain("Yazdığın kutuya geri kondu");
    r.setSocket("open");
    expect(sends(r)).toHaveLength(1);
  });

  it("gives the text back when the server refuses it, beside the refusal", async () => {
    const r = await rig();
    r.push(snapshot());
    await settle();
    type(r, "kapalı evrene");
    enter(r);
    const nonce = sends(r).at(-1)!.nonce;
    r.push({ type: "refused", error: text("world_not_open", "Evren açık değil."), nonce });
    await settle();
    expect(draft(r)).toBe("kapalı evrene");
    expect(document.body.textContent).toContain("Evren açık değil.");
  });

  it("says plainly that a stop could not go while the socket is down", async () => {
    const r = await rig({ messages: [msg({ message_id: 9, status: "streaming", text: "yazıyor" })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [] } }));
    await settle();
    r.setSocket("closed");
    act(() => r.c.stop());
    expect(r.$('[data-toast="error"]')!.textContent).toContain("Durdurulamadı: sunucuya bağlantı yok");
  });
});

describe("a streaming answer resynced after a reconnect has no repeats and no holes", () => {
  it("skips a piece the fetched page already holds, adds only what is new, and asks for the whole text on a hole", async () => {
    const r = await rig({ messages: [msg({ message_id: 9, status: "streaming", text: "Merhaba" })] });
    r.push(snapshot());
    await settle();
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "ba", at: 5 });
    expect(r.c.message(9)!.text).toBe("Merhaba");
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "aba dünya", at: 4 });
    expect(r.c.message(9)!.text).toBe("Merhaba dünya");
    const asked = r.sent.length;
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "!", at: 40 });
    expect(r.c.message(9)!.text).toBe("Merhaba dünya");
    expect(r.sent.slice(asked)).toEqual([{ type: "conversation_open", conversation_id: 1 }]);
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "?", at: 41 });
    expect(r.sent.slice(asked)).toHaveLength(1);
    r.push({ type: "message", ...msg({ message_id: 9, status: "streaming", text: `Merhaba dünya${"-".repeat(27)}!?` }) });
    expect(r.c.message(9)!.text.endsWith("!?")).toBe(true);
  });

  it("keeps the longer live text when a page fetched earlier lands after the socket's pieces", async () => {
    const r = await rig({ messages: [msg({ message_id: 9, status: "streaming", text: "" })] });
    r.push(snapshot());
    await settle();
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "Merhaba", at: 0 });
    r.api.messages.mockResolvedValue({ messages: [msg({ message_id: 9, status: "streaming", text: "Mer" })], total: 1, next_offset: null });
    r.push(snapshot());
    await settle();
    expect(r.c.message(9)!.text).toBe("Merhaba");
  });
});

describe("a lost session comes back by itself when a key is kept", () => {
  it("signs in again quietly with the kept key instead of dropping to the sign-in form", async () => {
    rememberConnection(window, 7);
    const keys = keptKey("bsk_kept");
    const r = await rig({ deps: { keys } });
    r.push(snapshot());
    await settle();
    r.api.login.mockClear();
    r.api.session.mockResolvedValue(text("session_restarted", "Engram World yeniden başladığı için oturumun kapandı."));
    r.setSocket("closed");
    await settle();
    expect(r.api.login).toHaveBeenCalledWith({ connection_id: 7, api_key: "bsk_kept" });
    expect(r.$("[data-login]")).toBeNull();
    expect(r.c.state.phase).toBe("open");
  });

  it("shows the reason on the sign-in form when no key is kept", async () => {
    rememberConnection(window, 7);
    const r = await rig({ deps: { keys: keptKey(null) } });
    r.push(snapshot());
    await settle();
    r.api.session.mockResolvedValue(text("session_restarted", "Engram World yeniden başladığı için oturumun kapandı."));
    r.setSocket("closed");
    await settle();
    expect(r.$("[data-login]")).not.toBeNull();
    expect(document.body.textContent).toContain("Engram World yeniden başladığı için oturumun kapandı.");
  });
});

describe("with no network the screen explains and comes back by itself", () => {
  it("names a device with no network on the offline screen and tries again the moment the network returns", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setOnline(false);
    const r = await rig({ session: async () => Promise.reject(new TypeError("Failed to fetch")) });
    await settle();
    expect(r.$("[data-offline]")!.textContent).toContain("Bu cihaz ağa bağlı değil");
    const tries = r.api.session.mock.calls.length;
    r.api.session.mockResolvedValue(true);
    setOnline(true);
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await Promise.resolve();
    });
    await settle();
    expect(r.api.session.mock.calls.length).toBe(tries + 1);
    expect(r.c.state.phase).toBe("open");
  });

  it("says no network in the header while the socket is down on a device with no network", async () => {
    const r = await rig();
    r.push(snapshot());
    await settle();
    act(() => {
      setOnline(false);
      window.dispatchEvent(new Event("offline"));
    });
    r.setSocket("closed");
    expect(r.$("[data-status]")!.textContent).toContain("Ağ yok");
  });
});

type Fake = { readyState: number; onopen: ((e: unknown) => void) | null; onclose: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null; send: (data: string) => void; close: () => void };

describe("the socket dialer", () => {
  it("reports whether a message left, and dials again at once when asked instead of waiting out the backoff", () => {
    vi.useFakeTimers();
    const made: Fake[] = [];
    const make = () => {
      const s: Fake = { readyState: 0, onopen: null, onclose: null, onmessage: null, send: () => {}, close: () => {} };
      made.push(s);
      return s;
    };
    const wire = webSocketDial("ws://x/ws", make)(() => {}, () => {});
    expect(wire.send({ type: "read", conversation_id: 1 })).toBe(false);
    made[0].readyState = 1;
    made[0].onopen?.({});
    expect(wire.send({ type: "read", conversation_id: 1 })).toBe(true);
    made[0].readyState = 3;
    made[0].onclose?.({});
    expect(made).toHaveLength(1);
    wire.retry!();
    expect(made).toHaveLength(2);
    vi.advanceTimersByTime(60_000);
    expect(made).toHaveLength(2);
    wire.close();
  });
});

describe("a Collective view whose request never reached the server", () => {
  it("says so in the panel's language instead of the browser's raw error", () => {
    const lost = new TypeError("Failed to fetch");
    expect(errorOf(lost, "tr")).toBe("Evren sunucusuna ulaşılamadı. Bağlantı dönünce yeniden dene.");
    expect(errorOf(lost, "en")).toBe("Couldn't reach the world server. Try again once the connection is back.");
    expect(errorOf(new SyntaxError("Unexpected token <"), "en")).toBe("Something went wrong.");
  });
});
