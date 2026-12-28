import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";

import { paired } from "../../src/panel/controller";
import { COACH_KEY, doingOf } from "../../src/panel/status";
import { EMPTY } from "../../src/presence/store";
import { ValueRow } from "../../src/ui/copy-value";
import { StatusCard } from "../../src/ui/status-card";
import { Trace } from "../../src/ui/chat/trace";
import { LangContext } from "../../src/ui/i18n";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { msg, rig, settle, snapshot } from "./rig";

beforeAll(async () => {
  await import("../../src/panel/activity");
  await import("../../src/panel/settings");
});

const root = join(__dirname, "..", "..");

describe("a send-now next to a queued message", () => {
  it("draws each message right above the answer its job gave, and starts a new header for each answer", async () => {
    const list = [
      msg({ message_id: 1, seq: 1, role: "person", text: "Bu arada yarın ne yapıyoruz?", job_id: "j2" }),
      msg({ message_id: 2, seq: 2, role: "person", text: "Dur, önce hafızada feneri ara.", job_id: "j1" }),
      msg({ message_id: 3, seq: 3, role: "agent", text: "Hafızaya baktım.", job_id: "j1" }),
      msg({ message_id: 4, seq: 4, role: "agent", text: "Yarın limana gidiyoruz.", job_id: "j2" }),
    ];
    expect(paired(list).map((m) => m.message_id)).toEqual([2, 3, 1, 4]);
    const plain = [msg({ message_id: 1, seq: 1, role: "person", job_id: "a" }), msg({ message_id: 2, seq: 2, role: "agent", job_id: "a" }), msg({ message_id: 3, seq: 3, role: "person", job_id: null })];
    expect(paired(plain)).toBe(plain);
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ messages: list.map((m) => ({ ...m, created_at: Date.now() - 1000 + m.seq })) });
    r.push(snapshot());
    await settle();
    expect(r.$$("[data-messages] li[data-id]").map((li) => li.getAttribute("data-id"))).toEqual(["2", "3", "1", "4"]);
    expect(r.$$('li[data-role="agent"][data-head]').map((li) => li.getAttribute("data-id"))).toEqual(["3", "4"]);
    expect(r.c.messageRows().filter((row) => row.kind === "message" && row.head).map((row) => (row as { id: number }).id)).toEqual([2, 3, 1, 4]);
  });
});

describe("the status card", () => {
  it("says it waits for the robots while the agent stands idle with robots out, not that it rests", () => {
    const robots = { ...EMPTY, ready: true, open: true, animation: "idle", robots: [{ id: "robot-1", title: null }] };
    expect(doingOf(robots, "tr").text).toBe("1 robottan rapor bekliyor");
    expect(doingOf({ ...robots, robots: [robots.robots[0], { id: "robot-2", title: null }] }, "en").text).toBe("Waiting for 2 robots to report");
    expect(doingOf({ ...robots, robots: [] }, "tr").text).not.toMatch(/rapor bekliyor/);
  });

  it("keeps its height when the robots chip comes and goes, with the chip on the name line", () => {
    const { container, rerender } = render(<StatusCard name="Lumen" doing="Dinleniyor" />);
    const rows = () => container.querySelector("[data-status-card]")!.children.length;
    const before = rows();
    rerender(<StatusCard name="Lumen" doing="Dinleniyor" robots="12 robot çalışıyor" />);
    expect(rows()).toBe(before);
    expect(container.querySelector("[data-robots-chip]")!.closest("div")!.textContent).toContain("Lumen");
  });

  it("never cuts the engram's name short when the robots chip shows; the description gives way and the chip wraps", () => {
    const { container } = render(<StatusCard name="Deniz Yıldırım" about="BlackShard engramı · 36 yaşında" doing="Robotlardan rapor bekliyor" robots="3 robot çalışıyor" />);
    const name = container.querySelector("[data-engram-name]")!;
    expect(name.textContent).toBe("Deniz Yıldırım");
    expect(name.className).not.toMatch(/truncate|line-clamp|overflow-hidden/);
    expect(name.className).toContain("shrink-0");
    expect(name.nextElementSibling!.className).toContain("truncate");
    expect(container.querySelector("[data-engram-line]")!.className).toContain("flex-wrap");
    expect(name.parentElement!.className).not.toContain("min-w-0");
  });

  it("uses the same name as the chat when the world has none yet", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ messages: [msg({ message_id: 1, text: "selam" })] });
    r.push(snapshot());
    await settle();
    const card = document.querySelector("[data-status-card]")!.getAttribute("aria-label");
    const chat = r.$('li[data-id="1"]')!.textContent!;
    expect(card).toBe("Engram");
    expect(chat).toContain("Engram");
  });
});

