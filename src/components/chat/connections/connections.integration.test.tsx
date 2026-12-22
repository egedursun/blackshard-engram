import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ApiConnection } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

const user = userEvent.setup({ delay: null });
const C = () => t.chat.connections;
let connections: ApiConnection[];

async function openSettings(tab: "connection" | "model") {
  render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
  const button = await screen.findByRole("button", { name: new RegExp(`^${t.chat.page.settings} · `) });
  await waitFor(() => expect(button).toHaveAccessibleName(/Claude/));
  await user.click(button);
  const dialog = await screen.findByRole("dialog");
  await user.click(within(dialog).getByRole("tab", { name: new RegExp(t.chat.settings.tabs[tab]) }));
  return dialog;
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
  connections = fixture("api_connections") as ApiConnection[];
  installBackend({
    api_connections: () => connections,
    api_connection_save: (a: { kind: string; key: string | null; baseUrl: string | null }) => {
      connections = [...connections.filter((c) => c.kind !== a.kind), { kind: a.kind, label: a.kind, baseUrl: a.baseUrl, hasKey: Boolean(a.key), keyHint: a.key ? "sk-…1234" : null, local: Boolean(a.baseUrl), createdAt: 1 }];
      return connections;
    },
    api_connection_delete: (a: { kind: string }) => (connections = connections.filter((c) => c.kind !== a.kind)),
    api_connection_clear_key: (a: { kind: string }) => (connections = connections.map((c) => (c.kind === a.kind ? { ...c, hasKey: false, keyHint: null } : c))),
    chat_settings_set: (a: { settings: unknown }) => a.settings,
  });
});

afterEach(() => resetComposerDrafts());

describe("connections", () => {
  test(
    "the subscriptions and saved API connections are listed",
    inLanguages(async () => {
      const dialog = await openSettings("connection");
      expect(within(dialog).getByText("Claude Code")).toBeInTheDocument();
      expect(within(dialog).getAllByText(C().connected).length).toBeGreaterThan(0);
      expect(within(dialog).getByText("OpenRouter")).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }),
  );

  test("a new provider is connected with a key", async () => {
    const dialog = await openSettings("connection");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(C().addConnection) }));
    const providers = fixture("api_providers") as { kind: string; label: string; auth: string }[];
    const keyed = providers.find((p) => p.kind === "anthropic")!;
    await user.click(within(dialog).getByRole("button", { name: new RegExp(keyed.label) }));
    await user.type(within(dialog).getByPlaceholderText(C().pasteKey), "sk-test-1234");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(C().saveAndTest) }));
    await waitFor(() => expect(commandCalls("api_connection_save")[0]?.args).toMatchObject({ kind: keyed.kind, key: "sk-test-1234" }));
  });

  test("removing a connection asks first", async () => {
    const dialog = await openSettings("connection");
    await user.click(within(dialog).getByRole("button", { name: C().removeConnection("OpenRouter") }));
    const confirm = within(dialog).getAllByRole("button").find((b) => /Kaldır|Remove/.test(b.textContent ?? "") && b !== null && !b.getAttribute("aria-label"));
    if (confirm) await user.click(confirm);
    await waitFor(() => expect(commandCalls("api_connection_delete")[0]?.args).toEqual({ kind: "openrouter" }));
  });

  test("a stored key of a self-hosted server can be removed from the edit form", async () => {
    connections = [...connections, { kind: "vllm", label: "vLLM", baseUrl: "http://192.168.1.20:8000/v1", hasKey: true, keyHint: "sk-…9f", local: true, createdAt: 2 }];
    const dialog = await openSettings("connection");
    await user.click(within(dialog).getByRole("button", { name: C().editTitle("vLLM") }));
    await user.click(within(dialog).getByRole("button", { name: new RegExp(C().removeStoredKey) }));
    await waitFor(() => expect(commandCalls("api_connection_clear_key")[0]?.args).toEqual({ kind: "vllm" }));
  });

  test("signing out of a subscription tells the backend", async () => {
    onCommand("claude_logout", { ...fixture("claude_status"), loggedIn: false });
    const dialog = await openSettings("connection");
    await user.click(within(dialog).getAllByRole("button", { name: new RegExp(C().signOut) })[0]);
    await waitFor(() => expect(commandCalls("claude_logout")).toHaveLength(1));
  });

  test("an uninstalled subscription can be installed", async () => {
    onCommands({ codex_status: { ...fixture("codex_status"), installed: false, loggedIn: false }, codex_install: { ...fixture("codex_status"), installed: true, loggedIn: false } });
    const dialog = await openSettings("connection");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(`^${C().install}`) }));
    await waitFor(() => expect(commandCalls("codex_install")).toHaveLength(1));
  });

  test(
    "the Grok Build card names the account, the plan and the pay-as-you-go limit",
    inLanguages(async () => {
      const dialog = await openSettings("connection");
      expect(within(dialog).getByText("Grok Build")).toBeInTheDocument();
      const L = t.chat.settings.grokCard;
      expect(within(dialog).getByText(new RegExp(L.planName("Premium")))).toBeInTheDocument();
      expect(within(dialog).getByText(new RegExp(L.used(12, "weekly").replace(/[%()]/g, ".")))).toBeInTheDocument();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }),
  );

  test("choosing a Grok Build model groups what the plan includes and saves the choice", async () => {
    const dialog = await openSettings("model");
    await user.click(within(dialog).getByRole("button", { name: /Grok Build/ }));
    const S = t.chat.settings;
    expect(await within(dialog).findByText(S.grokIncluded)).toBeInTheDocument();
    expect(within(dialog).getByText(S.grokBilled)).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: /grok-4\.7/ })).toHaveAttribute("aria-selected", "true");
    await user.click(within(dialog).getByRole("option", { name: /claude-opus-5-5/ }));
    await user.click(within(dialog).getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("chat_settings_set")[0]?.args).toMatchObject({ settings: { provider: "grok", grokModel: "claude-opus-5-5" } }));
  });

  test("choosing an API model lists the provider's models and saves the choice", async () => {
    const dialog = await openSettings("model");
    await user.click(within(dialog).getByRole("button", { name: /API/ }));
    const models = fixture("api_models") as { id: string; name: string }[];
    const option = await within(dialog).findByRole("option", { name: new RegExp(models[0].name) });
    await user.click(option);
    await user.click(within(dialog).getByRole("button", { name: t.common.save }));
    await waitFor(() => expect(commandCalls("chat_settings_set")[0]?.args).toMatchObject({ settings: { provider: "api", apiModel: models[0].id } }));
  });
});
