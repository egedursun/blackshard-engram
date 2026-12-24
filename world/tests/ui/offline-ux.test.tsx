import { fireEvent } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";

import { COACH_KEY } from "../../src/panel/status";
import { rig, settle, snapshot } from "./rig";

beforeAll(async () => {
  await import("../../src/panel/activity");
  await import("../../src/panel/settings");
});

describe("when the server goes away", () => {
  it("says so in a short header status that never runs under the buttons, announced once with the full sentence", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot());
    await settle();
    r.setSocket("closed");
    await settle();
    const status = r.$("[data-status]")!;
    const shown = [...status.querySelectorAll('[aria-hidden="true"]')].map((s) => s.textContent).join("");
    expect(shown).toBe("Bağlantı yok");
    expect(status.querySelector(".sr-only")!.textContent).toBe("Sunucuyla bağlantı koptu, yeniden deneniyor");
    expect(status.textContent!.match(/Bağlantı yok|bağlantı koptu/g)).toHaveLength(2);
    expect([...status.querySelectorAll("span")].some((s) => s.className.includes("shrink-0") && !s.getAttribute("aria-hidden"))).toBe(false);
    expect(document.querySelectorAll('[role="status"][data-status]')).toHaveLength(1);
  });

  it("turns the status card to “Bağlantı yok” at once instead of the last stale activity", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot({ actors: [{ actor: "agent", robot: false, job_id: null, at: { x: 0, y: 0 }, walking: null, animation: { actor: "agent", animation: "cryo_out", item: null, start: 0, first_cycle_ms: 0 }, title: null }] } as never));
    await settle();
    expect(document.querySelector("[data-doing]")!.textContent).not.toBe("Bağlantı yok");
    r.setSocket("closed");
    await settle();
    expect(document.querySelector("[data-doing]")!.textContent).toBe("Bağlantı yok");
    r.setSocket("connecting");
    await settle();
    expect(document.querySelector("[data-doing]")!.textContent).toBe("Bağlanıyor…");
  });

  it("explains why a message can't go and keeps the draft", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig();
    r.push(snapshot());
    await settle();
    r.setSocket("closed");
    await settle();
    const box = r.$("[data-composer] textarea") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Merhaba?" } });
    await settle();
    expect(r.$("[data-composer-offline]")!.textContent).toBe("Bağlantı yok; yazdığın burada kalır.");
    fireEvent.keyDown(box, { key: "Enter" });
    await settle();
    expect(r.sent.filter((m) => (m as { type: string }).type === "send")).toHaveLength(0);
    expect(document.querySelector("[data-toast]")!.textContent).toContain("Gönderilemedi: sunucuya bağlantı yok");
    expect(box.value).toBe("Merhaba?");
    expect(r.c.ui.draft).toBe("Merhaba?");
  });
});
