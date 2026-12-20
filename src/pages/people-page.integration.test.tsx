import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { AnecdoteDto, PersonInput, PersonRecord, Profile } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";
import { NOW, anecdote, person } from "@/test/engram-fixtures";

import { PeoplePage, type PeopleTab } from "./people-page";

const P1 = "1".repeat(32);
const P2 = "2".repeat(32);
const AN = "a".repeat(32);

const profile = (birthDate: string | null = "1990-06-15") => ({ id: "prof1", displayName: "Ege", createdAt: 0, lastSignedInAt: null, birthDate, passwordChangeRequired: false, language: "tr", gender: "other" }) as Profile;

const people = () => [
  person(P1, { name: "Ayşe Yılmaz", relation: "Kuzen", anecdotes: 1, contacts: [{ kind: "phone", label: null, value: "+90 532 111 22 33" }] }),
  person(P2, { name: "Mehmet Demir", relation: null, experiences: 2, lastTalked: "2026-11-01", createdAt: NOW - DAY_MS }),
];
const DAY_MS = 86_400_000;
const anecdotes = () => [anecdote(AN, { teller: { personId: P1, name: "Ayşe Yılmaz" }, editedText: "Dedemin köy hikâyesi." })];

function Harness({ focus, birthDate }: { focus?: { tab: PeopleTab; id?: string; teller?: string }; birthDate?: string | null }) {
  const [list, setList] = useState<PersonRecord[]>(people());
  const [told, setTold] = useState<AnecdoteDto[]>(anecdotes());
  return (
    <PeoplePage
      profile={profile(birthDate === undefined ? "1990-06-15" : birthDate)}
      modelReady
      people={list}
      anecdotes={told}
      loaded
      photos={[]}
      focus={focus}
      onPersonSaved={(p) => setList((prev) => [...prev.filter((x) => x.id !== p.id), p])}
      onPersonDeleted={(id) => setList((prev) => prev.filter((x) => x.id !== id))}
      onPeopleReload={() => undefined}
      onAnecdoteChange={(id, dto) => setTold((prev) => (dto ? [...prev.filter((a) => a.id !== id), dto] : prev.filter((a) => a.id !== id)))}
      onBusyChange={() => undefined}
      onOpenAccount={() => undefined}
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
  onCommands({ import_formats: [], specters_hidden: [], recording_file: null, recording_peaks: [] });
});
afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe.each(["tr", "en"] as const)("people page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("lists, searches, filters and opens people", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(aside().getByText(t.people.list.count(2))).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 2, name: "Ayşe Yılmaz" })).toBeInTheDocument();
    await user.type(aside().getByRole("searchbox"), "5321112233");
    await waitFor(() => expect(aside().getByText(t.people.list.countFiltered(1, 2))).toBeInTheDocument());
    await user.click(aside().getByText("Ayşe Yılmaz"));
    expect(screen.getByDisplayValue("Ayşe Yılmaz")).toBeInTheDocument();
    await user.clear(aside().getByRole("searchbox"));
    await user.type(aside().getByRole("searchbox"), "kimse yok");
    expect(await aside().findByText(t.ui.noResults.searched(t.common.nouns.person))).toBeInTheDocument();
    expect(aside().getByText(t.ui.noResults.total(2, t.common.nouns.person))).toBeInTheDocument();
  });

  test("creates a person with a day and a contact, then edits and deletes them", async () => {
    let created: PersonRecord | null = null;
    onCommands({
      person_create: (args: unknown) => (created = person("3".repeat(32), { ...(args as { person: PersonInput }).person })),
      person_update: (args: unknown) => person("3".repeat(32), { ...(args as { person: PersonInput }).person }),
      person_delete: null,
    });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(aside().getByRole("button", { name: t.common.add }));
    await user.click(aside().getByRole("menuitem", { name: t.people.page.newPerson }));
    const create = screen.getByRole("button", { name: t.people.form.create });
    expect(create).toBeDisabled();
    expect(screen.getByText(t.people.form.newEyebrow)).toBeInTheDocument();
    expect(screen.getAllByText(t.people.form.newTitle)).toHaveLength(1);
    expect(screen.queryByText(t.people.form.newTitle.charAt(0), { exact: true })).not.toBeInTheDocument();
    await user.type(screen.getByPlaceholderText(t.people.form.namePlaceholder), "  Zeynep   Kaya ");
    await user.click(screen.getByRole("button", { name: t.people.form.addDate }));
    await user.selectOptions(screen.getByLabelText(t.people.form.day), "29");
    await user.selectOptions(screen.getByLabelText(t.people.form.month), "2");
    await user.type(screen.getByLabelText(t.people.form.yearOptional), "2023");
    expect(create).toBeDisabled();
    await user.clear(screen.getByLabelText(t.people.form.yearOptional));
    await user.click(screen.getAllByRole("button", { name: t.people.form.addPhone })[0]);
    await user.type(screen.getByLabelText(t.people.form.kinds.phone), " 0555 ");
    expect(create).toBeEnabled();
    await user.click(create);
    await waitFor(() => expect(created).not.toBeNull());
    const sent = (commandCalls("person_create")[0]?.args as { person: PersonInput }).person;
    expect(sent).toMatchObject({ name: "Zeynep Kaya", dates: [{ day: 29, month: 2, year: null }], contacts: [{ kind: "phone", value: "0555" }] });
    expect(await aside().findByText("Zeynep Kaya")).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText(t.people.form.relationPlaceholder), "Arkadaş");
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(commandCalls("person_update")).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: new RegExp(t.people.form.delete) }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.people.form.deleteConfirm }));
    await waitFor(() => expect(aside().queryByText("Zeynep Kaya")).not.toBeInTheDocument());
  });

  test("role and closeness are chosen apart from the free relationship label, and clearing one hands it back to Engrave", async () => {
    onCommands({ person_update: (args: unknown) => person(P1, { ...(args as { person: PersonInput }).person }) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(aside().getByText("Ayşe Yılmaz"));
    const F = t.people.form;
    expect(F.relation).not.toBe(F.yakinlik);
    expect(screen.getByRole("textbox", { name: F.relation })).toHaveValue("Kuzen");
    const rol = screen.getByRole("combobox", { name: F.rol });
    const yakinlik = screen.getByRole("combobox", { name: F.yakinlik });
    expect(rol).toHaveValue("");
    expect(within(rol).getAllByRole("option").map((o) => o.textContent)).toEqual([F.axisUnset, t.people.roles.partner, t.people.roles.ust, t.people.roles.esit, t.people.roles.alt]);
    expect(within(yakinlik).getAllByRole("option").map((o) => o.textContent)).toEqual([F.axisUnset, t.people.closeness.yakin, t.people.closeness.uzak, t.people.closeness.hasim]);
    expect(screen.getByText(F.axesHint)).toBeInTheDocument();
    await user.selectOptions(rol, "esit");
    await user.selectOptions(yakinlik, "hasim");
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(commandCalls("person_update")).toHaveLength(1));
    expect((commandCalls("person_update")[0]?.args as { person: PersonInput }).person).toMatchObject({ relation: "Kuzen", rol: "esit", yakinlik: "hasim" });
    await user.selectOptions(screen.getByRole("combobox", { name: F.yakinlik }), "");
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(commandCalls("person_update")).toHaveLength(2));
    expect((commandCalls("person_update")[1]?.args as { person: PersonInput }).person).toMatchObject({ rol: "esit", yakinlik: null });
  });

  test("anecdotes tab lists stories and starts a new one with a chosen teller", async () => {
    onCommands({ anecdote_save_text: (args: unknown) => anecdote((args as { anecdoteId: string }).anecdoteId, { editedText: (args as { text: string }).text, teller: { personId: P2, name: "Mehmet Demir" } }) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("tab", { name: new RegExp(t.people.page.tabs.anecdotes) }));
    expect(aside().getByText(t.people.list.anecdoteCount(1))).toBeInTheDocument();
    await user.click(aside().getByText(/Dedemin köy hikâyesi/));
    expect(screen.getByDisplayValue("Dedemin köy hikâyesi.")).toBeInTheDocument();
    expect(screen.getByText(t.people.anecdote.teller)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: new RegExp(t.people.page.tabs.people) }));
    await user.click(aside().getByText("Mehmet Demir"));
    await user.click(within(screen.getByDisplayValue("Mehmet Demir").closest(".space-y-8")!).getAllByRole("button", { name: new RegExp(t.people.detail.toldAdd) })[0]);
    await screen.findByText(t.people.anecdote.teller);
    expect(screen.getByText(t.people.anecdote.teller).parentElement).toHaveTextContent("Mehmet Demir");
    await user.type(screen.getByPlaceholderText(t.people.anecdote.entry.textPlaceholder), "Bir gün");
    await user.click(screen.getByRole("button", { name: t.questions.entry.text.save }));
    await waitFor(() => expect(commandCalls("anecdote_save_text")).toHaveLength(1));
    expect(commandCalls("anecdote_save_text")[0]?.args).toMatchObject({ teller: P2, text: "Bir gün" });
  });
});

