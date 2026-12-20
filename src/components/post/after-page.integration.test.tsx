import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import type { PostItem, PostKind } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";
import { person } from "@/test/engram-fixtures";

import { AfterPage, headline } from "./after-page";
import { KesitArea } from "./kesit-area";
import { SplitPage } from "@/components/layout/page";

afterEach(() => setDeviceLanguage("tr"));

const SESSION = "c".repeat(32);

function post(kind: PostKind, n: number, over: Partial<PostItem> = {}): PostItem {
  const id = String(n).padStart(32, "0");
  return {
    kind,
    id,
    key: `${kind}:${id}`,
    title: null,
    body: "",
    dateSpec: null,
    dateFrom: null,
    dateTo: null,
    category: null,
    artifactId: null,
    personId: null,
    name: null,
    relation: null,
    rol: null,
    yakinlik: null,
    jobTitle: null,
    organization: null,
    tellerPersonId: null,
    tellerName: null,
    summary: null,
    occurredOn: null,
    startTime: null,
    messageCount: 0,
    wordCount: 0,
    sessionId: null,
    messageSeq: null,
    speaker: null,
    source: "chat",
    actor: "clone",
    ownerEditedAt: null,
    createdAt: 1_700_000_000_000 + n,
    updatedAt: 1_700_000_000_000 + n,
    sessionGone: false,
    transcript: null,
    ...over,
  };
}

function backend(items: PostItem[]) {
  let rows = [...items];
  const forgotten: { recordKey: string; summary: string; sessionId: string | null; speaker: string | null; actor: string; forgottenAt: number }[] = [];
  onCommands({
    post_page: (args: Record<string, unknown> | undefined) => {
      const list = rows.filter((r) => !args?.kind || r.kind === args.kind).filter((r) => !args?.query || r.body.includes(String(args.query)));
      const offset = Number(args?.offset ?? 0);
      return { items: list.slice(offset, offset + Number(args?.limit ?? 20)), total: list.length };
    },
    post_get: (args: Record<string, unknown> | undefined) => {
      const found = rows.find((r) => r.key === args?.key);
      if (!found) throw { code: "validation", message: "yok" };
      return found;
    },
    post_add: (args: Record<string, unknown> | undefined) => {
      const input = args?.input as Record<string, string>;
      const made = post(input.kind === "note" ? "writing" : (input.kind as PostKind), rows.length + 50, { body: input.body ?? "", source: "owner", actor: "owner", name: input.name ?? null, summary: input.summary ?? null, tellerName: input.tellerName ?? null, personId: input.personId ?? null });
      rows = [made, ...rows];
      return made;
    },
    post_update: (args: Record<string, unknown> | undefined) => {
      const input = args?.input as Record<string, string>;
      rows = rows.map((r) => (r.key === args?.key ? { ...r, body: input.body ?? r.body, ownerEditedAt: 1_800_000_000_000, updatedAt: r.updatedAt + 1000 } : r));
      return rows.find((r) => r.key === args?.key);
    },
    post_remove: (args: Record<string, unknown> | undefined) => {
      const gone = rows.find((r) => r.key === args?.key)!;
      forgotten.push({ recordKey: gone.key, summary: gone.body, sessionId: gone.sessionId, speaker: gone.speaker, actor: "owner", forgottenAt: 1_800_000_000_000 });
      rows = rows.filter((r) => r.key !== args?.key);
      return null;
    },
    post_forgotten: () => ({ items: forgotten, total: forgotten.length }),
  });
}

