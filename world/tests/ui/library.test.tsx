import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Suspense, useCallback, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ControllerContext, useController, usePanel } from "../../src/panel/hooks";
import { madeWhere } from "../../src/panel/library-api";
import { LibraryButton } from "../../src/panel/made-buttons";
import { artifactUrl } from "../../src/panel/client";
import { editing } from "../../src/panel/controls-api";
import { ArtifactSourceProvider } from "../../src/ui/chat/artifact";
import { ArtifactPanelContext, useArtifactPanelState } from "../../src/ui/chat/artifacts/panel-state";
import { ArtifactPanelHost } from "../../src/ui/chat/artifacts/artifact-panel";
import { LangContext } from "../../src/ui/i18n";
import { rig, settle } from "./rig";
import { LAZY, present } from "./present";

const NOW = Date.now();

const ARTIFACTS = [
  { id: "a1", title: "Deniz feneri üzerine bir mektup", kind: "document", language: null, version: 3, lines: 12, chars: 400, updated_at: NOW - 3_600_000, own: true },
  { id: "a2", title: "Bütçe", kind: "sheet", language: null, version: 1, lines: 4, chars: 60, updated_at: NOW - 7_200_000 },
];
const DRAWINGS = [{ id: "d1", title: "Fener", prompt: "a lighthouse at dusk over a calm sea", width: 1024, height: 768, created_at: NOW - 60_000 }];
const WRITTEN = [{ id: "w1", title: "rapor.md", path: "/Users/deniz/Belgeler/rapor.md", folder: false, missing: false, bytes: 2048, mime: "text/markdown", created_at: NOW - 120_000, updated_at: NOW - 120_000 }];
const SONGS = [{ id: "s1", title: "Akşam", style: "lo-fi piano", bpm: 84, key: "A minor", duration_ms: 125_000, created_at: NOW - 30_000 }];

