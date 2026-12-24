import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DEV_COMMAND } from "../../src/panel/offline";
import { blackShardConfig, SERVICE_NAME } from "../../src/panel/setup";
import { character } from "../../src/settings/character";
import { ApiError, rig, SETUP, settle, snapshot, text } from "./rig";

const SECRET = {
  connection: { connection_id: 7, name: "Ev profili", base_url: "http://127.0.0.1:7731", created_at: 1, worlds: 0 },
  mcp_url: "http://127.0.0.1:7740/mcp",
  header_name: "Authorization",
  header_value: "Bearer gizli-deger-123",
};

afterEach(() => {
  vi.useRealTimers();
});

describe("first run and setup", () => {
  it("shows the setup flow on this computer when there is no connection, then the secret once and the live checklist", async () => {
    const r = await rig({ signed: false, connections: [], setup: SETUP });
    expect(r.$("[data-first-run]")).not.toBeNull();
    expect((screen.getByRole("textbox", { name: /BlackShard API adresi/ }) as HTMLInputElement).value).toBe("http://127.0.0.1:7731");
    r.api.addConnection.mockRejectedValueOnce(new ApiError(409, text("name_taken", "Bu adla bir bağlantı zaten var.")));
    fireEvent.change(screen.getByRole("textbox", { name: "Ad" }), { target: { value: "Ev profili" } });
    fireEvent.submit(r.$("[data-connection-form]")!);
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("Bu adla bir bağlantı zaten var.");
    r.api.addConnection.mockResolvedValueOnce(SECRET);
    r.api.checks.mockResolvedValue({ connection_id: 7, api: "ok", mcp: "waiting", hooks: "failed", hook_state: "setup", hook_protocol: 1, person: "waiting", keys: 0 });
    fireEvent.submit(r.$("[data-connection-form]")!);
    await settle();
    expect(r.api.addConnection).toHaveBeenLastCalledWith({ name: "Ev profili", base_url: "http://127.0.0.1:7731" });
    const secret = r.$("[data-secret]")!;
    expect(secret.querySelector("[data-config-preview]")!.textContent).toContain('"url": "http://127.0.0.1:7740/mcp"');
    expect(secret.querySelector("[data-config-preview]")!.textContent).not.toContain("gizli-deger-123");
    expect(secret.textContent).toContain("yalnızca şimdi gösterilir");
    const writeText = vi.fn(async (_: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(within(secret).getByRole("button", { name: "BlackShard için kopyala" }));
    await settle();
    expect(JSON.parse(writeText.mock.calls[0][0])).toEqual({ mcpServers: { "Engram World": { url: "http://127.0.0.1:7740/mcp", headers: { Authorization: "Bearer gizli-deger-123" } } } });
    expect(secret.querySelector("[data-copy-state]")!.textContent).toBe("Kopyalandı. Şimdi BlackShard'a yapıştır.");
    expect(secret.querySelector("[data-form-fields]")).toBeNull();
    fireEvent.click(within(secret).getByRole("button", { name: /Form ile eklemek istersen/ }));
    const form = secret.querySelector("[data-form-fields]") as HTMLElement;
    expect(form.textContent).toContain("Bağlantı türü: Uzak sunucu; adres http ile başlar, bilgisayarında çalıştığı için bu kabul edilir.");
    expect(form.textContent).toContain("Bearer gizli-deger-123");
    expect(within(form).getAllByRole("button", { name: "Kopyala" })).toHaveLength(4);
    const steps = r.$$("[data-step]").map((s) => [s.getAttribute("data-step"), s.getAttribute("data-state")]);
    expect(steps).toEqual([
      ["1", "ok"],
      ["2", "waiting"],
      ["3", "failed"],
      ["4", "waiting"],
    ]);
    expect(r.$$("[data-step] p:first-child").map((p) => p.textContent)).toEqual([
      "1.Sohbet ayarları → API ve MCP'de “Sunucuyu aç”.",
      "2.Sohbet ayarları → Araçlar → “Servis ekle”. “JSON yapıştır”a geç, kopyaladığını yapıştır, “Çözümle”ye, sonra “Kaydet”e bas.",
      "3.Eklenen “Engram World” kartında “İş ve araç adımlarını bildir”i aç ve “Aç” ile onayla.",
      "4.“API ve MCP” sekmesinde bir anahtar oluştur. Kendin için “Kime ait” boş kalabilir.",
    ]);
    expect(r.$('[data-step="2"] [data-step-detail]')!.textContent).toBe("Henüz bağlanmadı. “Kaydet”e bastıktan birkaç saniye sonra burada işaretlenir.");
    expect(r.$('[data-step="2"] [data-step-more]')).toBeNull();
    fireEvent.click(within(r.$('[data-step="2"]')!).getByRole("button", { name: /Nasıl yapılır/ }));
    expect(r.$('[data-step="2"] [data-step-more]')!.textContent).toContain("“Uzak sunucu”");
    expect(r.$("[data-progress]")!.textContent).toBe("1/4 hazır");
    expect(r.$('[data-step="3"]')!.textContent).toContain("İş ve araç adımlarını bildir");
    expect(r.$('[data-step="4"] [data-step-detail]')!.textContent).toContain("onu Kişiler'den seçersen ajan onu tanır ve ona kendi evrenini açar");
    expect(document.body.textContent).not.toMatch(/kendini seç|choose yourself/);
    r.api.connections.mockResolvedValue([{ connection_id: 7, name: "Ev profili" }]);
    fireEvent.click(screen.getByRole("button", { name: /Girişe geç/ }));
    await settle();
    expect(r.$("[data-login]")).not.toBeNull();
  });

  it("re-checks the steps every few seconds until they pass", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const r = await rig({ signed: false, connections: [], setup: SETUP });
    r.api.addConnection.mockResolvedValueOnce(SECRET);
    r.api.checks.mockResolvedValueOnce({ connection_id: 7, api: "failed", mcp: "waiting", hooks: "waiting", hook_state: "unknown", hook_protocol: 1, person: "waiting", keys: 0 });
    r.api.checks.mockResolvedValue({ connection_id: 7, api: "ok", mcp: "ok", hooks: "ok", hook_state: "linked", hook_protocol: 1, person: "waiting", keys: 1 });
    fireEvent.change(screen.getByRole("textbox", { name: "Ad" }), { target: { value: "Ev profili" } });
    fireEvent.submit(r.$("[data-connection-form]")!);
    await settle();
    expect(r.$('[data-step="1"]')!.getAttribute("data-state")).toBe("failed");
    expect(r.$('[data-step="1"]')!.textContent).toContain("Model sekmesinden bir API modeli de seç.");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    await settle();
    expect(r.$$("[data-step]").map((s) => s.getAttribute("data-state"))).toEqual(["ok", "ok", "ok", "ok"]);
    expect(r.$('[data-step="3"]')!.textContent).toContain("BlackShard her işi ve aracı evrene bildiriyor.");
    expect(r.$('[data-step="4"] [data-step-detail]')!.textContent).toBe("Bir anahtarla giriş yapıldı.");
  });

  it("tells a screen on another computer that connections are added on the server's computer", async () => {
    const r = await rig({ signed: false, connections: [], setup: null });
    expect(r.$("[data-first-run]")).toBeNull();
    expect(r.$("[data-no-connections]")!.textContent).toContain("yalnızca sunucunun çalıştığı bilgisayardan");
    expect(r.$('[data-action="settings"]')).toBeNull();
  });

  it("explains a missing server, counts down to the next try and retries on demand", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let up = false;
    const r = await rig({ session: async () => (up ? true : Promise.reject(new Error("down"))) });
    const offline = r.$("[data-offline]")!;
    expect(offline.textContent).toContain("Evren sunucusuna ulaşılamıyor");
    expect(offline.textContent).toContain("Menü çubuğundaki Engram World simgesinden");
    expect(offline.textContent).not.toContain(DEV_COMMAND);
    fireEvent.click(within(offline).getByRole("button", { name: /Geliştiriciler için/ }));
    expect(offline.textContent).toContain(DEV_COMMAND);
    expect(offline.querySelector("[data-countdown]")!.textContent).toMatch(/^[12] sn sonra yeniden denenecek$/);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_100);
    });
    await settle();
    expect(r.api.session).toHaveBeenCalledTimes(2);
    expect(r.$("[data-offline] [data-countdown]")!.textContent).toMatch(/^[45] sn sonra yeniden denenecek$/);
    up = true;
    fireEvent.click(screen.getByRole("button", { name: /Şimdi dene/ }));
    await settle();
    expect(r.$("[data-offline]")).toBeNull();
    expect(r.$("[data-composer]")).not.toBeNull();
  });
});

