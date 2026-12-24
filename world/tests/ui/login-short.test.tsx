import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { splitReason } from "../../src/panel/login";
import { LAST_CONNECTION_KEY, type Keys } from "../../src/panel/desktop";
import { ApiError, rig, settle, text } from "./rig";

function memoryKeys(place: Keys["place"]): Keys & { kept: Map<number, string> } {
  const kept = new Map<number, string>();
  return { place, kept, read: vi.fn(async (c: number) => kept.get(c) ?? null), store: vi.fn(async (c: number, k: string) => void kept.set(c, k)), clear: vi.fn(async (c: number) => void kept.delete(c)) };
}

describe("a sign-in error reads like BlackShard's", () => {
  it("cuts key_other_profile to one clear line and keeps the server's explanation for the how-to", async () => {
    const r = await rig({ signed: false });
    r.api.login.mockRejectedValueOnce(new ApiError(401, text("key_other_profile", "Bu adresteki BlackShard anahtarı tanımıyor, oysa anahtar bu bağlantıda daha önce çalıştı. Bu adresteki BlackShard bu bağlantının profili olmayabilir: profiller bağlantı noktalarını değiştirmiş olabilir.")));
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_x" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(r.$("[data-login-error]")!.textContent).toBe("Bu adresteki BlackShard anahtarı tanımıyor; adres artık başka bir profile ait olabilir.");
    fireEvent.click(screen.getByRole("button", { name: "Nasıl düzeltirim?" }));
    const steps = [...r.$("[data-login-fix]")!.querySelectorAll("p")].map((p) => p.textContent);
    expect(steps[0]).toContain("profiller bağlantı noktalarını değiştirmiş olabilir");
    expect(steps[1]).toContain("Evren ayarları → Sunucu ve bağlantılar");
  });


  it("keeps the first sentence as the headline and the rest for the how-to", () => {
    expect(splitReason("Bu anahtarın süresi dolmuş. BlackShard'da süresini uzat: Sohbet ayarları → API ve MCP → Anahtarlar. Sonra yeniden gir.")).toEqual({ head: "Bu anahtarın süresi dolmuş.", rest: "BlackShard'da süresini uzat: Sohbet ayarları → API ve MCP → Anahtarlar. Sonra yeniden gir." });
    expect(splitReason("Bu bağlantı yok.")).toEqual({ head: "Bu bağlantı yok.", rest: "" });
  });

  it("puts only the short sentence and the actions in the red alert, the kept key muted below and the steps behind Nasıl düzeltirim?", async () => {
    const keys = memoryKeys("session");
    localStorage.setItem(LAST_CONNECTION_KEY, "7");
    const r = await rig({ signed: false, deps: { keys } });
    keys.kept.set(7, "bsk_kept");
    r.api.login.mockRejectedValueOnce(new ApiError(401, text("key_expired", "Bu anahtarın süresi dolmuş. BlackShard'da süresini uzat: Sohbet ayarları → API ve MCP → Anahtarlar'da anahtarı düzenle.")));
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_x" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    const alert = r.$("#login-error")!;
    expect(alert.querySelector("[data-login-error]")!.textContent).toBe("Bu anahtarın süresi dolmuş.");
    expect(alert.textContent).not.toContain("Sohbet ayarları");
    expect(alert.textContent).not.toContain("sekmesinde");
    expect(await screen.findByRole("button", { name: /Kayıtlı anahtarla yeniden gir/ })).not.toBeNull();
    expect(r.$("[data-login-kept]")!.className).toContain("text-muted-foreground");
    expect(r.$("[data-login-kept]")!.closest("#login-error")).toBeNull();
    expect(r.$("[data-key-note]")).toBeNull();
    const how = screen.getByRole("button", { name: "Nasıl düzeltirim?" });
    const help = screen.getByRole("button", { name: "Anahtarımı nerede bulurum?" });
    expect(how.className).toBe(help.className);
    expect(how.getAttribute("aria-expanded")).toBe("false");
    expect(r.$("[data-login-fix]")).toBeNull();
    fireEvent.click(how);
    const steps = [...r.$("[data-login-fix]")!.querySelectorAll("p")].map((p) => p.textContent);
    expect(steps[0]).toContain("Sohbet ayarları → API ve MCP → Anahtarlar");
    expect(steps[1]).toContain("“Kayıtlı anahtarla yeniden gir”e bas");
  });
});
