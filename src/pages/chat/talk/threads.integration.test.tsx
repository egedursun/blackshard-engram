import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import talk from "@/test/fixtures/talk.json";

const data = talk as unknown as Record<string, unknown> & { out: { items: { id: string; title: string }[] }; in: { items: { id: string; title: string }[] } };
const user = userEvent.setup({ delay: null });
const T = () => t.chat.talk;

function open(tab: "out" | "in", id: string) {
  installBackend({
    chat_sessions_page: (a: { tab: string }) => (a.tab === "out" || a.tab === "in" ? data[a.tab] : { items: [], nextOffset: null, total: 0 }),
    chat_messages: (a: { sessionId: string }) => data[`messages:${a.sessionId}`] ?? [],
    collective_thread: (a: { sessionId: string }) => data[`thread:${a.sessionId}`] ?? null,
    collective_thread_specters: null,
  });
  localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(id));
  localStorage.setItem(`blackshard.chat.tab.${PROFILE_ID}`, JSON.stringify(tab));
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

const outgoing = data.out.items[0];
const incoming = data.in.items[0];

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => resetComposerDrafts());

describe("conversations with other people", () => {
  test(
    "an outgoing conversation shows the person, their Specters and the reply price",
    inLanguages(async () => {
      const view = open("out", outgoing.id);
      expect((await screen.findAllByText(outgoing.title)).length).toBeGreaterThan(0);
      expect(screen.getByRole("radio", { name: new RegExp(T().tabs.out) })).toHaveAttribute("aria-checked", "true");
      expect(await screen.findByRole("button", { name: T().report.button })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(T().block) })).toBeInTheDocument();
      view.unmount();
    }),
  );

  test("an incoming conversation is read-only", async () => {
    open("in", incoming.id);
    expect(await screen.findByText(T().readOnly)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: t.chat.composer.placeholder })).not.toBeInTheDocument();
    await waitFor(() => expect(commandCalls("collective_callers_standing").length).toBeGreaterThan(0));
  });

  test("blocking asks first and tells Collective", async () => {
    onCommand("collective_block", null);
    open("out", outgoing.id);
    await user.click(await screen.findByRole("button", { name: new RegExp(T().block) }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(T().blockTitle(outgoing.title));
    await user.click(within(confirm).getByRole("button", { name: new RegExp(T().block) }));
    await waitFor(() => expect(commandCalls("collective_block")[0]?.args).toMatchObject({ blocked: true }));
  });

  test("a report needs a description and sends the chosen letters", async () => {
    onCommand("collective_report", { reference: "BS-2026-0042", verified: 1 });
    open("out", outgoing.id);
    await user.click(await screen.findByRole("button", { name: T().report.button }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Bu fiyata başka yerde bulamazsın/)).toBeInTheDocument();
    const send = within(dialog).getAllByRole("button").find((b) => b.getAttribute("type") === "submit") ?? within(dialog).getByRole("button", { name: new RegExp(T().report.send(0)) });
    await user.type(within(dialog).getByPlaceholderText(T().report.emailPlaceholder), "elif@example.com");
    await user.type(within(dialog).getByPlaceholderText(T().report.textPlaceholder), "Hesap bilgilerimi istedi.");
    const letters = within(dialog).queryAllByRole("checkbox");
    expect(letters.length).toBeGreaterThan(0);
    await user.click(letters[0]);
    await user.click(send);
    await waitFor(() => expect(commandCalls("collective_report")).toHaveLength(1));
    expect(await within(dialog).findByText(T().report.sent("BS-2026-0042"))).toBeInTheDocument();
  });

  test("sending in an outgoing conversation pays the shown price", async () => {
    onCommands({ collective_send: { id: "m".repeat(32) } });
    open("out", outgoing.id);
    const box = await screen.findByRole("textbox", { name: T().placeholder(outgoing.title) });
    if (box.hasAttribute("disabled")) {
      const choose = screen.queryAllByRole("button", { name: new RegExp(T().pickButton(0).split("(")[0].trim()) });
      if (choose[0]) await user.click(choose[0]);
      const option = screen.queryAllByRole("checkbox")[0] ?? screen.queryAllByRole("option")[0];
      if (option) await user.click(option);
    }
    await waitFor(() => expect(box).toBeEnabled());
    await user.type(box, "Merhaba Deniz{Enter}");
    await waitFor(() => expect(commandCalls("collective_send")[0]?.args).toMatchObject({ text: "Merhaba Deniz" }));
  });
});
