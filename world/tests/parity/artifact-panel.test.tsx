import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { ArtifactLibrary as BlackshardLibrary } from "@/components/chat/artifacts/artifact-library";
import { MadeView as BlackshardMadeView } from "@/components/chat/artifacts/made-view";
import { ArtifactViewer as BlackshardViewer } from "@/components/chat/artifacts/artifact-viewer";
import { ArtifactSourceProvider, ArtifactViewer as WorldViewer } from "../../src/ui/chat/artifact";
import { answers, asked, resetAnswers } from "./blackshard-api";
import { ArtifactLibrary } from "../../src/ui/chat/artifacts/artifact-library";
import { MadeView } from "../../src/ui/chat/artifacts/made-view";
import { archiveItem } from "../../src/ui/chat/blackshard/archive";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { shape } from "./side";

const NOW = Date.now();
const ignore = (name: string, el: Element) => name.startsWith("data-") || (el.tagName === "IMG" && name === "src");

const ROWS = [
  { id: "s1", made: "songs", title: "Akşam", style: "lo-fi piano", bpm: 84, key: "A minor", duration_ms: 125_000, created_at: NOW - 30_000, updated_at: NOW - 30_000 },
  { id: "d1", made: "drawings", title: "Fener", prompt: "a lighthouse at dusk", width: 1024, height: 768, created_at: NOW - 60_000, updated_at: NOW - 60_000 },
  { id: "w1", made: "written", title: "rapor.md", path: "/Users/deniz/Belgeler/rapor.md", folder: false, missing: false, bytes: 2048, mime: "text/markdown", created_at: NOW - 120_000, updated_at: NOW - 120_000 },
  { id: "a1", made: "artifacts", title: "Deniz feneri üzerine bir mektup", kind: "document", language: null, version: 3, lines: 12, chars: 400, updated_at: NOW - 3_600_000 },
  { id: "a2", made: "artifacts", title: "Bütçe", kind: "sheet", language: null, version: 1, lines: 4, chars: 60, updated_at: NOW - 7_200_000 },
];

function theirs(row: (typeof ROWS)[number]) {
  const base = { id: row.id, title: row.title, side: "made", sessionId: null, speaker: null, speakerName: null, source: "chat", missing: false, written: false, thumb: null, path: null, language: null, lines: null, version: null, bytes: 0, width: null, height: null, prompt: null, durationMs: null, song: null, updatedAt: row.updated_at, seed: null, excerpt: null };
  if (row.made === "artifacts") return { ...base, kind: row.kind, category: "writing", lines: row.lines, version: row.version };
  if (row.made === "drawings") return { ...base, kind: "drawing", category: "images", path: `/api/made/file/${row.id}?ext=png`, width: row.width, height: row.height, prompt: row.prompt };
  if (row.made === "songs") return { ...base, kind: "song", category: "audio", path: `/api/made/file/${row.id}?ext=mp3`, durationMs: row.duration_ms, song: { style: row.style, bpm: row.bpm, keyscale: row.key, voice: "", about: null, lyrics: null, timesignature: null } };
  return { ...base, kind: "document", category: "documents", written: true, path: row.path, bytes: row.bytes };
}

let lang: Lang = "en";
let fail = false;

function use(next: Lang) {
  lang = next;
  setDeviceLanguage(next);
  setLanguage(next);
}

beforeEach(() => {
  resetAnswers();
  fail = false;
  answers.archiveList = async (...args: unknown[]) => {
    if (fail) throw new Error("Can't reach BlackShard");
    const q = (args[0] as { query: string }).query.toLocaleLowerCase("tr");
    const items = ROWS.filter((r) => !q || r.title.toLocaleLowerCase("tr").includes(q)).map(theirs);
    return { items, total: items.length, offset: 0 };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      const url = new URL(String(input), "http://world.test");
      if (url.pathname === "/api/made") {
        if (fail) return new Response(JSON.stringify({ error: { code: "unreachable", tr: "BlackShard'a ulaşılamıyor", en: "Can't reach BlackShard" } }), { status: 503 });
        const q = (url.searchParams.get("query") ?? "").toLocaleLowerCase("tr");
        const items = ROWS.filter((r) => !q || r.title.toLocaleLowerCase("tr").includes(q));
        return new Response(JSON.stringify({ kind: "all", items, total: items.length, next_offset: null }), { status: 200 });
      }
      return new Response(null, { status: 404 });
    }),
  );
});

