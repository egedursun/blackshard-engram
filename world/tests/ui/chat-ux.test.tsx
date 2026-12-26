import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot, type Rig } from "./rig";

const DAY = 86_400_000;
const today = new Date();
today.setHours(12, 0, 0, 0);
const noon = today.getTime();

function scroller(r: Rig) {
  const el = r.$("[data-messages]")!;
  let top = 0;
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => 2000 });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 500 });
  Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => (top = v) });
  el.scrollTo = ((o: ScrollToOptions) => {
    top = o.top ?? top;
    el.dispatchEvent(new Event("scroll"));
  }) as typeof el.scrollTo;
  return {
    el,
    to(v: number) {
      act(() => {
        top = v;
        el.dispatchEvent(new Event("scroll"));
      });
    },
  };
}

const files = (...names: [string, string][]) => names.map(([n, type]) => new File([new Uint8Array(8)], n, { type }));

describe("the conversation reads like a premium chat", () => {
  it("separates days and groups consecutive messages from the same side", async () => {
    const r = await rig({
      messages: [
        msg({ message_id: 1, seq: 1, role: "person", text: "dün", created_at: noon - DAY }),
        msg({ message_id: 2, seq: 2, role: "person", text: "bugün bir", created_at: noon }),
        msg({ message_id: 3, seq: 3, role: "person", text: "bugün iki", created_at: noon + 30_000 }),
        msg({ message_id: 4, seq: 4, role: "agent", text: "cevap", created_at: noon + 60_000 }),
        msg({ message_id: 5, seq: 5, role: "agent", text: "ek", created_at: noon + 90_000 }),
      ],
    });
    r.push(snapshot());
    expect(r.$$("[data-day]").map((d) => d.getAttribute("aria-label"))).toEqual(["Dün", "Bugün"]);
    expect(r.$$("li[data-id]").map((li) => `${li.dataset.id}:${li.dataset.head ? "head" : "rest"}`)).toEqual(["1:head", "2:head", "3:rest", "4:head", "5:rest"]);
    expect(r.$$('li[data-id="5"] img, li[data-id="5"] [aria-hidden="true"].rounded-full')).toHaveLength(0);
  });

  it("counts new messages while scrolled up and jumps back to the latest", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, seq: 1, text: "ilk", created_at: noon })] });
    r.push(snapshot());
    const s = scroller(r);
    s.to(0);
    expect(r.$("[data-jump]")!.textContent).toContain("En yeniye git");
    r.push({ type: "message", ...msg({ message_id: 2, seq: 2, text: "yeni bir", created_at: noon + 1000 }) });
    r.push({ type: "message", ...msg({ message_id: 3, seq: 3, text: "yeni iki", created_at: noon + 2000 }) });
    expect(r.$("[data-jump]")!.textContent).toContain("2 yeni mesaj");
    expect(r.$("[data-jump]")!.hasAttribute("data-unread")).toBe(true);
    act(() => fireEvent.click(r.$("[data-jump]")!));
    await settle();
    s.to(1500);
    expect(r.$("[data-jump]")).toBeNull();
  });

  it("attaches dropped files and pasted images with a preview and lets them be removed", async () => {
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    const section = r.$('section[aria-label="Sohbet"]')!;
    const dropped = files(["plan.pdf", "application/pdf"]);
    fireEvent.dragEnter(section, { dataTransfer: { types: ["Files"], files: dropped } });
    expect(r.$("[data-drop]")!.textContent).toContain("Eklemek için bırak");
    expect(r.$("[data-drop]")!.textContent).toContain("En fazla 5 dosya");
    await act(async () => {
      fireEvent.drop(section, { dataTransfer: { types: ["Files"], files: dropped } });
    });
    await settle();
    expect(r.$("[data-drop]")).toBeNull();
    fireEvent.paste(r.$("[data-composer] textarea")!, { clipboardData: { files: files(["ekran.png", "image/png"]) } });
    await settle();
    expect(r.$$("[data-chip-name]").map((c) => c.textContent)).toEqual(["plan.pdf", "ekran.png"]);
    fireEvent.click(screen.getByRole("button", { name: "Dosyayı çıkar: plan.pdf" }));
    expect(r.$$("[data-chip-name]").map((c) => c.textContent)).toEqual(["ekran.png"]);
  });

  it("shows the key hints and a status line that explains the queue while an answer is written", async () => {
    const r = await rig();
    r.push(snapshot());
    expect(r.$("[data-hint]")!.textContent).toContain("gönder");
    expect(r.$("[data-hint]")!.textContent).toContain("yeni satır");
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 9, stopping: false }, queued: [msg({ message_id: 10, role: "person", status: "queued", text: "sonra" })] });
    expect(r.$("[data-composer-status]")!.textContent).toBe("Cevap yazılıyor · sırada 1");
    expect(r.$("[data-hint]")!.textContent).toContain("sıraya ekle");
    expect(r.$("[data-hint]")!.textContent).toContain("hemen gönder");
    expect(r.$("[data-hint]")!.textContent).toContain("durdur");
  });

  it("shows that a message is on its way until the server answers", async () => {
    const r = await rig();
    r.push(snapshot());
    fireEvent.change(r.$("[data-composer] textarea")!, { target: { value: "merhaba" } });
    fireEvent.keyDown(r.$("[data-composer] textarea")!, { key: "Enter" });
    expect(r.$("[data-composer-status]")!.textContent).toBe("Gönderiliyor…");
    r.push({ type: "message", ...msg({ message_id: 70, role: "person", text: "merhaba" }) });
    expect(r.$("[data-composer-status]")).toBeNull();
  });

  it("fills the composer from a starter and from an earlier message", async () => {
    const r = await rig({ conversations: [], messages: [] });
    r.push(snapshot());
    fireEvent.click(screen.getByRole("button", { name: "Yarınki işlerimi birlikte planlayalım" }));
    expect(r.sent).toContainEqual({ type: "send", text: "Yarınki işlerimi birlikte planlayalım", nonce: expect.any(String) });
    r.setSocket("closed");
    fireEvent.click(screen.getByRole("button", { name: "Son konuşmamızı özetle" }));
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).value).toBe("Son konuşmamızı özetle");
  });

  it("puts an earlier message back into the composer to edit", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, role: "person", text: "eski soru" })] });
    r.push(snapshot());
    fireEvent.click(screen.getByRole("button", { name: "Yeniden düzenle" }));
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).value).toBe("eski soru");
  });

  it("moves through the conversation list with the arrow keys", async () => {
    const r = await rig();
    r.push(snapshot());
    fireEvent.click(screen.getByRole("button", { name: "Sohbetleri göster" }));
    const buttons = r.$$("[data-conversation] > button");
    buttons[0].focus();
    fireEvent.keyDown(buttons[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(buttons[1]);
    fireEvent.keyDown(buttons[1], { key: "Home" });
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("has no serious accessibility violations in the chat, the fresh conversation or the queue", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, role: "person", text: "soru" }), msg({ message_id: 2, seq: 2, text: "**cevap**" })] });
    r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 2, stopping: false }, queued: [msg({ message_id: 3, role: "person", status: "queued", text: "sonra" })] }, approvals: [{ actor: null, job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null }] }));
    expect(await seriousViolations()).toEqual([]);
    await act(() => r.c.select(null));
    expect(await seriousViolations()).toEqual([]);
  });
});
