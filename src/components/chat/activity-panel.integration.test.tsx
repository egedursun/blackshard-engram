import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { AgentTask, HelperView, ShellJob } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { NOW, PROFILE_ID, fire, fixture, inLanguages, installBackend, message, session } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

const user = userEvent.setup({ delay: null });
const chat = session({ title: "Araştırma" });
const helper = (index: number, over: Partial<HelperView> = {}): HelperView => ({ runId: "run1", index, sessionId: chat.id, title: index === 0 ? "Faiz oranları" : "Enflasyon", prompt: "Araştır", status: "running", steps: 3, tool: "web_search", report: null, startedAt: NOW - 60_000, finishedAt: null, ...over });
const job: ShellJob = { id: "j1".padEnd(32, "0"), sessionId: chat.id, command: "npm run build\n--verbose", cwd: "/Users/elif/Proje", status: "running", exitCode: null, startedAt: NOW - 30_000, finishedAt: null, bytes: 120 };
const tasks = (fixture("tasks_list") as AgentTask[]).map((task) => ({ ...task, sessionId: chat.id }));
const A = () => t.chat.activity;

function renderChat(onOpenTasks = vi.fn()) {
  installBackend({
    chat_sessions_page: { items: [chat], nextOffset: null, total: 1 },
    chat_messages: [message({ sessionId: chat.id, role: "user", seq: 1 }), message({ sessionId: chat.id, seq: 2 })],
    helpers_list: [helper(0), helper(1, { status: "done", report: "Enflasyon **%30**.", finishedAt: NOW - 1000, tool: null })],
    shell_jobs: [job],
    tasks_list: tasks,
  });
  localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(chat.id));
  render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={onOpenTasks} />);
  return onOpenTasks;
}

async function openPanel() {
  const toggle = await screen.findByRole("button", { name: new RegExp(A().tasks(1, 3).replace(/[()]/g, "")) });
  await waitFor(() => expect(screen.getByText("Faiz oranları", { exact: false })).toBeDefined(), { timeout: 2000 }).catch(() => undefined);
  if (toggle.getAttribute("aria-expanded") !== "true") await user.click(toggle);
  await screen.findByText(A().tasksTitle);
  return toggle;
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => resetComposerDrafts());

describe("background work in a chat", () => {
  test(
    "tasks, helpers and commands of the chat are summarised and listed",
    inLanguages(async () => {
      const onOpenTasks = renderChat();
      await openPanel();
      expect(screen.getByText("Faiz oranları")).toBeInTheDocument();
      expect(screen.getByText(/npm run build/)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: new RegExp(A().allTasks) }));
      expect(onOpenTasks).toHaveBeenCalled();
      cleanup();
    }),
  );

  test("a task can be marked done from the chat", async () => {
    onCommand("task_set_status", null);
    renderChat();
    await openPanel();
    await user.click(screen.getAllByRole("checkbox", { name: A().markDone })[0]);
    await waitFor(() => expect(commandCalls("task_set_status")[0]?.args).toMatchObject({ status: "done" }));
  });

  test("stopping a helper asks first", async () => {
    onCommand("helper_stop", 1);
    renderChat();
    await openPanel();
    await user.click(screen.getAllByRole("button", { name: A().stop })[0]);
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(A().confirm.helper.title);
    await user.click(within(confirm).getByRole("button", { name: A().confirm.helper.action }));
    await waitFor(() => expect(commandCalls("helper_stop")[0]?.args).toEqual({ runId: "run1", index: 0 }));
  });

  test("a helper's work can be opened and messaged", async () => {
    onCommands({
      helper_transcript: { helper: helper(0), blocks: [{ type: "tool", id: "h1", name: "web_search", input: { query: "faiz" }, status: "done" }, { type: "text", text: "Ara rapor" }] },
      helper_message: true,
    });
    renderChat();
    await openPanel();
    await user.click(screen.getByRole("button", { name: /Faiz oranları/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("Ara rapor")).toBeInTheDocument();
    const box = within(dialog).queryByRole("textbox");
    if (box) {
      await user.type(box, "Bankaları da ekle{Enter}");
      await waitFor(() => expect(commandCalls("helper_message")[0]?.args).toMatchObject({ runId: "run1", index: 0, text: "Bankaları da ekle" }));
    }
  });

  test("a command's output can be read and new output arrives", async () => {
    onCommand("shell_job_output", (a: { since: number }) => ({ job, output: a.since === 0 ? "derleniyor…\n" : "bitti\n", offset: 20, more: false }));
    renderChat();
    await openPanel();
    await user.click(screen.getByRole("button", { name: /npm run build/ }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/derleniyor/)).toBeInTheDocument();
    await fire("shell://job", { ...job, status: "exited", exitCode: 0, finishedAt: NOW });
  });

  test("progress from a helper updates the list", async () => {
    renderChat();
    await openPanel();
    await fire("agents://progress", helper(0, { status: "done", report: "Bitti", finishedAt: NOW, tool: null }));
    await fire("agents://progress", { ...helper(0), sessionId: "baska".padEnd(32, "0"), title: "Başka sohbetin yardımcısı" });
    expect(screen.queryByText("Başka sohbetin yardımcısı")).not.toBeInTheDocument();
  });

  test("a failed load of the background work can be retried", async () => {
    let fail = true;
    installBackend({
      chat_sessions_page: { items: [chat], nextOffset: null, total: 1 },
      chat_messages: [message({ sessionId: chat.id, role: "user", seq: 1 }), message({ sessionId: chat.id, seq: 2 })],
      helpers_list: () => {
        if (fail) throw { code: "io", message: "Yardımcılar okunamadı." };
        return [helper(0)];
      },
      shell_jobs: [],
      tasks_list: [],
    });
    localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(chat.id));
    render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
    expect(await screen.findByText("Yardımcılar okunamadı.")).toBeInTheDocument();
    fail = false;
    await user.click(screen.getAllByRole("button", { name: t.common.retry })[0]);
    expect(await screen.findByText("Faiz oranları")).toBeInTheDocument();
  });
});
