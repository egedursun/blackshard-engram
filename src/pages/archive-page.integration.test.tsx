import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ArchiveItem, ArchiveQuery } from "@/lib/api";
import { ArchivePage } from "@/pages/archive-page";
import { displayName } from "@/lib/human-text";
import { archiveOpenKey, archiveViewKey } from "@/pages/archive/archive-view";
import { PROFILE_ID, fire, fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

type Listing = ReturnType<typeof fixture<"archive_list">>;

const base = fixture("archive_list");
const sentItems = base.items as ArchiveItem[];
const byTitle = (title: string) => sentItems.find((i) => i.title === title)!;

function made(over: Partial<ArchiveItem>): ArchiveItem {
  return { ...sentItems[0], side: "made", speaker: null, speakerName: null, source: "chat", kind: "document", category: "documents", version: 2, lines: 12, ...over } as ArchiveItem;
}

function listing(items: ArchiveItem[], over: Partial<Listing> = {}, offset = 0): Listing {
  return { ...base, items, total: items.length, offset, ...over } as Listing;
}

function serve(sent: ArchiveItem[], madeItems: ArchiveItem[] = [], extra: Partial<Listing> = {}) {
  onCommand("archive_list", (a: { query: ArchiveQuery }) => {
    const asked = a.query;
    const all = asked.side === "sent" ? sent.length : madeItems.length;
    const q = { ...asked, offset: all > 0 && asked.offset >= all ? Math.floor((all - 1) / asked.limit) * asked.limit : asked.offset };
    let list = q.side === "sent" ? sent : madeItems;
    if (q.category !== "all") list = list.filter((i) => i.category === q.category);
    if (q.query) list = list.filter((i) => i.title.toLowerCase().includes(q.query.toLowerCase()));
    if (q.speaker) list = list.filter((i) => i.speaker === q.speaker);
    const counts = { ...base.counts, sent: { ...base.counts.sent, all: sent.length }, made: { ...base.counts.made, all: madeItems.length } };
    return { ...listing(list.slice(q.offset, q.offset + q.limit), extra, q.offset), total: list.length, counts };
  });
}

function renderPage(onOpenChat = vi.fn()) {
  render(<ArchivePage profileId={PROFILE_ID} onOpenChat={onOpenChat} />);
  return onOpenChat;
}

async function openCard(title: string) {
  await userEvent.click(await screen.findByRole("button", { name: t.archive.card.open(title) }));
  return screen.findByRole("dialog");
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
  installBackend({ archive_unmoved: { count: 0, folders: [] } });
});

