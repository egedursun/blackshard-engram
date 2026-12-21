import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { PersonRecord, Profile, WritingDto, WritingInput } from "@/lib/api";
import { prefs } from "@/lib/utils";
import { WritingsPage } from "@/pages/writings-page";
import { commandCalls, onCommands } from "@/test/ipc";
import { NOW, person, writing } from "@/test/engram-fixtures";

import { draftKey } from "./form";
import { RecipientsField } from "./recipients-field";

const profile = { id: "prof1", displayName: "Ege", createdAt: 0, lastSignedInAt: null, birthDate: "1980-01-01", passwordChangeRequired: false, language: "tr", gender: "other" } as Profile;

const PEOPLE: PersonRecord[] = [
  person("p1", { name: "Nermin Aksoy", relation: "Annem" }),
  person("p2", { name: "Şükriye Gülümser Karaosmanoğlu Büyükçekmeceli", relation: "Teyzem" }),
  person("p3", { name: "Ahmet Yılmaz", relation: "Liseden arkadaşım" }),
];

function Harness({ initial, initialWritingId }: { initial: WritingDto[]; initialWritingId?: string }) {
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

function backend(extra: Record<string, unknown> = {}) {
  let stored: Record<string, string[]> = { w1: ["p2", "p1"] };
  onCommands({
    import_formats: [{ label: "Text", extensions: ["txt"] }],
    specters_hidden: [],
    specter_visibility: [],
    people_search: (args: { query?: string }) => {
      const q = String(args?.query ?? "").toLocaleLowerCase("tr");
      const items = PEOPLE.filter((p) => p.name.toLocaleLowerCase("tr").includes(q));
      return { items, total: items.length };
    },
    person_get: (args: { id?: string }) => PEOPLE.find((p) => p.id === args?.id) ?? null,
    writing_recipients_get: (args: { id?: string }) => (stored[String(args?.id)] ?? []).map((id) => PEOPLE.find((p) => p.id === id)),
    writing_recipients_set: (args: { id?: string; personIds?: string[] }) => {
      stored = { ...stored, [String(args?.id)]: args?.personIds ?? [] };
      return (args?.personIds ?? []).map((id) => PEOPLE.find((p) => p.id === id));
    },
    create_writing: (args: { input: WritingInput }) => writing("w9", { ...args.input, createdAt: NOW, updatedAt: NOW }),
    update_writing: (args: { id: string; input: WritingInput }) => writing(args.id, { ...args.input, updatedAt: NOW + 1 }),
    ...extra,
  });
}

const R = () => t.writings.editor.recipients;
const chips = () => within(screen.getByRole("list", { name: R().list }));
const loaded = async () => within(await screen.findByRole("list", { name: R().list }));

async function pick(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(screen.getByRole("button", { name: R().label }));
  const panel = await screen.findByRole("dialog", { name: R().label });
  await user.click(await within(panel).findByText(name));
  await waitFor(() => expect(screen.queryByRole("dialog", { name: R().label })).not.toBeInTheDocument());
}

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe.each(["tr", "en"] as const)("writing recipients (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a new message gets several recipients as chips, one is removed, and they are saved after the writing", async () => {
    backend();
    const user = userEvent.setup();
    render(<Harness initial={[]} />);
    expect(screen.queryByText(R().hint)).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: new RegExp(t.writings.categories.mesaj.label) }));
    expect(screen.getByText(R().hint)).toBeInTheDocument();
    expect(commandCalls("writing_recipients_get")).toHaveLength(0);
    await pick(user, "Nermin Aksoy");
    await pick(user, "Şükriye Gülümser Karaosmanoğlu Büyükçekmeceli");
    await pick(user, "Ahmet Yılmaz");
    expect(chips().getAllByRole("listitem")).toHaveLength(3);
    await user.click(chips().getByRole("button", { name: R().remove("Ahmet Yılmaz") }));
    expect(chips().getAllByRole("listitem")).toHaveLength(2);
    await user.type(screen.getByLabelText(t.writings.editor.bodyLabel), "Akşam geliyorum.");
    await user.click(screen.getByRole("button", { name: t.writings.editor.addWriting }));
    await waitFor(() => expect(commandCalls("writing_recipients_set")).toHaveLength(1));
    expect(commandCalls("create_writing")).toHaveLength(1);
    expect(commandCalls("writing_recipients_set")[0].args).toEqual({ id: "w9", personIds: ["p1", "p2"] });
    expect((await screen.findAllByText(t.writings.editor.allSaved, { exact: false })).length).toBeGreaterThan(0);
    expect(chips().getByText("Nermin Aksoy")).toBeInTheDocument();
  });

  test("a saved letter shows its recipients; picking a chosen person again removes it and saving sends the rest", async () => {
    backend();
    const user = userEvent.setup();
    render(<Harness initial={[writing("w1", { category: "mektup" })]} initialWritingId="w1" />);
    expect(await (await loaded()).findByText("Şükriye Gülümser Karaosmanoğlu Büyükçekmeceli")).toBeInTheDocument();
    expect(chips().getAllByRole("listitem").map((li) => li.querySelector("span[title]")?.textContent)).toEqual(["Şükriye Gülümser Karaosmanoğlu Büyükçekmeceli", "Nermin Aksoy"]);
    expect(screen.getByRole("button", { name: t.common.save })).toBeDisabled();
    await pick(user, "Nermin Aksoy");
    expect(chips().getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getAllByText(t.writings.editor.unsaved, { exact: false }).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("writing_recipients_set")).toHaveLength(1));
    expect(commandCalls("update_writing")).toHaveLength(1);
    expect(commandCalls("writing_recipients_set")[0].args).toEqual({ id: "w1", personIds: ["p2"] });
  });

  test("choosing the same people again is not a change, and discarding restores the saved list", async () => {
    backend();
    const user = userEvent.setup();
    render(<Harness initial={[writing("w1", { category: "mektup" })]} initialWritingId="w1" />);
    await (await loaded()).findByText("Nermin Aksoy");
    await user.click(chips().getByRole("button", { name: R().remove("Nermin Aksoy") }));
    await pick(user, "Nermin Aksoy");
    expect(screen.getByRole("button", { name: t.common.save })).toBeDisabled();
    await user.click(chips().getByRole("button", { name: R().remove("Nermin Aksoy") }));
    await user.click(screen.getByRole("button", { name: t.common.cancel }));
    await user.click(await screen.findByRole("button", { name: t.writings.editor.discard }));
    expect(chips().getAllByRole("listitem")).toHaveLength(2);
  });

  test("recipients that fail to load can be retried; other categories hide the field", async () => {
    let fail = true;
    backend({ writing_recipients_get: () => (fail ? Promise.reject({ code: "io", message: "kilitli" }) : [PEOPLE[0]]) });
    const user = userEvent.setup();
    render(<Harness initial={[writing("w1", { category: "mesaj" })]} initialWritingId="w1" />);
    expect(await screen.findByText(new RegExp(R().loadFailed))).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.retry) }));
    expect(await (await loaded()).findByText("Nermin Aksoy")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: new RegExp(t.writings.categories.eser.label) }));
    expect(screen.queryByText(R().hint)).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: new RegExp(t.writings.categories.mektup.label) }));
    expect(chips().getByText("Nermin Aksoy")).toBeInTheDocument();
  });

  test("if saving the recipients of a new writing fails, they come back as a draft of the created writing", async () => {
    backend({ writing_recipients_set: () => Promise.reject({ code: "io", message: "disk dolu" }) });
    const user = userEvent.setup();
    render(<Harness initial={[]} />);
    await user.click(screen.getByRole("radio", { name: new RegExp(t.writings.categories.mektup.label) }));
    await pick(user, "Nermin Aksoy");
    await user.type(screen.getByLabelText(t.writings.editor.bodyLabel), "Sevgili annem.");
    await user.click(screen.getByRole("button", { name: t.writings.editor.addWriting }));
    await waitFor(() => expect(commandCalls("writing_recipients_set")).toHaveLength(1));
    expect(await screen.findByText(t.writings.editor.draftRestored)).toBeInTheDocument();
    expect(chips().getByText("Nermin Aksoy")).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(prefs.get(draftKey("prof1", "w9")) ?? "{}").recipients?.[0]?.id).toBe("p1"));
  });

  test("an existing writing whose recipients fail to save shows the error and stays unsaved", async () => {
    backend({ writing_recipients_set: () => Promise.reject({ code: "io", message: "disk dolu" }) });
    const user = userEvent.setup();
    render(<Harness initial={[writing("w1", { category: "mektup" })]} initialWritingId="w1" />);
    await (await loaded()).findByText("Nermin Aksoy");
    await user.click(chips().getByRole("button", { name: R().remove("Nermin Aksoy") }));
    await user.click(screen.getByRole("button", { name: t.common.save }));
    expect(await screen.findByText("disk dolu")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.common.save })).toBeEnabled();
  });
});

