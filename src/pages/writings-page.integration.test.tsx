import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { Profile, WritingDto, WritingInput } from "@/lib/api";
import { prefs } from "@/lib/utils";
import { commandCalls, onCommands } from "@/test/ipc";
import { NOW, writing } from "@/test/engram-fixtures";

import { WritingsPage } from "./writings-page";

const profile = { id: "prof1", displayName: "Ege", createdAt: 0, lastSignedInAt: null, birthDate: "1980-01-01", passwordChangeRequired: false, language: "tr", gender: "other" } as Profile;

const seed = () => [
  writing("w1", { title: "Anneme mektup", category: "mektup", writtenOn: "1999-04-02", createdAt: NOW - 3000 }),
  writing("w2", { title: null, category: "not", body: "\nAlışveriş listesi\nsüt", writtenOn: "2005", platform: "Notlar", createdAt: NOW - 2000, sourceKind: "text", sourceName: "liste.txt", sourceFormat: "Text" }),
  writing("w3", { title: "Şiir", category: "eser", writtenOn: null, createdAt: NOW - 1000 }),
];

function Harness({ initial = seed(), initialWritingId }: { initial?: WritingDto[]; initialWritingId?: string }) {
  const [list, setList] = useState(initial);
  return (
    <WritingsPage
      profile={profile}
      writings={list}
      initialWritingId={initialWritingId}
      photos={[]}
      onWritingSaved={(w) => setList((prev) => [...prev.filter((x) => x.id !== w.id), w])}
      onWritingRemoved={(id) => setList((prev) => prev.filter((x) => x.id !== id))}
      onPhotoAdded={() => undefined}
      onPhotoUpdated={() => undefined}
      onPhotoRemoved={() => undefined}
    />
  );
}

const aside = () => within(document.querySelector("aside")!);

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  onCommands({ import_formats: [{ label: "Text", extensions: ["txt"] }], specters_hidden: [] });
});
afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe.each(["tr", "en"] as const)("writings page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("lists newest first with headlines, searches and opens a writing", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(aside().getByText(t.writings.page.count(3))).toBeInTheDocument();
    const items = aside().getAllByRole("button").filter((b) => b.closest("li"));
    expect(items[0]).toHaveTextContent("Şiir");
    expect(items[0]).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("heading", { level: 2, name: "Şiir" })).toBeInTheDocument();
    expect(screen.queryByText(t.writings.page.newWriting)).not.toBeInTheDocument();
    expect(items[1]).toHaveTextContent("Alışveriş listesi");
    await user.type(aside().getByRole("searchbox"), "anneme");
    await waitFor(() => expect(aside().getByText(t.writings.page.countFiltered(1, 3))).toBeInTheDocument());
    await user.click(aside().getByText("Anneme mektup"));
    expect(screen.getByDisplayValue("Anneme mektup")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: new RegExp(t.writings.categories.mektup.label) })).toHaveAttribute("aria-checked", "true");
  });

  test("a new writing needs a category and text, then is created", async () => {
    onCommands({ create_writing: (args: unknown) => writing("w9", { ...(args as { input: WritingInput }).input, createdAt: NOW, updatedAt: NOW }) });
    const user = userEvent.setup();
    render(<Harness initial={[]} />);
    expect(aside().getByText(t.writings.page.empty)).toBeInTheDocument();
    const add = screen.getByRole("button", { name: t.writings.editor.addWriting });
    expect(add).toBeDisabled();
    await user.type(screen.getByLabelText(t.writings.editor.bodyLabel), "Bugün yağmur yağdı.");
    expect(add).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: new RegExp(t.writings.categories.not.label) }));
    await user.click(screen.getByRole("radio", { name: t.writings.editor.dateModes.year }));
    await user.selectOptions(screen.getByLabelText(t.writings.editor.year), "2001");
    await user.click(screen.getByRole("button", { name: t.writings.editor.addLink }));
    await user.type(screen.getByLabelText(t.writings.editor.linkN(1)), "not a link");
    expect(add).toBeDisabled();
    await user.clear(screen.getByLabelText(t.writings.editor.linkN(1)));
    await user.type(screen.getByLabelText(t.writings.editor.linkN(1)), "https://blog.example.com/yazi");
    expect(add).toBeEnabled();
    await user.click(add);
    await waitFor(() => expect(commandCalls("create_writing")).toHaveLength(1));
    expect((commandCalls("create_writing")[0]?.args as { input: WritingInput }).input).toMatchObject({ category: "not", writtenOn: "2001", body: "Bugün yağmur yağdı.", links: ["https://blog.example.com/yazi"] });
    expect(await aside().findByText(t.writings.page.count(1))).toBeInTheDocument();
  });
});

describe("writing editor", () => {
  test("an unsaved edit is kept as a draft and restored", async () => {
    setDeviceLanguage("en");
    const user = userEvent.setup();
    const { unmount } = render(<Harness initialWritingId="w3" />);
    const title = screen.getByDisplayValue("Şiir");
    await user.type(title, " II");
    unmount();
    expect(JSON.parse(prefs.get("blackshard.writings.draft.prof1.w3") ?? "{}").title).toBe("Şiir II");
    render(<Harness initialWritingId="w3" />);
    expect(screen.getByText(t.writings.editor.draftRestored)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Şiir II")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.cancel }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.writings.editor.discard }));
    expect(screen.getByDisplayValue("Şiir")).toBeInTheDocument();
    await waitFor(() => expect(prefs.get("blackshard.writings.draft.prof1.w3")).toBeNull());
  });

  test("saving an edit updates it, a failure is shown, deleting removes it", async () => {
    setDeviceLanguage("en");
    let fail = true;
    onCommands({
      update_writing: (args: unknown) => {
        if (fail) throw { message: "disk full" };
        return writing("w3", { ...(args as { input: WritingInput }).input, updatedAt: NOW + 1 });
      },
      delete_writing: null,
    });
    const user = userEvent.setup();
    render(<Harness initialWritingId="w3" />);
    await user.type(screen.getByLabelText(t.writings.editor.bodyLabel), " son");
    await user.keyboard("{Control>}s{/Control}");
    expect(await screen.findByText("disk full")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(screen.getAllByText(new RegExp(t.writings.editor.allSaved)).length).toBeGreaterThan(0));
    await user.click(screen.getByText(t.writings.editor.deleteTitle).closest("div.border-t")!.querySelector("button")!);
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.writings.editor.deleteForever }));
    await waitFor(() => expect(aside().getByText(t.writings.page.count(2))).toBeInTheDocument());
  });

  test("a file import fills an empty writing and suggests its title", async () => {
    setDeviceLanguage("en");
    onCommands({ extract_file: { text: "Dosyadaki metin", kind: "text", format: "Text", fileName: "gunluk_1999.txt" } });
    const user = userEvent.setup();
    render(<Harness initial={[]} />);
    await user.upload(screen.getByLabelText(t.writings.editor.fileToImport), new File(["x"], "gunluk_1999.txt", { type: "text/plain" }));
    expect(await screen.findByDisplayValue("Dosyadaki metin")).toBeInTheDocument();
    expect(screen.getByDisplayValue("gunluk 1999")).toBeInTheDocument();
  });

  test("filters by category and origin and survive a reload", async () => {
    setDeviceLanguage("en");
    prefs.set("blackshard.writings.view.prof1", JSON.stringify({ category: "not", origin: "text", sort: "title", from: "nope" }));
    render(<Harness />);
    expect(aside().getByText(t.writings.page.countFiltered(1, 3))).toBeInTheDocument();
    expect(aside().getByText("Alışveriş listesi")).toBeInTheDocument();
  });
});
