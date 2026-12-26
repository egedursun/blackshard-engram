import { act, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { COPY } from "../../src/panel/blackshard";
import { COACH_KEY } from "../../src/panel/status";
import { t, type Lang } from "../../src/panel/strings";
import type { BlackShardState, ConnectionView } from "../../src/protocol";
import { rig, SETUP, settle, snapshot, text } from "./rig";

const PLATFORM = Object.getOwnPropertyDescriptor(window.navigator, "platform");

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  if (PLATFORM) Object.defineProperty(window.navigator, "platform", PLATFORM);
  else delete (window.navigator as unknown as Record<string, unknown>).platform;
  localStorage.clear();
});

function connection(blackshard: BlackShardState, extra: Partial<ConnectionView> = {}): ConnectionView {
  return { connection_id: 7, name: "Ev", alive: blackshard === "ready" || blackshard === "setup", blackshard, hooks: "linked", warning: null, engram: null, ...extra };
}

const REASON = {
  restarting: text("world_closed_restarting", "BlackShard yeniden başlıyor, evren kapalı."),
  unreachable: text("world_closed_unreachable", "BlackShard cevap vermiyor, evren kapalı."),
  locked: text("world_closed_locked", "BlackShard'da oturum kapalı, evren kapalı."),
} as const;

function closedWorld(state: keyof typeof REASON) {
  return { world_id: 1, name: "", open: false, reason: REASON[state], key_person: false };
}

function onMac(invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>) {
  Object.defineProperty(window.navigator, "platform", { value: "MacIntel", configurable: true });
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = { invoke };
}

async function shown(state: Exclude<BlackShardState, "ready">, lang: Lang, opts: { setup?: boolean; warning?: ConnectionView["warning"] } = {}) {
  localStorage.setItem(COACH_KEY, "1");
  const r = await rig(opts.setup ? { setup: { ...SETUP, connections: [{ connection_id: 7, name: "Ev", base_url: "http://127.0.0.1:7731", created_at: 1, worlds: 1, engram: null }] } } : {});
  if (lang === "en") act(() => r.c.setLang("en"));
  const world = state === "setup" ? undefined : closedWorld(state);
  r.push(snapshot({ connection: connection(state, { warning: opts.warning ?? null }), ...(world ? { world } : {}) }));
  await settle();
  const notice = r.$("[data-blackshard]");
  const status = r.$("[data-status]")!;
  return { r, notice, status };
}