describe("archive page", () => {
  test(
    "lists what was sent with counts, the listening note and a page range",
    inLanguages(async () => {
      serve(sentItems);
      const view = render(<ArchivePage profileId={PROFILE_ID} onOpenChat={() => undefined} />);
      expect(await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") })).toBeInTheDocument();
      expect(screen.getByText(new RegExp(t.archive.count(10)))).toBeInTheDocument();
      expect(screen.getByText(t.archive.listening(1))).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: new RegExp(t.archive.sides.sent) })).toHaveAttribute("aria-selected", "true");
      view.unmount();
    }),
  );

  test("switching to what the clone made asks for that side and shows its empty state", async () => {
    serve(sentItems, []);
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
    await userEvent.click(screen.getByRole("tab", { name: new RegExp(t.archive.sides.made) }));
    expect(await screen.findByText(t.archive.empty.made.title)).toBeInTheDocument();
    expect(commandCalls("archive_list").at(-1)?.args).toMatchObject({ query: { side: "made", category: "all", offset: 0 } });
    expect(JSON.parse(localStorage.getItem(archiveViewKey(PROFILE_ID))!)).toMatchObject({ side: "made" });
  });

  test("a piece the clone wrote opens its writing; a file it made does not offer that", async () => {
    const piece = made({ id: "a1".repeat(16), title: "Deniz'e mektup", written: false, version: 2 });
    const file = made({ id: "b2".repeat(16), title: "rota.md", written: true, version: null, lines: null });
    serve(sentItems, [piece, file]);
    onCommand("archive_text", "Sevgili Deniz");
    const onOpenWriting = vi.fn();
    render(<ArchivePage profileId={PROFILE_ID} onOpenChat={() => undefined} onOpenWriting={onOpenWriting} />);
    await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
    await userEvent.click(screen.getByRole("tab", { name: new RegExp(t.archive.sides.made) }));
    const dialog = await openCard("Deniz'e mektup");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(t.archive.detail.openWriting) }));
    expect(onOpenWriting).toHaveBeenCalledWith("a1".repeat(16));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const other = await openCard("rota.md");
    expect(within(other).queryByRole("button", { name: new RegExp(t.archive.detail.openWriting) })).not.toBeInTheDocument();
  });

  test("a category with nothing in it says so", async () => {
    serve(sentItems.filter((i) => i.category !== "videos"));
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
    await userEvent.click(screen.getByRole("radio", { name: new RegExp(t.archive.categories.videos) }));
    expect(await screen.findByText(t.archive.empty.category(t.archive.categories.videos))).toBeInTheDocument();
  });

  test("a search with no match can be cleared back to the full list", async () => {
    serve(sentItems);
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
    await userEvent.type(screen.getByRole("searchbox", { name: t.archive.searchLabel }), "yokböyle");
    expect(await screen.findByText(t.ui.noResults.searched(t.common.nouns.item))).toBeInTheDocument();
    expect(screen.getByText(t.ui.noResults.total(sentItems.length, t.common.nouns.item))).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: t.ui.noResults.clearSearch }).at(-1)!);
    expect(await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") })).toBeInTheDocument();
  });

  test("person, source, sort and page size filters are sent to the backend and remembered", async () => {
    serve([...sentItems, ...Array.from({ length: 13 }, (_, i) => ({ ...sentItems[0], id: `${i}`.padStart(32, "f"), title: `ek-${i}.md`, speaker: base.speakers[0] }) as ArchiveItem)]);
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
    await userEvent.click(screen.getByRole("button", { name: t.archive.filters }));
    await userEvent.click(screen.getByRole("button", { name: t.archive.person.label }));
    const speakerLabel = displayName(((base as { names?: Record<string, string> }).names ?? {})[base.speakers[0]], base.speakers[0]);
    await userEvent.click(await screen.findByRole("option", { name: new RegExp(`^${speakerLabel}`) }));
    await waitFor(() => expect(commandCalls("archive_list").at(-1)?.args).toMatchObject({ query: { speaker: base.speakers[0], unnamed: false } }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: t.archive.source.label }), "api");
    await waitFor(() => expect(commandCalls("archive_list").at(-1)?.args).toMatchObject({ query: { source: "api" } }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: t.archive.sortLabel }), "largest");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: t.archive.perPage }), "48");
    await waitFor(() => expect(commandCalls("archive_list").at(-1)?.args).toMatchObject({ query: { sort: "largest", limit: 48, offset: 0 } }));
    expect(JSON.parse(localStorage.getItem(archiveViewKey(PROFILE_ID))!)).toMatchObject({ person: base.speakers[0], source: "api", sort: "largest", pageSize: 48 });
  });

  test("the page size control shows only when the results fill more than the smallest page", async () => {
    serve(sentItems.slice(0, 3));
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open(sentItems[0].title) });
    expect(screen.queryByRole("combobox", { name: t.archive.perPage })).not.toBeInTheDocument();
  });

  test("text tiles preview their first lines, code keeps its indentation", async () => {
    serve([{ ...sentItems[0], id: "c".repeat(32), kind: "document", category: "code", title: "hesap.py", head: "def topla(a, b):\n    return a + b", heard: null, excerpt: null } as ArchiveItem]);
    renderPage();
    const button = await screen.findByRole("button", { name: t.archive.card.open("hesap.py") });
    const preview = within(button).getByText(/def topla/);
    expect(preview.textContent).toBe("def topla(a, b):\n    return a + b");
    expect(preview.className).toMatch(/whitespace-pre(?!-)/);
  });

  test("a remembered view that is broken falls back to the defaults", async () => {
    serve(sentItems);
    localStorage.setItem(archiveViewKey(PROFILE_ID), "{bozuk");
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
    expect(commandCalls("archive_list")[0]?.args).toMatchObject({ query: { side: "sent", category: "all", sort: "newest", limit: 24, offset: 0 } });
  });

  test("while the first page loads no count reads zero", async () => {
    onCommand("archive_list", () => new Promise(() => undefined));
    renderPage();
    expect((await screen.findAllByRole("status", { name: t.common.loading })).length).toBeGreaterThan(2);
    expect(within(screen.getByRole("tablist", { name: t.archive.sidesLabel })).queryByText("0")).not.toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: t.archive.categoriesLabel })).queryByText("0")).not.toBeInTheDocument();
    const grid = screen.getAllByRole("status", { name: t.common.loading }).find((el) => el.tagName === "UL");
    expect(grid?.children).toHaveLength(8);
  });

  test("a failed first load explains itself and retries", async () => {
    let fail = true;
    onCommand("archive_list", () => {
      if (fail) throw { code: "io", message: "Arşiv okunamadı." };
      return listing(sentItems);
    });
    renderPage();
    expect(await screen.findByText("Arşiv okunamadı.")).toBeInTheDocument();
    expect(screen.getByText(t.archive.loadFailed)).toBeInTheDocument();
    expect(screen.getAllByText(t.ui.loadError.valueUnknown).length).toBeGreaterThan(0);
    expect(within(screen.getByRole("tablist", { name: t.archive.sidesLabel })).queryByText("0")).not.toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: new RegExp(t.archive.retry) }));
    expect(await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") })).toBeInTheDocument();
  });

  test("a failed refresh keeps the list and offers another try", async () => {
    let fail = false;
    onCommand("archive_list", () => {
      if (fail) throw { code: "io", message: "x" };
      return listing(sentItems);
    });
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
    fail = true;
    await userEvent.click(screen.getByRole("radio", { name: new RegExp(t.archive.categories.documents) }));
    expect(await screen.findByRole("button", { name: new RegExp(t.archive.refreshFailed) })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.archive.card.open("Proje notları.md") })).toBeInTheDocument();
  });

  test("files that could not be moved are listed on the sent side", async () => {
    serve(sentItems);
    onCommand("archive_unmoved", { count: 2, folders: ["/Users/elif/Eski/ekler"] });
    renderPage();
    expect(await screen.findByText(new RegExp(t.archive.unmoved(2).slice(0, 20)))).toBeInTheDocument();
    expect(screen.getByText("/Users/elif/Eski/ekler")).toBeInTheDocument();
  });

  test("many items are split into pages and the next page asks with an offset", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...sentItems[0], id: i.toString(16).padStart(32, "0"), title: `Belge ${i + 1}.md` }));
    serve(many);
    renderPage();
    await screen.findByRole("button", { name: t.archive.card.open("Belge 1.md") });
    await userEvent.click(within(screen.getByRole("navigation", { name: t.ui.pagination.label })).getByRole("button", { name: "2" }));
    expect(await screen.findByRole("button", { name: t.archive.card.open("Belge 25.md") })).toBeInTheDocument();
    expect(commandCalls("archive_list").at(-1)?.args).toMatchObject({ query: { offset: 24, limit: 24 } });
    await new Promise((r) => setTimeout(r, 50));
    expect(within(screen.getByRole("navigation", { name: t.ui.pagination.label })).getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page");
  });

  test("a remembered page past the end lands on the last page the backend returns", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ ...sentItems[0], id: i.toString(16).padStart(32, "0"), title: `Belge ${i + 1}.md` }));
    serve(many);
    localStorage.setItem(archiveViewKey(PROFILE_ID), JSON.stringify({ page: 5 }));
    renderPage();
    expect(await screen.findByRole("button", { name: t.archive.card.open("Belge 30.md") })).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByRole("navigation", { name: t.ui.pagination.label })).getByRole("button", { name: "2" })).toHaveAttribute("aria-current", "page"));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(archiveViewKey(PROFILE_ID))!)).toMatchObject({ page: 2 }));
    expect(commandCalls("archive_list").map((c) => (c.args as { query: ArchiveQuery }).query.offset)).toEqual([96, 24]);
  });

  test("a change in the archive refreshes the list quietly", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      serve(sentItems);
      renderPage();
      await screen.findByRole("button", { name: t.archive.card.open("Proje notları.md") });
      const before = commandCalls("archive_list").length;
      await fire("agent://changed", null);
      await vi.advanceTimersByTimeAsync(300);
      await waitFor(() => expect(commandCalls("archive_list").length).toBe(before + 1));
    } finally {
      vi.useRealTimers();
    }
  });

  test("an item asked for from elsewhere opens on arrival", async () => {
    serve(sentItems);
    const item = byTitle("Proje notları.md");
    localStorage.setItem(archiveOpenKey(PROFILE_ID), item.id);
    onCommands({ archive_item: item, archive_text: "# Proje\nToplantı perşembe." });
    renderPage();
    const dialog = await screen.findByRole("dialog", {}, { timeout: 4000 });
    expect(await within(dialog).findByText(/Toplantı perşembe/, {}, { timeout: 4000 })).toBeInTheDocument();
    expect(localStorage.getItem(archiveOpenKey(PROFILE_ID))).toBeNull();
  });
});

