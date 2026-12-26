import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatQuestion, ToolApproval } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { NOW, PROFILE_ID, fire, inLanguages, installBackend, message, session } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

const user = userEvent.setup({ delay: null });
const chat = session({ title: "Plan" });
const other = session({ title: "Başka sohbet" });

const oneQuestion: ChatQuestion = {
  id: "q1".padEnd(32, "0"),
  sessionId: chat.id,
  createdAt: NOW,
  status: "pending",
  questions: [{ question: "Hangi şehre gidelim?", header: "Şehir", multiSelect: false, options: [{ label: "İzmir", description: "Deniz kenarı", preview: null }, { label: "Ankara", description: null, preview: null }] }],
};

const twoQuestions: ChatQuestion = {
  ...oneQuestion,
  id: "q2".padEnd(32, "0"),
  questions: [
    { question: "Ne zaman?", header: "Tarih", multiSelect: false, options: [{ label: "Haziran", description: null, preview: "**Haziran** sıcak olur." }, { label: "Eylül", description: null, preview: "Eylül serin." }] },
    { question: "Kimler gelsin?", header: null, multiSelect: true, options: [{ label: "Deniz", description: null, preview: null }, { label: "Mert", description: null, preview: null }] },
  ],
};

const approval = (over: Partial<ToolApproval> = {}): ToolApproval => ({ id: "ap".padEnd(32, "0"), sessionId: chat.id, scope: "shell", tool: "shell_run", detail: "npm run build", cwd: "/Users/elif/Proje", agent: null, suggestion: "npm run *", createdAt: NOW, status: "pending", ...over });

function renderChat(questions: ChatQuestion[] = [], approvals: ToolApproval[] = []) {
  installBackend({
    chat_sessions_page: { items: [chat, other], nextOffset: null, total: 2 },
    chat_messages: [message({ sessionId: chat.id, role: "user", seq: 1 }), message({ sessionId: chat.id, seq: 2, status: "streaming", content: { blocks: [] } })],
    chat_questions: questions,
    tools_approvals: approvals,
  });
  localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(chat.id));
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

const Q = () => t.chat.questions;
const A = () => t.chat.approvals;

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => resetComposerDrafts());

