import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatMessage, ChatSession } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, fire, fixture, inLanguages, installBackend, message, page, session } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

const ACTIVE = `blackshard.chat.${PROFILE_ID}`;

function renderPage() {
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

function withSessions(list: ChatSession[], messages: Record<string, ChatMessage[]> = {}) {
  installBackend({
    chat_sessions_page: (a: { query: string | null; offset: number }) => {
      const found = a?.query ? list.filter((s) => s.title.toLowerCase().includes(String(a.query).toLowerCase())) : list;
      return page(found.slice(a?.offset ?? 0));
    },
    chat_messages: (a: { sessionId: string }) => messages[a.sessionId] ?? [],
  });
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => {
  resetComposerDrafts();
});

describe("chat page", () => {
  test(
    "lists the chats and opens the remembered one with its messages",
    inLanguages(async () => {
      const a = session({ title: "Babamın dükkânı" });
      const b = session({ title: "Kapadokya gezisi" });
      const user = message({ sessionId: a.id, role: "user", seq: 1 });
      const reply = message({ sessionId: a.id, seq: 2 });
      withSessions([a, b], { [a.id]: [user, reply] });
      localStorage.setItem(ACTIVE, JSON.stringify(a.id));
      const view = renderPage();
      expect(await screen.findByText("Evet, kapısı yeşildi ve içi tarçın kokardı.")).toBeInTheDocument();
      expect(screen.getByText("Babamın dükkânını hatırlıyor musun?")).toBeInTheDocument();
      expect((await screen.findAllByText("Kapadokya gezisi")).length).toBeGreaterThan(0);
      expect(commandCalls("chat_mark_read").some((c) => c.args?.sessionId === a.id)).toBe(true);
      expect(screen.getByRole("textbox", { name: t.chat.composer.placeholder })).toBeEnabled();
      view.unmount();
    }),
  );

  test("sends a message into the open chat and shows the streamed answer", async () => {
    const a = session({ title: "Babamın dükkânı", messageCount: 0 });
    withSessions([a]);
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    const sentUser = message({ sessionId: a.id, role: "user", seq: 1, content: { text: "Bugün ne yaptın?", attachments: [] } });
    const pending = message({ sessionId: a.id, seq: 2, status: "streaming", content: { blocks: [] } });
    onCommand("chat_send", () => ({ session: { ...a, messageCount: 2 }, user: sentUser, assistant: pending }));
    renderPage();
    const box = await screen.findByRole("textbox", { name: t.chat.composer.placeholder });
    await waitFor(() => expect(box).toBeEnabled());
    await userEvent.type(box, "Bugün ne yaptın?{Enter}");
    await waitFor(() => expect(commandCalls("chat_send")).toHaveLength(1));
    expect(commandCalls("chat_send")[0].args).toMatchObject({ sessionId: a.id, text: "Bugün ne yaptın?", attachments: [] });
    expect(await screen.findByText("Bugün ne yaptın?")).toBeInTheDocument();
    expect(box).toHaveValue("");
    expect(await screen.findByRole("button", { name: t.chat.composer.stop })).toBeInTheDocument();
    await fire("chat://message", { ...pending, status: "done", content: { blocks: [{ type: "text", text: "Bahçeyi suladım." }] } });
    expect(await screen.findByText("Bahçeyi suladım.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: t.chat.composer.stop })).not.toBeInTheDocument());
  });

  test("a failed send keeps the text and shows the error until it is closed", async () => {
    const a = session({ messageCount: 0 });
    withSessions([a]);
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    onCommand("chat_send", () => {
      throw { code: "provider", message: "Sağlayıcı yanıt vermedi." };
    });
    renderPage();
    const box = await screen.findByRole("textbox", { name: t.chat.composer.placeholder });
    await waitFor(() => expect(box).toBeEnabled());
    await userEvent.type(box, "Merhaba{Enter}");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Sağlayıcı yanıt vermedi.");
    expect(box).toHaveValue("Merhaba");
    await userEvent.click(within(alert).getByRole("button", { name: t.common.close }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  test("a new chat reuses the empty chat the backend already has", async () => {
    const a = session({ title: "Eski sohbet" });
    const empty = session({ title: "", messageCount: 0 });
    withSessions([a]);
    onCommand("chat_empty_session", empty);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: t.chat.page.newChat }));
    await waitFor(() => expect(localStorage.getItem(ACTIVE)).toBe(JSON.stringify(empty.id)));
    expect(commandCalls("chat_create_session")).toHaveLength(0);
  });

  test("a new chat is created when there is no empty one", async () => {
    const created = session({ title: "", messageCount: 0 });
    withSessions([]);
    onCommand("chat_empty_session", null);
    onCommand("chat_create_session", created);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: t.chat.page.newChat }));
    await waitFor(() => expect(commandCalls("chat_create_session")).toHaveLength(1));
    await waitFor(() => expect(localStorage.getItem(ACTIVE)).toBe(JSON.stringify(created.id)));
  });

  test("a new chat on the own tab never reuses an empty Collective conversation picked on Outgoing", async () => {
    const own = session({ title: "Eski sohbet" });
    const contact = session({ title: "Deniz Leyla Aksu", messageCount: 0, preview: null, thread: "h2a", peer: "d".repeat(32) });
    const created = session({ title: "", messageCount: 0 });
    installBackend({
      chat_sessions_page: (a: { tab?: string }) => page(a?.tab === "out" ? [contact] : a?.tab === "in" ? [] : [own]),
      chat_messages: [],
      chat_get_session: (a: { sessionId: string }) => [own, contact, created].find((s) => s.id === a.sessionId) ?? null,
    });
    onCommand("chat_empty_session", contact);
    onCommand("chat_create_session", created);
    renderPage();
    const tabs = await screen.findByRole("radiogroup", { name: t.chat.talk.tabsLabel });
    await userEvent.click(within(tabs).getByRole("radio", { name: new RegExp(t.chat.talk.tabs.out) }));
    await userEvent.click(await screen.findByText("Deniz Leyla Aksu"));
    await waitFor(() => expect(localStorage.getItem(ACTIVE)).toBe(JSON.stringify(contact.id)));
    await userEvent.click(within(tabs).getByRole("radio", { name: new RegExp(t.chat.talk.tabs.own) }));
    await userEvent.click(await screen.findByRole("button", { name: t.chat.page.newChat }));
    await waitFor(() => expect(commandCalls("chat_create_session")).toHaveLength(1));
    await waitFor(() => expect(localStorage.getItem(ACTIVE)).toBe(JSON.stringify(created.id)));
    expect(screen.queryByText(t.chat.talk.pickPrompt)).not.toBeInTheDocument();
  });

  const typed: [string, Partial<ChatSession>][] = [
    ["an API key's connection workspace", { title: "Test Key · bağlantı", connection: true }],
    ["an Outgoing Collective conversation", { title: "Deniz Leyla Aksu", thread: "h2a", peer: "d".repeat(32) }],
    ["an Outgoing room", { title: "Deniz, Ali", room: { id: "r".repeat(32), side: "out", people: ["d".repeat(32), "a".repeat(32)] } }],
    ["an Incoming Collective conversation", { title: "Ayşe", thread: "in", peer: "e".repeat(32), speaker: "e".repeat(32) }],
    ["an Incoming room", { title: "Ayşe", peer: "e".repeat(32), room: { id: "q".repeat(32), side: "in", caller: "e".repeat(32), people: ["e".repeat(32)] } }],
    ["a reaching-out conversation", { title: "Kendiliğinden", proactive: true }],
    ["a chat with a speaker", { title: "Ayşe ile", speaker: "Ayşe", speakerSource: "user" }],
  ];

  test.each(typed)("New chat on the own tab after %s opens a fresh own chat", async (_kind, over) => {
    const previous = session({ messageCount: 0, preview: null, ...over });
    const created = session({ title: "Yeni sohbet", messageCount: 0, preview: null });
    installBackend({
      chat_sessions_page: (a: { tab?: string }) => page(a?.tab === "own" || !a?.tab ? [previous] : []),
      chat_messages: [],
      chat_get_session: (a: { sessionId: string }) => [previous, created].find((s) => s.id === a.sessionId) ?? null,
    });
    onCommand("chat_empty_session", previous);
    onCommand("chat_create_session", created);
    localStorage.setItem(ACTIVE, JSON.stringify(previous.id));
    renderPage();
    await waitFor(() => expect(commandCalls("chat_get_session").length + commandCalls("chat_sessions_page").length).toBeGreaterThan(0));
    await userEvent.click(await screen.findByRole("button", { name: t.chat.page.newChat }));
    await waitFor(() => expect(commandCalls("chat_create_session")).toHaveLength(1));
    await waitFor(() => expect(localStorage.getItem(ACTIVE)).toBe(JSON.stringify(created.id)));
    const library = await screen.findByRole("button", { name: new RegExp(t.chat.artifacts.library) });
    const header = library.closest("header") as HTMLElement;
    expect(within(header).getByText(t.chat.page.newChat)).toBeInTheDocument();
    expect(within(header).getByText(t.chat.page.noMessagesYet)).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: new RegExp(t.chat.page.settings) })).toBeInTheDocument();
    expect(within(header).queryByText(String(over.title))).not.toBeInTheDocument();
    expect(await screen.findByText(t.chat.page.greeting("Elif"))).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: t.chat.page.connectionTitle })).not.toBeInTheDocument();
    expect(screen.queryByText(t.chat.talk.pickPrompt)).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: t.chat.composer.placeholder })).toBeInTheDocument();
  });

  test("deleting a chat asks first and removes it from the list", async () => {
    const a = session({ title: "Silinecek sohbet" });
    const b = session({ title: "Kalacak sohbet" });
    withSessions([a, b]);
    onCommand("chat_delete_session", null);
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    renderPage();
    await screen.findAllByText("Silinecek sohbet");
    const item = screen.getAllByRole("button", { name: t.chat.page.options })[0];
    await userEvent.click(item);
    await userEvent.click(await screen.findByRole("menuitem", { name: t.common.delete }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(t.chat.page.deleteTitle);
    await userEvent.click(within(dialog).getByRole("button", { name: t.common.delete }));
    await waitFor(() => expect(commandCalls("chat_delete_session")[0]?.args).toEqual({ sessionId: a.id }));
    await waitFor(() => expect(screen.queryByText("Silinecek sohbet")).not.toBeInTheDocument());
    expect(localStorage.getItem(ACTIVE)).toBe("null");
  });

  test("searching waits for typing to settle and asks the backend with the query", async () => {
    const a = session({ title: "Babamın dükkânı" });
    const b = session({ title: "Kapadokya gezisi" });
    withSessions([a, b]);
    renderPage();
    await screen.findAllByText("Kapadokya gezisi");
    await userEvent.type(screen.getByRole("searchbox", { name: t.chat.page.searchChats }), "kapa");
    await waitFor(() => expect(commandCalls("chat_sessions_page").some((c) => c.args?.query === "kapa")).toBe(true));
    await waitFor(() => expect(screen.queryByText("Babamın dükkânı")).not.toBeInTheDocument());
    expect(commandCalls("chat_sessions_page").some((c) => c.args?.query === "k")).toBe(false);
  });

  test("without any connection the page shows the connection guide", async () => {
    withSessions([]);
    onCommand("claude_status", { ...fixture("claude_status"), loggedIn: false });
    onCommand("codex_status", { ...fixture("codex_status"), loggedIn: false });
    onCommand("grok_status", { ...fixture("grok_status"), loggedIn: false });
    onCommand("api_connections", []);
    renderPage();
    expect((await screen.findAllByText(t.chat.connectGuide.title("Elif"))).length).toBeGreaterThan(0);
  });

  test("while the memory index is getting ready the composer is locked and says why", async () => {
    withSessions([]);
    onCommand("search_status", { ...fixture("search_status"), phase: "indexing" });
    renderPage();
    const box = await screen.findByRole("textbox", { name: t.chat.composer.placeholder });
    await waitFor(() => expect(box).toHaveAttribute("placeholder", t.chat.page.disabled.memoryPreparing));
    expect(box).toBeDisabled();
  });

  test("when the chosen provider is not signed in it offers the one that is", async () => {
    withSessions([]);
    onCommand("chat_settings_get", { ...fixture("chat_settings_get"), provider: "claude" });
    onCommand("claude_status", { ...fixture("claude_status"), loggedIn: false });
    onCommand("chat_settings_set", (a: { settings: unknown }) => a.settings);
    renderPage();
    const button = await screen.findByRole("button", { name: t.chat.page.continueWith("Codex") });
    await userEvent.click(button);
    await waitFor(() => expect(commandCalls("chat_settings_set")[0]?.args).toMatchObject({ settings: { provider: "codex" } }));
  });

  test("rewinding to a message puts its text back in the composer and trims the chat", async () => {
    const a = session();
    const first = message({ sessionId: a.id, role: "user", seq: 1, content: { text: "İlk soru", attachments: [] } });
    const answer = message({ sessionId: a.id, seq: 2, content: { blocks: [{ type: "text", text: "İlk cevap" }] } });
    withSessions([a], { [a.id]: [first, answer] });
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    onCommand("chat_rewind_preview", { files: ["/Users/elif/notlar.md"], messages: 2 });
    onCommand("chat_rewind", { text: "İlk soru", restored: ["/Users/elif/notlar.md"] });
    renderPage();
    await screen.findByText("İlk cevap");
    await userEvent.click(screen.getByRole("button", { name: t.chat.rewindHere }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("radio", { name: new RegExp(t.chat.rewind.both) }));
    await userEvent.click(within(dialog).getByRole("button", { name: t.chat.rewind.confirm }));
    await waitFor(() => expect(commandCalls("chat_rewind")[0]?.args).toEqual({ messageId: first.id, mode: "both" }));
    await waitFor(() => expect(screen.queryByText("İlk cevap")).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: t.chat.composer.placeholder })).toHaveValue("İlk soru");
    expect(await screen.findByText(t.chat.rewind.restored(1))).toBeInTheDocument();
  });

  test("regenerating an answer that changed files asks whether to restore them", async () => {
    const a = session();
    const ask = message({ sessionId: a.id, role: "user", seq: 1 });
    const answer = message({ sessionId: a.id, seq: 2, content: { blocks: [{ type: "text", text: "Eski cevap" }] } });
    withSessions([a], { [a.id]: [ask, answer] });
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    onCommand("chat_rewind_preview", { files: ["/Users/elif/plan.txt"], messages: 1 });
    onCommand("chat_retry", message({ sessionId: a.id, seq: 2, status: "streaming", content: { blocks: [] } }));
    renderPage();
    await screen.findByText("Eski cevap");
    await userEvent.click(screen.getByRole("button", { name: t.chat.page.regenerate }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: t.chat.rewind.keepFiles }));
    await waitFor(() => expect(commandCalls("chat_retry")[0]?.args).toEqual({ messageId: answer.id, restoreFiles: false }));
    await waitFor(() => expect(screen.queryByText("Eski cevap")).not.toBeInTheDocument());
  });

  test("an answer finishing in another chat marks that chat as working until it ends", async () => {
    const a = session({ title: "Açık sohbet" });
    const b = session({ title: "Arka plandaki sohbet" });
    withSessions([a, b]);
    localStorage.setItem(ACTIVE, JSON.stringify(a.id));
    renderPage();
    await screen.findAllByText("Arka plandaki sohbet");
    const before = commandCalls("chat_sessions_page").length;
    await fire("chat://message", message({ sessionId: b.id, status: "streaming" }));
    await fire("chat://message", message({ sessionId: b.id, status: "done" }));
    await waitFor(() => expect(commandCalls("chat_sessions_page").length).toBeGreaterThan(before));
  });
});
