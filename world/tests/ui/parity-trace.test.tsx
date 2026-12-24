import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { keyLabel } from "../../src/panel/words";
import { mergeSteps } from "../../src/panel/work";
import { citationsOf, sourceKey } from "../../src/ui/chat/sources";
import { unwrapCitations } from "../../src/ui/chat/markdown";
import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot } from "./rig";

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "web_search", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j9", started_at: 1_000, ended_at: 4_000, input: "{}", result: null, shortened: false, ...over });
const web = record({ id: 1, name: "web_search", input: JSON.stringify({ query: "deniz feneri" }), result: JSON.stringify({ results: [{ title: "Fenerler tarihi", url: "https://example.com/fener", snippet: "Kıyıdaki ışıklar", date: "2026-01-02" }] }) });
const page = record({ id: 2, name: "web_fetch", started_at: 5_000, input: JSON.stringify({ url: "https://tarih.org/rumeli" }), result: JSON.stringify({ url: "https://tarih.org/rumeli", title: "Rumeli Feneri", total_chars: 12000 }) });
const shell = record({ id: 3, name: "shell_run", started_at: 6_000, input: JSON.stringify({ command: "ls -la /tmp" }), result: JSON.stringify({ output: "rapor.pdf", exit_code: 0, cwd: "/Users/a" }) });

async function opened(records: Record<string, unknown>[], text = "Buldum.", status = "done") {
  const r = await rig({ messages: [msg({ message_id: 2, text, job_id: "j9", status: status as "done" })] });
  r.api.activity.mockResolvedValue({ total: records.length, offset: 0, next_offset: null, hidden_idle: 0, records });
  r.push(snapshot());
  await act(() => r.c.select(1));
  await settle();
  return r;
}

describe("the trace reads like BlackShard's", () => {
  it("sums the steps up by category and names the finished work", async () => {
    const r = await opened([web, page]);
    expect(r.$("[data-trace-title]")!.textContent).toBe("İnternette araştırdı · 2 adım · 2 internet adımı");
    const s = await opened([web, shell]);
    expect(s.$$("[data-trace-title]").at(-1)!.textContent).toContain("1 internet adımı");
    expect(s.$$("[data-trace-title]").at(-1)!.textContent).toContain("1 işlem adımı");
  });

  it("titles the trace after the tool that is running", async () => {
    const r = await opened([web, record({ id: 3, name: "shell_run", status: "running", ended_at: null, input: JSON.stringify({ command: "make" }), result: null })], "", "streaming");
    expect(r.$("[data-trace-title]")!.textContent).toMatch(/^Komut çalıştırıyor · 2 adım/);
    expect(r.$$("[data-step-title]").map((e) => e.textContent)).toEqual(["İnternette aradı · 1 sonuç", "Komut çalıştırıyor · make"]);
  });

  it("shows web results as links and the shell in Turkish words", async () => {
    const r = await opened([web, shell]);
    act(() => fireEvent.click(r.$("[data-tool-trace] > button")!));
    act(() => fireEvent.click(r.$('[data-tool="web_search"] button')!));
    const link = r.$('[data-tool="web_search"] a[href="https://example.com/fener"]')!;
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.textContent).toContain("Fenerler tarihi");
    act(() => fireEvent.click(r.$('[data-tool="shell_run"] button')!));
    const box = r.$('[data-tool="shell_run"]')!.textContent!;
    expect(box).toContain("Komut");
    expect(box).toContain("Çıktı");
    expect(box).toContain("çıkış 0");
    expect(box).not.toMatch(/\bOutput\b|Exit code/);
    expect(await seriousViolations()).toEqual([]);
  });

  it("labels unknown fields in Turkish", () => {
    const label = keyLabel("tr");
    expect(["output", "exit_code", "cwd", "stdout", "status"].map(label)).toEqual(["Çıktı", "Çıkış kodu", "Klasör", "Standart çıktı", "Durum"]);
  });
});

describe("steps arrive pushed, not polled", () => {
  it("adds and finishes a step from step events without asking again", async () => {
    const r = await opened([], "", "streaming");
    const asked = r.api.activity.mock.calls.length;
    r.push({ type: "step", ...record({ id: 7, name: "web_search", status: "running", ended_at: null, input: JSON.stringify({ query: "fener" }) }) });
    expect(r.$("[data-trace-title]")!.textContent).toMatch(/^İnternette arıyor/);
    r.push({ type: "step", ...record({ id: 7, name: "web_search", input: JSON.stringify({ query: "fener" }), result: web.result }) });
    expect(r.$$("[data-step-title]").map((e) => e.textContent)).toEqual(["İnternette aradı · 1 sonuç"]);
    await new Promise((ok) => setTimeout(ok, 50));
    expect(r.api.activity.mock.calls.length).toBe(asked);
  });

  it("never lets a running push undo a finished step", () => {
    const done = record({ id: 1, status: "done" });
    const running = record({ id: 1, status: "running" });
    expect(mergeSteps([done] as never, [running] as never)![0].status).toBe("done");
    expect(mergeSteps([running] as never, [done] as never)![0].status).toBe("done");
    expect(mergeSteps(null, [done] as never)).toHaveLength(1);
  });
});

describe("sources", () => {
  it("turns links to searched pages into citation chips and lists the sources", async () => {
    const r = await opened([web, page], "Fenerler hakkında [şu yazı](https://example.com/fener) iyi.");
    const chip = r.$("a[data-citation]")!;
    expect(chip.getAttribute("href")).toBe("https://example.com/fener");
    expect(chip.getAttribute("title")).toBe("Fenerler tarihi · example.com");
    const toggle = screen.getByRole("button", { name: /2 kaynak/ });
    act(() => fireEvent.click(toggle));
    expect(r.$$("a[data-source]").map((a) => a.getAttribute("href"))).toEqual(["https://example.com/fener", "https://tarih.org/rumeli"]);
  });

  it("puts the chip in place of a parenthesised source link, without stray brackets", async () => {
    const r = await opened([web], "Fener 1856'da yapıldı ([kaynak](https://example.com/fener)). Bir de ([başka](https://other.example/x)).");
    const text = r.$('li[data-id="2"] [data-selectable] p')!.textContent!;
    expect(text).toBe("Fener 1856'da yapıldı kaynak. Bir de (başka).");
    expect(r.$$("a[data-citation]")).toHaveLength(1);
    expect(unwrapCitations("([a](https://example.com/fener)) x", new Map([["example.com/fener", "t"]]))).toBe("[a](https://example.com/fener) x");
  });

  it("keys sources without www and trailing slashes and cites only what the text links", () => {
    expect(sourceKey("https://www.example.com/a/")).toBe(sourceKey("https://example.com/a"));
    const c = citationsOf([web, page] as never, "no links");
    expect([...c.cite.keys()]).toEqual([]);
    expect(c.list.map((s) => s.url)).toEqual(["https://tarih.org/rumeli"]);
  });
});
