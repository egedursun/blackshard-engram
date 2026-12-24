import { readFileSync } from "node:fs";
import { join } from "node:path";

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LAST_CONNECTION_KEY } from "../../src/panel/desktop";
import { shortcutGroups } from "../../src/panel/help";
import { platformOf } from "../../src/panel/keys";
import { cliAdd, NO_CONNECTIONS_POLL_MS } from "../../src/panel/login";
import { DEV_COMMAND, offlineHelp } from "../../src/panel/offline";
import { COACH_KEY } from "../../src/panel/status";
import { STRINGS } from "../../src/panel/strings";
import { contrast } from "../../src/scene/theme";
import { seriousViolations } from "./axe";
import { rig, SETUP, settle, snapshot } from "./rig";

const ROOT = join(__dirname, "..", "..");

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  localStorage.removeItem(LAST_CONNECTION_KEY);
});

function keys() {
  return { read: vi.fn(async () => null), store: vi.fn(async () => {}), clear: vi.fn(async () => {}) };
}

async function openAccount() {
  fireEvent.keyDown(document.body, { key: "k", ctrlKey: true });
  await settle();
  const menu = within(document.querySelector("[data-account]") as HTMLElement).getByRole("button", { name: "Hesap" });
  fireEvent.pointerDown(menu, { button: 0, pointerType: "mouse" });
  return screen.findByRole("menu");
}

describe("signing out and switching keys", () => {
  it("signs out from the account menu: logs out, forgets the stored key and shows the sign-in screen", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const k = keys();
    const r = await rig({ deps: { keys: k }, connections: [{ connection_id: 3, name: "İş" }, { connection_id: 7, name: "Ev" }] });
    r.push(snapshot());
    expect(r.$("[data-account-name]")!.textContent).toBe("Ev");
    const menu = await openAccount();
    await act(async () => {
      fireEvent.click(within(menu).getByRole("menuitem", { name: "Çıkış yap" }));
    });
    await settle();
    expect(r.api.logout).toHaveBeenCalledTimes(1);
    expect(k.clear).toHaveBeenCalledWith(7);
    expect(r.$("[data-login]")).not.toBeNull();
    expect(r.$("[data-switching]")).toBeNull();
    expect((document.querySelector("#login-connection") as HTMLSelectElement).value).toBe("7");
    expect(document.body.textContent).toContain("Çıkış yaptın");
  });

  it("signs in with another key: the same calls, then the sign-in screen asks for the new key", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const k = keys();
    const r = await rig({ deps: { keys: k } });
    r.push(snapshot());
    const menu = await openAccount();
    await act(async () => {
      fireEvent.click(within(menu).getByRole("menuitem", { name: "Başka anahtarla gir" }));
    });
    await settle();
    expect(r.api.logout).toHaveBeenCalledTimes(1);
    expect(k.clear).toHaveBeenCalledWith(7);
    expect(r.$("[data-switching]")!.textContent).toContain("başka bir BlackShard anahtarıyla gir");
    expect(document.activeElement).toBe(document.querySelector("#login-key"));
    fireEvent.change(document.querySelector("#login-key")!, { target: { value: "bsk_yeni" } });
    await act(async () => {
      fireEvent.submit(r.$("[data-login]")!);
    });
    await settle();
    expect(r.api.login).toHaveBeenLastCalledWith({ connection_id: 7, api_key: "bsk_yeni" });
    expect(k.store).toHaveBeenCalledWith(7, "bsk_yeni");
    expect(r.c.ui.switching).toBe(false);
  });

  it("still reaches the sign-in screen when the server can't log out", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ deps: { keys: keys() } });
    r.api.logout.mockRejectedValueOnce(new Error("down"));
    r.push(snapshot());
    await act(async () => {
      await r.c.signOut();
    });
    await settle();
    expect(r.$("[data-login]")).not.toBeNull();
  });
});