describe.each(["tr", "en"] as const)("Diğer style route (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));
  const S = () => t.writings.editor.style;

  test("shows Engrave's choice, takes the owner's correction with recipients and can hand it back", async () => {
    const styled = (over: Partial<WritingDto>) => writing("w4", { category: "diger", title: "Düğün konuşması", ...over });
    backend({
      writing_recipients_get: [],
      writing_style_set: (args: { channel: string | null; target: string | null }) =>
        args.channel === null && args.target === null ? styled({ styleChannel: "long", styleTarget: "public", styleBy: "engrave" }) : styled({ styleChannel: args.channel as WritingDto["styleChannel"], styleTarget: args.target as WritingDto["styleTarget"], styleBy: "owner" }),
    });
    const user = userEvent.setup();
    render(<Harness initial={[styled({ styleChannel: "long", styleTarget: "public", styleBy: "engrave" })]} initialWritingId="w4" />);
    expect(await screen.findByText(S().byEngrave)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: S().channels.long })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: S().targets.public })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText(R().hint)).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: S().channels.chat }));
    await user.click(screen.getByRole("radio", { name: S().targets.recipient }));
    expect(screen.getByText(S().byOwner)).toBeInTheDocument();
    await pick(user, "Ahmet Yılmaz");
    await user.click(screen.getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("writing_recipients_set")).toHaveLength(1));
    expect(commandCalls("writing_style_set")[0].args).toEqual({ id: "w4", channel: "chat", target: "recipient" });
    expect(commandCalls("writing_recipients_set")[0].args).toEqual({ id: "w4", personIds: ["p3"] });

    await user.click(await screen.findByRole("button", { name: S().reset }));
    expect(screen.getByText(S().pending)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("writing_style_set")).toHaveLength(2));
    expect(commandCalls("writing_style_set")[1].args).toEqual({ id: "w4", channel: null, target: null });
    expect(await screen.findByText(S().byEngrave)).toBeInTheDocument();
  });

  test("a Diğer writing Engrave hasn't routed yet says it will choose", async () => {
    backend();
    render(<Harness initial={[writing("w5", { category: "diger", title: "Not defteri" })]} initialWritingId="w5" />);
    expect(await screen.findByText(S().pending)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: S().reset })).not.toBeInTheDocument();
  });
});

test("on a phone the recipient picker opens as a bottom sheet", async () => {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) => ({ matches: query.includes("max-width: 767px"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
  );
  backend();
  const onChange = vi.fn();
  const user = userEvent.setup();
  render(<RecipientsField value={[PEOPLE[1]]} loading={false} error={null} onRetry={() => undefined} onChange={onChange} />);
  expect(chips().getByText(PEOPLE[1].name)).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: R().label }));
  const sheet = await screen.findByRole("dialog", { name: R().label });
  expect(sheet.className).toContain("bottom-0");
  await user.click(await within(sheet).findByText("Ahmet Yılmaz"));
  expect(onChange).toHaveBeenCalledWith([PEOPLE[1], PEOPLE[2]]);
});

test("while recipients load the field shows a placeholder bar", () => {
  render(<RecipientsField value={[]} loading error={null} onRetry={() => undefined} onChange={() => undefined} />);
  expect(screen.getByRole("status", { name: R().loading })).toBeInTheDocument();
});
