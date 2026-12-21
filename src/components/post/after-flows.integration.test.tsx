import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { PostItem } from "@/lib/api";
import { fire } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";
import { person } from "@/test/engram-fixtures";
import { post, postBackend } from "@/test/post-fixtures";

import { AfterPage, PAGE_SIZE } from "./after-page";
import { formatTime } from "@/lib/format";

afterEach(() => setDeviceLanguage("tr"));

const ENGRAM_PERSON = "b".repeat(32);
const save = () => screen.getByRole("button", { name: new RegExp(t.post.actions.save) });
const list = () => within(screen.getByRole("listbox"));
const opened = async () => within(await screen.findByRole("listbox"));
const args = (cmd: string) => commandCalls(cmd).map((c) => c.args as Record<string, unknown>);

function many(n: number): PostItem[] {
  return Array.from({ length: n }, (_, i) => post("memory", i + 1, { body: `Kayıt ${String(i + 1).padStart(4, "0")}`, speaker: i % 2 ? "Ayşe" : null, source: i % 5 === 0 ? "owner" : "chat" }));
}

describe.each(["tr", "en"] as const)("after the clone, flows (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a thousand records load as skeletons, then page by page with sort, filters and search", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const store = postBackend(many(1000));
    const real = (a: Record<string, unknown> | undefined) => {
      const query = String(a?.query ?? "");
      let rows = store.rows().filter((r) => !query || r.body.includes(query));
      if (a?.speaker) rows = rows.filter((r) => r.speaker === a.speaker);
      if (a?.source === "owner") rows = rows.filter((r) => r.source === "owner");
      if (a?.sort === "oldest") rows = [...rows].reverse();
      const offset = Number(a?.offset ?? 0);
      return { items: rows.slice(offset, offset + Number(a?.limit)), total: rows.length };
    };
    onCommand("post_page", async (a: Record<string, unknown> | undefined) => {
      await gate;
      return real(a);
    });
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    expect(screen.getAllByRole("status", { name: t.common.loading }).length).toBeGreaterThan(0);
    expect(screen.queryByText(t.common.loading)).not.toBeInTheDocument();
    release();
    expect(await screen.findByText(t.post.kinds.memory.count(1000))).toBeInTheDocument();
    expect(list().getAllByRole("option")).toHaveLength(PAGE_SIZE);
    expect(args("post_page")[0]).toMatchObject({ kind: "memory", query: "", offset: 0, limit: PAGE_SIZE, sort: "newest", speaker: null, source: null });
    await waitFor(() => expect(list().getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true"));
    expect(screen.queryByRole("heading", { level: 2, name: t.post.kinds.memory.newTitle })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: t.ui.pagination.next }));
    expect(await list().findByRole("option", { name: /Kayıt 0021/ })).toBeInTheDocument();
    expect(args("post_page").at(-1)).toMatchObject({ offset: PAGE_SIZE });
    await user.click(screen.getByRole("button", { name: "50" }));
    expect(await list().findByRole("option", { name: /Kayıt 1000/ })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole("combobox", { name: t.post.list.sort }), "oldest");
    await waitFor(() => expect(args("post_page").at(-1)).toMatchObject({ sort: "oldest", offset: 0 }));
    expect(await list().findByRole("option", { name: /Kayıt 1000/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: new RegExp(t.common.filters) }));
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.list.who }), "Ayşe");
    await waitFor(() => expect(args("post_page").at(-1)).toMatchObject({ speaker: "Ayşe", source: null }));
    expect(await screen.findByText(t.post.kinds.memory.count(500))).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.list.who }), "\u0001owner");
    await waitFor(() => expect(args("post_page").at(-1)).toMatchObject({ speaker: null, source: "owner" }));
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.list.who }), "");
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.list.source }), "gone");
    await waitFor(() => expect(args("post_page").at(-1)).toMatchObject({ source: "gone" }));
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.list.source }), "");

    await user.type(screen.getByRole("searchbox", { name: t.post.list.searchLabel }), "Kayıt 0999");
    expect(await screen.findByText(t.post.kinds.memory.count(1))).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox", { name: t.post.list.searchLabel }), "x");
    expect(await screen.findByText(t.post.list.noMatches)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.clearFilters }));
    expect(await screen.findByText(t.post.kinds.memory.count(1000))).toBeInTheDocument();
  });

  test("a list that can't load says why and tries again", async () => {
    let fail = true;
    postBackend([post("memory", 1, { body: "Geri geldi", dateSpec: "2026-12-01", dateFrom: "2026-12-01" })]);
    const ok = { items: [post("memory", 1, { body: "Geri geldi", dateSpec: "2026-12-01", dateFrom: "2026-12-01" })], total: 1 };
    onCommand("post_page", () => (fail ? Promise.reject({ code: "internal", message: "veritabanı kilitli" }) : ok));
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(t.post.list.error);
    expect(alert).toHaveTextContent("veritabanı kilitli");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: new RegExp(t.post.list.retry) }));
    expect(await list().findByRole("option", { name: /Geri geldi/ })).toBeInTheDocument();
  });

  test("an empty view invites the first record and opens the form beside it", async () => {
    postBackend([]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} birthDate="1950-01-01" />);
    expect(await screen.findByText(t.post.kinds.memory.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(t.post.kinds.memory.emptyBody)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(t.post.kinds.memory.newTitle);
    expect(screen.getByText(t.post.kinds.memory.purpose)).toBeInTheDocument();
    expect(screen.getByText(t.post.meta.newVisibility)).toBeInTheDocument();
    expect(screen.getAllByText(t.post.fields.need.body).length).toBeGreaterThan(0);
    expect(save()).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: t.post.fields.body }), "Torunum doğdu.");
    expect(screen.queryAllByText(t.post.fields.need.body)).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.cancel) }));
    expect(screen.getByRole("textbox", { name: t.post.fields.body })).toHaveValue("");
  });

  test("every record says who it was with, where it came from and when, in one line under its title", async () => {
    const onOpenChat = vi.fn();
    postBackend([
      post("memory", 1, { body: "Sahibin eklediği", source: "owner", actor: "owner", ownerEditedAt: 1_750_000_000_000 }),
      post("memory", 2, { body: "Sahibin düzelttiği", speaker: "Ayşe", sessionId: "c".repeat(32), ownerEditedAt: 1_750_000_000_000 }),
      post("memory", 4, { body: "Kendiliğinden yazarken", actor: "proactive", source: "chat" }),
      post("memory", 5, { body: "Anahtardan gelen", source: "api" }),
      post("memory", 6, { body: "Sohbeti silinen", sessionId: "d".repeat(32), sessionGone: true }),
    ]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} onOpenChat={onOpenChat} />);
    const M = t.post.meta;
    const H = t.human;
    const metaLine = () => screen.getByLabelText(M.label);

    await user.click(await (await opened()).findByRole("option", { name: /Sahibin eklediği/ }));
    await waitFor(() => expect(metaLine()).toHaveTextContent(H.sources.owner));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(H.withYou);
    expect(screen.getByText(M.visibleToAll)).toBeInTheDocument();
    expect(metaLine()).not.toHaveTextContent(M.edited);

    await user.click(list().getByRole("option", { name: /Sahibin düzelttiği/ }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(H.with("Ayşe")));
    expect(metaLine()).toHaveTextContent(M.edited);
    expect(screen.getByText(M.visibleToPerson("Ayşe"))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(M.openChat) }));
    expect(onOpenChat).toHaveBeenCalledWith("c".repeat(32));

    await user.click(list().getByRole("option", { name: /Kendiliğinden yazarken/ }));
    await waitFor(() => expect(metaLine()).toHaveTextContent(H.sources.proactive));

    await user.click(list().getByRole("option", { name: /Anahtardan gelen/ }));
    await waitFor(() => expect(metaLine()).toHaveTextContent(H.sources.api));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(H.with(H.apiClient));

    await user.click(list().getByRole("option", { name: /Sohbeti silinen/ }));
    await waitFor(() => expect(metaLine()).toHaveTextContent(M.sessionGone));
    expect(screen.queryByRole("button", { name: new RegExp(M.openChat) })).not.toBeInTheDocument();
  });

  test("the owner adds a note, an anecdote told by someone known before the clone and an experience", async () => {
    postBackend([]);
    const user = userEvent.setup();
    const people = [person(ENGRAM_PERSON, { name: "Ayşe Yılmaz", relation: "kuzenim" })];
    const { unmount } = render(<AfterPage kinds={["writing"]} people={people} />);
    expect(await screen.findByText(t.post.kinds.writing.emptyTitle)).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: t.post.fields.category })).toHaveValue("not");
    await user.type(screen.getByRole("textbox", { name: new RegExp(t.post.fields.title) }), "Kahve");
    await user.type(screen.getByRole("textbox", { name: t.post.fields.body }), "Sabah kahvesi şekersiz.");
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(1));
    expect(commandCalls("post_add")[0]?.args).toMatchObject({ input: { kind: "writing", category: "not", title: "Kahve", body: "Sabah kahvesi şekersiz." } });
    expect(await list().findByRole("option", { name: /Kahve/ })).toBeInTheDocument();
    unmount();

    const second = render(<AfterPage kinds={["anecdote"]} people={people} />);
    await screen.findByText(t.post.kinds.anecdote.emptyTitle);
    await user.type(screen.getByRole("textbox", { name: t.post.fields.body }), "Seni bisiklette hatırlıyorum.");
    expect(save()).toBeDisabled();
    expect(screen.getAllByText(t.post.fields.need.teller).length).toBeGreaterThan(0);
    onCommand("people_search", () => ({ items: people, total: people.length }));
    await user.click(screen.getByRole("button", { name: t.post.fields.teller }));
    await user.click(await within(await screen.findByRole("listbox", { name: t.post.fields.teller })).findByRole("option", { name: /Ayşe Yılmaz/ }));
    expect(screen.queryByRole("textbox", { name: t.post.fields.tellerName })).not.toBeInTheDocument();
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(2));
    expect(commandCalls("post_add")[1]?.args).toMatchObject({ input: { kind: "anecdote", tellerPersonId: ENGRAM_PERSON, tellerName: null, body: "Seni bisiklette hatırlıyorum." } });
    second.unmount();

    render(<AfterPage kinds={["experience"]} people={people} />);
    await screen.findByText(t.post.kinds.experience.emptyTitle);
    expect(save()).toBeDisabled();
    expect(screen.getAllByText(t.post.fields.need.summary).length).toBeGreaterThan(0);
    await user.type(screen.getByRole("textbox", { name: new RegExp(t.post.fields.title) }), "Bayram");
    await user.type(screen.getByRole("textbox", { name: t.post.fields.summary }), "Ailece bayramlaştık.");
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(3));
    expect(commandCalls("post_add")[2]?.args).toMatchObject({ input: { kind: "experience", title: "Bayram", summary: "Ailece bayramlaştık." } });
  });

  test("a person override shows the value from before the clone under each field and marks what changed", async () => {
    postBackend([post("person", 7, { personId: ENGRAM_PERSON, name: "Mert", relation: "damadım", rol: "esit", yakinlik: null, jobTitle: null, speaker: "Ayşe" })]);
    const user = userEvent.setup();
    const engram = person(ENGRAM_PERSON, { name: "Mert", relation: "yeğenim", rol: "alt", yakinlik: "uzak", title: "Mühendis", organization: null });
    render(<AfterPage kinds={["person", "anecdote"]} people={[engram]} />);
    await user.click(await (await opened()).findByRole("option", { name: /Mert/ }));
    const F = t.post.fields;
    expect(await screen.findByText(F.inSnapshot("yeğenim"))).toBeInTheDocument();
    expect(screen.getByText(F.inSnapshot(t.people.roles.alt))).toBeInTheDocument();
    expect(screen.getByText(F.inSnapshot(t.people.closeness.uzak))).toBeInTheDocument();
    expect(screen.getByText(F.inSnapshot("Mühendis"))).toBeInTheDocument();
    expect(screen.getByText(F.inSnapshot(F.snapshotEmpty))).toBeInTheDocument();
    expect(screen.getAllByText(F.changed)).toHaveLength(2);
    expect(screen.queryByRole("button", { name: F.linked })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: new RegExp(F.jobTitle) })).toHaveAttribute("placeholder", F.inherit);
    const yakinlik = screen.getByRole("combobox", { name: new RegExp(F.yakinlik) });
    expect(within(yakinlik).getAllByRole("option")[0]).toHaveTextContent(F.inheritWith(t.people.closeness.uzak));
    expect(screen.getByRole("combobox", { name: new RegExp(F.rol) })).toHaveValue("esit");
    expect(save()).toBeDisabled();
    await user.selectOptions(screen.getByRole("combobox", { name: new RegExp(F.rol) }), "ust");
    await user.selectOptions(yakinlik, "hasim");
    expect(screen.getAllByText(F.changed)).toHaveLength(3);
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_update")).toHaveLength(1));
    expect(commandCalls("post_update")[0]?.args).toMatchObject({ key: `person:${"7".padStart(32, "0")}`, input: { kind: "person", personId: ENGRAM_PERSON, name: null, rol: "ust", yakinlik: "hasim" } });
    expect(await screen.findByText(t.post.actions.allSaved)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText(t.post.meta.label)).toHaveTextContent(t.post.meta.edited));
  });

  test("adding a person: linked to someone known before the clone, or met later", async () => {
    postBackend([]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["person", "anecdote"]} people={[person(ENGRAM_PERSON, { name: "Mert", relation: "yeğenim" })]} />);
    await screen.findByText(t.post.kinds.person.emptyTitle);
    const F = t.post.fields;
    const mert = person(ENGRAM_PERSON, { name: "Mert", relation: "yeğenim" });
    onCommand("people_search", (a: Record<string, unknown> | undefined) => (String(a?.query ?? "") && !"mert yeğenim".includes(String(a?.query).toLocaleLowerCase("tr")) ? { items: [], total: 0 } : { items: [mert], total: 1 }));
    const linked = screen.getByRole("button", { name: F.linked });
    expect(linked).toHaveTextContent(F.notLinked);
    expect(screen.getByText(F.linkedHint)).toBeInTheDocument();
    expect(screen.getByText(F.need.person)).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: F.name }), "Deniz Hanım");
    await user.type(screen.getByRole("textbox", { name: new RegExp(F.relation) }), "yeni komşum");
    expect(screen.queryByText(F.changed)).not.toBeInTheDocument();
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(1));
    expect(commandCalls("post_add")[0]?.args).toMatchObject({ input: { kind: "person", personId: null, name: "Deniz Hanım", relation: "yeni komşum" } });

    await user.click(screen.getAllByRole("button", { name: t.post.kinds.person.newTitle })[0]);
    await user.click(screen.getByRole("button", { name: F.linked }));
    const options = within(await screen.findByRole("listbox", { name: F.linked }));
    expect((await options.findAllByRole("option"))[0]).toHaveTextContent(F.notLinked);
    await user.type(screen.getByRole("combobox", { name: t.ui.combobox.search }), "zzz");
    expect(await screen.findByText(t.ui.combobox.noMatch)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.ui.combobox.clearSearch }));
    expect(await options.findByRole("option", { name: /Mert/ })).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(screen.getByRole("button", { name: F.linked })).toHaveTextContent("Mert");
    expect(screen.queryByRole("textbox", { name: F.name })).not.toBeInTheDocument();
    expect(screen.getByText(F.inSnapshot("yeğenim"))).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: new RegExp(F.relation) }), "damadım");
    expect(screen.getByText(F.changed)).toBeInTheDocument();
    await user.click(save());
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(2));
    expect(commandCalls("post_add")[1]?.args).toMatchObject({ input: { kind: "person", personId: ENGRAM_PERSON, name: null, relation: "damadım" } });
  });

  test("a failed save keeps what was typed; a failed delete says why", async () => {
    postBackend([post("memory", 8, { body: "Eski metin" })], {
      post_update: () => Promise.reject({ code: "validation", message: "Bu kaydı sahibi düzeltti." }),
      post_remove: () => Promise.reject({ code: "internal", message: "silinemedi" }),
    });
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    await user.click(await (await opened()).findByRole("option", { name: /Eski metin/ }));
    const body = await screen.findByRole("textbox", { name: t.post.fields.body });
    await user.type(body, " ve yenisi");
    await user.click(save());
    expect(await screen.findByRole("alert")).toHaveTextContent("Bu kaydı sahibi düzeltti.");
    expect(body).toHaveValue("Eski metin ve yenisi");
    expect(screen.queryByText(t.post.actions.allSaved)).not.toBeInTheDocument();
    expect(screen.getByText(t.post.actions.unsaved)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.discard) }));
    expect(body).toHaveValue("Eski metin");
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.remove) }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.post.actions.remove }));
    await waitFor(() => expect(screen.getAllByRole("alert").some((a) => a.textContent?.includes("silinemedi"))).toBe(true));
    expect(list().getByRole("option", { name: /Eski metin/ })).toBeInTheDocument();
  });

  test("Forgotten shows its count, an empty state, then pages through what was deleted", async () => {
    const store = postBackend([]);
    const user = userEvent.setup();
    const { unmount } = render(<AfterPage kinds={["memory"]} people={[]} />);
    await user.click(await screen.findByRole("button", { name: t.post.list.forgotten(0) }));
    expect(await within(await screen.findByRole("dialog")).findByText(t.post.forgotten.empty)).toBeInTheDocument();
    unmount();

    for (let i = 0; i < 25; i++) store.forgotten.push({ recordKey: `memory:${i}`, summary: `Unutulan ${i}`, sessionId: null, speaker: i % 2 ? "Ayşe" : null, actor: i % 3 === 0 ? "owner" : i % 3 === 1 ? "clone" : "rewind", forgottenAt: 1_750_000_000_000 + i });
    render(<AfterPage kinds={["memory"]} people={[]} />);
    await user.click(await screen.findByRole("button", { name: t.post.list.forgotten(25) }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(await dialog.findByText("Unutulan 0")).toBeInTheDocument();
    for (const by of Object.values(t.post.forgotten.by)) expect(dialog.getAllByText(new RegExp(by)).length).toBeGreaterThan(0);
    await user.click(dialog.getByRole("button", { name: t.ui.pagination.next }));
    expect(await dialog.findByText("Unutulan 24")).toBeInTheDocument();
    expect(args("post_forgotten").at(-1)).toMatchObject({ offset: PAGE_SIZE, limit: PAGE_SIZE });
  });

  test("a record removed elsewhere drops the selection, and changes reload the list", async () => {
    const store = postBackend([post("memory", 9, { body: "Başka yerde silinecek" })]);
    onCommand("post_get", () => Promise.reject({ code: "validation", message: "not found" }));
    render(<AfterPage kinds={["memory"]} people={[]} />);
    expect(await screen.findByText(t.post.kinds.memory.count(1))).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(t.post.kinds.memory.newTitle));
    expect(list().getByRole("option", { name: /Başka yerde silinecek/ })).toHaveAttribute("aria-selected", "false");

    store.rows().push(post("memory", 10, { body: "Klonun yeni tuttuğu" }));
    onCommand("post_page", () => ({ items: store.rows(), total: store.rows().length }));
    await fire("post://changed", null);
    expect(await list().findByRole("option", { name: /Klonun yeni tuttuğu/ })).toBeInTheDocument();
  });

  test("a record opened from elsewhere is selected by its real key", async () => {
    const piece = { kind: "document", language: null, title: "Torunuma mektup", lines: 1, chars: 13 };
    postBackend([post("writing", 11, { body: "Sevgili Deniz", artifactId: "e".repeat(32), category: "mektup", piece })], {
      post_get: (a: Record<string, unknown> | undefined) => (String(a?.key).startsWith("artifact:") || a?.key === `writing:${"11".padStart(32, "0")}` ? post("writing", 11, { body: "Sevgili Deniz", artifactId: "e".repeat(32), category: "mektup", piece }) : Promise.reject({ message: "no" })),
    });
    const onOpenArchive = vi.fn();
    const user = userEvent.setup();
    render(<AfterPage kinds={["writing"]} people={[]} initialKey={`artifact:${"e".repeat(32)}`} onOpenArchive={onOpenArchive} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Torunuma mektup" })).toBeInTheDocument();
    await waitFor(() => expect(list().getByRole("option", { name: /Torunuma mektup/ })).toHaveAttribute("aria-selected", "true"));
    const preview = screen.getByRole("region", { name: "Torunuma mektup" });
    expect(within(preview).getByText("Sevgili Deniz")).toBeInTheDocument();
    expect(within(preview).getByText(t.human.pieceKinds.document)).toBeInTheDocument();
    await user.click(within(preview).getByRole("button", { name: new RegExp(t.post.fields.openInArchive) }));
    expect(onOpenArchive).toHaveBeenCalledWith("e".repeat(32));
  });
});

