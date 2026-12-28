import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useRef, type ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { ArtifactViewer as BlackshardViewer } from "@/components/chat/artifacts/artifact-viewer";
import { ArtifactCard as BlackshardCard } from "@/components/chat/artifacts/artifact-card";
import { SelectionAsk as BlackshardAsk } from "@/components/chat/artifacts/selection-ask";
import { answers, asked, resetAnswers } from "./blackshard-api";
import { ArtifactAskProvider, ArtifactCard as WorldCard, ArtifactSourceProvider, ArtifactViewer as WorldViewer, type Artifact, type ArtifactAsk, type ArtifactKind, type ArtifactSource } from "../../src/ui/chat/artifact";
import { SelectionAsk as WorldAsk } from "../../src/ui/chat/artifacts/selection-ask";
import { parseDeck, sheetValues } from "../../src/ui/chat/blackshard/office";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { LangContext } from "../../src/ui/i18n";
import { shape } from "./side";

const ignore = (name: string, el: Element) => name.startsWith("data-") || name === "id" || name.startsWith("aria-labelledby") || name.startsWith("aria-describedby") || name === "aria-controls" || (el.tagName === "IMG" && name === "src");

const ID = "ar".repeat(16);
const AT = Date.now() - 5 * 60_000;

const CONTENT: Record<ArtifactKind, string> = {
  document: "# Mektup\n\nSevgili Ayşe,\n\n- bir\n- iki",
  code: "fn main() {\n    println!(\"merhaba\");\n}",
  html: "<h1>Merhaba</h1>",
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
  slides: "# Plan\n\nİlk slayt\n\n---\n\n# Adımlar\n\n- Bir\n- İki\n\nNotes: yavaş anlat",
  sheet: "Ay,Gelir\nOcak,120\nŞubat,=B2*2",
};

const LANGUAGE: Partial<Record<ArtifactKind, string>> = { code: "rust" };

function view(kind: ArtifactKind, version = 1) {
  return {
    artifact: { id: ID, sessionId: null, speaker: null, source: "chat", kind, language: LANGUAGE[kind] ?? null, title: "Ayşe'ye mektup", version, chars: CONTENT[kind].length, lines: CONTENT[kind].split("\n").length, createdAt: AT, updatedAt: AT },
    version,
    content: CONTENT[kind],
    versions: [{ version, op: "create", byAssistant: true, createdAt: AT }],
  };
}

function worldArtifact(kind: ArtifactKind): Artifact {
  return { id: ID, title: "Ayşe'ye mektup", kind, content: CONTENT[kind], language: LANGUAGE[kind] ?? null, version: 1, op: "create", at: AT };
}

const panel = { view: null, dirty: false, pending: false, setDirty: () => {}, guard: (a: () => void) => a(), confirmDiscard: () => {}, cancelDiscard: () => {}, open: () => {}, openMade: () => {}, library: () => {}, close: () => {} };

function source(over: Partial<ArtifactSource> = {}): ArtifactSource {
  return { latest: async (_id, _format) => "", exportUrl: (id, format) => `/api/artifacts/${id}?format=${format}&download=1`, save: async (_id, content) => ({ version: 2, content }), setCell: async () => ({ version: 2, content: "" }), remove: async () => undefined, ...over };
}

const asks: { text: string; title: string; selection: string }[] = [];
const ASK: ArtifactAsk = {
  name: "Ege",
  disabledReason: null,
  ask: async (text, focus) => {
    asks.push({ text, ...focus });
    return true;
  },
};

beforeEach(() => {
  resetAnswers();
  asks.length = 0;
  answers.deckParse = async (text) => parseDeck(String(text));
  answers.sheetEvaluate = async (text) => sheetValues(String(text));
});

afterEach(() => {
  cleanup();
  setDeviceLanguage("en");
  setLanguage("en");
  vi.useRealTimers();
});