afterEach(() => {
  use("en");
  vi.unstubAllGlobals();
  cleanup();
});

async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => {});
}

async function side(node: ReactElement): Promise<{ root: HTMLElement; view: ReturnType<typeof render> }> {
  const view = render(
    <LangContext.Provider value={lang}>
      <div data-root className="flex flex-col">
        {node}
      </div>
    </LangContext.Provider>,
  );
  await settle();
  return { root: view.container.querySelector("[data-root]") as HTMLElement, view };
}

function same(world: Element, blackshard: Element) {
  expect(shape(world, ignore).join("\n")).toBe(shape(blackshard, ignore).join("\n").replace(/digital clone/g, "engram").replace(/Dijital ikizinin/g, "Engramının").replace(/Dijital ikizin/g, "Engramın"));
}

function libraries() {
  const calls = { blackshard: [] as string[], world: [] as string[] };
  return {
    calls,
    blackshard: <BlackshardLibrary activeSessionId={null} onOpen={(id) => calls.blackshard.push(`open ${id}`)} onOpenMade={(id) => calls.blackshard.push(`made ${id}`)} onClose={() => calls.blackshard.push("close")} />,
    world: <ArtifactLibrary activeSessionId={null} onOpen={(id) => calls.world.push(`open ${id}`)} onOpenMade={(id) => calls.world.push(`made ${id}`)} onClose={() => calls.world.push("close")} />,
  };
}

describe("the artifacts library looks and works the same in World's chat as in BlackShard's", () => {
  for (const which of ["en", "tr"] as const)
    it(`lists every kind together, newest first, in ${which === "en" ? "English" : "Turkish"}`, async () => {
      use(which);
      const l = libraries();
      const b = await side(l.blackshard);
      const w = await side(l.world);
      await waitFor(() => expect(w.root.querySelectorAll("li").length).toBe(5));
      same(w.root, b.root);
    });

  it("opens a piece, a drawing, a song and a file the same way, and closes", async () => {
    const l = libraries();
    const b = await side(l.blackshard);
    const w = await side(l.world);
    await waitFor(() => expect(w.root.querySelectorAll("li").length).toBe(5));
    for (const name of [/Deniz feneri/, /Fener$/, /Akşam/, /rapor\.md/]) {
      for (const root of [b.root, w.root]) await act(async () => fireEvent.click(within(root).getAllByRole("button").find((x) => name.test(x.querySelector("span.truncate")?.textContent ?? ""))!));
    }
    for (const root of [b.root, w.root]) await act(async () => fireEvent.click(within(root).getByRole("button", { name: "Close" })));
    expect(l.calls.world).toEqual(l.calls.blackshard);
    expect(l.calls.world).toEqual(["open a1", "made d1", "made s1", "made w1", "close"]);
  });

  it("searches after a pause and says when nothing matches", async () => {
    const l = libraries();
    const b = await side(l.blackshard);
    const w = await side(l.world);
    for (const root of [b.root, w.root]) await act(async () => fireEvent.change(within(root).getByRole("searchbox"), { target: { value: "fener" } }));
    await waitFor(() => expect(w.root.querySelectorAll("li").length).toBe(2));
    await waitFor(() => expect(b.root.querySelectorAll("li").length).toBe(2));
    same(w.root, b.root);
    for (const root of [b.root, w.root]) await act(async () => fireEvent.change(within(root).getByRole("searchbox"), { target: { value: "caz" } }));
    await waitFor(() => expect(w.root.textContent).toContain("No artifacts match your search."));
    await waitFor(() => expect(b.root.textContent).toContain("No artifacts match your search."));
    same(w.root, b.root);
    expect(asked.some((a) => a.name === "archiveList" && (a.args[0] as { query: string }).query === "caz")).toBe(true);
  });

  it("an empty library says so", async () => {
    answers.archiveList = async () => ({ items: [], total: 0, offset: 0 });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ kind: "all", items: [], total: 0, next_offset: null }), { status: 200 })));
    const l = libraries();
    const b = await side(l.blackshard);
    const w = await side(l.world);
    await waitFor(() => expect(w.root.textContent).toContain("When your engram writes you a letter"));
    same(w.root, b.root);
  });

  it("a failed load shows the error with a retry, and retry loads the list", async () => {
    fail = true;
    const l = libraries();
    const b = await side(l.blackshard);
    const w = await side(l.world);
    await waitFor(() => expect(w.root.querySelector("[role=alert]")).toBeTruthy());
    same(w.root, b.root);
    fail = false;
    for (const root of [b.root, w.root]) await act(async () => fireEvent.click(within(within(root).getByRole("alert")).getByRole("button")));
    await waitFor(() => expect(w.root.querySelectorAll("li").length).toBe(5));
    await waitFor(() => expect(b.root.querySelectorAll("li").length).toBe(5));
    same(w.root, b.root);
  });
});