describe.each(["tr", "en"] as const)("after the snapshot (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("lists what the clone lived, shows where it came from, and the owner edits, adds and deletes", async () => {
    backend([
      post("memory", 1, { body: "Ayşe'nin kızı tıp kazandı.", speaker: "Ayşe", sessionId: SESSION, dateSpec: "2026-11", dateFrom: "2026-11-01", dateTo: "2026-11-30" }),
      post("memory", 2, { body: "Komşunun kedisi kayboldu.", sessionId: "d".repeat(32), sessionGone: true }),
    ]);
    const onOpenChat = vi.fn();
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} onOpenChat={onOpenChat} />);
    expect(await screen.findByText(t.post.list.count(2))).toBeInTheDocument();
    expect(screen.getByText(t.post.provenance.sessionGone)).toBeInTheDocument();
    await user.click(screen.getByRole("option", { name: /tıp kazandı/ }));
    const provenance = await screen.findByRole("region", { name: t.post.provenance.title });
    expect(within(provenance).getByText(t.post.provenance.with("Ayşe"))).toBeInTheDocument();
    expect(within(provenance).getByText(t.post.provenance.personHint("Ayşe"))).toBeInTheDocument();
    await user.click(within(provenance).getByRole("button", { name: new RegExp(t.post.provenance.openChat) }));
    expect(onOpenChat).toHaveBeenCalledWith(SESSION);
    const text = screen.getByRole("textbox", { name: t.post.fields.body });
    await user.clear(text);
    await user.type(text, "Ayşe'nin kızı Ankara'da tıp kazandı.");
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.save) }));
    expect(await screen.findByText(t.post.actions.saved)).toBeInTheDocument();
    expect(commandCalls("post_update")[0]?.args).toMatchObject({ key: `memory:${"1".padStart(32, "0")}`, input: { kind: "memory", body: "Ayşe'nin kızı Ankara'da tıp kazandı." } });

    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.remove) }));
    const confirm = await screen.findByRole("alertdialog");
    await user.click(within(confirm).getByRole("button", { name: t.post.actions.remove }));
    await waitFor(() => expect(screen.getByText(t.post.list.count(1))).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: t.post.actions.newTitle(t.post.kinds.memory.one) }));
    const save = screen.getByRole("button", { name: new RegExp(t.post.actions.save) });
    expect(save).toBeDisabled();
    await user.type(screen.getByRole("textbox", { name: t.post.fields.body }), "Torunum doğdu.");
    await user.click(save);
    await waitFor(() => expect(screen.getByText(t.post.list.count(2))).toBeInTheDocument());
    expect(commandCalls("post_add")[0]?.args).toMatchObject({ input: { kind: "memory", body: "Torunum doğdu." } });
    expect((await screen.findAllByText(t.post.provenance.sources.owner)).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: new RegExp(t.post.list.forgotten) }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(t.post.forgotten.title)).toBeInTheDocument();
    expect(await within(dialog).findByText(/tıp kazandı/)).toBeInTheDocument();
  });

  test("people: an override for someone in the engram, and someone met after", async () => {
    backend([post("person", 3, { personId: "b".repeat(32), name: "Mert", relation: "damadım", rol: "esit", speaker: "Ayşe" }), post("anecdote", 4, { body: "Seni bisiklette hatırlıyorum.", tellerName: "Ayşe" })]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["person", "anecdote"]} people={[person("b".repeat(32), { name: "Mert", relation: "yeğenim" })]} />);
    const list = await screen.findByRole("listbox");
    await user.click(await within(list).findByRole("option", { name: /Mert/ }));
    expect(await screen.findByText(new RegExp(t.post.fields.overrides))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.post.actions.newTitle(t.post.kinds.person.one) }));
    await user.click(screen.getByRole("radio", { name: t.post.fields.newPerson }));
    await user.type(screen.getByRole("textbox", { name: t.post.fields.name }), "Deniz Hanım");
    await user.selectOptions(screen.getByRole("combobox", { name: t.post.fields.rol }), "esit");
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.save) }));
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(1));
    expect(commandCalls("post_add")[0]?.args).toMatchObject({ input: { kind: "person", name: "Deniz Hanım", rol: "esit", personId: null } });
    await user.click(screen.getByRole("radio", { name: t.post.kinds.anecdote.title }));
    expect(await within(screen.getByRole("listbox")).findByRole("option", { name: /bisiklette/ })).toBeInTheDocument();
  });
});

describe("after the snapshot, other kinds", () => {
  test("experiences show their conversation; writings from a piece are read-only; empty lists say so", async () => {
    setDeviceLanguage("en");
    backend([
      post("experience", 5, { title: "Coffee with Ayşe", summary: "We talked about Elif.", transcript: "[10:12] Ayşe: Elif got in!", source: "auto", actor: "auto", speaker: "Ayşe" }),
      post("writing", 6, { title: "A letter", body: "Dear Deniz", artifactId: "e".repeat(32), category: null }),
    ]);
    const user = userEvent.setup();
    const { unmount } = render(<AfterPage kinds={["experience"]} people={[]} />);
    await user.click(await screen.findByRole("option", { name: /Coffee with Ayşe/ }));
    expect(await screen.findByText("[10:12] Ayşe: Elif got in!")).toBeInTheDocument();
    unmount();
    render(<AfterPage kinds={["writing"]} people={[]} />);
    await user.click(await screen.findByRole("option", { name: /A letter/ }));
    expect(await screen.findByText(t.post.fields.fromPiece)).toBeInTheDocument();
    expect(screen.getByText(t.post.fields.uncategorizedHint)).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: t.writings.categories.not.label })).not.toBeInTheDocument();
  });

  test("an empty list explains itself, and headlines fall back sensibly", async () => {
    setDeviceLanguage("tr");
    backend([]);
    render(<AfterPage kinds={["anecdote"]} people={[]} />);
    expect(await screen.findByText(t.post.kinds.anecdote.empty)).toBeInTheDocument();
    expect(headline(post("person", 7, { name: "  Ali  " }))).toBe("Ali");
    expect(headline(post("experience", 8, { summary: "Bir konuşma" }))).toBe("Bir konuşma");
    expect(headline(post("writing", 9, {}))).toBe(t.post.list.untitled);
  });

  test("the switch shows the engram page or the life after the snapshot and remembers the choice", async () => {
    setDeviceLanguage("tr");
    backend([post("memory", 10, { body: "Sonra yaşanan." })]);
    const user = userEvent.setup();
    const view = () => (
      <KesitArea profileId={"a".repeat(32)} page="memories" kinds={["memory"]} people={[]}>
        <SplitPage title="Anılar" aside={<p>liste</p>}>
          <p>engram sayfası</p>
        </SplitPage>
      </KesitArea>
    );
    const { unmount } = render(view());
    expect(screen.getByText("engram sayfası")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: t.post.kesit.before })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("radio", { name: t.post.kesit.after }));
    expect(await screen.findByRole("option", { name: /Sonra yaşanan/ })).toBeInTheDocument();
    expect(screen.queryByText("engram sayfası")).not.toBeInTheDocument();
    unmount();
    render(view());
    expect(await screen.findByRole("option", { name: /Sonra yaşanan/ })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: t.post.kesit.before }));
    expect(screen.getByText("engram sayfası")).toBeInTheDocument();
  });
});
