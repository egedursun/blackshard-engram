import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WALK_SPEED } from "../../src/panel/settings";
import { sounds } from "../../src/panel/sound";
import { rule } from "../rules";
import { seriousViolations } from "./axe";
import { ApiError, rig, SETUP, settle, snapshot, text } from "./rig";

const LIFE = {
  needs: [{ need: "hunger", minutes: 480, value: 72 }],
  needs_open: true,
  forced_below: 10,
  leisure: true,
  leisure_gap_min: 2,
  leisure_gap_max: 5,
  life_limits: { minutes_min: 10, minutes_max: 10080, forced_below_max: 24, gap_min: 1, gap_max: 60 },
};

async function openSettings(tab: string | null = null, settings: Record<string, unknown> = LIFE) {
  const r = await rig({ setup: SETUP, settings });
  r.push(snapshot());
  act(() => r.c.openSettings(tab));
  await waitFor(() => expect(document.querySelector("[data-settings]")).not.toBeNull());
  await settle();
  return { r, dialog: document.querySelector("[data-settings]")!.closest('[role="dialog"]') as HTMLElement };
}

class FakeAudio {
  static made = 0;
  state = "running";
  currentTime = 0;
  destination = {};
  resume = async () => {};
  createOscillator() {
    FakeAudio.made++;
    return { type: "sine", frequency: { value: 0 }, connect: (n: unknown) => n, start() {}, stop() {} };
  }
  createGain() {
    return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (n: unknown) => n };
  }
}

afterEach(() => {
  sounds.player = null;
  sounds.enabled = true;
});

