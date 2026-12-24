import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ArtifactCard, artifactOf, rowsOf } from "../../src/ui/chat/artifact";
import { Markdown } from "../../src/ui/chat/markdown";
import { humanTitle, MediaProvider } from "../../src/ui/chat/media";
import { Trace } from "../../src/ui/chat/trace";
import { seriousViolations } from "./axe";
import { msg, rig, settle, snapshot } from "./rig";

const files = [
  { file_id: "d1", url: "/api/files/d1", kind: "image" as const, name: "fener.png", mime: "image/png", size: 4096 },
  { file_id: "d2", url: "/api/files/d2", kind: "image" as const, name: "deniz.png", mime: "image/png", size: 2048 },
  { file_id: "s1", url: "/api/files/s1", kind: "audio" as const, name: "akşam.mp3", mime: "audio/mpeg", size: 3_000_000 },
  { file_id: "p1", url: "/api/files/p1", kind: "document" as const, name: "bütçe.xlsx", mime: "application/octet-stream", size: 18_000 },
];

const record = (over: Record<string, unknown>) => ({ id: 1, kind: "tool", name: "web_search", item: null, actor: "agent", source: "chat", status: "done", forced: false, job_id: "j1", started_at: 1_000, ended_at: 4_000, input: '{"query":"fener"}', result: "3 sonuç", shortened: false, ...over });

