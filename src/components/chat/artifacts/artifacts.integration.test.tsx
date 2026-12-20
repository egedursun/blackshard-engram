import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ArchiveItem, Artifact, ArtifactView } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import data from "@/test/fixtures/artifacts.json";

const list = data.list as Artifact[];
const views = data.views as unknown as Record<string, ArtifactView>;
const extra = data.extra as unknown as Record<string, { formats: string[]; sheet?: unknown; deck?: unknown }>;
const byKind = (kind: string) => list.find((a) => a.kind === kind)!;
const base = fixture("archive_list").items[0] as ArchiveItem;

function madeItem(a: Artifact): ArchiveItem {
  return { ...base, id: a.id, side: "made", kind: a.kind as ArchiveItem["kind"], category: a.kind === "code" ? "code" : "documents", title: a.title, version: a.version, lines: a.lines, sessionId: a.sessionId, sessionTitle: a.sessionId ? "Babamın dükkânı" : null, speaker: a.speaker, speakerName: a.speaker, createdAt: a.createdAt, updatedAt: a.updatedAt };
}

const L = () => t.chat.artifacts;

async function openLibrary() {
  render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
  await userEvent.click(await screen.findByRole("button", { name: L().library }));
  return screen.findByRole("region", { name: L().library });
}

async function openArtifact(title: string) {
  const panel = await openLibrary();
  await userEvent.click(await within(panel).findByRole("button", { name: new RegExp(title) }));
  return panel;
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
  installBackend({
    archive_list: (a: { query: { query: string } }) => {
      const items = list.filter((x) => !a.query.query || x.title.toLowerCase().includes(a.query.query.toLowerCase())).map(madeItem);
      return { ...fixture("archive_list"), items, total: items.length, offset: 0 };
    },
    artifact_get: (a: { id: string; version: number | null }) => {
      const view = views[a.id];
      const version = a.version ?? view.version;
      return { ...view, version, content: version === view.version ? view.content : `${view.content.split("\n")[0]} (v${version})` };
    },
    artifact_formats: (a: { id: string }) => extra[a.id].formats,
    sheet_evaluate: () => extra[byKind("sheet").id].sheet,
    deck_parse: () => extra[byKind("slides").id].deck,
  });
});

afterEach(() => resetComposerDrafts());