describe("archive detail", () => {
  test(
    "a sent document shows its text, who sent it and can go to its chat",
    inLanguages(async () => {
      serve(sentItems);
      onCommand("archive_text", "Teklif metni burada.");
      const onOpenChat = vi.fn();
      const view = render(<ArchivePage profileId={PROFILE_ID} onOpenChat={onOpenChat} />);
      const dialog = await openCard("Mimari Hizmet Teklifi Şablon.md");
      expect(await within(dialog).findByText("Teklif metni burada.")).toBeInTheDocument();
      expect(within(dialog).getAllByText("Deniz Leyla Aksu").length).toBeGreaterThan(0);
      await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(t.archive.detail.openChat) }));
      expect(onOpenChat).toHaveBeenCalledWith("c".repeat(32));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      view.unmount();
    }),
  );

  test("a document without readable text says so, and a failed read says that", async () => {
    serve(sentItems);
    onCommand("archive_text", "   ");
    renderPage();
    let dialog = await openCard("Proje notları.md");
    expect(await within(dialog).findByText(t.archive.detail.noText)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    onCommand("archive_text", () => {
      throw { code: "io", message: "x" };
    });
    dialog = await openCard("Kira sözleşmesi.pdf");
    expect(await within(dialog).findByText(t.archive.detail.loadFailed)).toBeInTheDocument();
  });

  test("deleting a sent file asks first, removes it and closes", async () => {
    serve(sentItems);
    onCommands({ archive_text: "metin", agent_memory_remove: null });
    renderPage();
    const dialog = await openCard("Proje notları.md");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(`^${t.archive.detail.delete}$`) }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(t.archive.detail.confirmTitle.sent);
    await userEvent.click(within(confirm).getByRole("button", { name: t.archive.detail.deleteForever }));
    await waitFor(() => expect(commandCalls("agent_memory_remove")[0]?.args).toMatchObject({ id: byTitle("Proje notları.md").id }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("a failed delete keeps the dialog open with the reason", async () => {
    serve(sentItems);
    onCommands({
      archive_text: "metin",
      agent_memory_remove: () => {
        throw { code: "io", message: "Dosya kilitli." };
      },
    });
    renderPage();
    const dialog = await openCard("Proje notları.md");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(`^${t.archive.detail.delete}$`) }));
    const confirm = await screen.findByRole("alertdialog");
    await userEvent.click(within(confirm).getByRole("button", { name: t.archive.detail.deleteForever }));
    expect(await within(confirm).findByText("Dosya kilitli.")).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBe(confirm);
    expect(within(confirm).getByRole("button", { name: t.archive.detail.deleteForever })).toBeEnabled();
    expect(dialog).toBeInTheDocument();
  });

  test("saving a copy reports where it went", async () => {
    serve(sentItems);
    onCommands({ archive_text: "metin", archive_save_copy: "/Users/elif/Downloads/Proje notları.md" });
    renderPage();
    const dialog = await openCard("Proje notları.md");
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(t.archive.detail.saveCopy) }));
    expect(await within(dialog).findByText(t.archive.detail.savedTo("/Users/elif/Downloads/Proje notları.md"))).toBeInTheDocument();
  });

  test("a heard recording shows the transcript with speakers and seeks from a line", async () => {
    serve(sentItems.map((i) => (i.title === "sesli-not-kapadokya.m4a" ? { ...i, path: "/data/archive/sesli-not-kapadokya.m4a" } : i)));
    const transcript = ["Language: tr · speakers: 2", "[0:00–0:04] Speaker 1: Kapadokya'ya", "[0:04–0:06] Speaker 1: haziranda gidelim.", "[0:10–0:14] Speaker 2: Olur, biletlere bakarım.", "No speech: 0:06–0:10, 0:14–0:15."].join("\n");
    onCommand("archive_text", transcript);
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    renderPage();
    const dialog = await openCard("sesli-not-kapadokya.m4a");
    expect(await within(dialog).findByText("Kapadokya'ya haziranda gidelim.")).toBeInTheDocument();
    expect(within(dialog).getByText("Olur, biletlere bakarım.")).toBeInTheDocument();
    expect(within(dialog).getByText(t.archive.detail.speakers(2), { exact: false })).toBeInTheDocument();
    expect(within(dialog).getByText(t.archive.detail.speaker("2"))).toBeInTheDocument();
    expect(within(dialog).getByLabelText(new RegExp(t.archive.detail.quietLabel))).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: t.archive.detail.playFrom("00:10") }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  test("recordings still being heard, or that failed, say so", async () => {
    serve(sentItems);
    renderPage();
    let dialog = await openCard("doğum günü.mp4");
    expect(within(dialog).getByText(t.archive.detail.pendingBody)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    dialog = await openCard("telefon-kaydı.mp3");
    expect(within(dialog).getByText(t.archive.detail.failedBody)).toBeInTheDocument();
  });

  test("a made piece loads its content and can be exported", async () => {
    const letter = made({ id: "f".repeat(32), title: "Anneme mektup", kind: "document", category: "documents" });
    serve([], [letter]);
    onCommands({ artifact_get: { artifact: {}, content: "Sevgili annem, bu yaz seni görmeye geleceğim.", versions: [] }, artifact_export: "/Users/elif/Downloads/Anneme mektup.md" });
    localStorage.setItem(archiveViewKey(PROFILE_ID), JSON.stringify({ side: "made" }));
    renderPage();
    const dialog = await openCard("Anneme mektup");
    expect(await within(dialog).findByText(/Sevgili annem/)).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole("button", { name: new RegExp(t.archive.detail.export) }));
    expect(await within(dialog).findByText(t.archive.detail.savedTo("/Users/elif/Downloads/Anneme mektup.md"))).toBeInTheDocument();
  });

  test("a missing file says it is gone and offers no copy", async () => {
    const gone = { ...byTitle("Kira sözleşmesi.pdf"), missing: true };
    serve([gone]);
    renderPage();
    const dialog = await openCard("Kira sözleşmesi.pdf");
    expect(within(dialog).getByText(t.archive.detail.missing)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: new RegExp(t.archive.detail.saveCopy) })).not.toBeInTheDocument();
  });
});