describe("media in agent messages, ported from BlackShard's chat", () => {
  it("shows drawings in a lightbox that steps with the arrow keys and closes with Escape", () => {
    render(
      <MediaProvider>
        <Markdown text={"![Fener](/api/files/d1)\n\n![Deniz](/api/files/d2)"} files={files} />
      </MediaProvider>,
    );
    expect(document.querySelectorAll('[data-drawing="file"]').length).toBe(2);
    fireEvent.click(screen.getByRole("button", { name: "Enlarge the drawing Fener" }));
    const box = screen.getByRole("dialog", { name: "Image viewer" });
    expect(within(box).getByText(/1 of 2/)).toBeTruthy();
    expect(within(box).getByRole("link", { name: "Download Fener" }).getAttribute("href")).toBe("/api/files/d1");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(within(box).getByText(/2 of 2/)).toBeTruthy();
    expect(box.querySelector("img")!.getAttribute("src")).toBe("/api/files/d2");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("plays one song at a time and lets you download it", async () => {
    const play = vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event("play"));
      return Promise.resolve();
    });
    render(<Markdown text={"Şarkı: [MP3](/api/files/s1)"} files={files} />);
    const button = screen.getByRole("button", { name: "Play akşam" });
    await act(async () => fireEvent.click(button));
    expect(play).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Pause akşam" })).toBeTruthy();
    expect(screen.getByText("Song · MP3 · 2.9 MB")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Download akşam.mp3" }).getAttribute("download")).toBe("akşam.mp3");
    play.mockRestore();
  });

  it("shows documents as file cards with their type, size and a download", () => {
    const { container } = render(<Markdown text={"Tablo: [XLSX](/api/files/p1)"} files={files} />);
    const card = container.querySelector("[data-file-card]")!;
    expect(card.textContent).toContain("bütçe.xlsx");
    expect(card.textContent).toContain("XLSX · 18 KB");
    expect(card.textContent).not.toContain("XLSX · 18 KB · XLSX");
    expect(card.querySelector("a[download]")!.getAttribute("href")).toBe("/api/files/p1");
  });

  it("keeps tool steps folded, names them for people and loads the whole input when opened", async () => {
    const load = vi.fn(async () => ({ input: '{"query":"uzun"}', result: "tam sonuç" }));
    render(<Trace live={false} load={load} steps={[{ id: 7, name: "web_search", title: "Web araması", status: "done", took: "3 s", input: '{"query":"ku', result: "kısa", shortened: true }]} />);
    const head = screen.getByRole("button", { name: /Researched the web · 1 step · 1 web step/ });
    expect(head.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /Searched the web/ })).toBeNull();
    expect(document.querySelector('[data-tool="web_search"]')!.getAttribute("data-tool-status")).toBe("done");
    fireEvent.click(head);
    fireEvent.click(screen.getByRole("button", { name: /Searched the web/ }));
    await act(async () => await Promise.resolve());
    expect(load).toHaveBeenCalledWith(7);
    const detail = document.querySelector('[data-tool="web_search"]')!;
    expect(detail.querySelector("[data-typed]")!.textContent).toContain("uzun");
    expect(detail.querySelector("[data-typed]")!.textContent).not.toContain('"query"');
  });

  it("shows tool results as a human summary and keeps ids and escapes out of sight", () => {
    render(<Trace live={false} steps={[{ id: 8, name: "artifact_create", title: "Belge oluşturma", status: "done", took: "2 s", input: JSON.stringify({ title: "Plan", kind: "document", content: "# Plan\n\n## Bir\n- madde" }), result: '{"artifact":{"id":"a1","title":"Plan","version":1}}', shortened: false }]} />);
    fireEvent.click(screen.getByRole("button", { name: /^Wrote · 1 step · 1 writing step/ }));
    fireEvent.click(screen.getByRole("button", { name: /Wrote “Plan”/ }));
    const step = document.querySelector('[data-tool="artifact_create"]')!;
    expect(step.querySelector("[data-summary]")!.textContent).toBe("Plan · version 1");
    const shown = [...step.querySelectorAll("[data-fields], [data-summary]")].map((n) => n.textContent).join(" ");
    expect(shown).not.toContain("a1");
    expect(shown).not.toContain("\\n");
    expect(step.querySelector("[data-fields]")!.textContent).toContain("# Plan");
    expect(screen.getByRole("button", { name: "Raw data" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("counts sheets in rows and columns and humanises song titles", () => {
    render(<ArtifactCard artifact={{ title: "Bütçe", kind: "sheet", content: "Kalem,Tutar,Sahibi\nCam,4200,Mert\nHarç,1850,Sen", language: null, id: null, version: null, op: null, at: null }} />);
    expect(screen.getByRole("button", { name: /Bütçe/ }).textContent).toContain("Sheet · 2 rows · 3 columns");
    expect(humanTitle("lighthouse-at-dusk.mp3")).toBe("Lighthouse at dusk");
    expect(humanTitle("Deniz Feneri.mp3")).toBe("Deniz Feneri");
  });

  it("reads artifacts from artifact_create and previews documents, sheets, web pages and vector images safely", () => {
    expect(artifactOf('{"title":"Not","kind":"document","content":"# Başlık"}')).toEqual({ id: null, title: "Not", kind: "document", content: "# Başlık", language: null, version: null, op: "create", at: null });
    expect(artifactOf("{bozuk")).toBeNull();
    expect(rowsOf('a,b\n"x, y",2')).toEqual([["a", "b"], ["x, y", "2"]]);
    const { rerender } = render(<ArtifactCard artifact={{ title: "Bütçe", kind: "sheet", content: "Kalem,Tutar\nCam,4200", language: null, id: null, version: null, op: null, at: null }} />);
    fireEvent.click(screen.getByRole("button", { name: /Bütçe/ }));
    expect(screen.getByRole("dialog").querySelector("tbody td")!.textContent).toBe("Cam");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    rerender(<ArtifactCard artifact={{ title: "Sayfa", kind: "html", content: "<script>alert(1)</script><h1>x</h1>", language: null, id: null, version: null, op: null, at: null }} />);
    fireEvent.click(screen.getByRole("button", { name: /Sayfa/ }));
    expect(document.querySelector("[data-html-preview]")!.getAttribute("sandbox")).toBe("");
  });
});

describe("the panel wires media, steps and drafts", () => {
  it("fetches the steps of the answer's job and shows the artifacts it made", async () => {
    const r = await rig({ messages: [msg({ message_id: 2, text: "Hazır.", job_id: "j9" })] });
    r.api.activity.mockResolvedValue({ total: 2, offset: 0, next_offset: null, hidden_idle: 0, records: [record({ id: 1, job_id: "j9" }), record({ id: 2, job_id: "j9", name: "artifact_create", input: '{"title":"Plan","kind":"document","content":"# Plan"}' })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    expect(r.api.activity).toHaveBeenCalledWith({ job: "j9", kind: "tool", sort: "oldest", limit: 100 });
    expect(r.$("[data-trace]")!.textContent).toContain("2 adım");
    expect(r.$('[data-artifact="document"]')!.textContent).toContain("Plan");
    expect(await seriousViolations()).toEqual([]);
  });

  it("shows what the person attached as file cards in the sent message", async () => {
    const r = await rig({ messages: [msg({ message_id: 3, role: "person", text: "bak", attachments: [{ attachment_id: 5, name: "teklif.pdf", mime: "application/pdf", size: 2048, chars: null }] })] });
    r.push(snapshot());
    const sent = r.$("[data-sent]")!;
    expect(sent.textContent).toContain("teklif.pdf");
    expect(sent.textContent).toContain("PDF · 2 KB");
    expect(sent.querySelector("a[download]")!.getAttribute("href")).toBe("/api/attachments/5");
  });

  it("shows images the person sent as thumbnails that open in the lightbox", async () => {
    const r = await rig({ messages: [msg({ message_id: 4, role: "person", text: "foto", attachments: [{ attachment_id: 6, name: "deniz.jpg", mime: "image/jpeg", size: 4096, chars: null }] })] });
    r.push(snapshot());
    const img = r.$('[data-sent-file="image"] img')!;
    expect(img.getAttribute("src")).toBe("/api/attachments/6");
    fireEvent.click(screen.getByRole("button", { name: "deniz.jpg büyüt" }));
    expect(screen.getByRole("dialog", { name: "Görsel görüntüleyici" })).toBeTruthy();
  });

  it("keeps a draft for each conversation", async () => {
    const r = await rig();
    r.push(snapshot());
    const box = () => r.$("[data-composer] textarea") as HTMLTextAreaElement;
    fireEvent.change(box(), { target: { value: "ilk sohbet taslağı" } });
    await act(() => r.c.select(2));
    await settle();
    expect(box().value).toBe("");
    fireEvent.change(box(), { target: { value: "ikinci" } });
    await act(() => r.c.select(1));
    await settle();
    expect(box().value).toBe("ilk sohbet taslağı");
    await act(() => r.c.select(2));
    await settle();
    expect(box().value).toBe("ikinci");
  });
});
