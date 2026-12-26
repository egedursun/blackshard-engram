import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../../src/panel/client";
import { rememberConnection, type Keys } from "../../src/panel/desktop";
import { LOCKED_CODE, LOCKED_RETRY_MS } from "../../src/panel/rules";
import { t, type Lang } from "../../src/panel/strings";
import type { EngramView, Text } from "../../src/protocol";
import { rig, settle, type Rig } from "./rig";

const LOCKED: Text = {
  code: "blackshard_locked",
  tr: "BlackShard açık ama bu bağlantının profilinde oturum kapalı. BlackShard'da o profille giriş yap; giriş yapınca Engram World seni kendiliğinden içeri alır.",
  en: "BlackShard is open, but this connection's profile is signed out. Sign in to that profile in BlackShard; Engram World then signs you in by itself.",
};
const INVALID: Text = { code: "invalid_key", tr: "BlackShard bu anahtarı tanımıyor.", en: "BlackShard doesn't know this key." };
const VENERA: EngramView = { name: "Venera", age: 30, photo: null, body: "female" };

const locked = () => new ApiError(503, LOCKED);

function keptKey(key: string | null): Keys {
  return { place: "keychain", read: vi.fn(async () => key), store: vi.fn(async () => undefined), clear: vi.fn(async () => undefined) };
}

async function waitOut(r: Rig) {
  await act(async () => {
    vi.advanceTimersByTime(LOCKED_RETRY_MS);
  });
  await settle();
  return r;
}

async function signIn(lang: Lang, engram: boolean) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const r = await rig({ signed: false, connections: [{ connection_id: 7, name: "Test", engram: engram ? VENERA : null }] });
  if (lang === "en") act(() => r.c.setLang("en"));
  r.api.login.mockRejectedValue(locked());
  fireEvent.change(r.$("#login-key")!, { target: { value: " bsk_venera " } });
  fireEvent.submit(r.$("[data-login]")!);
  await settle();
  return r;
}

afterEach(() => {
  vi.useRealTimers();
});

describe.each(["tr", "en"] as const)("a sign-in while the connection's BlackShard profile is signed out (%s)", (lang) => {
  it("names the signed-out profile, never says BlackShard can't be reached, and opens by itself once the profile is signed in", async () => {
    const r = await signIn(lang, true);
    expect(r.$("[data-login-reason]")!.getAttribute("data-login-reason")).toBe(LOCKED_CODE);
    expect(r.$("[data-login-error]")!.textContent).toBe(t(lang, "headBlackshardLocked").replace("{name}", "Venera"));
    expect(r.$("[data-login-waiting]")!.textContent).toBe(t(lang, "lockedWaiting"));
    expect(document.body.textContent).not.toContain(t(lang, "bsUnreachableTitle"));
    expect(document.body.textContent).not.toMatch(/ulaşılamıyor|can't be reached/);
    fireEvent.click(r.$("[data-login] button[aria-expanded]")!);
    expect(document.body.textContent).toContain(t(lang, "fixBlackshardLocked"));
    expect(r.api.login).toHaveBeenCalledTimes(1);
    await waitOut(r);
    expect(r.api.login).toHaveBeenCalledTimes(2);
    expect(r.api.login).toHaveBeenLastCalledWith({ connection_id: 7, api_key: "bsk_venera" });
    expect(r.c.state.phase).toBe("login");
    r.api.login.mockResolvedValue({ world_id: 2, connection_id: 7 });
    await waitOut(r);
    expect(r.c.state.phase).toBe("open");
    expect(r.$("[data-login]")).toBeNull();
    const calls = r.api.login.mock.calls.length;
    await waitOut(r);
    expect(r.api.login.mock.calls.length, "no retry runs once signed in").toBe(calls);
  });
});

describe("the signed-out profile", () => {
  it("uses BlackShard's own words when the screen doesn't know the engram's name", async () => {
    const r = await signIn("en", false);
    expect(r.$("[data-login-error]")!.textContent).toBe("BlackShard is open, but this connection's profile is signed out.");
  });

  it("turns into the key's real answer once the profile opens and the key is unknown, and stops asking", async () => {
    const r = await signIn("en", true);
    r.api.login.mockRejectedValue(new ApiError(401, INVALID));
    await waitOut(r);
    expect(r.$("[data-login-reason]")!.getAttribute("data-login-reason")).toBe("invalid_key");
    expect(r.$("[data-login-waiting]")).toBeNull();
    const calls = r.api.login.mock.calls.length;
    await waitOut(r);
    expect(r.api.login.mock.calls.length).toBe(calls);
  });

  it("is waited out with the kept key when the desktop app starts while the profile is signed out", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    rememberConnection(window, 7);
    const keys = keptKey("bsk_kept");
    const r = await rig({ signed: false, deps: { keys } });
    await settle();
    expect(r.c.state.phase).toBe("open");
    r.api.session.mockResolvedValue(false);
    r.api.login.mockRejectedValueOnce(locked());
    await act(async () => r.c.start());
    await settle();
    expect(r.c.state.phase).toBe("login");
    expect(r.$("[data-login-reason]")!.getAttribute("data-login-reason")).toBe(LOCKED_CODE);
    expect(keys.clear).not.toHaveBeenCalled();
    await waitOut(r);
    expect(r.api.login).toHaveBeenLastCalledWith({ connection_id: 7, api_key: "bsk_kept" });
    expect(r.c.state.phase).toBe("open");
  });
});
