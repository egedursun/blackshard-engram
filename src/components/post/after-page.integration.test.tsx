import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import "@/test/heavy-page";
import { setDeviceLanguage, t } from "@/i18n";
import { commandCalls, onCommands } from "@/test/ipc";
import { post, postBackend } from "@/test/post-fixtures";
import { prefs } from "@/lib/utils";

import { AfterPage, headline } from "./after-page";
import { RecordOwner } from "./post-meta";
import { KesitArea } from "./kesit-area";
import { kesitOpenKey } from "./kesit";
import { SplitPage } from "@/components/layout/page";

afterEach(() => setDeviceLanguage("tr"));

const BIRTH = "1950-03-01";

describe.each(["tr", "en"] as const)("after the clone (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a memory: the date as its title, edited and deleted, then added with the time control", async () => {
    postBackend([
      post("memory", 1, { body: "Ayşe'nin kızı tıp kazandı.", speaker: "Ayşe", dateSpec: "2026-11", dateFrom: "2026-11-01", dateTo: "2026-11-30" }),
      post("memory", 2, { body: "Komşunun kedisi kayboldu.", sessionId: "d".repeat(32), sessionGone: true, dateSpec: "2026-12-02", dateFrom: "2026-12-02" }),
    ]);
    onCommands({ post_update: (a: Record<string, unknown> | undefined) => ({ ...post("memory", 1, { body: "Ayşe'nin kızı tıp kazandı.", speaker: "Ayşe" }), dateSpec: (a?.input as { when?: string }).when ?? "2026-11", ownerEditedAt: 1_800_000_000_000 }) });
    const user = userEvent.setup();
    render(<AfterPage kinds={["memory"]} people={[]} birthDate={BIRTH} />);
    expect(await screen.findByText(t.post.kinds.memory.count(2))).toBeInTheDocument();
    const list = within(screen.getByRole("listbox"));
    expect(list.getByText(new RegExp(t.post.meta.sessionGone))).toBeInTheDocument();
    await user.click(list.getByRole("option", { name: /tıp kazandı/ }));
    const heading = await screen.findByRole("heading", { level: 2 });
    expect(heading).not.toHaveTextContent("tıp kazandı");
    expect(screen.getByLabelText(t.post.meta.label)).toHaveTextContent(t.human.with("Ayşe"));
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.fields.changeWhen) }));
    const when = await screen.findByRole("dialog");
    expect(within(when).getAllByRole("radio").length).toBeGreaterThan(2);
    await user.keyboard("{Escape}");

    const text = screen.getByRole("textbox", { name: t.post.fields.body });
    await user.clear(text);
    await user.type(text, "Ayşe'nin kızı Ankara'da tıp kazandı.");
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.save) }));
    expect(await screen.findByText(t.post.actions.allSaved)).toBeInTheDocument();
    expect(commandCalls("post_update")[0]?.args).toMatchObject({ key: `memory:${"1".padStart(32, "0")}`, input: { kind: "memory", body: "Ayşe'nin kızı Ankara'da tıp kazandı." } });

    postBackend([post("memory", 2, { body: "Komşunun kedisi kayboldu.", dateSpec: "2026-12-02", dateFrom: "2026-12-02" })]);
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.remove) }));
    const confirm = await screen.findByRole("alertdialog");
    expect(within(confirm).getByText(t.post.actions.removeBody)).toBeInTheDocument();
    await user.click(within(confirm).getByRole("button", { name: t.post.actions.remove }));
    await waitFor(() => expect(screen.getByText(t.post.kinds.memory.count(1))).toBeInTheDocument());
    await waitFor(() => expect(within(screen.getByRole("listbox")).getByRole("option", { name: /Komşunun kedisi/ })).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByRole("heading", { level: 2 })).not.toHaveTextContent(t.post.kinds.memory.newTitle);

    await user.click(screen.getAllByRole("button", { name: t.post.kinds.memory.newTitle })[0]);
    expect(screen.getByText(t.post.fields.whenHint)).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: t.post.fields.body }), "Torunum doğdu.");
    await user.click(screen.getByRole("button", { name: new RegExp(t.post.actions.save) }));
    await waitFor(() => expect(commandCalls("post_add")).toHaveLength(1));
    expect(commandCalls("post_add")[0]?.args).toMatchObject({ input: { kind: "memory", body: "Torunum doğdu." } });
  });

  test("people and anecdotes share one view with equal tabs", async () => {
    postBackend([post("person", 3, { personId: "b".repeat(32), name: "Mert", relation: "damadım", rol: "esit", speaker: "Ayşe" }), post("anecdote", 4, { body: "Seni bisiklette hatırlıyorum.", tellerName: "Ayşe", dateSpec: "1975", dateFrom: "1975-01-01" })]);
    const user = userEvent.setup();
    render(<AfterPage kinds={["person", "anecdote"]} people={[]} />);
    expect(await within(await screen.findByRole("listbox")).findByRole("option", { name: /Mert/ })).toBeInTheDocument();
    expect(screen.getByText(t.post.kinds.person.count(1))).toBeInTheDocument();
    expect(await screen.findByRole("tab", { name: new RegExp(`${t.post.kinds.person.title}\\s*0`) })).toHaveAttribute("aria-selected", "true");
    await user.click(screen.getByRole("tab", { name: new RegExp(t.post.kinds.anecdote.title) }));
    expect(await within(screen.getByRole("listbox")).findByRole("option", { name: /bisiklette/ })).toBeInTheDocument();
    await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: /bisiklette/ }));
    expect(await screen.findByText("Ayşe", { selector: "p" })).toBeInTheDocument();
  });
});