type Stub = { calls: string[]; fail: boolean; written: typeof WRITTEN; source: Record<string, string> };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function stub(over: Partial<Stub> = {}): Stub {
  const s: Stub = { calls: [], fail: false, written: [...WRITTEN], source: { "a1.md": "# Fener\n\nen güncel hâli" }, ...over };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(String(input), "http://world.test");
      s.calls.push(url.pathname + url.search);
      if (url.pathname === "/api/made") {
        if (s.fail) return json({ error: { code: "unreachable", tr: "BlackShard'a ulaşılamıyor", en: "Can't reach BlackShard" } }, 503);
        const query = (url.searchParams.get("query") ?? "").toLocaleLowerCase("tr");
        const all = [
          ...ARTIFACTS.map((a) => ({ ...a, made: "artifacts" })),
          ...DRAWINGS.map((d) => ({ ...d, made: "drawings", updated_at: d.created_at })),
          ...SONGS.map((d) => ({ ...d, made: "songs", updated_at: d.created_at })),
          ...s.written.map((w) => ({ ...w, made: "written" })),
        ]
          .filter((i) => !query || i.title.toLocaleLowerCase("tr").includes(query))
          .sort((a, b) => b.updated_at - a.updated_at);
        return json({ kind: "all", items: all, total: all.length, next_offset: null });
      }
      if (url.pathname === "/api/made/where") return json({ conversation_id: url.searchParams.get("id") === "a1" ? 2 : null });
      const forgot = url.pathname.match(/^\/api\/made\/([^/]+)\/forget$/);
      if (forgot) {
        s.written = s.written.filter((w) => w.id !== forgot[1]);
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

function Area({ children }: { children: ReactNode }) {
  const lang = usePanel((p) => p.ui.lang);
  const c = useController();
  const panel = useArtifactPanelState();
  const chatOf = useCallback(
    async (id: string) => {
      const where = await madeWhere(id);
      const conversation = where.conversation_id;
      return conversation === null || conversation === c.state.selected ? null : () => void c.select(conversation);
    },
    [c],
  );
  return (
    <LangContext.Provider value={lang}>
      <ArtifactPanelContext.Provider value={panel}>
        <ArtifactSourceProvider value={{ latest: async (id, format) => (await fetch(artifactUrl(id, format))).text(), exportUrl: (id, format) => artifactUrl(id, format, true), ...editing(lang) }}>
          {children}
          <Suspense fallback={null}>
            <ArtifactPanelHost panel={panel} docked={false} chatOf={chatOf} />
          </Suspense>
        </ArtifactSourceProvider>
      </ArtifactPanelContext.Provider>
    </LangContext.Provider>
  );
}

async function open(lang: "tr" | "en" = "tr") {
  const r = await rig();
  if (lang === "en") act(() => r.c.setLang("en", false));
  const view = render(
    <ControllerContext.Provider value={r.c}>
      <Area>
        <LibraryButton />
      </Area>
    </ControllerContext.Provider>,
  );
  const button = within(view.container).getByRole("button", { name: lang === "tr" ? "Yapıtlar" : "Made" });
  await act(async () => fireEvent.click(button));
  await settle();
  const dialog = await waitFor(() => screen.getByRole("dialog"));
  await waitFor(() => expect(dialog.querySelector("ul, [role=alert]")).toBeTruthy());
  return { r, button, dialog };
}

const titles = (dialog: HTMLElement) => [...dialog.querySelectorAll("li button")].map((b) => b.querySelector("span.truncate")?.textContent);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the artifacts panel lists everything the engram made, as BlackShard's library does", () => {
  it("opens from the header with BlackShard's header and one list, newest first, every kind together", async () => {
    stub();
    const { dialog } = await open();
    expect(dialog.textContent).toContain("Yapıtlar");
    expect(dialog.textContent).toContain("Engramının senin için ürettiği her şey");
    expect(titles(dialog)).toEqual(["Akşam", "Fener", "rapor.md", "Deniz feneri üzerine bir mektup", "Bütçe"]);
    expect(dialog.textContent).toContain("Sürüm 3");
    expect(dialog.textContent).toContain("Şarkı");
    expect(dialog.textContent).toContain("Çizim");
    expect(dialog.querySelector('img[src="/api/made/file/d1?ext=png"]')).toBeTruthy();
  });

  it("speaks English when the panel does", async () => {
    stub();
    const { dialog } = await open("en");
    expect(dialog.textContent).toContain("Everything your engram has made for you");
    expect(within(dialog).getByRole("searchbox", { name: "Search artifacts" })).toBeTruthy();
  });

  it("searches after a short pause and says when nothing matches", async () => {
    const s = stub();
    const { dialog } = await open();
    await act(async () => fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "fener" } }));
    await waitFor(() => expect(s.calls.some((c) => c.includes("query=fener"))).toBe(true));
    await waitFor(() => expect(titles(dialog)).toEqual(["Fener", "Deniz feneri üzerine bir mektup"]));
    await act(async () => fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "caz" } }));
    await waitFor(() => expect(dialog.textContent).toContain("Aramana uyan yapıt yok."));
  });

  it("opens a piece in the viewer at its latest version, and the back button returns to the list", async () => {
    const s = stub();
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /Deniz feneri üzerine bir mektup/ })));
    await settle();
    const viewer = await waitFor(() => present(document.querySelector<HTMLElement>("[data-artifact-viewer]"), "the artifact viewer"), LAZY);
    await waitFor(() => expect(viewer.textContent).toContain("en güncel hâli"));
    expect(s.calls).toContain("/api/artifacts/a1?format=md");
    await act(async () => fireEvent.click(within(viewer).getByRole("button", { name: "Yapıtlara dön" })));
    await settle();
    await waitFor(() => expect(titles(screen.getByRole("dialog")).length).toBe(5));
  });

  it("a piece made in another chat offers BlackShard's way back to that chat", async () => {
    stub();
    const { r, dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /Deniz feneri üzerine bir mektup/ })));
    await settle();
    const go = await waitFor(() => screen.getByRole("button", { name: "Yazıldığı sohbete git" }));
    await act(async () => fireEvent.click(go));
    await settle();
    expect(r.c.state.selected).toBe(2);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a drawing with its prompt and size, and goes back", async () => {
    stub();
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /Fener/ })));
    await settle();
    const shown = screen.getByRole("dialog");
    await waitFor(() => expect(shown.querySelector('img[alt="Fener"]')).toBeTruthy());
    expect(shown.textContent).toContain("a lighthouse at dusk over a calm sea");
    expect(shown.textContent).toContain("1024 × 768");
    expect(within(shown).getByRole("button", { name: /Kopyasını kaydet/ })).toBeTruthy();
    await act(async () => fireEvent.click(within(shown).getByRole("button", { name: "Yapıtlara dön" })));
    await waitFor(() => expect(titles(screen.getByRole("dialog")).length).toBe(5));
  });

  it("takes a written file off the list from its view", async () => {
    const s = stub();
    const { dialog } = await open();
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: /rapor\.md/ })));
    await settle();
    const shown = screen.getByRole("dialog");
    await waitFor(() => expect(shown.textContent).toContain("/Users/deniz/Belgeler/rapor.md"));
    expect(shown.textContent).toContain("2 KB");
    await act(async () => fireEvent.click(within(shown).getByRole("button", { name: /Listeden kaldır/ })));
    await settle();
    expect(s.calls).toContain("/api/made/w1/forget");
    await waitFor(() => expect(titles(screen.getByRole("dialog"))).toEqual(["Akşam", "Fener", "Deniz feneri üzerine bir mektup", "Bütçe"]));
  });

  it("shows a failed load with BlackShard's retry, and retrying loads the list", async () => {
    const s = stub({ fail: true });
    const { dialog } = await open();
    const alert = within(dialog).getByRole("alert");
    expect(alert.textContent).toContain("Bu bölüm yüklenemedi");
    expect(alert.textContent).toContain("BlackShard'a ulaşılamıyor");
    s.fail = false;
    await act(async () => fireEvent.click(within(alert).getByRole("button")));
    await waitFor(() => expect(titles(dialog).length).toBe(5));
  });

  it("the header button closes the panel again", async () => {
    stub();
    const { button } = await open();
    await act(async () => fireEvent.click(button));
    await settle();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