describe("the offline screen", () => {
  it("picks the help for the desktop app on each platform and for a browser", () => {
    expect(STRINGS[offlineHelp("desktop", "mac")].tr).toContain("Menü çubuğundaki");
    expect(STRINGS[offlineHelp("desktop", "windows")].tr).toContain("bildirim alanında");
    expect(STRINGS[offlineHelp("desktop", "windows")].en).toContain("taskbar");
    expect(STRINGS[offlineHelp("desktop", "linux")].tr).toContain("Sistem tepsisindeki");
    expect(STRINGS[offlineHelp("browser", "mac")].tr).not.toContain("Menü çubuğu");
    expect(STRINGS[offlineHelp("browser", "windows")].en).toContain("served by the world server");
    expect(platformOf({ platform: "MacIntel" })).toBe("mac");
    expect(platformOf({ platform: "Win32" })).toBe("windows");
    expect(platformOf({ userAgent: "Mozilla/5.0 (Windows NT 10.0)" })).toBe("windows");
    expect(platformOf({ platform: "Linux x86_64" })).toBe("linux");
  });

  it("tells the desktop app to restart itself and a browser to check the server's computer", async () => {
    const down = async () => Promise.reject(new Error("down"));
    const browser = await rig({ session: down });
    expect(browser.$("[data-offline-help]")!.getAttribute("data-offline-help")).toBe("offlineBodyBrowser");
    act(() => browser.mounted.root.unmount());
    (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke: async () => null };
    const desktop = await rig({ session: down });
    expect(desktop.$("[data-offline-help]")!.getAttribute("data-offline-help")).toBe(offlineHelp("desktop", platformOf()));
  });

  it("shows the cargo command only in development builds", async () => {
    vi.stubEnv("DEV", false);
    const r = await rig({ session: async () => Promise.reject(new Error("down")) });
    expect(r.$("[data-offline]")!.textContent).not.toContain("Geliştiriciler için");
    expect(document.body.textContent).not.toContain(DEV_COMMAND);
    act(() => r.mounted.root.unmount());
    vi.stubEnv("DEV", true);
    const dev = await rig({ session: async () => Promise.reject(new Error("down")) });
    expect(dev.$("[data-offline]")!.textContent).toContain("Geliştiriciler için");
  });
});

describe("no connections in a browser", () => {
  it("gives real next steps, a command line way, and moves on to sign-in once a connection appears", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const r = await rig({ signed: false, connections: [], setup: null });
    const box = r.$("[data-no-connections]")!;
    expect(box.textContent).toContain("Engram World uygulamasını aç");
    expect(box.textContent).toContain("kendiliğinden girişe geçer");
    expect(within(box).getByRole("button", { name: /Şimdi denetle/ })).toBeTruthy();
    fireEvent.click(within(box).getByRole("button", { name: /Komut satırından/ }));
    expect(box.textContent).toContain(cliAdd("tr"));
    expect(cliAdd("en")).toBe('engram-world-server connection-add "Home profile" http://127.0.0.1:7731');
    expect(await seriousViolations(box)).toEqual([]);
    const before = r.api.connections.mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NO_CONNECTIONS_POLL_MS + 50);
    });
    expect(r.api.connections.mock.calls.length).toBeGreaterThan(before);
    r.api.connections.mockResolvedValue([{ connection_id: 9, name: "Ev" }]);
    fireEvent.click(within(box).getByRole("button", { name: /Şimdi denetle/ }));
    await settle();
    expect(r.$("[data-no-connections]")).toBeNull();
    expect(r.$("[data-login]")).not.toBeNull();
  });
});