describe("settings that guide and protect", () => {
  it("groups the sections, shows every limit and restores a section to its defaults", async () => {
    const { r, dialog } = await openSettings("movement");
    expect(dialog.textContent).toContain("Yaşam");
    expect(dialog.querySelector("[data-range]")!.textContent).toContain("0,5–4,8 m/sn");
    fireEvent.click(within(dialog).getByRole("button", { name: "Yürüme hızı artır" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Yürüme hızı artır" }));
    expect(dialog.querySelector("[data-save-state]")!.textContent).toBe("Kaydedilmemiş değişiklikler var");
    fireEvent.click(within(dialog).getByRole("button", { name: /Varsayılanlara dön/ }));
    expect(dialog.querySelector('[role="spinbutton"]')!.getAttribute("aria-valuenow")).toBe("2");
    fireEvent.click(within(dialog).getByRole("radio", { name: /Işınlanma/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: /Varsayılanlara dön/ }));
    expect(within(dialog).getByRole("radio", { name: /Yürüme/ }).getAttribute("aria-checked")).toBe("true");
    expect((within(dialog).getByRole("button", { name: "Kaydet" }) as HTMLButtonElement).disabled).toBe(true);
    expect(r.api.changeSettings).not.toHaveBeenCalled();
  });

  it("bounds the walk speed by the server's rule, whose max the per-frame root limit allows", async () => {
    expect(WALK_SPEED).toEqual({ min: rule("walk_speed_min_mms") / 1000, max: rule("walk_speed_max_mms") / 1000 });
    const { dialog } = await openSettings("movement", { ...LIFE, walk_speed: WALK_SPEED.max });
    const stepper = within(dialog).getByRole("button", { name: "Yürüme hızı artır" }).closest("[data-stepper]") as HTMLElement;
    expect(stepper.querySelector('[role="spinbutton"]')!.getAttribute("aria-valuemax")).toBe(String(WALK_SPEED.max));
    expect(stepper.querySelector("[data-range]")!.textContent).toBe("0,5–4,8 m/sn");
    expect((within(stepper).getByRole("button", { name: "Yürüme hızı artır" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("refuses a shortest gap longer than the longest gap and says why", async () => {
    const { dialog } = await openSettings("life");
    for (let i = 0; i < 4; i++) fireEvent.click(within(dialog).getByRole("button", { name: "En kısa ara artır" }));
    expect(dialog.querySelectorAll('[data-stepper][data-invalid]')).toHaveLength(2);
    expect(dialog.textContent).toContain("En kısa ara, en uzun aradan uzun olamaz.");
    expect(dialog.querySelector("[data-save-state]")!.textContent).toBe("İşaretli değeri düzelt");
    expect((within(dialog).getByRole("button", { name: "Kaydet" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("saves with Cmd or Ctrl+S and confirms once, in the footer", async () => {
    const { r, dialog } = await openSettings("items");
    fireEvent.click(within(dialog).getByRole("button", { name: "Eşya kopyası azalt" }));
    fireEvent.keyDown(dialog.querySelector("[data-stepper]")!, { key: "s", metaKey: true });
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ copies: 3 });
    expect(dialog.querySelector("[data-save-state]")!.textContent).toBe("Kaydedildi");
    expect(document.querySelector("[data-toast]")).toBeNull();
  });

  it("asks before throwing unsaved changes away, and keeps them on 'keep editing'", async () => {
    const { r, dialog } = await openSettings("items");
    fireEvent.click(within(dialog).getByRole("button", { name: "Eşya kopyası azalt" }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toContain("Kaydedilmemiş değişiklikler atılsın mı?");
    fireEvent.click(within(ask).getByRole("button", { name: "Düzenlemeye dön" }));
    await settle();
    expect(r.c.ui.settingsOpen).toBe(true);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Değişiklikleri at/ }));
    expect(screen.getByRole("dialog").querySelector("[data-save-state]")!.textContent).toBe("Kaydedince uygulanır");
  });

  it("plays soft sounds made in code, only when the sound setting is on", async () => {
    const win = window as unknown as { AudioContext?: unknown };
    win.AudioContext = FakeAudio;
    FakeAudio.made = 0;
    const r = await rig({ setup: SETUP });
    r.push(snapshot());
    await settle();
    r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
    expect(FakeAudio.made).toBeGreaterThan(0);
    const before = FakeAudio.made;
    sounds.enabled = false;
    r.push({ type: "approval", actor: "agent", job_id: "k", call_id: "c", tool: "web_search", state: "waiting", item: null });
    expect(FakeAudio.made).toBe(before);
    delete win.AudioContext;
  });

  it("defaults the context to a million tokens, says what it does and restores it", async () => {
    const { r, dialog } = await openSettings("memory", { ...LIFE, context_tokens: 300_000, database_bytes: 4_404_019 });
    const context = within(dialog).getByRole("spinbutton", { name: "Bağlam boyutu" });
    expect(context.getAttribute("aria-valuenow")).toBe("300000");
    const row = context.closest("[data-stepper]") as HTMLElement;
    expect(row.querySelector("[data-range]")!.textContent).toBe("200.000–1.000.000 token");
    expect(row.querySelector("[data-effect]")!.textContent).toBe("Sohbet 240.000 token'ı geçince ilk mesaj kalır, en eski yaklaşık %35 tek özete çevrilir");
    expect(dialog.querySelector("[data-database-bytes]")!.textContent).toBe("4,2 MB");
    fireEvent.click(within(dialog).getByRole("button", { name: /Varsayılanlara dön/ }));
    expect(context.getAttribute("aria-valuenow")).toBe("1000000");
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ context_tokens: 1_000_000 });
  });

  it("shows need run-down times in hours and days and steps them by sensible amounts", async () => {
    const needs = [
      { need: "hunger", minutes: 110, value: 72 },
      { need: "sleep", minutes: 1440, value: 40 },
    ];
    const { r, dialog } = await openSettings("needs", { ...LIFE, needs });
    const hunger = within(dialog).getByRole("spinbutton", { name: "Açlık" }) as HTMLInputElement;
    const sleep = within(dialog).getByRole("spinbutton", { name: "Uyku" }) as HTMLInputElement;
    expect(hunger.value).toBe("1 sa 50 dk");
    expect(sleep.value).toBe("1 g");
    expect(within(dialog).getAllByRole("heading", { name: "İhtiyaçlar" })).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole("button", { name: "Açlık artır" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Açlık artır" }));
    expect(hunger.value).toBe("2 sa 30 dk");
    fireEvent.click(within(dialog).getByRole("button", { name: "Uyku artır" }));
    expect(sleep.value).toBe("1 g 1 sa");
    fireEvent.click(within(dialog).getByRole("button", { name: "Uyku azalt" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Uyku azalt" }));
    expect(sleep.value).toBe("23 sa 30 dk");
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ need_minutes: [{ need: "hunger", minutes: 150 }, { need: "sleep", minutes: 1410 }] });
  });

  it("turns the wake interval, unit and quiet hours off with waking", async () => {
    const { dialog } = await openSettings("wake");
    fireEvent.click(within(dialog).getByRole("switch", { name: "Kendiliğinden uyansın" }));
    for (const name of ["Uyanma aralığı", "Sessizlik başlar", "Sessizlik biter"]) expect((within(dialog).getByRole("spinbutton", { name }) as HTMLInputElement).disabled).toBe(true);
    expect(within(dialog).getAllByRole("radio", { name: /Dakika|Saat/ }).every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    expect(dialog.querySelector("[data-quiet]")!.textContent).toBe("Uyanma kapalıyken sessiz saatlerin bir etkisi yok");
  });

  it("reloads the server's connections when settings open and shows toasts above the dialog", async () => {
    const { r } = await openSettings("connections");
    expect(r.api.setup.mock.calls.length).toBeGreaterThan(1);
    act(() => r.c.toast({ tone: "success", title: "x" }));
    const layer = document.querySelector("[data-toasts]") as HTMLElement;
    expect(layer.parentElement).toBe(document.body);
    expect(layer.className).toContain("z-[60]");
  });

  it("shows whether the desktop starts at login, why it could not, and retries only when asked", async () => {
    const calls: boolean[] = [];
    const autostart = vi.fn(async (retry?: boolean) => {
      calls.push(Boolean(retry));
      return retry ? { state: "on" as const } : { state: "failed" as const, reason: "invalid_signature (SMAppServiceErrorDomain 3)" };
    });
    const r = await rig({ setup: SETUP, settings: LIFE, deps: { autostart } });
    r.push(snapshot());
    act(() => r.c.openSettings("connections"));
    await waitFor(() => expect(document.querySelector("[data-autostart]")).not.toBeNull());
    const field = document.querySelector("[data-autostart]") as HTMLElement;
    expect(field.dataset.autostart).toBe("failed");
    expect(field.textContent).toContain("Açılamadı (invalid_signature (SMAppServiceErrorDomain 3))");
    expect(calls).toEqual([false]);
    fireEvent.click(within(field).getByRole("button", { name: /Yeniden dene/ }));
    await waitFor(() => expect((document.querySelector("[data-autostart]") as HTMLElement).dataset.autostart).toBe("on"));
    expect(calls).toEqual([false, true]);
    expect(document.querySelector("[data-autostart]")!.textContent).toContain("Açık");
  });

  it("says plainly that a local unsigned build cannot start at login, with nothing to retry", async () => {
    const autostart = vi.fn(async () => ({ state: "signed_only" as const }));
    const r = await rig({ setup: SETUP, settings: LIFE, deps: { autostart } });
    r.push(snapshot());
    act(() => r.c.openSettings("connections"));
    await waitFor(() => expect(document.querySelector("[data-autostart]")).not.toBeNull());
    const field = document.querySelector("[data-autostart]") as HTMLElement;
    expect(field.dataset.autostart).toBe("signed_only");
    expect(field.textContent).toContain("Girişte başlatma yalnızca imzalı sürümlerde çalışır");
    expect(within(field).queryByRole("button")).toBeNull();
  });

  it("leaves the start-at-login field out in a browser", async () => {
    await openSettings("connections");
    expect(document.querySelector("[data-autostart]")).toBeNull();
  });

  it("has no serious accessibility violations in settings", async () => {
    await openSettings("wake");
    expect(await seriousViolations(screen.getByRole("dialog"))).toEqual([]);
  });
});

describe("sign in and first run that explain themselves", () => {
  it("tells what went wrong and what to do, with key help folded away", async () => {
    const r = await rig({ signed: false });
    expect(r.$("[data-login-connection]")!.textContent).toBe("Ev");
    expect(document.body.textContent).not.toContain("Sohbet ayarları → API ve MCP → Anahtarlar");
    fireEvent.click(screen.getByRole("button", { name: /Anahtarımı nerede bulurum/ }));
    expect(document.body.textContent).toContain("Sohbet ayarları → API ve MCP → Anahtarlar");
    r.api.login.mockRejectedValueOnce(new ApiError(401, text("invalid_key", "Anahtar geçersiz.")));
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_x" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(r.$("[data-login-error]")!.textContent).toBe("Anahtar geçersiz.");
    fireEvent.click(screen.getByRole("button", { name: "Nasıl düzeltirim?" }));
    expect(r.$("[data-login-fix]")!.textContent).toContain("yeniden kopyala");
    expect(await seriousViolations(r.$("[data-login]")!)).toEqual([]);
  });

  it("walks the first run as three stages with live progress and a check-now button", async () => {
    const r = await rig({ signed: false, connections: [], setup: SETUP });
    expect(r.$$("[data-stage]").map((s) => s.getAttribute("data-stage"))).toEqual(["current", "next", "next"]);
    expect(await seriousViolations(r.$("[data-first-run]")!)).toEqual([]);
    r.api.addConnection.mockResolvedValueOnce({ connection: { connection_id: 7, name: "Ev", base_url: "http://127.0.0.1:7731", created_at: 1, worlds: 0 }, mcp_url: "http://127.0.0.1:7740/mcp", header_name: "Authorization", header_value: "Bearer x" });
    r.api.checks.mockResolvedValue({ connection_id: 7, api: "ok", api_detail: "ready", blackshard_mcp: "on", mcp: "ok", mcp_refused: false, hooks: "ok", hook_state: "linked", hook_protocol: 1, person: "waiting", keys: 0, keys_refused: false });
    fireEvent.change(screen.getByRole("textbox", { name: "Ad" }), { target: { value: "Ev" } });
    fireEvent.submit(r.$("[data-connection-form]")!);
    await settle();
    expect(r.$$("[data-stage]").map((s) => s.getAttribute("data-stage"))).toEqual(["done", "current", "next"]);
    expect(r.$("[data-progress]")!.textContent).toBe("3/4 hazır");
    expect(document.body.textContent).toContain("Gerekli adımlar tamam.");
    const calls = r.api.checks.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /Şimdi denetle/ }));
    await settle();
    expect(r.api.checks.mock.calls.length).toBeGreaterThan(calls);
    expect(await seriousViolations(r.$("[data-first-run]")!)).toEqual([]);
  });

  it("shows the offline screen without serious accessibility violations", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const r = await rig({ session: async () => Promise.reject(new Error("down")) });
    expect(await seriousViolations(r.$("[data-offline]")!)).toEqual([]);
    vi.useRealTimers();
  });
});
