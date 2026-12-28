import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ControllerContext, usePanel } from "../../src/panel/hooks";
import { LibraryButton } from "../../src/panel/library";
import { LangContext } from "../../src/ui/i18n";
import { seriousViolations } from "./axe";
import { rig, settle, snapshot, named } from "./rig";

const NOW = Date.now();

const ARTIFACTS = [
  { id: "a1", title: "Deniz feneri üzerine uzun, çok uzun ve hiç kısaltılmaması gereken bir mektup", kind: "document", language: null, version: 3, lines: 12, chars: 400, updated_at: NOW - 3_600_000 },
  { id: "a2", title: "Bütçe", kind: "sheet", language: null, version: 1, lines: 4, chars: 60, updated_at: NOW - 7_200_000 },
];
const DRAWINGS = [{ id: "d1", title: "Fener", prompt: "a lighthouse at dusk over a calm sea", width: 1024, height: 768, created_at: NOW - 60_000 }];
const WRITTEN = [{ id: "w1", title: "rapor.md", path: "/Users/deniz/Belgeler/rapor.md", folder: false, missing: false, bytes: 2048, mime: "text/markdown", created_at: NOW - 60_000, updated_at: NOW - 60_000 }];
const SONGS = [{ id: "s1", title: "Akşam", style: "lo-fi piano", bpm: 84, key: "A minor", duration_ms: 125_000, created_at: NOW - 60_000 }];

type Lists = { artifacts: unknown[]; drawings: unknown[]; songs: unknown[]; written?: unknown[] };

type Stub = { calls: string[]; fail: Set<string>; where: Record<string, number | null>; lists: Lists; source: Record<string, string> };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function stub(over: Partial<Stub> = {}): Stub {
  const s: Stub = { calls: [], fail: new Set(), where: { a1: 2, d1: 1 }, lists: { artifacts: ARTIFACTS, drawings: DRAWINGS, songs: SONGS, written: WRITTEN }, source: { "a1.md": "# Fener\n\nen güncel hâli" }, ...over };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(String(input), "http://world.test");
      s.calls.push(url.pathname + url.search);
      if (url.pathname === "/api/made") {
        const kind = url.searchParams.get("kind") as keyof Lists;
        if (s.fail.has(kind)) return json({ error: { code: "unreachable", tr: "Ulaşılamıyor", en: "Unreachable" } }, 503);
        const query = (url.searchParams.get("query") ?? "").toLocaleLowerCase("tr");
        const offset = Number(url.searchParams.get("offset") ?? 0);
        const limit = Number(url.searchParams.get("limit") ?? 40);
        const all = (s.lists[kind] ?? []).filter((i) => !query || String((i as { title: string }).title).toLocaleLowerCase("tr").includes(query));
        const items = all.slice(offset, offset + limit);
        return json({ kind, items, total: all.length, next_offset: offset + items.length < all.length ? offset + items.length : null });
      }
      if (url.pathname === "/api/made/where") {
        const id = url.searchParams.get("id")!;
        return json({ conversation_id: s.where[id] ?? null });
      }
      const forgot = url.pathname.match(/^\/api\/made\/([^/]+)\/forget$/);
      if (forgot) {
        if (s.fail.has("forget")) return json({ error: { code: "storage", tr: "Kayıt yazılamadı", en: "Couldn't write" } }, 500);
        s.lists.written = (s.lists.written ?? []).filter((w) => (w as { id: string }).id !== forgot[1]);
        return json({ forgotten: true });
      }
      const piece = url.pathname.match(/^\/api\/artifacts\/([^/]+)$/);
      if (piece) {
        const text = s.source[`${piece[1]}.${url.searchParams.get("format")}`];
        return text === undefined ? json({ error: null }, 404) : new Response(text, { status: 200 });
      }
      return json({ error: null }, 404);
    }),
  );
  return s;
}

function Lang({ children }: { children: ReactNode }) {
  const lang = usePanel((p) => p.ui.lang);
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>;
}

async function open(lang: "tr" | "en" = "tr") {
  const r = await rig();
  if (lang === "en") act(() => r.c.setLang("en", false));
  const view = render(
    <ControllerContext.Provider value={r.c}>
      <Lang>
        <LibraryButton />
      </Lang>
    </ControllerContext.Provider>,
  );
  const button = within(view.container).getByRole("button", { name: lang === "tr" ? "Yapıtlar" : "Made" });
  await act(async () => fireEvent.click(button));
  await settle();
  return { r, dialog: screen.getByRole("dialog") };
}

