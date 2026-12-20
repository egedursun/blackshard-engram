import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { MemoryDto, Profile } from "@/lib/api";
import { whenLabel, whenTitle } from "@/lib/memory-when";
import { prefs } from "@/lib/utils";
import { commandCalls, onCommands } from "@/test/ipc";
import { NOW, memory } from "@/test/engram-fixtures";

import { MemoriesPage } from "./memories-page";

const A = "a".repeat(32);
const B = "b".repeat(32);
const C = "c".repeat(32);

const profile = (birthDate: string | null = "1990-06-15") => ({ id: "prof1", displayName: "Ege", createdAt: 0, lastSignedInAt: null, birthDate, passwordChangeRequired: false, language: "tr", gender: "other" }) as Profile;

const seed = () => [
  memory(A, { when: "2003-07", dateFrom: "2003-07-01", dateTo: "2003-07-31", editedText: "Denize ilk kez o yaz girdim." }),
  memory(B, { when: "1998", precision: "year", dateFrom: "1998-01-01", dateTo: "1998-12-31", editedText: "Okula başladığım yıl." }),
  memory(C, { when: "2010-05-04", precision: "day", dateFrom: "2010-05-04", dateTo: "2010-05-04", editedText: "Mezuniyet günü.", hasAudio: true, status: "recorded", rawText: null }),
];

function Harness({ initial = seed(), birthDate, onOpenAccount = vi.fn() }: { initial?: MemoryDto[]; birthDate?: string | null; onOpenAccount?: () => void }) {
  const [memories, setMemories] = useState(initial);
  return (
    <MemoriesPage
      profile={profile(birthDate === undefined ? "1990-06-15" : birthDate)}
      modelReady
      onOpenAccount={onOpenAccount}
      memories={memories}
      onMemoryChange={(id, dto) => setMemories((prev) => (dto ? [...prev.filter((m) => m.id !== id), dto] : prev.filter((m) => m.id !== id)))}
      photos={[]}
      onBusyChange={() => undefined}
      onPhotoAdded={() => undefined}
      onPhotoUpdated={() => undefined}
      onPhotoRemoved={() => undefined}
    />
  );
}

const list = () => within(document.querySelector("aside")!);
const editor = () => within(screen.getByText(t.memories.page.changeWhen).closest("header")!);
const title = () => editor().getByRole("heading", { level: 2 });

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  onCommands({ import_formats: [], specters_hidden: [], recording_file: null, recording_peaks: [] });
});
afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe.each(["tr", "en"] as const)("memories page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("lists memories newest first, searches and opens one", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByText(t.memories.page.count(3))).toBeInTheDocument();
    const rows = list().getAllByRole("button").filter((b) => b.closest("li"));
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining(whenLabel("2010-05-04")), expect.stringContaining(whenLabel("2003-07")), expect.stringContaining(whenLabel("1998"))]);
    await user.type(list().getByRole("searchbox"), "denize");
    await waitFor(() => expect(screen.getByText(t.memories.page.countFiltered(1, 3))).toBeInTheDocument());
    await user.click(list().getByText("Denize ilk kez o yaz girdim."));
    expect(title()).toHaveTextContent(whenLabel("2003-07"));
    expect(screen.getByDisplayValue("Denize ilk kez o yaz girdim.")).toBeInTheDocument();
    await user.clear(list().getByRole("searchbox"));
    await user.type(list().getByRole("searchbox"), "yokböyle");
    expect(await screen.findByText(t.ui.noResults.searched(t.common.nouns.memory))).toBeInTheDocument();
    expect(screen.getByText(t.ui.noResults.total(3, t.common.nouns.memory))).toBeInTheDocument();
    await user.click(list().getAllByRole("button", { name: t.ui.noResults.clearSearch }).at(-1)!);
    await waitFor(() => expect(screen.getByText(t.memories.page.count(3))).toBeInTheDocument());
  });

  test("moves between earlier and later memories in time order", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(list().getByText("Okula başladığım yıl."));
    expect(editor().getByRole("button", { name: t.memories.page.previousMemory })).toBeDisabled();
    await user.click(editor().getByRole("button", { name: t.memories.page.nextMemory }));
    expect(title()).toHaveTextContent(whenLabel("2003-07"));
    await user.click(editor().getByRole("button", { name: t.memories.page.nextMemory }));
    expect(title()).toHaveTextContent(whenTitle("2010-05-04"));
    expect(editor().getByRole("button", { name: t.memories.page.nextMemory })).toBeDisabled();
    await user.click(editor().getByRole("button", { name: t.memories.page.previousMemory }));
    expect(title()).toHaveTextContent(whenLabel("2003-07"));
  });
});