function withoutReveal(el: Element, written: boolean): Element {
  const copy = el.cloneNode(true) as Element;
  if (written) copy.querySelector("div.space-y-4")?.firstElementChild?.remove();
  for (const b of copy.querySelectorAll("button")) if (/Show file|Show folder|Dosyayı göster|Klasörü göster/.test(b.textContent ?? "") || (written && /Save a copy|Kopyasını kaydet/.test(b.textContent ?? ""))) b.remove();
  for (const dd of copy.querySelectorAll("dd")) dd.textContent = (dd.textContent ?? "").replace(/ · 0 K?B$/, "");
  for (const [dt, dd] of [...copy.querySelectorAll("dt")].map((dt) => [dt, dt.nextElementSibling] as const)) if (/^(Seed|Tohum)$/.test(dt.textContent ?? "")) dt.parentElement?.remove() ?? dd?.remove();
  return copy;
}

describe("a drawing or a file opened from the library looks and works the same in World's chat as in BlackShard's", () => {
  for (const id of ["d1", "w1"])
    for (const which of ["en", "tr"] as const)
      it(`${id === "d1" ? "a drawing" : "a written file"}, in ${which === "en" ? "English" : "Turkish"}`, async () => {
        use(which);
        answers.archiveItem = async () => theirs(ROWS.find((r) => r.id === id)!);
        answers.archiveText = async () => "# Rapor\n\nmetin";
        const calls = { blackshard: [] as string[], world: [] as string[] };
        const panel = (to: string[]) => ({ library: () => to.push("library"), close: () => to.push("close") });
        const l = libraries();
        await side(l.world);
        await waitFor(() => expect(archiveItem(id)).toBeTruthy());
        cleanup();
        const b = await side(<BlackshardMadeView id={id} panel={panel(calls.blackshard) as never} />);
        const w = await side(<MadeView id={id} panel={panel(calls.world)} load={async (x) => archiveItem(x)} />);
        same(w.root, withoutReveal(b.root, id === "w1"));
        for (const root of [b.root, w.root]) await act(async () => fireEvent.click(within(root).getAllByRole("button")[0]));
        for (const root of [b.root, w.root]) await act(async () => fireEvent.click(within(root).getByRole("button", { name: which === "en" ? "Close" : "Kapat" })));
        expect(calls.world).toEqual(calls.blackshard);
      });
});