describe("a message the agent writes on its own", () => {
  it("raises a toast that opens the chat and marks the conversation unread until it is opened", async () => {
    localStorage.setItem(COACH_KEY, "1");
    const r = await rig({ messages: [msg({ message_id: 1, text: "selam" })] });
    r.push(snapshot());
    await settle();
    r.push({ type: "conversation", conversation_id: 9, title: "Kendiliğinden", self_started: true, created_at: Date.now(), updated_at: Date.now(), message_count: 1, summary_parts: 0 });
    r.push({ type: "message", ...msg({ message_id: 90, conversation_id: 9, seq: 1, text: "Günaydın! Bugün limana mı gidiyoruz?" }) });
    await settle();
    const toast = document.querySelector("[data-toast]")!;
    expect(toast.textContent).toContain("Engram sana kendiliğinden yazdı");
    expect(toast.textContent).toContain("Günaydın!");
    expect(r.c.state.conversations.find((x) => x.conversation_id === 9)?.unread).toBe(true);
    const row = document.querySelector('[data-conversation="9"]');
    if (row) {
      expect(row.querySelector("[data-unread]")).not.toBeNull();
      expect(row.querySelector("time")!.parentElement!.textContent).not.toContain("Kendiliğinden");
    }
    fireEvent.click(screen.getByRole("button", { name: "Sohbeti aç" }));
    await settle();
    expect(r.c.state.selected).toBe(9);
    expect(r.c.state.conversations.find((x) => x.conversation_id === 9)?.unread).toBe(false);
  });
});

describe("small things the live audit found", () => {
  it("does not call a denied step an error or say the tools ran when none did", () => {
    setLanguage("tr");
    render(
      <LangContext.Provider value="tr">
        <Trace live={false} steps={[{ id: 1, name: "web_search", title: "Web araması", status: "denied", took: "0 s", input: "{}", result: null, shortened: false }]} />
      </LangContext.Provider>,
    );
    const head = document.querySelector("[data-trace] button")!.textContent!;
    expect(head).toBe("Reddedildi · 1 adım · 1 internet adımı");
    expect(head).not.toContain("hata");
    expect(head).not.toContain("Çalıştı");
  });

  it("shows an address whole, wrapping it instead of cutting it, with the whole value in its title", () => {
    render(<ValueRow label="MCP" value="http://127.0.0.1:7740/mcp" />);
    const code = document.querySelector("code")!;
    expect(code.className).not.toMatch(/truncate|whitespace-nowrap/);
    expect(code.className).toContain("[overflow-wrap:anywhere]");
    expect(code.textContent).toBe("http://127.0.0.1:7740/mcp");
    expect(code.getAttribute("title")).toBe("http://127.0.0.1:7740/mcp");
  });

  it("caps the panel at a comfortable width on wide screens so the world keeps the room", () => {
    const css = readFileSync(join(root, "src", "ui", "world.css"), "utf8");
    expect(css).toContain("--panel-w: clamp(400px, 34vw, 580px);");
    expect(css).not.toContain("min-width: 1800px");
  });
});