describe("new memories and their time", () => {
  test("a new memory starts today and is saved under the chosen time", async () => {
    setDeviceLanguage("en");
    onCommands({ memory_save_text: (args: unknown) => memory((args as { memoryId: string }).memoryId, { when: (args as { when: string }).when, editedText: (args as { text: string }).text }) });
    const user = userEvent.setup();
    render(<Harness initial={[]} />);
    expect(screen.getByText(t.memories.page.empty)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(t.memories.page.today))).toBeInTheDocument();
    await user.click(editor().getByRole("button", { name: t.memories.page.changeWhen }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: t.memories.when.precisions.year }));
    await user.selectOptions(within(dialog).getByLabelText(t.memories.when.yearLabel), "2003");
    await user.click(within(dialog).getByRole("button", { name: t.memories.when.apply }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(title()).toHaveTextContent("2003");
    await user.type(screen.getByPlaceholderText(t.memories.entry.textPlaceholder), "Yeni anı");
    await user.click(screen.getByRole("button", { name: t.questions.entry.text.save }));
    await screen.findByText(t.memories.page.count(1));
    const args = commandCalls("memory_save_text")[0]?.args as { memoryId: string; when: string };
    expect(args.when).toBe("2003");
    expect(args.memoryId).toMatch(/^[0-9a-f]{32}$/);
    await user.click(list().getByRole("button", { name: `${t.common.add} · ${t.memories.page.newMemory}` }));
    expect(screen.getByText(new RegExp(t.memories.page.today))).toBeInTheDocument();
  });

  test("changing the time of a saved memory goes to the backend and errors stay in the dialog", async () => {
    setDeviceLanguage("en");
    let fail = true;
    onCommands({
      memory_set_when: (args: unknown) => {
        if (fail) throw { code: "validation", message: "Before your birth" };
        return memory(A, { when: (args as { when: string }).when, precision: "age", dateFrom: "2000-06-15", dateTo: "2001-06-14", editedText: "Denize ilk kez o yaz girdim." });
      },
    });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(list().getByText("Denize ilk kez o yaz girdim."));
    await user.click(editor().getByRole("button", { name: t.memories.page.changeWhen }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: t.memories.when.precisions.age }));
    await user.click(within(dialog).getByRole("button", { name: t.memories.when.apply }));
    expect(await within(dialog).findByText("Before your birth")).toBeInTheDocument();
    fail = false;
    await user.click(within(dialog).getByRole("button", { name: t.memories.when.apply }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(commandCalls("memory_set_when").at(-1)?.args).toEqual({ memoryId: A, when: "age:13" });
    expect(title()).toHaveTextContent(whenLabel("age:13"));
  });

  test("without a birth date the editor points to the account page", async () => {
    setDeviceLanguage("tr");
    const onOpenAccount = vi.fn();
    const user = userEvent.setup();
    render(<Harness initial={[]} birthDate={null} onOpenAccount={onOpenAccount} />);
    expect(screen.getByText(t.memories.page.noBirthTitle)).toBeInTheDocument();
    expect(list().getByRole("button", { name: `${t.common.add} · ${t.memories.page.newMemory}` })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: t.memories.page.goToAccount }));
    expect(onOpenAccount).toHaveBeenCalled();
  });

  test("the list view, selection and pending memory survive a reload; broken saved state is ignored", () => {
    setDeviceLanguage("en");
    prefs.set("blackshard.memories.view.prof1", JSON.stringify({ query: "okula", from: "bad", to: "1999-12-31", sort: "oldest" }));
    prefs.set("blackshard.memories.selected.prof1", JSON.stringify(B));
    render(<Harness />);
    expect(screen.getByText(t.memories.page.countFiltered(1, 3))).toBeInTheDocument();
    expect(title()).toHaveTextContent("1998");
  });

  test("more than one page of memories is paged", async () => {
    setDeviceLanguage("en");
    const many = Array.from({ length: 45 }, (_, i) => memory(i.toString(16).padStart(32, "0"), { when: String(1991 + (i % 30)), precision: "year", dateFrom: `${1991 + (i % 30)}-01-01`, dateTo: `${1991 + (i % 30)}-12-31`, editedText: `anı ${i}` }));
    const user = userEvent.setup();
    render(<Harness initial={many} />);
    const before = list().getAllByRole("listitem").length;
    expect(before).toBe(40);
    await user.click(list().getByRole("button", { name: t.ui.pagination.next }));
    await waitFor(() => expect(list().getAllByRole("listitem")).toHaveLength(5));
  });
});