describe("every way World can't use BlackShard says what is wrong and what to do", () => {
  for (const lang of ["tr", "en"] as const) {
    it(`a locked BlackShard asks to sign in there, says World reconnects by itself and offers to bring it forward on a Mac (${lang})`, async () => {
      const invoke = vi.fn(async () => true);
      onMac(invoke);
      const { notice, status } = await shown("locked", lang);
      expect(notice!.dataset.blackshard).toBe("locked");
      expect(notice!.textContent).toContain(t(lang, "bsLockedTitle"));
      expect(notice!.textContent).toContain(t(lang, "bsLockedBody"));
      expect(status.querySelector(".sr-only")!.textContent).toBe(`${t(lang, "bsLocked")} · Ev`);
      expect(status.textContent).toContain(t(lang, "bsLockedShort"));
      expect(document.querySelectorAll("[data-warning]")).toHaveLength(1);
      const front = notice!.querySelector('[data-action="blackshard-front"]') as HTMLButtonElement;
      expect(front.textContent).toContain(t(lang, "bsFront"));
      fireEvent.click(front);
      await settle();
      expect(invoke).toHaveBeenCalledWith("screen_blackshard_front", { connection: 7 });
      expect(notice!.querySelector("[data-blackshard-missed]")).toBeNull();
    });

    it(`a BlackShard that is restarting says it will be back and asks nothing (${lang})`, async () => {
      const { notice, status } = await shown("restarting", lang);
      expect(notice!.textContent).toBe(t(lang, "bsRestartingTitle") + t(lang, "bsRestartingBody"));
      expect(status.textContent).toContain(t(lang, "bsRestartingShort"));
      expect(notice!.querySelector("button")).toBeNull();
      expect(document.querySelectorAll("[data-warning]")).toHaveLength(1);
    });

    it(`a BlackShard that can't be reached says to open it and check its server (${lang})`, async () => {
      const { notice, status } = await shown("unreachable", lang);
      expect(notice!.textContent).toBe(t(lang, "bsUnreachableTitle") + t(lang, "bsUnreachableBody"));
      expect(notice!.getAttribute("role")).toBe("alert");
      expect(status.textContent).toContain(t(lang, "bsUnreachableShort"));
      expect(notice!.querySelector("button")).toBeNull();
    });

    it(`a reachable BlackShard without World's connection points to the connection setup (${lang})`, async () => {
      const warning = text("hooks_setup", "BlackShard iş ve araç adımlarını bildirmiyor.");
      const { r, notice, status } = await shown("setup", lang, { setup: true, warning });
      expect(notice!.textContent).toContain(t(lang, "bsSetupTitle"));
      expect(notice!.textContent).toContain(lang === "tr" ? warning.tr : warning.en);
      expect(status.textContent).toContain(t(lang, "bsSetupShort"));
      expect(document.querySelectorAll("[data-warning]")).toHaveLength(1);
      fireEvent.click(notice!.querySelector('[data-action="blackshard-setup"]')!);
      await settle();
      expect(r.c.ui.setupFocus).toBe(7);
    });
  }

  it("never offers to bring BlackShard forward outside the Mac app, and says so when its window can't be found", async () => {
    const browser = await shown("locked", "tr");
    expect(browser.notice!.querySelector('[data-action="blackshard-front"]')).toBeNull();
    onMac(vi.fn(async () => false));
    browser.r.push({ type: "connection", ...connection("locked") });
    await settle();
    const notice = browser.r.$("[data-blackshard]")!;
    fireEvent.click(notice.querySelector('[data-action="blackshard-front"]')!);
    await settle();
    expect(notice.querySelector("[data-blackshard-missed]")!.textContent).toBe(t("tr", "bsFrontFailed"));
  });

  it("a setup step on another computer is named instead of a button it can't use", async () => {
    const { notice } = await shown("setup", "tr", { warning: text("hooks_setup", "BlackShard iş ve araç adımlarını bildirmiyor.") });
    expect(notice!.textContent).toContain(t("tr", "bsSetupRemote"));
    expect(notice!.querySelector("button")).toBeNull();
  });

  it("a connection that comes back clears the notice and the header says connected again", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ connection: connection("locked"), world: closedWorld("locked") }));
    await settle();
    expect(r.$("[data-blackshard]")).not.toBeNull();
    r.push({ type: "connection", ...connection("ready") });
    r.push({ type: "world_state", world_id: 1, name: "", open: true, reason: null, key_person: false });
    await settle();
    expect(r.$("[data-blackshard]")).toBeNull();
    expect(document.querySelectorAll("[data-warning]")).toHaveLength(0);
    expect(r.$("[data-status]")!.textContent).toContain(t("tr", "online"));
  });

  it("the notice waits while the world server itself is away, since its state would be stale", async () => {
    const { r } = await shown("locked", "tr");
    r.setSocket("closed");
    await settle();
    expect(r.$("[data-blackshard]")).toBeNull();
  });

  it("each state has short header words that fit and a full sentence, in both languages", () => {
    for (const copy of Object.values(COPY))
      for (const lang of ["tr", "en"] as const) {
        expect([...t(lang, copy.short)].length).toBeLessThanOrEqual(14);
        expect(t(lang, copy.title).endsWith(".")).toBe(true);
        expect(t(lang, copy.full).length).toBeGreaterThan(t(lang, copy.short).length);
      }
  });
});