async function blackshard(kind: ArtifactKind, over: Record<string, unknown> = {}): Promise<HTMLElement> {
  answers.artifactGet = async () => view(kind);
  const { container } = render(
    <div data-side="blackshard" className="flex flex-col">
      <BlackshardViewer id={ID} from="chat" panel={panel as never} editing={false} name="Ege" activeSessionId={null} askDisabledReason={null} onAsk={async () => true} onOpenSession={() => {}} {...over} />
    </div>,
  );
  await waitFor(() => expect(container.querySelector("header p")?.textContent).toBe("Ayşe'ye mektup"));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 200));
  });
  return container.firstElementChild as HTMLElement;
}

async function world(kind: ArtifactKind, node?: ReactElement, src: ArtifactSource = source({ latest: async () => CONTENT[kind] })): Promise<HTMLElement> {
  render(
    <LangContext.Provider value="en">
      <ArtifactSourceProvider value={src}>
        <ArtifactAskProvider value={ASK}>{node ?? <WorldViewer artifact={worldArtifact(kind)} open editable onClose={() => {}} />}</ArtifactAskProvider>
      </ArtifactSourceProvider>
    </LangContext.Provider>,
  );
  const frame = await waitFor(() => {
    const found = document.querySelector<HTMLElement>("[data-artifact-frame]");
    expect(found?.querySelector("header")).toBeTruthy();
    return found!;
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 200));
  });
  return frame;
}

function withoutLibrary(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const icon of copy.querySelectorAll("svg.lucide-library")) for (const b of [icon.closest("button")!]) (b.parentElement?.matches("span.relative.inline-flex") ? b.parentElement : b).remove();
  return copy;
}

function parts(root: Element): string[] {
  return [...root.children].filter((c) => !c.matches("[role=alertdialog]")).map((c) => shape(c, ignore).join("\n"));
}