const tabs = (dialog: HTMLElement) => within(dialog).getAllByRole("radio").map((b) => b.textContent);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the library of everything the agent made", () => {
  it("opens with a labelled header and tabs that count each kind, and lists writing in full", async () => {
    const s = stub();
    const { dialog } = await open();
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    expect(within(dialog).getByRole("heading", { name: "Yapıtlar" })).toBeTruthy();
    expect(within(dialog).getByText("Engramının senin için ürettiği her şey")).toBeTruthy();
    expect(tabs(dialog)).toEqual(["Yazdıkları2", "Çizimleri1", "Şarkıları1", "Dosyaları1"]);
    expect(s.calls.filter((c) => c.startsWith("/api/made?") && !c.includes("kind=tasks")).length).toBe(4);
    const rows = dialog.querySelectorAll("[data-library-row=artifact]");
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain(ARTIFACTS[0].title);
    expect(rows[0].textContent).toContain("Belge · 12 satır");
    expect(dialog.textContent).not.toContain("a1");
    expect(await seriousViolations(dialog)).toEqual([]);
  });

  it("speaks English when the panel does", async () => {
    stub();
    const { dialog } = await open("en");
    expect(within(dialog).getByRole("heading", { name: "Made" })).toBeTruthy();
    expect(within(dialog).getByText("Everything your engram has made for you")).toBeTruthy();
    expect(tabs(dialog)).toEqual(["Writing2", "Drawings1", "Songs1", "Files1"]);
    expect(within(dialog).getByRole("searchbox", { name: "Search what it made" })).toBeTruthy();
    expect(dialog.querySelector("[data-library-row=artifact]")!.textContent).toContain("Document · 12 lines");
  });

  it("names the engram when its name is known", async () => {
    stub();
    const { r, dialog } = await open();
    act(() => r.push(snapshot(named("Deniz"))));
    expect(within(dialog).getByText("Deniz senin için ne ürettiyse burada")).toBeTruthy();
  });

  it("searches again after a short pause and says when nothing matches", async () => {
    const s = stub();
    const { dialog } = await open();
    const before = s.calls.length;
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Yapıtlarda ara" }), { target: { value: "bütçe" } });
    expect(s.calls.length).toBe(before);
    await act(async () => await new Promise((r) => setTimeout(r, 260)));
    await settle();
    const asked = s.calls.slice(before);
    expect(asked.length).toBe(4);
    expect(asked.every((c) => new URLSearchParams(c.split("?")[1]).get("query") === "bütçe")).toBe(true);
    expect(dialog.querySelectorAll("[data-library-row=artifact]").length).toBe(1);
    expect(tabs(dialog)).toEqual(["Yazdıkları1", "Çizimleri0", "Şarkıları0", "Dosyaları0"]);
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Yapıtlarda ara" }), { target: { value: "caz" } });
    await act(async () => await new Promise((r) => setTimeout(r, 260)));
    await settle();
    expect(within(dialog).getByText("Aramana uyan yapıt yok")).toBeTruthy();
    await act(async () => fireEvent.click(dialog.querySelector("[data-library-list] [role=status] button")!));
    await settle();
    expect(dialog.querySelectorAll("[data-library-row=artifact]").length).toBe(2);
  });

  it("opens a piece at its latest version from BlackShard", async () => {
    const s = stub();
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: `Aç: ${ARTIFACTS[0].title}` })));
    await settle();
    expect(s.calls).toContain("/api/artifacts/a1?format=md");
    const viewer = document.querySelector("[data-artifact-viewer]") as HTMLElement;
    expect(viewer.getAttribute("data-artifact-state")).toBe("fresh");
    expect(viewer.textContent).toContain("en güncel hâli");
    const clicked: string[] = [];
    const spy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href") ?? "");
    });
    await act(async () => fireEvent.click(within(viewer).getByRole("button", { name: "İndir" })));
    spy.mockRestore();
    expect(clicked).toEqual(["/api/artifacts/a1?format=md&download=1"]);
  });

  it("copies the latest source and says when copying failed", async () => {
    stub();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: `Kopyala: ${ARTIFACTS[0].title}` })));
    await settle();
    expect(writeText).toHaveBeenCalledWith("# Fener\n\nen güncel hâli");
    expect(within(dialog).getByRole("button", { name: `Kopyala: ${ARTIFACTS[0].title}` }).textContent).toContain("Kopyalandı");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Kopyala: Bütçe" })));
    await settle();
    expect(within(dialog).getByRole("button", { name: "Kopyala: Bütçe" }).textContent).toContain("Kopyalanamadı");
  });

  it("goes to the chat a piece was made in and closes, or says the chat is gone", async () => {
    const s = stub();
    const { r, dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Sohbete git: Bütçe" })));
    await settle();
    const gone = within(dialog).getByRole("button", { name: "Sohbete git: Bütçe" }) as HTMLButtonElement;
    expect(gone.disabled).toBe(true);
    expect(within(dialog).getByText("Yapıldığı sohbet artık burada yok.")).toBeTruthy();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: `Sohbete git: ${ARTIFACTS[0].title}` })));
    await settle();
    expect(s.calls).toContain("/api/made/where?id=a1");
    expect(r.c.state.selected).toBe(2);
    expect(r.api.messages).toHaveBeenCalledWith(2, 0);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows drawings with their prompt and songs with their tempo and key", async () => {
    stub();
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /Çizimleri/ })));
    const drawing = dialog.querySelector("[data-library-row=drawing]") as HTMLElement;
    expect(drawing.querySelector("img")!.getAttribute("src")).toBe("/api/made/file/d1?ext=png");
    expect(within(drawing).getByTitle(DRAWINGS[0].prompt)).toBeTruthy();
    expect(drawing.textContent).toContain("1024 × 768");
    await act(async () => fireEvent.click(within(drawing).getByRole("button", { name: "Büyüt: Fener" })));
    expect(screen.getAllByRole("dialog").length).toBe(2);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getAllByRole("dialog").length).toBe(1);
    await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /Şarkıları/ })));
    const song = dialog.querySelector("[data-library-row=song]") as HTMLElement;
    expect(song.querySelector("audio")!.getAttribute("src")).toBeNull();
    expect(song.textContent).toContain("2:05 · 84 BPM · A minor");
    expect(await seriousViolations(dialog)).toEqual([]);
  });

  it("fetches no song until it is played, then streams only that one", async () => {
    const many = [SONGS[0], { ...SONGS[0], id: "s2", title: "Sabah" }, { ...SONGS[0], id: "s3", title: "Gece" }];
    const s = stub({ lists: { artifacts: [], drawings: [], songs: many } });
    const play = vi.spyOn(window.HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event("play"));
      return Promise.resolve();
    });
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /Şarkıları/ })));
    const audios = [...dialog.querySelectorAll<HTMLAudioElement>("[data-library-row=song] audio")];
    expect(audios.length).toBe(3);
    expect(audios.map((a) => [a.getAttribute("src"), a.getAttribute("preload")])).toEqual([
      [null, "none"],
      [null, "none"],
      [null, "none"],
    ]);
    expect(s.calls.some((c) => c.startsWith("/api/made/file/"))).toBe(false);
    expect(dialog.querySelector("[data-library-row=song]")!.textContent).toContain("2:05");
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Çal: Sabah" })));
    expect(play).toHaveBeenCalledTimes(1);
    expect(audios.map((a) => a.getAttribute("src"))).toEqual([null, "/api/made/file/s2?ext=mp3", null]);
    play.mockRestore();
  });

  it("lists the files the agent wrote with where they are and takes one off the list after asking", async () => {
    const s = stub();
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /Dosyaları/ })));
    const row = dialog.querySelector("[data-library-row=written]") as HTMLElement;
    expect(row.textContent).toContain("rapor.md");
    expect(row.querySelector("[data-written-facts]")!.textContent).toContain("/Users/deniz/Belgeler/rapor.md");
    expect(row.querySelector("[data-written-facts]")!.textContent).toContain("2 KB");
    expect(row.textContent).not.toContain("w1");
    await act(async () => fireEvent.click(within(row).getByRole("button", { name: "Listeden kaldır: rapor.md" })));
    const confirm = document.querySelector("[data-written-forget-dialog]") as HTMLElement;
    expect(confirm.textContent).toContain("Yalnızca bu listeden kalkar; dosyanın kendisi bilgisayarında olduğu gibi kalır.");
    await act(async () => fireEvent.click(document.querySelector("[data-written-forget-confirm]")!));
    await settle();
    expect(s.calls).toContain("/api/made/w1/forget");
    expect(dialog.querySelectorAll("[data-library-row=written]").length).toBe(0);
    expect(within(dialog).getByRole("radio", { name: /Dosyaları/ }).textContent).toBe("Dosyaları0");
  });

  it("keeps the forget dialog open with the reason when taking a file off the list fails", async () => {
    const s = stub();
    s.fail.add("forget");
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /Dosyaları/ })));
    const row = dialog.querySelector("[data-library-row=written]") as HTMLElement;
    await act(async () => fireEvent.click(within(row).getByRole("button", { name: "Listeden kaldır: rapor.md" })));
    await act(async () => fireEvent.click(document.querySelector("[data-written-forget-confirm]")!));
    await settle();
    const confirm = document.querySelector("[data-written-forget-dialog]") as HTMLElement;
    expect(confirm).not.toBeNull();
    expect(within(confirm).getByRole("alert").textContent).toContain("Kayıt yazılamadı");
    expect(dialog.querySelectorAll("[data-library-row=written]").length).toBe(1);
    s.fail.delete("forget");
    await act(async () => fireEvent.click(document.querySelector("[data-written-forget-confirm]")!));
    await settle();
    expect(document.querySelector("[data-written-forget-dialog]")).toBeNull();
    expect(dialog.querySelectorAll("[data-library-row=written]").length).toBe(0);
  });

  it("lets the world's own writing be edited and deleted from the library", async () => {
    const own = [{ ...ARTIFACTS[0], own: true }, { ...ARTIFACTS[1], own: false }];
    stub({ lists: { artifacts: own, drawings: [], songs: [], written: [] }, source: { "a1.md": "# Fener", "a2.csv": "a,b" } });
    const { dialog } = await open();
    const rows = dialog.querySelectorAll("[data-library-row=artifact]");
    await act(async () => fireEvent.click(within(rows[0] as HTMLElement).getByRole("button", { name: /^Aç/ })));
    await settle();
    expect(screen.getByRole("button", { name: "Düzenle" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sil" })).toBeTruthy();
  });

  it("shows an empty shelf and a retry when BlackShard cannot be read", async () => {
    const s = stub({ lists: { artifacts: [], drawings: [], songs: [] } });
    s.fail.add("drawings");
    const { dialog } = await open();
    expect(within(dialog).getByText("Engramın senin için bir mektup, liste ya da hikâye yazdığında burada birikir.")).toBeTruthy();
    expect(dialog.querySelector("[data-library-empty]")!.textContent).toContain("Henüz burada bir şey yok");
    await act(async () => fireEvent.click(within(dialog).getByRole("radio", { name: /Çizimleri/ })));
    expect(within(dialog).getByRole("alert").textContent).toContain("Yapıtlar okunamadı");
    s.fail.clear();
    s.lists.drawings = DRAWINGS;
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Yeniden dene" })));
    await settle();
    expect(dialog.querySelectorAll("[data-library-row=drawing]").length).toBe(1);
    expect(await seriousViolations(dialog)).toEqual([]);
  });

  it("clears the old results when a search fails and says why in the panel's language, with a retry", async () => {
    const s = stub();
    const { dialog } = await open();
    expect(dialog.querySelectorAll("[data-library-row=artifact]").length).toBe(2);
    for (const kind of ["artifacts", "drawings", "songs", "written"]) s.fail.add(kind);
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Yapıtlarda ara" }), { target: { value: "bütçe" } });
    await act(async () => await new Promise((r) => setTimeout(r, 260)));
    await settle();
    expect(dialog.querySelectorAll("[data-library-row]").length).toBe(0);
    const alert = within(dialog).getByRole("alert");
    expect(alert.textContent).toContain("Arama yapılamadı");
    expect(alert.textContent).toContain("Ulaşılamıyor");
    expect(alert.textContent).not.toContain("Unreachable");
    expect(tabs(dialog)).toEqual(["Yazdıkları", "Çizimleri", "Şarkıları", "Dosyaları"]);
    s.fail.clear();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Yeniden dene" })));
    await act(async () => await new Promise((r) => setTimeout(r, 260)));
    await settle();
    expect(dialog.querySelectorAll("[data-library-row=artifact]").length).toBe(1);
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("says a library failure in English when the panel speaks English, and maps a bare status or a lost connection", async () => {
    const s = stub();
    s.fail.add("artifacts");
    const { dialog } = await open("en");
    const alert = within(dialog).getByRole("alert");
    expect(alert.textContent).toContain("Couldn't read what it made");
    expect(alert.textContent).toContain("Unreachable");
    expect(alert.textContent).not.toContain("Ulaşılamıyor");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Try again" })));
    await settle();
    expect(within(dialog).getByRole("alert").textContent).toContain("Couldn't reach the world server");
    expect(within(dialog).getByRole("alert").textContent).not.toContain("Failed to fetch");
  });

  it("loads more when there are more pieces than one page", async () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ ...ARTIFACTS[1], id: `p${i}`, title: `Parça ${i + 1}` }));
    const s = stub({ lists: { artifacts: many, drawings: [], songs: [] } });
    const { dialog } = await open();
    expect(dialog.querySelectorAll("[data-library-row=artifact]").length).toBe(40);
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Daha fazla göster" })));
    await settle();
    expect(s.calls).toContain("/api/made?kind=artifacts&offset=40&limit=40");
    expect(dialog.querySelectorAll("[data-library-row=artifact]").length).toBe(45);
    expect(within(dialog).queryByRole("button", { name: "Daha fazla göster" })).toBeNull();
  });
});