describe("settings", () => {
  it("edits the person's settings, wake and body through /api/settings and saves only what changed", async () => {
    const r = await rig({ setup: SETUP });
    r.push(snapshot());
    fireEvent.click(r.$('[data-action="settings"]')!);
    await settle();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Hareket",
      "Eşyalar",
      "İhtiyaçlar",
      "Oyalanma",
      "Uyanma",
      "Sohbet hafızası",
      "BlackShard sohbetleri",
      "Ses",
      "Karakter",
      "Dil",
      "Dinleme adresi",
      "Bağlantılar",
    ]);
    fireEvent.click(within(dialog).getByRole("radio", { name: /Işınlanma/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Yürüme hızı artır" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "İhtiyaçlar" }));
    expect(dialog.querySelector("[data-life-pending]")).not.toBeNull();
    fireEvent.click(within(dialog).getByRole("tab", { name: "Karakter" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: /Kadın/ }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "Uyanma" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Bitiş (saat) azalt" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ walk_mode: "teleport", walk_speed: 2.1, wake: { quiet_to: 8 }, body: "female" });
    expect(r.api.changePreferences).not.toHaveBeenCalled();
    expect(character.setting()).toBe("female");
    expect(dialog.querySelector("[data-save-state]")!.textContent).toBe("Kaydedildi");
    expect(document.querySelector("[data-toast]")!.textContent).toContain("Ayarlar kaydedildi");
  });

  it("takes the body from the person's settings on opening and keeps wake and memory there", async () => {
    const r = await rig({ setup: SETUP, settings: { body: "female", gender: "male", shown_body: "female" } });
    r.push(snapshot());
    await settle();
    expect(character.setting()).toBe("female");
    fireEvent.click(r.$('[data-action="settings"]')!);
    await settle();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("tab", { name: "Uyanma" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: /Saat/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Uyanma aralığı artır" }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "Sohbet hafızası" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Özet sıklığı artır" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ wake: { unit: "hour", every: 6 }, summary_every: 6 });
    expect(r.api.changePreferences).not.toHaveBeenCalled();
  });

  it("shows the life agent's needs when the server reports them", async () => {
    const r = await rig({
      settings: {
        needs: [{ need: "hunger", minutes: 480, value: 72 }],
        needs_open: true,
        forced_below: 10,
        leisure: true,
        leisure_gap_min: 1,
        leisure_gap_max: 3,
        life_limits: { minutes_min: 10, minutes_max: 10080, forced_below_max: 24, gap_min: 1, gap_max: 60 },
      },
    });
    r.push(snapshot());
    act(() => r.c.openSettings("needs"));
    await settle();
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("[data-life-pending]")).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Açlık (dakika) artır" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Kaydet" }));
    await settle();
    expect(r.api.changeSettings).toHaveBeenCalledWith({ need_minutes: [{ need: "hunger", minutes: 481 }] });
  });

  it("keeps server settings to this computer and manages connections there", async () => {
    const remote = await rig();
    remote.push(snapshot());
    fireEvent.click(remote.$('[data-action="settings"]')!);
    await settle();
    expect(within(screen.getByRole("dialog")).queryByRole("tab", { name: "Bağlantılar" })).toBeNull();
  });

  it("renews a secret and refuses to remove a connection that has worlds", async () => {
    const r = await rig({ signed: false, setup: { ...SETUP, connections: [{ connection_id: 7, name: "Ev", base_url: "http://127.0.0.1:7731", created_at: 1, worlds: 2, engram: null }] } });
    r.api.checks.mockResolvedValue({ connection_id: 7, api: "ok", mcp: "ok", hooks: "ok", hook_state: "linked", hook_protocol: 1, person: "ok", keys: 1 });
    fireEvent.click(screen.getByRole("button", { name: /Bağlantıları yönet/ }));
    await settle();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Dinleme adresi", "Bağlantılar"]);
    const card = dialog.querySelector('[data-connection="7"]') as HTMLElement;
    expect(card.textContent).toContain("2 evren");
    expect((within(card).getByRole("button", { name: "Sil" }) as HTMLButtonElement).disabled).toBe(true);
    r.api.newSecret.mockResolvedValueOnce({ ...SECRET, header_value: "Bearer yeni-gizli" });
    fireEvent.click(within(card).getByRole("button", { name: /Yeni gizli başlık/ }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm.textContent).toContain("Eskisi hemen geçersiz olur");
    fireEvent.click(within(confirm).getByRole("button", { name: "Yeni gizli başlık" }));
    await settle();
    expect(r.api.newSecret).toHaveBeenCalledWith(7);
    const writeText = vi.fn(async (_: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(within(card.querySelector("[data-secret]") as HTMLElement).getByRole("button", { name: "BlackShard için kopyala" }));
    await settle();
    expect(writeText.mock.calls[0][0]).toContain('"Authorization": "Bearer yeni-gizli"');
  });
});

type Pair = { key: string; value: string };

function blackShardReads(text: string): { name: string; kind: "http" | "stdio"; url: string; headers: Pair[] }[] {
  const root = JSON.parse(text) as Record<string, unknown>;
  if (!root || typeof root !== "object" || Array.isArray(root)) throw new Error("not an object");
  const isServer = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object" && !Array.isArray(v) && ("command" in (v as object) || "url" in (v as object) || "serverUrl" in (v as object));
  const container = root.mcpServers ?? root.servers ?? root.mcp_servers;
  const entries: [string, unknown][] = container && typeof container === "object" && !Array.isArray(container) ? Object.entries(container as Record<string, unknown>) : isServer(root) ? [[typeof root.name === "string" ? root.name : "", root]] : Object.entries(root).filter(([, v]) => isServer(v));
  if (entries.length === 0) throw new Error("no server");
  return entries.filter(([, v]) => isServer(v)).map(([name, raw]) => {
    const s = raw as Record<string, unknown>;
    const url = typeof s.url === "string" ? s.url : typeof s.serverUrl === "string" ? s.serverUrl : "";
    const headers = s.headers && typeof s.headers === "object" && !Array.isArray(s.headers) ? Object.entries(s.headers as Record<string, unknown>).map(([key, v]) => ({ key, value: typeof v === "string" ? v : v == null ? "" : JSON.stringify(v) })) : [];
    return { name: name.slice(0, 60), kind: url ? "http" : "stdio", url, headers };
  });
}

describe("the setting copied for BlackShard", () => {
  it("is one remote service BlackShard's “Paste JSON” reads into the form as is", () => {
    const text = blackShardConfig(SECRET);
    expect(text).toContain("\n  ");
    const read = blackShardReads(text);
    expect(read).toEqual([{ name: "Engram World", kind: "http", url: "http://127.0.0.1:7740/mcp", headers: [{ key: "Authorization", value: "Bearer gizli-deger-123" }] }]);
    expect(SERVICE_NAME).toBe("Engram World");
    const url = new URL(read[0].url);
    expect(url.protocol === "https:" || (url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname))).toBe(true);
    expect(url.pathname).toBe("/mcp");
    expect(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(read[0].headers[0].key)).toBe(true);
  });
});
