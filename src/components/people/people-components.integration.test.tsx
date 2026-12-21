import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import { EMPTY_PERSON } from "@/lib/people";
import { commandCalls, onCommands } from "@/test/ipc";
import { person, searchablePeople } from "@/test/engram-fixtures";

import { VcardImportDialog } from "./vcard-import-dialog";
import { PersonPicker } from "./person-combobox";
import { AnecdoteDialog } from "./anecdote-dialog";

afterEach(() => setDeviceLanguage("tr"));

const candidate = (index: number, name: string, existing: { id: string; name: string } | null = null) => ({
  index,
  person: { ...EMPTY_PERSON, name, contacts: [{ kind: "phone" as const, label: null, value: `0555 000 0${index}` }], dates: index === 0 ? [{ label: "Doğum günü", year: null, month: 1, day: 2 }] : [] },
  thumbnail: null,
  existing,
});

describe.each(["tr", "en"] as const)("vCard import (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("reads a file, preselects new people and imports the choice", async () => {
    onCommands({
      vcard_read: { token: "tok", candidates: [candidate(0, "Zeynep Kaya"), candidate(1, "Ayşe Yılmaz", { id: "p1", name: "Ayşe Yılmaz" }), candidate(2, "Can Er")] },
      vcard_import: { created: 2, merged: 1, photos: 0, failed: 1 },
      vcard_discard: null,
    });
    const onImported = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<VcardImportDialog open onOpenChange={() => undefined} onImported={onImported} />);
    const dialog = screen.getByRole("dialog");
    await user.upload(dialog.querySelector<HTMLInputElement>("input[type=file]")!, new File(["BEGIN:VCARD"], "contacts.vcf", { type: "text/vcard" }));
    expect(await within(dialog).findByText(t.people.vcard.selected(2, 3))).toBeInTheDocument();
    expect(within(dialog).getByText(t.people.vcard.exists("Ayşe Yılmaz"))).toBeInTheDocument();
    await user.click(within(dialog).getByRole("checkbox", { name: "Ayşe Yılmaz" }));
    await user.click(within(dialog).getByRole("button", { name: t.people.vcard.mergeAsNew }));
    await user.click(within(dialog).getByRole("radio", { name: new RegExp(t.people.vcard.filters.existing) }));
    expect(within(dialog).queryByText("Zeynep Kaya")).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: new RegExp(t.people.vcard.filters.all) }));
    await user.type(within(dialog).getByRole("searchbox"), "000 02");
    await waitFor(() => expect(within(dialog).queryByText("Zeynep Kaya")).not.toBeInTheDocument());
    await user.clear(within(dialog).getByRole("searchbox"));
    await user.click(within(dialog).getByRole("button", { name: t.people.vcard.import(3) }));
    expect(await within(dialog).findByText(t.people.vcard.done(2, 1, 0))).toBeInTheDocument();
    expect(within(dialog).getByText(t.people.vcard.failed(1))).toBeInTheDocument();
    expect(commandCalls("vcard_import")[0]?.args).toEqual({ token: "tok", picks: [{ index: 0, mergeInto: null }, { index: 1, mergeInto: null }, { index: 2, mergeInto: null }] });
    expect(onImported).toHaveBeenCalledWith({ created: 2, merged: 1, photos: 0, failed: 1 });
    rerender(<VcardImportDialog open={false} onOpenChange={() => undefined} onImported={onImported} />);
    expect(commandCalls("vcard_discard")).toHaveLength(0);
  });
});