describe("after the clone, conversations", () => {
  test("an experience's lines become the Before view's dialogue, the clone's own on its side", async () => {
    setDeviceLanguage("en");
    const segments = [
      { seq: 0, atMs: new Date(2026, 10, 20, 10, 12).getTime(), label: "Ayşe", isSelf: false, text: "Elif got in!" },
      { seq: 1, atMs: new Date(2026, 10, 20, 10, 13).getTime(), label: "Me", isSelf: true, text: "How wonderful!" },
    ];
    postBackend([post("experience", 12, { title: "Coffee", summary: "Elif.", source: "auto", actor: "auto", speaker: "Ayşe", segments })]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["experience"]} people={[]} />);
    await user.click(await (await opened()).findByRole("option", { name: /Coffee/ }));
    const section = await screen.findByRole("region", { name: t.post.fields.transcript });
    expect(within(section).getByText("Elif got in!")).toBeInTheDocument();
    expect(within(section).getByText("How wonderful!")).toBeInTheDocument();
    expect(within(section).getByText(t.post.fields.clone)).toBeInTheDocument();
    expect(within(section).queryByText(t.experiences.me)).not.toBeInTheDocument();
    expect(within(section).getByText(formatTime("10:12"))).toBeInTheDocument();
  });

  test("a person linked to before the clone opens it there", async () => {
    setDeviceLanguage("tr");
    postBackend([post("person", 13, { personId: ENGRAM_PERSON, name: "Mert", relation: "damadım" })]);
    const onOpenSnapshot = vi.fn();
    const user = userEvent.setup();
    render(<AfterPage kinds={["person", "anecdote"]} people={[person(ENGRAM_PERSON, { name: "Mert", relation: "yeğenim" })]} onOpenSnapshot={onOpenSnapshot} />);
    await user.click(await (await opened()).findByRole("option", { name: /Mert/ }));
    await user.click(await screen.findByRole("button", { name: new RegExp(t.post.fields.openInSnapshot) }));
    expect(onOpenSnapshot).toHaveBeenCalledWith(ENGRAM_PERSON);
  });

  test("saving with the keyboard shortcut works from inside the form", async () => {
    setDeviceLanguage("tr");
    postBackend([]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} />);
    const body = await screen.findByRole("textbox", { name: t.post.fields.body });
    await user.type(body, "Kısayolla kaydedildi.");
    await user.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(1));
  });
});