describe("a piece opened from the library steps back to it, and one opened from the chat opens the library, as in BlackShard", () => {
  const AT = Date.now() - 5 * 60_000;
  const TEXT = "# Mektup\n\nSevgili Ayşe,";
  const view = { artifact: { id: "a1", sessionId: null, speaker: null, source: "chat", kind: "document", language: null, title: "Ayşe'ye mektup", version: 1, chars: TEXT.length, lines: 3, createdAt: AT, updatedAt: AT }, version: 1, content: TEXT, versions: [{ version: 1, op: "create", byAssistant: true, createdAt: AT }] };
  const src = { latest: async () => TEXT, exportUrl: (id: string, format: string) => `/api/artifacts/${id}?format=${format}&download=1`, save: async (_id: string, content: string) => ({ version: 2, content }), setCell: async () => ({ version: 2, content: "" }), remove: async () => undefined };

  async function both(from: "chat" | "library", chat = false) {
    answers.artifactGet = async () => (chat ? { ...view, artifact: { ...view.artifact, sessionId: "s2" } } : view);
    const calls = { blackshard: [] as string[], world: [] as string[] };
    const panel = { view: null, dirty: false, pending: false, setDirty: () => {}, guard: (a: () => void) => a(), confirmDiscard: () => {}, cancelDiscard: () => {}, open: () => {}, openMade: () => {}, library: () => calls.blackshard.push("library"), close: () => calls.blackshard.push("close") };
    const b = render(<div className="flex flex-col"><BlackshardViewer id="a1" from={from} panel={panel as never} editing={false} name="Ege" activeSessionId={null} askDisabledReason={null} onAsk={async () => true} onOpenSession={(id) => calls.blackshard.push(`chat ${id}`)} /></div>);
    await waitFor(() => expect(b.container.querySelector("header p")?.textContent).toBe("Ayşe'ye mektup"));
    const w = render(
      <LangContext.Provider value="en">
        <ArtifactSourceProvider value={src}>
          <WorldViewer artifact={{ id: "a1", title: "Ayşe'ye mektup", kind: "document", content: TEXT, language: null, version: 1, op: "create", at: AT }} open editable onClose={() => calls.world.push("close")} onBack={from === "library" ? () => calls.world.push("library") : undefined} onLibrary={from === "chat" ? () => calls.world.push("library") : undefined} onGoToChat={chat ? () => calls.world.push("chat s2") : undefined} />
        </ArtifactSourceProvider>
      </LangContext.Provider>,
    );
    await waitFor(() => expect(w.container.ownerDocument.querySelector("[data-artifact-frame] header p")?.textContent).toBe("Ayşe'ye mektup"));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    const theirs = b.container.querySelector("header");
    const ours = document.querySelector("[data-artifact-frame] header");
    if (!theirs || !ours) throw new Error("no header");
    return { theirs, ours, calls, blackshardRoot: b.container.firstElementChild!.firstElementChild!.parentElement!, worldRoot: document.querySelector("[data-artifact-frame]")! };
  }

  it("from the library: the back arrow leads the header and returns to the list", async () => {
    const { theirs, ours, calls } = await both("library");
    expect(shape(ours, (n, el) => n === "id" || ignore(n, el)).join("\n")).toBe(shape(theirs, (n, el) => n === "id" || ignore(n, el)).join("\n"));
    for (const root of [theirs, ours]) await act(async () => fireEvent.click(within(root as HTMLElement).getByRole("button", { name: "Back to artifacts", hidden: true })));
    expect(calls.world).toEqual(calls.blackshard);
    expect(calls.world).toEqual(["library"]);
  });

  it("from the chat: the library button sits before close and opens the list", async () => {
    const { theirs, ours, calls } = await both("chat");
    expect(shape(ours, (n, el) => n === "id" || ignore(n, el)).join("\n")).toBe(shape(theirs, (n, el) => n === "id" || ignore(n, el)).join("\n"));
    for (const root of [theirs, ours]) await act(async () => fireEvent.click(within(root as HTMLElement).getByRole("button", { name: "Artifacts", hidden: true })));
    expect(calls.world).toEqual(calls.blackshard);
    expect(calls.world).toEqual(["library"]);
  });

  it("made in another chat: the footer offers the way back to it", async () => {
    const { blackshardRoot, worldRoot, calls } = await both("library", true);
    const footer = (root: Element) => [...root.querySelectorAll("div.border-t")].find((d) => d.querySelector("svg.lucide-message-square"))!;
    expect(shape(footer(worldRoot), ignore).join("\n")).toBe(shape(footer(blackshardRoot), ignore).join("\n"));
    for (const root of [blackshardRoot, worldRoot]) await act(async () => fireEvent.click(within(footer(root) as HTMLElement).getByRole("button", { hidden: true })));
    expect(calls.world).toEqual(calls.blackshard);
    expect(calls.world).toEqual(["chat s2"]);
  });
});