describe("the artifact viewer looks the same in World's chat as in BlackShard's", () => {
  for (const kind of ["document", "code", "html", "svg", "slides", "sheet"] as ArtifactKind[]) {
    it(`a ${kind}`, async () => {
      const theirs = withoutLibrary(await blackshard(kind));
      cleanup();
      const ours = await world(kind);
      expect(parts(ours).filter((p) => p !== "")).toEqual(parts(theirs));
    });
  }

  it("the source view of a presentation", async () => {
    const theirs = await blackshard("slides");
    await act(async () => fireEvent.click(within(theirs).getByRole("radio", { name: "Source" })));
    const want = parts(withoutLibrary(theirs));
    cleanup();
    const ours = await world("slides");
    await act(async () => fireEvent.click(within(ours).getByRole("radio", { name: "Source" })));
    expect(parts(ours)).toEqual(want);
  });

  it("the next slide and the slide strip", async () => {
    const theirs = await blackshard("slides");
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: "Next slide" })));
    const want = parts(withoutLibrary(theirs));
    cleanup();
    const ours = await world("slides");
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Next slide" })));
    expect(parts(ours)).toEqual(want);
    expect(within(ours).getByText("Slide 2 of 2")).toBeTruthy();
  });

  it("an artifact with three versions: the stepper, an older version's banner, restore and back to the latest", async () => {
    const texts = ["# Mektup\n\nİlk hâli.", "# Mektup\n\nİkinci hâli.", "# Mektup\n\nSon hâli."];
    const ops = ["create", "rewrite", "edit"];
    const theirsOf = (version: number, latest: number, history = texts) => ({
      artifact: { ...view("document", latest).artifact, version: latest },
      version,
      content: history[version - 1],
      versions: history.map((_, i) => ({ version: i + 1, op: ops[i] ?? "restore", byAssistant: i < 2, createdAt: AT })),
    });
    const oursOf = (version: number, latest: number, history = texts) => ({ version, latest, content: history[version - 1], versions: history.map((_, i) => ({ version: i + 1, op: ops[i] ?? "restore", created_at: AT })) });
    const restored = [...texts, texts[1]];
    const theirAsks: { version?: unknown }[] = [];
    answers.artifactGet = async (_id, version) => (theirAsks.push({ version }), theirsOf((version as number | undefined) ?? 3, 3));
    answers.artifactRestore = async () => theirsOf(4, 4, restored);
    const { container } = render(
      <div data-side="blackshard" className="flex flex-col">
        <BlackshardViewer id={ID} from="chat" panel={panel as never} editing={false} name="Ege" activeSessionId={null} askDisabledReason={null} onAsk={async () => true} onOpenSession={() => {}} />
      </div>,
    );
    await waitFor(() => expect(container.querySelector("header p")?.textContent).toBe("Ayşe'ye mektup"));
    const theirs = container.firstElementChild as HTMLElement;
    const want: string[][] = [parts(withoutLibrary(theirs))];
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: "Previous version" })));
    await waitFor(() => expect(theirs.textContent).toContain("You're looking at version 2."));
    want.push(parts(withoutLibrary(theirs)));
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: /Restore this version/ })));
    await waitFor(() => expect(theirs.textContent).toContain("Version 4/4"));
    want.push(parts(withoutLibrary(theirs)));
    cleanup();

    const ourAsks: (number | undefined)[] = [];
    const restores: number[] = [];
    const src = source({
      latest: async () => texts[2],
      versions: async (_id, version) => (ourAsks.push(version), oursOf(version ?? 3, 3)),
      restore: async (_id, version) => (restores.push(version), oursOf(4, 4, restored)),
    });
    const ours = await world("document", <WorldViewer artifact={{ ...worldArtifact("document"), content: texts[2], version: 3 }} open editable onClose={() => {}} />, src);
    await waitFor(() => expect(ours.textContent).toContain("Version 3/3"));
    expect(parts(ours)).toEqual(want[0]);
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Previous version" })));
    await waitFor(() => expect(ours.textContent).toContain("You're looking at version 2."));
    expect(parts(ours)).toEqual(want[1]);
    expect(within(ours).queryByRole("button", { name: "Edit" })).toBeNull();
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: /Restore this version/ })));
    await waitFor(() => expect(ours.textContent).toContain("Version 4/4"));
    expect(parts(ours)).toEqual(want[2]);
    expect(restores).toEqual([2]);
    expect(ourAsks).toEqual([undefined, 2]);
    expect(theirAsks.map((a) => a.version)).toEqual([undefined, 2]);
  });

  it("an older version of writing this world doesn't own can be read but not restored", async () => {
    const texts = ["Bir.", "İki."];
    const src = source({
      latest: async () => texts[1],
      versions: async (_id, version) => ({ version: version ?? 2, latest: 2, content: texts[(version ?? 2) - 1], versions: texts.map((_, i) => ({ version: i + 1, op: "create", created_at: AT })) }),
    });
    const ours = await world("document", <WorldViewer artifact={{ ...worldArtifact("document"), content: texts[1], version: 2 }} open onClose={() => {}} />, src);
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Previous version" })));
    await waitFor(() => expect(ours.textContent).toContain("You're looking at version 1."));
    expect(within(ours).queryByRole("button", { name: /Restore this version/ })).toBeNull();
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Go to the latest" })));
    await waitFor(() => expect(ours.textContent).not.toContain("You're looking at"));
  });

  it("editing: the draft, cancel and save", async () => {
    const theirs = await blackshard("document");
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: "Edit" })));
    fireEvent.change(within(theirs).getByRole("textbox"), { target: { value: "yeni" } });
    const want = parts(withoutLibrary(theirs));
    cleanup();
    const saved: string[] = [];
    const ours = await world("document", undefined, source({ latest: async () => CONTENT.document, save: async (_id, content) => (saved.push(content), { version: 2, content }) }));
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Edit" })));
    fireEvent.change(within(ours).getByRole("textbox"), { target: { value: "yeni" } });
    expect(parts(ours)).toEqual(want);
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Save" })));
    expect(saved).toEqual(["yeni"]);
    expect(within(ours).queryByRole("textbox")).toBeNull();
    expect(within(ours).getByText(/Edited by you · just now/)).toBeTruthy();
  });

  it("cancelling a changed draft asks before throwing it away, as BlackShard's panel does", async () => {
    const ours = await world("document");
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Edit" })));
    fireEvent.change(within(ours).getByRole("textbox"), { target: { value: "yeni" } });
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Cancel" })));
    expect(screen.getByText("Discard unsaved changes?")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Discard changes" })));
    expect(within(ours).queryByRole("textbox")).toBeNull();
  });

  it("a failed save shows BlackShard's error strip with a close button", async () => {
    const theirs = await blackshard("document");
    answers.artifactSave = async () => {
      throw new Error("Kaydedilemedi");
    };
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: "Edit" })));
    fireEvent.change(within(theirs).getByRole("textbox"), { target: { value: "yeni" } });
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: "Save" })));
    const strip = (root: Element) => shape(root.querySelector('[role="alert"]')!, ignore).join("\n");
    const want = strip(theirs);
    cleanup();
    const ours = await world("document", undefined, source({ latest: async () => CONTENT.document, save: async () => Promise.reject(new Error("Kaydedilemedi")) }));
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Edit" })));
    fireEvent.change(within(ours).getByRole("textbox"), { target: { value: "yeni" } });
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Save" })));
    expect(strip(ours)).toBe(want);
  });

  it("the download menu of a spreadsheet", async () => {
    const theirs = await blackshard("sheet");
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: "Download" })));
    const menu = (root: Element) => shape(root.querySelector('[role="menu"]')!, ignore).join("\n");
    const want = menu(theirs);
    cleanup();
    const ours = await world("sheet");
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Download" })));
    expect(menu(ours)).toBe(want);
    const clicked: string[] = [];
    const spy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.getAttribute("href") ?? "");
    });
    await act(async () => fireEvent.click(within(ours).getByRole("menuitem", { name: /Excel/ })));
    spy.mockRestore();
    expect(clicked).toEqual([`/api/artifacts/${ID}?format=xlsx&download=1`]);
    expect(asked.some((c) => c.name === "artifactExport")).toBe(false);
  });

  it("delete asks with BlackShard's words, then the viewer says the artifact is gone", async () => {
    const theirs = await blackshard("document");
    await act(async () => fireEvent.click(within(theirs).getByRole("button", { name: "Delete" })));
    const dialog = () => shape(screen.getByRole("alertdialog"), ignore).join("\n");
    const want = dialog();
    cleanup();
    const removed: string[] = [];
    const ours = await world("document", undefined, source({ latest: async () => CONTENT.document, remove: async (id) => void removed.push(id) }));
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Delete" })));
    expect(dialog()).toBe(want);
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" })));
    expect(removed).toEqual([ID]);
    await waitFor(() => expect(document.querySelector("[data-artifact-frame]")?.textContent).toContain("This artifact no longer exists."));
  });

  it("a gone artifact shows BlackShard's closed view", async () => {
    let changed: ((c: { id: string; version: number }) => void) | null = null;
    answers.onArtifactChanged = async (handler) => {
      changed = handler as typeof changed;
      return () => undefined;
    };
    const theirs = await blackshard("document");
    await act(async () => changed!({ id: ID, version: 0 }));
    const want = parts(theirs);
    cleanup();
    const ours = await world("document", undefined, source({ latest: async () => CONTENT.document, remove: async () => undefined }));
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Delete" })));
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" })));
    await waitFor(() => expect(ours.querySelector("[data-artifact-gone]")).toBeTruthy());
    expect(parts(ours)).toEqual(want);
  });

  it("while the engram revises it, the header says so and edit waits", async () => {
    const theirs = withoutLibrary(await blackshard("document", { editing: true }));
    const head = (root: Element) => shape(root.querySelector("header")!, ignore).join("\n");
    const want = head(theirs);
    cleanup();
    const ours = await world("document", <WorldViewer artifact={worldArtifact("document")} open editable running onClose={() => {}} />);
    expect(head(ours)).toBe(want);
  });

  it("loading shows BlackShard's skeleton", async () => {
    answers.artifactGet = () => new Promise(() => {});
    const { container } = render(
      <div data-side="blackshard">
        <BlackshardViewer id={ID} from="chat" panel={panel as never} editing={false} name="Ege" activeSessionId={null} askDisabledReason={null} onAsk={async () => true} onOpenSession={() => {}} />
      </div>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    const want = shape(container.firstElementChild!.firstElementChild!, ignore).join("\n");
    cleanup();
    render(
      <LangContext.Provider value="en">
        <ArtifactSourceProvider value={source({ latest: () => new Promise(() => {}) })}>
          <WorldViewer artifact={{ ...worldArtifact("document"), content: null }} open editable onClose={() => {}} />
        </ArtifactSourceProvider>
      </LangContext.Provider>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    const frame = document.querySelector("[data-artifact-frame]")!;
    const ours = frame.firstElementChild!.cloneNode(true) as Element;
    ours.querySelector("h2")?.remove();
    expect(shape(ours, ignore).join("\n")).toBe(want);
  });

  it("in Turkish too", async () => {
    setDeviceLanguage("tr");
    setLanguage("tr");
    const theirs = withoutLibrary(await blackshard("slides"));
    const want = parts(theirs);
    cleanup();
    render(
      <LangContext.Provider value="tr">
        <ArtifactSourceProvider value={source({ latest: async () => CONTENT.slides })}>
          <ArtifactAskProvider value={ASK}>
            <WorldViewer artifact={worldArtifact("slides")} open editable onClose={() => {}} />
          </ArtifactAskProvider>
        </ArtifactSourceProvider>
      </LangContext.Provider>,
    );
    const ours = await waitFor(() => {
      const found = document.querySelector<HTMLElement>("[data-artifact-frame]");
      expect(found?.querySelector("[aria-roledescription=carousel]")).toBeTruthy();
      return found!;
    });
    expect(parts(ours)).toEqual(want);
  });
});

