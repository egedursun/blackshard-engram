import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { InnerDraft, ProactiveView } from "@/lib/api";
import { AutomationPage } from "@/pages/automation-page";
import { fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

const user = userEvent.setup({ delay: null });
const I = () => t.automation.proactive.inner;
let view: ProactiveView;

async function openInner() {
  render(<AutomationPage name="Elif" onOpenChat={() => undefined} />);
  await user.click(screen.getByRole("tab", { name: new RegExp(t.automation.tiles.proactive.label) }));
  await user.click(await screen.findByRole("button", { name: new RegExp(I().advanced) }));
  return screen.findByText(I().title);
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
  view = fixture("proactive_get") as ProactiveView;
  installBackend({
    proactive_get: () => view,
    proactive_conversations: fixture("proactive_conversations"),
    proactive_inner_add: (a: { draft: InnerDraft }) => (view = { ...view, inner: [...(view.inner ?? []), { id: "nw".repeat(16), ...a.draft, createdAt: 1, updatedAt: 1 }] }),
    proactive_inner_edit: (a: { id: string; draft: InnerDraft }) => (view = { ...view, inner: (view.inner ?? []).map((i) => (i.id === a.id ? { ...i, ...a.draft } : i)) }),
    proactive_inner_delete: (a: { id: string }) => (view = { ...view, inner: (view.inner ?? []).filter((i) => i.id !== a.id) }),
  });
});

describe("inner states", () => {
  test(
    "the inner states the clone carries are listed by kind",
    inLanguages(async () => {
      await openInner();
      expect(screen.getByText(/İçimde tatlı bir özlem var/)).toBeInTheDocument();
      expect(screen.getAllByText(I().kinds.feeling).length).toBeGreaterThan(0);
      cleanup();
    }),
  );

  test("a new counted intent is added with Ctrl+Enter and shows its wakes left", async () => {
    await openInner();
    await user.click(screen.getByRole("button", { name: new RegExp(I().add) }));
    expect(screen.queryByRole("textbox", { name: I().wakesLabel })).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: I().lifetimes.count }));
    const wakes = screen.getByRole("textbox", { name: I().wakesLabel });
    expect(wakes).toHaveValue("1");
    await user.clear(wakes);
    await user.type(wakes, "3x");
    expect(wakes).toHaveValue("3");
    await user.type(screen.getByRole("textbox", { name: I().textLabel }), "  Mert'e kitabı sormak istiyorum.  ");
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(commandCalls("proactive_inner_add")[0]?.args).toMatchObject({ draft: { text: "Mert'e kitabı sormak istiyorum.", wakes: 3 } }));
    expect(await screen.findByText("Mert'e kitabı sormak istiyorum.")).toBeInTheDocument();
    expect(screen.getByText(I().wakesLeft(3))).toBeInTheDocument();
  });

  test("a wake count out of range blocks saving and switching to repeating clears it", async () => {
    await openInner();
    await user.click(screen.getByRole("button", { name: new RegExp(I().add) }));
    await user.click(screen.getByRole("radio", { name: I().lifetimes.count }));
    await user.type(screen.getByRole("textbox", { name: I().textLabel }), "Bir düşünce");
    const wakes = screen.getByRole("textbox", { name: I().wakesLabel });
    await user.clear(wakes);
    await user.type(wakes, "0");
    expect(screen.getByText(I().wakesRange)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(I().create) })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: I().lifetimes.repeat }));
    expect(screen.queryByRole("textbox", { name: I().wakesLabel })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(I().create) }));
    await waitFor(() => expect(commandCalls("proactive_inner_add")[0]?.args).toMatchObject({ draft: { text: "Bir düşünce", wakes: null } }));
  });

  test("an existing one is edited and Escape cancels a second edit", async () => {
    await openInner();
    const first = view.inner![0];
    await user.click(screen.getAllByRole("button", { name: I().edit })[0]);
    const box = screen.getByRole("textbox", { name: I().textLabel });
    await user.clear(box);
    await user.type(box, "Bugün sakinim.");
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.save) }));
    await waitFor(() => expect(commandCalls("proactive_inner_edit")[0]?.args).toMatchObject({ id: first.id, draft: { text: "Bugün sakinim." } }));
    expect(await screen.findByText("Bugün sakinim.")).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: I().edit })[0]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("textbox", { name: I().textLabel })).not.toBeInTheDocument();
  });

  test("a failed save keeps the editor with the reason", async () => {
    onCommand("proactive_inner_add", () => {
      throw { code: "validation", message: "En fazla beş iç durum olabilir." };
    });
    await openInner();
    await user.click(screen.getByRole("button", { name: new RegExp(I().add) }));
    await user.type(screen.getByRole("textbox", { name: I().textLabel }), "Bir düşünce");
    await user.click(screen.getByRole("button", { name: new RegExp(`^${I().create}$`) }));
    expect(await screen.findByText("En fazla beş iç durum olabilir.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: I().textLabel })).toHaveValue("Bir düşünce");
  });

  test("deleting asks first", async () => {
    await openInner();
    const first = view.inner![0];
    await user.click(screen.getAllByRole("button", { name: I().delete })[0]);
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(I().deleteTitle);
    await user.click(within(confirm).getByRole("button", { name: I().delete }));
    await waitFor(() => expect(commandCalls("proactive_inner_delete")[0]?.args).toEqual({ id: first.id }));
    await waitFor(() => expect(screen.queryByText(first.text)).not.toBeInTheDocument());
  });
});