describe("the shortcuts sheet", () => {
  it("lists the world camera keys and joins alternatives with 'ya da', never leaving a group empty", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot());
    expect(shortcutGroups().every((g) => g.lines.length > 0)).toBe(true);
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    const sheet = await screen.findByRole("dialog");
    const world = sheet.querySelector('[data-shortcut-group="scGroupWorld"]')!;
    expect(world.textContent).toContain("Evrende kaydır");
    expect(world.textContent).toContain("Yakınlaş");
    expect(world.textContent).toContain("Ajanı takip et");
    expect(world.textContent).toContain("Tab ile odaklan");
    const line = (label: string) => [...sheet.querySelectorAll("dl > div")].find((d) => d.querySelector("dt")!.textContent === label)!.querySelector("[data-keys]")!.textContent;
    expect(line("Cevabı durdur")).toMatch(/^Escya da.+\.$/);
    expect(line("Bu listeyi göster")).toMatch(/^\?ya da.+\/$/);
    expect(line("Evrende kaydır")).not.toContain("ya da");
    expect(line("Kayıtlar arasında gez")).not.toContain("ya da");
    for (const g of sheet.querySelectorAll("[data-shortcut-group]")) expect(g.querySelectorAll("dl > div").length).toBeGreaterThan(0);
    expect(sheet.querySelectorAll("section[aria-label], section[aria-labelledby]").length).toBe(0);
    expect(await seriousViolations(sheet)).toEqual([]);
  });
});

describe("the world stage", () => {
  it("is the page's main landmark: a focusable, labelled canvas whose label follows the language", async () => {
    const html = readFileSync(join(ROOT, "index.html"), "utf8");
    expect(html).toMatch(/<main id="stage" aria-label="Engram World">\s*<canvas id="world" tabindex="0" role="application" aria-label="[^"]+"><\/canvas>\s*<div id="hud" hidden><\/div>\s*<\/main>/);
    const canvas = document.createElement("canvas");
    canvas.id = "world";
    document.body.appendChild(canvas);
    const r = await rig({ signed: false });
    expect(canvas.getAttribute("aria-label")).toBe(STRINGS.stageLabel.tr);
    act(() => r.c.setLang("en", false));
    expect(canvas.getAttribute("aria-label")).toBe(STRINGS.stageLabel.en);
    canvas.remove();
  });
});

describe("setup counts", () => {
  it("names the same number of stages the screen shows and never counts the checklist steps in words", async () => {
    const r = await rig({ signed: false, connections: [], setup: SETUP });
    expect(r.$$("[data-stage]").length).toBe(3);
    expect(STRINGS.setupBody.tr).toContain("üç aşamada");
    expect(STRINGS.setupBody.en).toContain("three stages");
    for (const lang of ["tr", "en"] as const) {
      const all = Object.values(STRINGS).map((s) => s[lang]).join(" ");
      expect(all).not.toMatch(/dört adım|four steps|üç adım|three steps/i);
    }
  });
});

describe("the needs icons", () => {
  it("draws the toilet need with an icon, not the letters WC", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ actors: [{ actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: null, title: null }], needs: { open: true, at: 0, needs: [{ need: "toilet", value: 90, tr: "Tuvaletim yok", en: "I don't need the toilet" }] } }));
    await waitFor(() => expect(document.querySelector('[data-need="toilet"]')).not.toBeNull());
    for (const need of document.querySelectorAll('[data-need="toilet"]')) {
      expect(need.querySelector('svg[data-icon="toilet"]')).not.toBeNull();
      expect(need.textContent).not.toContain("WC");
    }
  });
});

describe("the main button", () => {
  it("keeps BlackShard's exact gradient and hover, and the audit records its measured contrast", () => {
    const world = readFileSync(join(ROOT, "src/ui/button.tsx"), "utf8");
    const look = "bg-gradient-to-br from-brand-violet to-[color-mix(in_oklab,var(--brand-violet),var(--brand-cyan))] text-primary-foreground";
    expect(world).toContain(look);
    expect(world).toContain("hover:brightness-110");
    const theme = readFileSync(join(ROOT, "src/ui/theme.css"), "utf8");
    expect(theme).toContain("--brand-violet: #8b6cff;");
    expect(theme).toContain("--brand-cyan: #22d3ee;");
    expect(contrast("#ffffff", "#8b6cff")).toBeCloseTo(3.69, 1);
    expect(contrast("#ffffff", "#70a3f8")).toBeCloseTo(2.53, 1);
    const audit = readFileSync(join(ROOT, "docs/ux-audit.md"), "utf8");
    expect(audit).toContain("3.69:1");
    expect(audit).toContain("one decision");
  });
});