describe("the artifact card looks the same in World's chat as in BlackShard's", () => {
  const item = (over: Partial<{ id: string | null; running: boolean; lines: number | null; streamedLines: number | null; version: number | null }> = {}) => ({ key: "k", id: ID, title: "Ayşe'ye mektup", kind: "document" as const, version: 2, lines: 6, running: false, streamedLines: null, ...over });

  async function card(theirs: ReactElement, ours: ReactElement) {
    const b = render(<div>{theirs}</div>);
    const want = shape(b.container.firstElementChild!.firstElementChild!, ignore).join("\n");
    cleanup();
    const w = render(<LangContext.Provider value="en">{ours}</LangContext.Provider>);
    expect(shape(w.container.firstElementChild!, ignore).join("\n")).toBe(want);
    return w;
  }

  it("a written document", () => card(<BlackshardCard item={item()} active={false} onOpen={() => {}} />, <WorldCard artifact={{ ...worldArtifact("document"), version: 2 }} />));

  it("one still being written", () => card(<BlackshardCard item={item({ id: null, running: true, lines: null, streamedLines: 6 })} active={false} onOpen={() => {}} />, <WorldCard artifact={{ ...worldArtifact("document"), id: null, version: null }} running />));

  it("opening it opens the viewer and marks the card", async () => {
    const opened: string[] = [];
    const b = render(<BlackshardCard item={item()} active onOpen={(id) => opened.push(id)} />);
    fireEvent.click(b.container.querySelector("button")!);
    expect(opened).toEqual([ID]);
    const want = shape(b.container.firstElementChild!, ignore).join("\n");
    cleanup();
    const w = render(
      <LangContext.Provider value="en">
        <ArtifactSourceProvider value={source({ latest: async () => CONTENT.document })}>
          <WorldCard artifact={{ ...worldArtifact("document"), version: 2 }} />
        </ArtifactSourceProvider>
      </LangContext.Provider>,
    );
    await act(async () => fireEvent.click(w.container.querySelector("button")!));
    expect(shape(w.container.firstElementChild!, ignore).join("\n")).toBe(want);
    await waitFor(() => expect(document.querySelector("[data-artifact-frame] header")).toBeTruthy());
  });
});