describe("artifacts", () => {
  test(
    "the library lists what the clone made and opens a document with its versions",
    inLanguages(async () => {
      const doc = byKind("document");
      const panel = await openArtifact(doc.title);
      expect(await within(panel).findByText(L().version(2, 2))).toBeInTheDocument();
      await userEvent.click(within(panel).getByRole("button", { name: L().previous }));
      expect(await within(panel).findByText(L().oldVersion(1))).toBeInTheDocument();
      await userEvent.click(within(panel).getByRole("button", { name: L().latest }));
      expect(await within(panel).findByText(L().version(2, 2))).toBeInTheDocument();
      document.body.innerHTML = "";
    }),
  );

  test("searching the library asks with the query and says when nothing matches", async () => {
    const panel = await openLibrary();
    await within(panel).findByRole("button", { name: new RegExp(byKind("code").title) });
    await userEvent.type(within(panel).getByRole("searchbox", { name: L().search }), "yokböyle");
    expect(await within(panel).findByText(L().noMatch)).toBeInTheDocument();
  });

  test("an older version can be restored", async () => {
    const doc = byKind("document");
    onCommand("artifact_restore", (a: { version: number }) => ({ ...views[doc.id], version: 3, artifact: { ...views[doc.id].artifact, version: 3 }, versions: [...views[doc.id].versions, { ...views[doc.id].versions[0], version: 3, op: "restore" }], content: `${views[doc.id].content} (v${a.version})` }));
    const panel = await openArtifact(doc.title);
    await userEvent.click(await within(panel).findByRole("button", { name: L().previous }));
    await userEvent.click(await within(panel).findByRole("button", { name: new RegExp(L().restore) }));
    await waitFor(() => expect(commandCalls("artifact_restore")[0]?.args).toEqual({ id: doc.id, version: 1 }));
    expect(await within(panel).findByText(L().version(3, 3))).toBeInTheDocument();
  });

  test("editing a document saves it, and leaving with unsaved changes asks first", async () => {
    const doc = byKind("document");
    onCommand("artifact_save", (a: { content: string }) => ({ ...views[doc.id], content: a.content }));
    const panel = await openArtifact(doc.title);
    await userEvent.click(await within(panel).findByRole("button", { name: L().edit }));
    const box = within(panel).getByRole("textbox", { name: doc.title });
    await userEvent.type(box, " Sevgiyle.");
    expect(within(panel).getByText(L().unsaved)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: L().library }));
    const ask = await screen.findByRole("alertdialog");
    expect(ask).toHaveTextContent(L().discardTitle);
    await userEvent.click(within(ask).getByRole("button", { name: t.common.cancel }));
    await userEvent.click(within(panel).getByRole("textbox", { name: doc.title }));
    await userEvent.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(commandCalls("artifact_save")[0]?.args).toMatchObject({ id: doc.id }));
    expect(String(commandCalls("artifact_save")[0]?.args?.content)).toMatch(/Sevgiyle\.$/);
    await waitFor(() => expect(within(panel).queryByRole("textbox", { name: doc.title })).not.toBeInTheDocument());
  });

  test("a failed save keeps the draft and shows why", async () => {
    const doc = byKind("document");
    onCommand("artifact_save", () => {
      throw { code: "io", message: "Kaydedilemedi." };
    });
    const panel = await openArtifact(doc.title);
    await userEvent.click(await within(panel).findByRole("button", { name: L().edit }));
    await userEvent.type(within(panel).getByRole("textbox", { name: doc.title }), "!");
    await userEvent.click(within(panel).getByRole("button", { name: L().save }));
    expect(await within(panel).findByText("Kaydedilemedi.")).toBeInTheDocument();
    expect(within(panel).getByRole("textbox", { name: doc.title })).toBeInTheDocument();
  });

  test("a spreadsheet shows its cells and a presentation its slides, each with its own export formats", async () => {
    onCommand("artifact_export", "/Users/elif/Downloads/Alışveriş.xlsx");
    let panel = await openArtifact(byKind("sheet").title);
    expect(await within(panel).findByText("Ürün")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: L().download }));
    await userEvent.click(within(panel).getByRole("menuitem", { name: (n) => n.includes(L().formats.xlsx.title) }));
    await waitFor(() => expect(commandCalls("artifact_export")[0]?.args).toMatchObject({ format: "xlsx" }));
    expect(await within(panel).findByText(L().downloaded("/Users/elif/Downloads/Alışveriş.xlsx"))).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("radio", { name: L().source }));
    expect(within(panel).getByText(/Ürün,Adet,Fiyat,Tutar/)).toBeInTheDocument();
    document.body.innerHTML = "";
    panel = await openArtifact(byKind("slides").title);
    expect((await within(panel).findAllByText("Yaz planı")).length).toBeGreaterThan(0);
    expect(await within(panel).findByText(L().slides.of(1, 3))).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: L().slides.next }));
    expect(within(panel).getByText(L().slides.of(2, 3))).toBeInTheDocument();
  });

  test("deleting asks first and an artifact that disappears says so", async () => {
    const code = byKind("code");
    onCommand("artifact_delete", null);
    const panel = await openArtifact(code.title);
    await userEvent.click(await within(panel).findByRole("button", { name: L().delete }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(L().deleteTitle);
    await userEvent.click(within(confirm).getByRole("button", { name: L().delete }));
    await waitFor(() => expect(commandCalls("artifact_delete")[0]?.args).toEqual({ id: code.id }));
    await fire("artifact://changed", { id: code.id, version: 0, sessionId: null });
    await waitFor(() => expect(within(panel).queryByRole("button", { name: L().delete })).not.toBeInTheDocument());
  });

  test("an artifact that cannot be loaded shows the reason and a way back", async () => {
    onCommand("artifact_get", () => {
      throw { code: "io", message: "Parça okunamadı." };
    });
    const panel = await openArtifact(byKind("code").title);
    expect(await within(panel).findByText("Parça okunamadı.")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: new RegExp(L().back) }));
    expect(await within(panel).findByRole("searchbox", { name: L().search })).toBeInTheDocument();
  });

  test("closing the panel hides it", async () => {
    const panel = await openLibrary();
    await userEvent.click(within(panel).getByRole("button", { name: L().close }));
    await waitFor(() => expect(screen.queryByRole("region", { name: L().library })).not.toBeInTheDocument());
  });

  test("drawings, songs and written files open in their own view with copy, reveal and forget", async () => {
    const song = fixture("archive_item") as unknown as ArchiveItem;
    const drawingItem: ArchiveItem = { ...song, id: "da".repeat(16), kind: "drawing", category: "images", title: "Balonlar", path: "/data/d.png", width: 1280, height: 720, song: null, prompt: "hot air balloons", seed: 42 };
    const written: ArchiveItem = { ...base, id: "wr".repeat(16), side: "made", kind: "document", category: "documents", title: "rapor.md", written: true, path: "/Users/elif/rapor.md", missing: false };
    const items = [drawingItem, song, written];
    onCommands({
      archive_list: () => ({ ...fixture("archive_list"), items, total: items.length, offset: 0 }),
      archive_item: (a: { id: string }) => items.find((i) => i.id === a.id) ?? null,
      archive_save_copy: "/Users/elif/Downloads/kopya",
      archive_reveal: null,
      archive_file_forget: null,
      archive_text: "rapor metni",
    });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
    const D = t.archive.detail;
    const panel = await openLibrary();
    await userEvent.click(await within(panel).findByRole("button", { name: /Balonlar/ }));
    expect(await within(panel).findByText("hot air balloons")).toBeInTheDocument();
    expect(within(panel).getByText("42")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: new RegExp(D.saveCopy) }));
    expect(await within(panel).findByText(D.savedTo("/Users/elif/Downloads/kopya"))).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: new RegExp(D.reveal) }));
    await waitFor(() => expect(commandCalls("archive_reveal")[0]?.args).toEqual({ id: drawingItem.id }));
    await userEvent.click(within(panel).getByRole("button", { name: L().back }));
    await userEvent.click(await within(panel).findByRole("button", { name: new RegExp(song.title) }));
    expect(await within(panel).findByText(D.voice)).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: L().back }));
    await userEvent.click(await within(panel).findByRole("button", { name: /rapor\.md/ }));
    await userEvent.click(await within(panel).findByRole("button", { name: new RegExp(D.forget) }));
    await waitFor(() => expect(commandCalls("archive_file_forget")[0]?.args).toEqual({ id: written.id }));
  });

  test("a made piece that is gone says so and leads back", async () => {
    const song = fixture("archive_item") as unknown as ArchiveItem;
    onCommands({ archive_list: () => ({ ...fixture("archive_list"), items: [{ ...song, kind: "song" }], total: 1, offset: 0 }), archive_item: null });
    const panel = await openLibrary();
    await userEvent.click(await within(panel).findByRole("button", { name: new RegExp(song.title) }));
    expect(await within(panel).findByText(L().unavailable)).toBeInTheDocument();
  });
});

