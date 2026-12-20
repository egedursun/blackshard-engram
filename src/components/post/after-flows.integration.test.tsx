import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { PostItem } from "@/lib/api";
import { formatDateTime, formatRelative } from "@/lib/format";
import { fire } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";
import { person } from "@/test/engram-fixtures";
import { EDITED_AT, post, postBackend } from "@/test/post-fixtures";

import { AfterPage, PAGE_SIZE } from "./after-page";

afterEach(() => setDeviceLanguage("tr"));

const ENGRAM_PERSON = "b".repeat(32);
const save = () => screen.getByRole("button", { name: new RegExp(t.post.actions.save) });
const list = () => within(screen.getByRole("listbox"));
const provenance = () => within(screen.getByRole("region", { name: t.post.provenance.title }));

function many(n: number): PostItem[] {
  return Array.from({ length: n }, (_, i) => post("memory", i + 1, { body: `Kayıt ${String(i + 1).padStart(4, "0")}` }));
}

describe.each(["tr", "en"] as const)("after the snapshot, flows (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a thousand records load page by page, and search narrows them", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const store = postBackend(many(1000));
    const page = commandCallsFor("post_page");
    onCommand("post_page", async (args: Record<string, unknown> | undefined) => {
      await gate;
      const query = String(args?.query ?? "");
      const rows = store.rows().filter((r) => !query || r.body.includes(query));
      const offset = Number(args?.offset ?? 0);
      return { items: rows.slice(offset, offset + Number(args?.limit)), total: rows.length };
    });
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    expect(screen.getByText(t.post.list.loading, { selector: "p" })).toBeInTheDocument();
    release();
    expect(await screen.findByText(t.post.list.count(1000))).toBeInTheDocument();
    expect(list().getAllByRole("option")).toHaveLength(PAGE_SIZE);
    expect(page()[0]).toMatchObject({ kind: "memory", query: "", offset: 0, limit: PAGE_SIZE });

    await user.click(screen.getByRole("button", { name: t.ui.pagination.next }));
    expect(await list().findByRole("option", { name: /Kayıt 0021/ })).toBeInTheDocument();
    expect(page().at(-1)).toMatchObject({ offset: PAGE_SIZE });

    await user.type(screen.getByRole("searchbox", { name: t.post.list.searchLabel }), "Kayıt 0999");
    expect(await screen.findByText(t.post.list.count(1))).toBeInTheDocument();
    expect(page().at(-1)).toMatchObject({ query: "Kayıt 0999", offset: 0 });
    await user.type(screen.getByRole("searchbox", { name: t.post.list.searchLabel }), "x");
    expect(await screen.findByText(t.post.list.noMatches)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.clearFilters }));
    expect(await screen.findByText(t.post.list.count(1000))).toBeInTheDocument();
  });

  test("a list that can't load says why", async () => {
    postBackend([], { post_page: () => Promise.reject({ code: "internal", message: "veritabanı kilitli" }) });
    render(<AfterPage kinds={["memory"]} people={[]} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("veritabanı kilitli");
  });

  test("every record says where it came from and who can see it", async () => {
    postBackend([
      post("memory", 1, { body: "Sahibin eklediği", source: "owner", actor: "owner", ownerEditedAt: 1_750_000_000_000 }),
      post("memory", 2, { body: "Sahibin düzelttiği", speaker: "Ayşe", ownerEditedAt: 1_750_000_000_000 }),
      post("memory", 3, { body: "Yardımcının tuttuğu", actor: "subagent:research", speaker: "Mert" }),
      post("memory", 4, { body: "Kendiliğinden yazarken", actor: "proactive", source: "auto" }),
      post("memory", 5, { body: "Anahtardan gelen", source: "api", speaker: "Deniz · Laptop #abc123" }),
      post("memory", 6, { body: "Eskiden taşınan", source: "migration", actor: "migration" }),
    ]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    const P = t.post.provenance;

    await user.click(await list().findByRole("option", { name: /Sahibin eklediği/ }));
    expect(await provenance().findByText(P.sources.owner)).toBeInTheDocument();
    expect(provenance().getByText(P.nobody)).toBeInTheDocument();
    expect(provenance().getByText(P.nobodyHint)).toBeInTheDocument();
    expect(provenance().getByText(P.added(formatDateTime(post("memory", 1).createdAt)))).toBeInTheDocument();
    expect(provenance().queryByText(P.actors.owner)).not.toBeInTheDocument();

    await user.click(list().getByRole("option", { name: /Sahibin düzelttiği/ }));
    await waitFor(() => expect(provenance().getByText(P.with("Ayşe"))).toBeInTheDocument());
    expect(provenance().getByText(P.actors.clone)).toBeInTheDocument();
    expect(provenance().getByText(P.edited(formatRelative(1_750_000_000_000)))).toBeInTheDocument();

    await user.click(list().getByRole("option", { name: /Yardımcının tuttuğu/ }));
    await waitFor(() => expect(provenance().getByText(P.actors.subagent)).toBeInTheDocument());
    expect(provenance().getByText(P.personHint("Mert"))).toBeInTheDocument();
    expect(provenance().queryByRole("button", { name: new RegExp(P.openChat) })).not.toBeInTheDocument();

    await user.click(list().getByRole("option", { name: /Kendiliğinden yazarken/ }));
    await waitFor(() => expect(provenance().getByText(P.actors.proactive)).toBeInTheDocument());
    expect(provenance().getByText(P.sources.auto)).toBeInTheDocument();

    await user.click(list().getByRole("option", { name: /Anahtardan gelen/ }));
    await waitFor(() => expect(provenance().getByText(P.sources.api)).toBeInTheDocument());
    expect(provenance().getByText(P.with("Deniz · Laptop #abc123"))).toBeInTheDocument();

    await user.click(list().getByRole("option", { name: /Eskiden taşınan/ }));
    await waitFor(() => expect(provenance().getByText(P.sources.migration)).toBeInTheDocument());
    expect(provenance().getAllByText(P.sources.migration)).toHaveLength(1);
  });

  test("the owner adds a note, an anecdote told by someone in the engram and an experience", async () => {
    postBackend([]);
    const user = userEvent.setup();
    const people = [person(ENGRAM_PERSON, { name: "Ayşe Yılmaz", relation: "kuzenim" })];
    const { unmount } = render(<AfterPage kinds={["writing"]} people={people} />);
    expect(await screen.findByText(t.post.kinds.writing.empty)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: t.post.fields.category })).toHaveValue("not");
    await user.type(screen.getByRole("textbox", { name: t.post.fields.title }), "Kahve");
    await user.type(screen.getByRole("textbox", { name: t.post.fields.body }), "Sabah kahvesi şekersiz.");
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(1));
    expect(commandCalls("post_add")[0]?.args).toMatchObject({ input: { kind: "writing", category: "not", title: "Kahve", body: "Sabah kahvesi şekersiz." } });
    expect(await list().findByRole("option", { name: /Kahve/ })).toBeInTheDocument();
    unmount();

    const second = render(<AfterPage kinds={["anecdote"]} people={people} />);
    await screen.findByText(t.post.list.count(0));
    await user.type(screen.getByRole("textbox", { name: t.post.fields.body }), "Seni bisiklette hatırlıyorum.");
    expect(save()).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.fields.teller }), ENGRAM_PERSON);
    expect(screen.queryByRole("textbox", { name: t.post.fields.tellerName })).not.toBeInTheDocument();
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(2));
    expect(commandCalls("post_add")[1]?.args).toMatchObject({ input: { kind: "anecdote", tellerPersonId: ENGRAM_PERSON, body: "Seni bisiklette hatırlıyorum." } });
    second.unmount();

    render(<AfterPage kinds={["experience"]} people={people} />);
    await screen.findByText(t.post.kinds.experience.empty);
    expect(save()).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: t.post.fields.title }), "Bayram");
    await user.type(screen.getByRole("textbox", { name: t.post.fields.summary }), "Ailece bayramlaştık.");
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(3));
    expect(commandCalls("post_add")[2]?.args).toMatchObject({ input: { kind: "experience", title: "Bayram", summary: "Ailece bayramlaştık." } });
  });

  test("the owner changes the role and closeness someone has after the snapshot", async () => {
    postBackend([post("person", 7, { personId: ENGRAM_PERSON, name: "Mert", relation: "damadım", rol: "esit", yakinlik: "yakin", speaker: "Ayşe" })]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["person", "anecdote"]} people={[person(ENGRAM_PERSON, { name: "Mert", relation: "yeğenim", rol: "alt", yakinlik: "uzak" })]} />);
    await user.click(await list().findByRole("option", { name: /Mert/ }));
    const overrides = await screen.findByText(new RegExp(t.post.fields.overrides));
    expect(overrides).toHaveTextContent(`yeğenim · ${t.people.roles.alt} · ${t.people.closeness.uzak}`);
    expect(screen.getByRole("combobox", { name: t.post.fields.person })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: t.post.fields.rol })).toHaveValue("esit");
    expect(screen.getByRole("combobox", { name: t.post.fields.yakinlik })).toHaveValue("yakin");
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.fields.rol }), "ust");
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.fields.yakinlik }), "");
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_update")).toHaveLength(1));
    expect(commandCalls("post_update")[0]?.args).toMatchObject({ key: `person:${"7".padStart(32, "0")}`, input: { kind: "person", personId: ENGRAM_PERSON, name: null, rol: "ust", yakinlik: null } });
    expect(await provenance().findByText(t.post.provenance.edited(formatRelative(EDITED_AT)))).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: t.post.fields.rol })).toHaveValue("ust");
    expect(screen.getByRole("combobox", { name: t.post.fields.yakinlik })).toHaveValue("");
  });

  test("a failed save keeps what was typed; a failed delete says why", async () => {
    postBackend([post("memory", 8, { body: "Eski metin" })], {
      post_update: () => Promise.reject({ code: "validation", message: "Bu kaydı sahibi düzeltti." }),
      post_remove: () => Promise.reject({ code: "internal", message: "silinemedi" }),
    });
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    await user.click(await list().findByRole("option", { name: /Eski metin/ }));
    const body = await screen.findByRole("textbox", { name: t.post.fields.body });
    await user.type(body, " ve yenisi");
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Bu kaydı sahibi düzeltti.");
    expect(body).toHaveValue("Eski metin ve yenisi");
    expect(screen.queryByText(t.post.actions.saved)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.remove) }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.post.actions.remove }));
    await waitFor(() => expect(screen.getAllByRole("alert").some((a) => a.textContent?.includes("silinemedi"))).toBe(true));
    expect(list().getByRole("option", { name: /Eski metin/ })).toBeInTheDocument();
  });

  test("Forgotten shows an empty state, then pages through what was deleted", async () => {
    const store = postBackend([]);
    const user = userEvent.setup();
    const { unmount } = render(<AfterPage kinds={["memory"]} people={[]} />);
    await user.click(await screen.findByRole("button", { name: new RegExp(t.post.list.forgotten) }));
    expect(await within(await screen.findByRole("dialog")).findByText(t.post.forgotten.empty)).toBeInTheDocument();
    unmount();

    for (let i = 0; i < 25; i++) store.forgotten.push({ recordKey: `memory:${i}`, summary: `Unutulan ${i}`, sessionId: null, speaker: i % 2 ? "Ayşe" : null, actor: i % 2 ? "clone" : "owner", forgottenAt: 1_750_000_000_000 + i });
    render(<AfterPage kinds={["memory"]} people={[]} />);
    await user.click(await screen.findByRole("button", { name: new RegExp(t.post.list.forgotten) }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("Unutulan 0")).toBeInTheDocument();
    expect(dialog.getAllByText(new RegExp(t.post.forgotten.by.owner)).length).toBeGreaterThan(0);
    expect(dialog.getAllByText(new RegExp(t.post.forgotten.by.clone)).length).toBeGreaterThan(0);
    await user.click(dialog.getByRole("button", { name: t.ui.pagination.next }));
    expect(await dialog.findByText("Unutulan 24")).toBeInTheDocument();
    expect(commandCalls("post_forgotten").at(-1)?.args).toMatchObject({ offset: PAGE_SIZE, limit: PAGE_SIZE });
  });

  test("a record removed elsewhere falls back to a new one, and changes reload the list", async () => {
    const store = postBackend([post("memory", 9, { body: "Başka yerde silinecek" })]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    expect(await screen.findByText(t.post.list.count(1))).toBeInTheDocument();
    onCommand("post_get", () => Promise.reject({ code: "validation", message: "not found" }));
    await user.click(list().getByRole("option", { name: /Başka yerde silinecek/ }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(t.post.actions.newTitle(t.post.kinds.memory.one)));
    store.rows().push(post("memory", 10, { body: "Klonun yeni tuttuğu" }));
    onCommand("post_page", () => ({ items: store.rows(), total: store.rows().length }));
    await fire("post://changed", null);
    expect(await list().findByRole("option", { name: /Klonun yeni tuttuğu/ })).toBeInTheDocument();
  });
});

function commandCallsFor(cmd: string) {
  return () => commandCalls(cmd).map((c) => c.args as Record<string, unknown>);
}