describe("questions from the clone", () => {
  test(
    "a single question is answered with one click",
    inLanguages(async () => {
      onCommand("chat_question_answer", true);
      const view = renderChat([oneQuestion]);
      const bar = await screen.findByRole("dialog", { name: "Hangi şehre gidelim?" });
      expect(within(bar).getByText(Q().title("Elif"))).toBeInTheDocument();
      await user.click(within(bar).getByRole("radio", { name: /İzmir/ }));
      await waitFor(() => expect(commandCalls("chat_question_answer")[0]?.args).toEqual({ id: oneQuestion.id, answer: { answers: [{ choices: ["İzmir"], other: null }] } }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Hangi şehre gidelim?" })).not.toBeInTheDocument());
      view.unmount();
    }),
  );

  test("a typed answer can replace the options", async () => {
    onCommand("chat_question_answer", true);
    renderChat([oneQuestion]);
    const bar = await screen.findByRole("dialog", { name: "Hangi şehre gidelim?" });
    await user.type(within(bar).getByRole("textbox", { name: Q().other }), "Bursa{Enter}");
    await waitFor(() => expect(commandCalls("chat_question_answer")[0]?.args).toMatchObject({ answer: { answers: [{ choices: [], other: "Bursa" }] } }));
  });

  test("several questions are stepped through, previewed and reviewed before sending", async () => {
    onCommand("chat_question_answer", true);
    renderChat([twoQuestions]);
    const bar = await screen.findByRole("dialog", { name: "Ne zaman?" });
    expect(within(bar).getByLabelText(Q().preview("Haziran"))).toHaveTextContent("Haziran sıcak olur.");
    await user.click(within(bar).getByRole("radio", { name: "Haziran" }));
    const second = await screen.findByRole("dialog", { name: "Kimler gelsin?" });
    await user.click(within(second).getByRole("checkbox", { name: "Deniz" }));
    await user.click(within(second).getByRole("checkbox", { name: "Mert" }));
    await user.click(within(second).getByRole("checkbox", { name: "Mert" }));
    await user.click(within(second).getByRole("button", { name: new RegExp(Q().next) }));
    expect(within(second).getByRole("tab", { name: Q().review })).toHaveAttribute("aria-selected", "true");
    expect(within(second).getByText("Deniz")).toBeInTheDocument();
    await user.click(within(second).getByRole("button", { name: Q().send }));
    await waitFor(() => expect(commandCalls("chat_question_answer")[0]?.args).toMatchObject({ answer: { answers: [{ choices: ["Haziran"], other: null }, { choices: ["Deniz"], other: null }] } }));
  });

  test("a question that is re-sent while being answered keeps the answers given so far", async () => {
    renderChat([twoQuestions]);
    const bar = await screen.findByRole("dialog", { name: "Ne zaman?" });
    await user.click(within(bar).getByRole("radio", { name: "Eylül" }));
    await screen.findByRole("dialog", { name: "Kimler gelsin?" });
    await fire("chat://question", structuredClone(twoQuestions));
    const again = screen.getByRole("dialog", { name: "Kimler gelsin?" });
    await user.click(within(again).getByRole("tab", { name: /Tarih/ }));
    expect(within(again).getByRole("radio", { name: "Eylül" })).toHaveAttribute("aria-checked", "true");
  });

  test("a failed answer stays on screen with the reason", async () => {
    onCommand("chat_question_answer", () => {
      throw { code: "io", message: "Yanıt gönderilemedi." };
    });
    renderChat([oneQuestion]);
    const bar = await screen.findByRole("dialog", { name: "Hangi şehre gidelim?" });
    await user.click(within(bar).getByRole("radio", { name: /Ankara/ }));
    expect(await within(bar).findByText("Yanıt gönderilemedi.")).toBeInTheDocument();
    expect(within(bar).getByRole("radio", { name: /Ankara/ })).toBeEnabled();
  });

  test("a question answered elsewhere disappears", async () => {
    renderChat([oneQuestion]);
    await screen.findByRole("dialog", { name: "Hangi şehre gidelim?" });
    await fire("chat://question", { ...oneQuestion, status: "answered" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Hangi şehre gidelim?" })).not.toBeInTheDocument());
  });
});

describe("approvals", () => {
  test(
    "a command waiting for permission can be allowed once",
    inLanguages(async () => {
      onCommand("tools_approval_decide", true);
      const view = renderChat([], [approval()]);
      const bar = await screen.findByRole("alertdialog", { name: A().title.shell("Elif", "") });
      expect(within(bar).getByText("/Users/elif/Proje")).toBeInTheDocument();
      await user.click(within(bar).getByRole("button", { name: A().allow }));
      await waitFor(() => expect(commandCalls("tools_approval_decide")[0]?.args).toEqual({ id: approval().id, choice: "once", pattern: null }));
      view.unmount();
    }),
  );

  test("always allowing sends the suggested rule, and denying is possible", async () => {
    onCommand("tools_approval_decide", true);
    renderChat([], [approval(), approval({ id: "ap2".padEnd(32, "0"), scope: "write", tool: "file_delete", detail: "/Users/elif/eski.txt", suggestion: null })]);
    const bar = await screen.findByRole("alertdialog", { name: A().title.shell("Elif", "") });
    expect(within(bar).getByText(A().waiting(2))).toBeInTheDocument();
    await user.click(within(bar).getByRole("button", { name: A().always.shell("npm run") }));
    await waitFor(() => expect(commandCalls("tools_approval_decide")[0]?.args).toEqual({ id: approval().id, choice: "always", pattern: "npm run *" }));
    const next = await screen.findByRole("alertdialog", { name: A().deleteTitle("Elif") });
    await user.click(within(next).getByRole("button", { name: A().deny }));
    await waitFor(() => expect(commandCalls("tools_approval_decide")[1]?.args).toMatchObject({ choice: "deny" }));
  });

  test("a chat waiting for permission is marked in the list", async () => {
    renderChat([], [approval({ sessionId: other.id })]);
    await screen.findAllByText("Başka sohbet");
    expect(await screen.findByLabelText(A().waiting(1))).toBeInTheDocument();
  });
});