describe("after the clone, other kinds", () => {
  test("experiences keep their conversation in its own section; pieces read as a quote", async () => {
    setDeviceLanguage("en");
    const transcript = Array.from({ length: 60 }, (_, i) => `[10:${String(i).padStart(2, "0")}] Ayşe: line ${i} of a long talk about Elif.`).join("\n");
    postBackend([
      post("experience", 5, { title: "Coffee with Ayşe", summary: "We talked about Elif.", transcript, source: "auto", actor: "auto", speaker: "Ayşe", occurredOn: "2026-11-20" }),
      post("experience", 7, { title: "Short one", summary: "Hi.", source: "auto", actor: "auto" }),
      post("writing", 6, { body: "name,age\nAyşe,70\nMert,40", artifactId: "e".repeat(32), category: null, piece: { kind: "sheet", language: null, title: "A letter", lines: 3, chars: 24 } }),
    ]);
    const user = userEvent.setup();
    const { unmount } = render(<AfterPage kinds={["experience"]} people={[]} />);
    await user.click(await within(await screen.findByRole("listbox")).findByRole("option", { name: /We talked about Elif/ }));
    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent(t.human.with("Ayşe"));
    const section = await screen.findByRole("region", { name: t.post.fields.transcript });
    expect(within(section).getByText(/line 0 of a long talk/)).toBeInTheDocument();
    expect(within(section).getAllByText("Ayşe").length).toBeGreaterThan(0);
    expect(within(section).queryByText(/\[10:00\]/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(t.post.meta.label)).toHaveTextContent(t.human.sources.auto);
    const more = within(section).getByRole("button", { name: new RegExp(t.post.fields.transcriptMore) });
    await user.click(more);
    expect(within(section).getByRole("button", { name: new RegExp(t.post.fields.transcriptLess) })).toHaveAttribute("aria-expanded", "true");
    await user.click(within(screen.getByRole("listbox")).getByRole("option", { name: /Short one/ }));
    expect(await screen.findByText(t.post.fields.noTranscript)).toBeInTheDocument();
    unmount();

    render(<AfterPage kinds={["writing"]} people={[]} />);
    await user.click(await within(await screen.findByRole("listbox")).findByRole("option", { name: /A letter/ }));
    const preview = await screen.findByRole("region", { name: "A letter" });
    expect(preview).toHaveTextContent(`${t.human.pieceKinds.sheet} · ${t.human.piece.columns(2)} · ${t.human.piece.rows(2)}`);
    expect(preview.querySelector("blockquote")).toBeNull();
    expect(screen.queryByRole("textbox", { name: t.post.fields.body })).not.toBeInTheDocument();
    expect(screen.getByText(t.post.fields.uncategorizedHint)).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: t.writings.categories.not.label })).not.toBeInTheDocument();
  });

  test("the owner's own records wear the owner's avatar, and the forgotten list sits under the list", async () => {
    setDeviceLanguage("tr");
    postBackend([post("memory", 3, { body: "Kendi notum", speaker: null, source: "owner" }), post("memory", 4, { body: "Ayşe anlattı", speaker: "Ayşe" })]);
    const user = userEvent.setup();
    render(
      <RecordOwner.Provider value={{ id: "p1", name: "Ege" }}>
        <AfterPage kinds={["memory"]} people={[]} />
      </RecordOwner.Provider>,
    );
    const list = within(await screen.findByRole("listbox"));
    const mine = list.getByRole("option", { name: /Kendi notum/ });
    expect(within(mine).getByText(t.human.you)).toBeInTheDocument();
    expect(within(mine).getByText("E")).toBeInTheDocument();
    expect(within(list.getByRole("option", { name: /Ayşe anlattı/ })).getByText("A")).toBeInTheDocument();
    const forgotten = screen.getByRole("button", { name: new RegExp(t.post.list.forgotten(0).replace(/[()]/g, ".")) });
    expect(forgotten.previousElementSibling).toBe(screen.getByRole("listbox"));
    await user.click(forgotten);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  test("headlines fall back sensibly", () => {
    setDeviceLanguage("tr");
    expect(headline(post("person", 7, { name: "  Ali  " }))).toBe("Ali");
    expect(headline(post("experience", 8, { summary: "Bir konuşma" }))).toBe("Bir konuşma");
    expect(headline(post("writing", 9, {}))).toBe(t.post.list.untitled);
    expect(headline(post("memory", 9, { body: "  Bir   anı " }))).toBe("Bir anı");
  });

  test("the switch sits under the title, shows either side and remembers the choice; a link opens one record", async () => {
    setDeviceLanguage("tr");
    postBackend([post("memory", 10, { body: "Sonra yaşanan." })]);
    const user = userEvent.setup();
    const profile = "a".repeat(32);
    const view = () => (
      <KesitArea profileId={profile} page="memories" kinds={["memory"]} people={[]}>
        <SplitPage title="Anılar" description="Açıklama" aside={<p>liste</p>}>
          <p>engram sayfası</p>
        </SplitPage>
      </KesitArea>
    );
    const { unmount } = render(view());
    expect(screen.getByText("engram sayfası")).toBeInTheDocument();
    const header = screen.getByRole("heading", { level: 1 }).parentElement!;
    expect(header.children[1]).toHaveAttribute("data-kesit-slot");
    expect(screen.getByRole("radio", { name: t.post.kesit.before })).toHaveAttribute("aria-checked", "true");
    await user.click(screen.getByRole("radio", { name: t.post.kesit.after }));
    expect(await screen.findByRole("option", { name: /Sonra yaşanan/ })).toBeInTheDocument();
    expect(screen.queryByText("engram sayfası")).not.toBeInTheDocument();
    unmount();

    prefs.set(kesitOpenKey(profile, "memories"), `memory:${"10".padStart(32, "0")}`);
    render(view());
    expect(await screen.findByRole("option", { name: /Sonra yaşanan/, selected: true })).toBeInTheDocument();
    expect(prefs.get(kesitOpenKey(profile, "memories"))).toBeNull();
    await user.click(screen.getByRole("radio", { name: t.post.kesit.before }));
    expect(screen.getByText("engram sayfası")).toBeInTheDocument();
  });
});