describe("vCard import edges", () => {
  test("closing before importing discards the read file, a read error is shown", async () => {
    setDeviceLanguage("en");
    onCommands({ vcard_read: { token: "tok2", candidates: [candidate(1, "Ayşe", { id: "p1", name: "Ayşe" })] }, vcard_discard: null });
    const user = userEvent.setup();
    const { rerender } = render(<VcardImportDialog open onOpenChange={() => undefined} onImported={vi.fn()} />);
    const input = () => screen.getByRole("dialog").querySelector<HTMLInputElement>("input[type=file]")!;
    await user.upload(input(), new File(["x"], "a.vcf"));
    expect(await screen.findByText(t.people.vcard.selected(0, 1))).toBeInTheDocument();
    const toggle = screen.getAllByRole("checkbox")[0];
    await user.click(toggle);
    expect(screen.getByText(t.people.vcard.selected(1, 1))).toBeInTheDocument();
    await user.click(screen.getAllByRole("checkbox")[0]);
    rerender(<VcardImportDialog open={false} onOpenChange={() => undefined} onImported={vi.fn()} />);
    expect(commandCalls("vcard_discard")[0]?.args).toEqual({ token: "tok2" });
    onCommands({ vcard_read: () => Promise.reject({ message: "Not a vCard" }) });
    rerender(<VcardImportDialog open onOpenChange={() => undefined} onImported={vi.fn()} />);
    await user.upload(input(), new File(["x"], "b.vcf"));
    expect(await screen.findByText("Not a vCard")).toBeInTheDocument();
  });
});

describe("person search", () => {
  test("finds people by folded name and creates a new one from the query", async () => {
    setDeviceLanguage("tr");
    const people = [person("p1", { name: "Çağrı Öztürk", relation: "Arkadaş" }), person("p2", { name: "Ali Veli" })];
    onCommands({ person_create: person("p3", { name: "Yeni Kişi" }), people_search: searchablePeople(() => people) });
    const onPick = vi.fn();
    const onCreated = vi.fn();
    const user = userEvent.setup();
    render(<PersonPicker selectedId={null} onPick={onPick} onCreated={onCreated} />);
    const box = screen.getByRole("combobox");
    await user.type(box, "cagri");
    await user.click(await screen.findByText("Çağrı Öztürk"));
    expect(onPick).toHaveBeenCalledWith(people[0]);
    await user.clear(box);
    await user.type(box, "Yeni Kişi");
    expect(await screen.findByText(t.people.picker.create("Yeni Kişi"))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("option", { name: /Çağrı/ })).not.toBeInTheDocument());
    await user.keyboard("{Enter}");
    await user.type(screen.getByLabelText(t.people.picker.relationOptional), " Komşu ");
    await user.click(screen.getByRole("button", { name: t.people.picker.add }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ name: "Yeni Kişi" })));
    expect(commandCalls("person_create")[0]?.args).toMatchObject({ person: { name: "Yeni Kişi", relation: "Komşu" } });
    expect(onPick).toHaveBeenLastCalledWith(expect.objectContaining({ name: "Yeni Kişi" }));
  });
});

describe("person picker paging", () => {
  test("every one of ten thousand people is reachable by scrolling, and a name can be kept as a label only", async () => {
    setDeviceLanguage("en");
    const many = Array.from({ length: 10_000 }, (_, i) => person(`p${i}`, { name: `Person ${String(i).padStart(5, "0")}` }));
    onCommands({ people_search: searchablePeople(() => many) });
    const onLabel = vi.fn();
    const user = userEvent.setup();
    render(<PersonPicker selectedId="p1" onPick={vi.fn()} onCreated={vi.fn()} onLabel={onLabel} />);
    const list = await screen.findByRole("listbox");
    await within(list).findByText("Person 00000");
    expect(within(list).getAllByRole("option")).toHaveLength(50);
    expect(screen.queryByText(/more/)).not.toBeInTheDocument();
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 300 });
    list.scrollTop = 1800;
    list.dispatchEvent(new Event("scroll"));
    await waitFor(() => expect(within(list).getAllByRole("option")).toHaveLength(100));
    await user.type(screen.getByRole("combobox"), "Mavi");
    await user.click(await screen.findByText(t.people.picker.labelOnly("Mavi")));
    expect(onLabel).toHaveBeenCalledWith("Mavi");
  });
});

describe("anecdote dialog", () => {
  test("picking a teller closes the dialog and hands the person over", async () => {
    setDeviceLanguage("en");
    const people = [person("p1", { name: "Ayşe Yılmaz" })];
    const onPicked = vi.fn();
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    onCommands({ people_search: searchablePeople(() => people) });
    render(<AnecdoteDialog open onOpenChange={onOpenChange} onCreated={vi.fn()} onPicked={onPicked} />);
    await user.type(screen.getByRole("combobox"), "ayse");
    await user.click(await screen.findByText("Ayşe Yılmaz"));
    expect(onPicked).toHaveBeenCalledWith(people[0]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