describe("asking for a change on a selection works as in BlackShard's viewer", () => {
  function Harness({ ask }: { ask: (ref: React.RefObject<HTMLDivElement | null>) => ReactElement }) {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <div ref={ref} className="relative" data-host>
        <div data-selectable>
          <ul>
            <li>bir</li>
          </ul>
        </div>
        {ask(ref)}
      </div>
    );
  }

  async function pick(host: HTMLElement) {
    const range = document.createRange();
    range.selectNodeContents(host.querySelector("li")!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => {
      fireEvent.mouseUp(host);
      await new Promise((r) => setTimeout(r, 5));
    });
  }

  it("the button, the form and the request", async () => {
    const b = render(<Harness ask={(ref) => <BlackshardAsk rootRef={ref} name="Ege" disabledReason={null} onAsk={async () => true} />} />);
    const host = b.container.querySelector<HTMLElement>("[data-host]")!;
    await pick(host);
    const button = shape(within(host).getByRole("button", { name: "Edit with Ege" }).parentElement!, ignore).join("\n");
    await act(async () => fireEvent.click(within(host).getByRole("button", { name: "Edit with Ege" })));
    const form = shape(host.querySelector("form")!, ignore).join("\n");
    cleanup();

    const ourAsks: [string, string][] = [];
    const w = render(
      <LangContext.Provider value="en">
        <Harness ask={(ref) => <WorldAsk rootRef={ref} name="Ege" disabledReason={null} onAsk={async (text, selection) => (ourAsks.push([text, selection]), true)} />} />
      </LangContext.Provider>,
    );
    const ours = w.container.querySelector<HTMLElement>("[data-host]")!;
    await pick(ours);
    expect(shape(within(ours).getByRole("button", { name: "Edit with Ege" }).parentElement!, ignore).join("\n")).toBe(button);
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Edit with Ege" })));
    expect(shape(ours.querySelector("form")!, ignore).join("\n")).toBe(form);
    fireEvent.change(within(ours).getByRole("textbox"), { target: { value: "daha kısa" } });
    await act(async () => fireEvent.submit(ours.querySelector("form")!));
    expect(ourAsks).toEqual([["daha kısa", "bir"]]);
    expect(ours.querySelector("form")).toBeNull();
  });

  it("the viewer sends the request to the engram with the artifact and the selection", async () => {
    const ours = await world("document");
    const body = ours.querySelector<HTMLElement>("[data-selectable]")!;
    const range = document.createRange();
    range.selectNodeContents(body.querySelector("li")!);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    await act(async () => {
      fireEvent.mouseUp(body.parentElement!);
      await new Promise((r) => setTimeout(r, 5));
    });
    await act(async () => fireEvent.click(within(ours).getByRole("button", { name: "Edit with Ege" })));
    fireEvent.change(within(ours).getByRole("textbox", { name: "Change request" }), { target: { value: "daha kısa" } });
    await act(async () => fireEvent.submit(ours.querySelector("form")!));
    expect(asks).toEqual([{ text: "daha kısa", title: "Ayşe'ye mektup", selection: "bir" }]);
  });
});

describe("World's deck reader splits slides as BlackShard's does", () => {
  it("titles, bullets, code and notes", () => {
    expect(parseDeck("# Bir\n\nGiriş\n\n---\n\n# İki\n\n- a\n  - b\n1. c\n\n```\nkod\n---\n```\n\nNotes: yavaş")).toEqual([
      { title: "Bir", body: [{ type: "para", text: "Giriş" }], notes: "" },
      {
        title: "İki",
        body: [
          { type: "bullet", level: 0, text: "a" },
          { type: "bullet", level: 1, text: "b" },
          { type: "bullet", level: 0, text: "1. c" },
          { type: "code", text: "kod\n---" },
        ],
        notes: "yavaş",
      },
    ]);
    expect(parseDeck("\n---\n")).toEqual([]);
  });

  it("sheet values read numbers, booleans and text", () => {
    expect(sheetValues("a;b\n1,5;TRUE")).toEqual([
      [
        { type: "text", value: "a" },
        { type: "text", value: "b" },
      ],
      [
        { type: "number", value: 1.5 },
        { type: "bool", value: true },
      ],
    ]);
  });
});