describe("people page edges", () => {
  test("a focus request opens the asked person", () => {
    setDeviceLanguage("en");
    render(<Harness focus={{ tab: "people", id: P2 }} />);
    expect(screen.getByDisplayValue("Mehmet Demir")).toBeInTheDocument();
  });

  test("a failed delete from the list shows the error", async () => {
    setDeviceLanguage("en");
    onCommands({ person_delete: () => Promise.reject({ message: "in use" }) });
    const user = userEvent.setup();
    render(<Harness />);
    const row = aside().getByText("Mehmet Demir").closest("li")!;
    const buttons = within(row).getAllByRole("button");
    expect(buttons).toHaveLength(2);
    await user.click(within(row).getByRole("button", { name: t.people.list.rowActions("Mehmet Demir") }));
    const menu = await screen.findByRole("menu");
    const items = within(menu).getAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual([t.people.list.quickAnecdote, t.people.list.quickDelete]);
    await user.click(within(menu).getByRole("menuitem", { name: t.people.list.quickDelete }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.people.form.deleteConfirm }));
    expect(await screen.findByText("in use")).toBeInTheDocument();
  });

  test("without a birth date anecdotes point to the account page", async () => {
    setDeviceLanguage("en");
    const user = userEvent.setup();
    render(<Harness birthDate={null} />);
    await user.click(screen.getByRole("tab", { name: new RegExp(t.people.page.tabs.anecdotes) }));
    expect(screen.getByText(t.memories.page.noBirthTitle)).toBeInTheDocument();
    expect(aside().getByRole("button", { name: `${t.common.add} · ${t.people.page.addAnecdote}` })).toBeDisabled();
  });
});

describe("new person photo", () => {
  test.each(["tr", "en"] as const)("a failed photo upload after creating the person is shown (%s)", async (lang) => {
    setDeviceLanguage(lang);
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn();
    onCommands({
      person_create: (args: unknown) => person("4".repeat(32), { ...(args as { person: PersonInput }).person }),
      person_set_photo: () => Promise.reject({ message: "unsupported image" }),
    });
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    await user.click(aside().getByRole("button", { name: t.common.add }));
    await user.click(aside().getByRole("menuitem", { name: t.people.page.newPerson }));
    await user.type(screen.getByPlaceholderText(t.people.form.namePlaceholder), "Deniz");
    await user.upload(container.querySelector<HTMLInputElement>("input[type=file][accept^=image]")!, new File(["x"], "deniz.png", { type: "image/png" }));
    await user.click(screen.getByRole("button", { name: t.people.form.create }));
    expect(await screen.findByText(t.people.form.photoFailed("Deniz", "unsupported image"))).toBeInTheDocument();
    expect(screen.getByDisplayValue("Deniz")).toBeInTheDocument();
  });
});