describe.each(["tr", "en"] as const)("after the snapshot never shows raw ids or memo headers (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("real-shaped records read as people and sentences", async () => {
    const id = "4d48d8627cc947af98846163ca2eb276";
    const memo = `**Konuştuğum kişi:**\n- Ege (ID: ${id}). Bana "Deniz Hanım" diyor.\n\n**Olanlar:**\n- Bana "Dene" diye bir dosya gönderdi; birlikte baktık.\n\nTone and feelings:\n- Warm.`;
    postBackend([
      post("experience", 1, { title: "Ege Dogan Dursun", summary: memo, speaker: "Ege Dogan Dursun", caller: id, source: "collective", actor: "auto", occurredOn: "2026-12-17", startTime: "00:40", sessionId: "c".repeat(32) }),
      post("experience", 2, { title: "Ege Dogan Dursun · MCP", summary: "Person I'm talking to:\n- Unknown.\n\nWhat happened:\n- Asked about the **budget**.", source: "chat", actor: "auto", occurredOn: "2026-12-15" }),
      post("experience", 3, { title: id, summary: `Konuştuğum kişi:\n- Sistemde kimliği yalnızca "${id}" olarak görünüyor.`, speaker: id, caller: id, source: "collective", actor: "auto", occurredOn: "2026-12-14" }),
      post("experience", 4, { title: "Kendiliğinden · Ali", summary: null, speaker: "Ali", source: "chat", actor: "proactive", occurredOn: "2026-12-13" }),
    ]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["experience"]} people={[]} />);
    const listbox = await screen.findByRole("listbox");
    const rows = within(listbox).getAllByRole("option");
    expect(rows).toHaveLength(4);
    const raw = /[0-9a-f]{32}|Konuştuğum kişi|Person I'm talking to|What happened|\*\*/i;
    for (const row of rows) expect(row.textContent).not.toMatch(raw);
    expect(rows[0]).toHaveTextContent("Ege Dogan Dursun");
    expect(rows[0]).toHaveTextContent(/Dene/);
    expect(rows[1]).toHaveTextContent(/budget/);
    expect(rows[1]).not.toHaveTextContent("· MCP");
    expect(rows[2]).toHaveTextContent(t.human.someoneViaCollective);
    expect(rows[3]).toHaveTextContent(t.human.noSummary);
    expect(rows[3]).toHaveTextContent(t.human.sources.proactive);

    await user.click(rows[0]);
    const heading = await screen.findByRole("heading", { level: 2 });
    expect(heading).toHaveTextContent(t.human.with("Ege Dogan Dursun"));
    expect(screen.getByText(t.post.meta.visibleToPerson("Ege Dogan Dursun"))).toBeInTheDocument();
    const summary = screen.getByRole("region", { name: t.post.fields.summary });
    expect(summary.textContent).not.toMatch(/[0-9a-f]{32}|\*\*|Konuştuğum kişi|Person I'm talking to/);
    expect(within(summary).getByText(t.human.memo.happened)).toBeInTheDocument();
    expect(within(summary).getByText(t.human.memo.tone)).toBeInTheDocument();
    const detail = heading.closest("header")!;
    const technical = within(detail).getByText(t.human.technical);
    expect(detail.textContent?.replace(technical.closest("details")!.textContent ?? "", "")).not.toMatch(/[0-9a-f]{32}/);
    await user.click(within(summary).getByRole("button", { name: new RegExp(t.human.editSummary) }));
    expect(screen.getByRole("textbox", { name: t.post.fields.summary })).toHaveValue(memo);
  });
});
