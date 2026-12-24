import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ToolServer, ToolServerInput } from "@/lib/api";
import { useTools } from "@/lib/use-tools";
import { ToolsPanel } from "./tools-panel";
import { fixture, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";

const L = () => t.chat.tools;
let servers: ToolServer[];

function Panel() {
  const tools = useTools();
  return (
    <div role="dialog" aria-label="tools">
      <ToolsPanel tools={tools} />
    </div>
  );
}

const user = userEvent.setup({ delay: null });

function cardOf(el: HTMLElement): HTMLElement {
  let node: HTMLElement | null = el;
  while (node && !within(node).queryAllByRole("button", { name: new RegExp(`^${t.common.remove}$`) }).length) node = node.parentElement;
  return node ?? el;
}

async function openTools() {
  const view = render(<Panel />);
  const dialog = screen.getByRole("dialog");
  await within(dialog).findByText(L().builtinTitle);
  return Object.assign(dialog, { view });
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
  servers = fixture("tools_list") as ToolServer[];
  installBackend({
    tools_list: () => servers,
    tools_set_enabled: (a: { id: string; enabled: boolean }) => (servers = servers.map((s) => (s.id === a.id ? { ...s, enabled: a.enabled } : s))),
    tools_set_tool: (a: { id: string; tool: string; enabled: boolean }) => (servers = servers.map((s) => (s.id === a.id ? { ...s, tools: s.tools.map((x) => (x.name === a.tool ? { ...x, enabled: a.enabled } : x)) } : s))),
    tools_delete: (a: { id: string }) => (servers = servers.filter((s) => s.id !== a.id)),
    tools_reconnect: () => servers,
    tools_set_hook: (a: { id: string; on: boolean }) => (servers = servers.map((s) => (s.id === a.id ? { ...s, hook: a.on } : s))),
    tools_save: (a: { input: ToolServerInput }) => {
      const made = { ...servers[servers.length - 2], id: a.input.id ?? `n${servers.length}`.padEnd(32, "0"), name: a.input.name, builtin: false, state: "ready" } as ToolServer;
      servers = [...servers.filter((s) => s.id !== made.id), made];
      return made;
    },
  });
});

describe("tools", () => {
  test(
    "built-in tools and connected services are listed and a service can be switched off",
    inLanguages(async () => {
      const dialog = await openTools();
      expect(within(dialog).getByText("Notion")).toBeInTheDocument();
      await user.click(within(dialog).getByRole("switch", { name: L().toggleServer("Dosyalar") }));
      await waitFor(() => expect(commandCalls("tools_set_enabled")[0]?.args).toEqual({ id: "f".repeat(32), enabled: false }));
      dialog.view.unmount();
    }),
  );

  test("a service's tools can be shown and switched one by one", async () => {
    const dialog = await openTools();
    const card = within(dialog).getByText("Dosyalar").closest("div.rounded-xl, li, section, article") as HTMLElement;
    await user.click(within(card ?? dialog).getAllByRole("button", { name: L().showTools })[0]);
    const first = servers.find((s) => s.name === "Dosyalar")!.tools[0];
    const toggle = await within(dialog).findByRole("switch", { name: L().toggleTool(first.title ?? first.name) });
    await user.click(toggle);
    await waitFor(() => expect(commandCalls("tools_set_tool")[0]?.args).toMatchObject({ id: "f".repeat(32), tool: first.name }));
  });

  test("a new local service is added with the form", async () => {
    const dialog = await openTools();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(L().addService) }));
    await user.type(within(dialog).getByLabelText(L().name), "GitHub");
    await user.type(within(dialog).getByPlaceholderText(L().commandPlaceholder), "npx");
    await user.type(within(dialog).getByLabelText(new RegExp(L().args)), "-y{Enter}@modelcontextprotocol/server-github");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(`^${t.common.save}$`) }));
    await waitFor(() => expect(commandCalls("tools_save")[0]?.args).toMatchObject({ input: { name: "GitHub", transport: { type: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-github"] } } }));
    expect(await within(dialog).findByText(L().added("GitHub", false))).toBeInTheDocument();
  });

  test("pasting a configuration with several services adds them all", async () => {
    const dialog = await openTools();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(L().addService) }));
    await user.click(within(dialog).getByRole("radio", { name: L().modeJson }));
    const box = within(dialog).getByRole("textbox", { name: L().jsonLabel });
    await user.click(box);
    await user.paste(JSON.stringify({ mcpServers: { github: { command: "npx", args: ["-y", "gh"] }, linear: { url: "https://mcp.linear.app/sse" } } }));
    await user.click(within(dialog).getByRole("button", { name: L().parse }));
    expect(within(dialog).getByText(L().found(2))).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(L().addAll) }));
    await waitFor(() => expect(commandCalls("tools_save")).toHaveLength(2));
    expect(await within(dialog).findByText(L().addedMany(2))).toBeInTheDocument();
  });

  test("broken JSON says where it broke", async () => {
    const dialog = await openTools();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(L().addService) }));
    await user.click(within(dialog).getByRole("radio", { name: L().modeJson }));
    await user.click(within(dialog).getByRole("textbox", { name: L().jsonLabel }));
    await user.paste('{ "mcpServers": { "a": { "command": "x", } } }');
    await user.click(within(dialog).getByRole("button", { name: L().parse }));
    const where = new RegExp(L().jsonInvalidAt(1, 999).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace("999", "\\d+"));
    expect(await within(dialog).findByText(where)).toBeInTheDocument();
    expect(commandCalls("tools_save")).toHaveLength(0);
  });

  test("testing a connection reports how many tools it found", async () => {
    onCommand("tools_test", { ok: true, needsAuth: false, tools: [{ name: "a" }, { name: "b" }], error: null });
    const dialog = await openTools();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(L().addService) }));
    await user.type(within(dialog).getByLabelText(L().name), "Uzak");
    await user.click(within(dialog).getByRole("radio", { name: new RegExp(L().http.title) }));
    await user.type(within(dialog).getByPlaceholderText(L().urlPlaceholder), "https://mcp.example.com/mcp");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(L().test) }));
    await waitFor(() => expect(commandCalls("tools_test")[0]?.args).toMatchObject({ input: { transport: { type: "http", url: "https://mcp.example.com/mcp" } } }));
  });

  test("removing a service asks for a second click", async () => {
    const dialog = await openTools();
    const card = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Dosyalar") }));
    await user.click(within(card).getByRole("button", { name: new RegExp(`^${t.common.remove}$`) }));
    await user.click(within(card).getByRole("button", { name: new RegExp(`^${t.common.remove}$`) }));
    await waitFor(() => expect(commandCalls("tools_delete")[0]?.args).toEqual({ id: "f".repeat(32) }));
    await waitFor(() => expect(within(dialog).queryByRole("switch", { name: L().toggleServer("Dosyalar") })).not.toBeInTheDocument());
  });

  test(
    "turning step reporting on asks first with the warning, and only confirming turns it on",
    inLanguages(async () => {
      servers = fixture("tools_list") as ToolServer[];
      const before = commandCalls("tools_set_hook").length;
      const dialog = await openTools();
      const card = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Notion") }));
      const hook = within(card).getByRole("switch", { name: L().hook.label });
      await user.click(hook);
      const ask = await screen.findByRole("alertdialog");
      expect(ask).toHaveTextContent(L().hook.confirm.title);
      expect(ask).toHaveTextContent(L().hook.confirm.body);
      await user.click(within(ask).getByRole("button", { name: t.common.cancel }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
      expect(commandCalls("tools_set_hook")).toHaveLength(before);
      expect(hook).toHaveAttribute("aria-checked", "false");
      expect(within(card).queryByText(L().hook.sees)).not.toBeInTheDocument();
      await user.click(hook);
      await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: L().hook.confirm.action }));
      await waitFor(() => expect(commandCalls("tools_set_hook").slice(before)).toEqual([{ cmd: "tools_set_hook", args: { id: "e".repeat(32), on: true } }]));
      await waitFor(() => expect(hook).toHaveAttribute("aria-checked", "true"));
      expect(within(card).getByText(L().hook.sees)).toBeInTheDocument();
      dialog.view.unmount();
    }),
  );

  test("turning step reporting off needs no confirmation", async () => {
    servers = servers.map((s) => (s.id === "e".repeat(32) ? { ...s, hook: true } : s));
    const dialog = await openTools();
    const card = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Notion") }));
    await user.click(within(card).getByRole("switch", { name: L().hook.label }));
    await waitFor(() => expect(commandCalls("tools_set_hook")).toEqual([{ cmd: "tools_set_hook", args: { id: "e".repeat(32), on: false } }]));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(() => expect(within(card).getByRole("switch", { name: L().hook.label })).toHaveAttribute("aria-checked", "false"));
  });

  test(
    "a server whose hook_info is missing or mismatched shows why step reporting is off",
    inLanguages(async () => {
      const issue = "Sunucu hook_info ile kanca protokolü 1'i bildirmedi; adımlar bildirilmiyor.";
      servers = (fixture("tools_list") as ToolServer[]).map((s) => (s.id === "e".repeat(32) ? { ...s, hook: true, hookIssue: issue } : s));
      const dialog = await openTools();
      const card = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Notion") }));
      expect(within(card).getByRole("switch", { name: L().hook.label })).toHaveAttribute("aria-checked", "true");
      expect(within(card).getByText(L().hook.sees)).toBeInTheDocument();
      expect(within(card).getByText(issue)).toBeInTheDocument();
      const other = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Dosyalar") }));
      expect(within(other).queryByText(issue)).not.toBeInTheDocument();
      dialog.view.unmount();
    }),
  );

  test(
    "the step reporting confirm is a plain one, the card never shows the raw tool name, says it is connecting and then that the server is linked",
    inLanguages(async () => {
      servers = fixture("tools_list") as ToolServer[];
      const shape = servers.find((s) => s.id === "e".repeat(32))!;
      expect(shape).toMatchObject({ hook: false, hookIssue: null, hookLinked: false, hookConnecting: false });
      let finish: () => void = () => undefined;
      onCommand(
        "tools_set_hook",
        (a: { id: string; on: boolean }) =>
          new Promise<ToolServer[]>((done) => {
            servers = servers.map((s) => (s.id === a.id ? { ...s, hook: a.on, hookConnecting: a.on } : s));
            finish = () => done((servers = servers.map((s) => (s.id === a.id ? { ...s, hookConnecting: false, hookLinked: a.on } : s))));
          }),
      );
      const dialog = await openTools();
      const card = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Notion") }));
      expect(card).not.toHaveTextContent("hook_info");
      expect(within(card).queryByText(L().hook.linked)).not.toBeInTheDocument();
      expect(within(card).queryByText(L().hook.connecting)).not.toBeInTheDocument();
      await user.click(within(card).getByRole("switch", { name: L().hook.label }));
      const confirm = within(await screen.findByRole("alertdialog")).getByRole("button", { name: L().hook.confirm.action });
      expect(confirm.className).toBe(cn(buttonVariants({ variant: "default" })));
      expect(confirm.className).not.toBe(cn(buttonVariants({ variant: "destructive" })));
      await user.click(confirm);
      const connecting = await within(card).findByText(L().hook.connecting);
      expect(connecting.closest("[role=status]")).not.toBeNull();
      expect(within(card).queryByText(L().hook.linked)).not.toBeInTheDocument();
      finish();
      const linked = await within(card).findByText(L().hook.linked);
      expect(linked.closest("[role=status]")).not.toBeNull();
      expect(within(card).queryByText(L().hook.connecting)).not.toBeInTheDocument();
      dialog.view.unmount();
    }),
  );

  test(
    "a hook that is still being linked after a reload says it is connecting",
    inLanguages(async () => {
      servers = (fixture("tools_list") as ToolServer[]).map((s) => (s.id === "e".repeat(32) ? { ...s, hook: true, hookConnecting: true } : s));
      const dialog = await openTools();
      const card = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Notion") }));
      expect(within(card).getByRole("status")).toHaveTextContent(L().hook.connecting);
      const other = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Dosyalar") }));
      expect(within(other).queryByText(L().hook.connecting)).not.toBeInTheDocument();
      dialog.view.unmount();
    }),
  );

  test(
    "editing a service takes a pasted configuration under its own label, keeps the card's name and clears the pasted secret",
    inLanguages(async () => {
      servers = (fixture("tools_list") as ToolServer[]).map((s) => (s.id === "e".repeat(32) ? { ...s, name: "Oyun", transport: { type: "http", url: "http://127.0.0.1:7799/mcp" }, headerKeys: ["Authorization"], state: "error" } : s));
      const dialog = await openTools();
      const card = cardOf(within(dialog).getByRole("switch", { name: L().toggleServer("Oyun") }));
      await user.click(within(card).getByRole("button", { name: new RegExp(t.common.edit) }));
      expect(within(dialog).getByRole("radiogroup", { name: L().modeEdit })).toBeInTheDocument();
      expect(within(dialog).queryByRole("radiogroup", { name: L().mode })).not.toBeInTheDocument();
      await user.click(within(dialog).getByRole("radio", { name: L().modeJson }));
      expect(within(dialog).getByText(L().jsonEditFooter)).toBeInTheDocument();
      const box = within(dialog).getByRole("textbox", { name: L().jsonLabel });
      await user.click(box);
      await user.paste(JSON.stringify({ mcpServers: { a: { command: "npx" }, b: { command: "npx" } } }));
      await user.click(within(dialog).getByRole("button", { name: L().parse }));
      expect(await within(dialog).findByText(L().jsonEditOne)).toBeInTheDocument();
      await user.clear(box);
      await user.paste(JSON.stringify({ mcpServers: { "oyun-yeni": { command: "npx" } } }));
      await user.click(within(dialog).getByRole("button", { name: L().parse }));
      expect(await within(dialog).findByText(L().jsonEditKind)).toBeInTheDocument();
      expect(box).toHaveValue(JSON.stringify({ mcpServers: { "oyun-yeni": { command: "npx" } } }));
      await user.clear(box);
      await user.paste(JSON.stringify({ mcpServers: { "oyun-yeni": { url: "http://127.0.0.1:7799/mcp", headers: { Authorization: "Bearer yeni-gizli" } } } }));
      await user.click(within(dialog).getByRole("button", { name: L().parse }));
      expect(await within(dialog).findByLabelText(L().name)).toHaveValue("Oyun");
      await user.click(within(dialog).getByRole("radio", { name: L().modeJson }));
      expect(within(dialog).getByRole("textbox", { name: L().jsonLabel })).toHaveValue("");
      expect(dialog).not.toHaveTextContent("yeni-gizli");
      await user.click(within(dialog).getByRole("radio", { name: L().modeForm }));
      await user.click(await within(dialog).findByRole("button", { name: new RegExp(`^${t.common.save}$`) }));
      await waitFor(() =>
        expect(commandCalls("tools_save").at(-1)?.args).toMatchObject({ input: { id: "e".repeat(32), name: "Oyun", transport: { type: "http", url: "http://127.0.0.1:7799/mcp" }, headers: [{ key: "Authorization", value: "Bearer yeni-gizli" }] } }),
      );
      dialog.view.unmount();
    }),
  );

  test("a new service pasted as JSON takes its name from the JSON and leaves no secret in the box", async () => {
    const dialog = await openTools();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(L().addService) }));
    expect(within(dialog).getByRole("radiogroup", { name: L().mode })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("radio", { name: L().modeJson }));
    await user.click(within(dialog).getByRole("textbox", { name: L().jsonLabel }));
    await user.paste(JSON.stringify({ mcpServers: { oyun: { url: "http://127.0.0.1:7799/mcp", headers: { Authorization: "Bearer gizli" } } } }));
    await user.click(within(dialog).getByRole("button", { name: L().parse }));
    expect(await within(dialog).findByLabelText(L().name)).toHaveValue("oyun");
    await user.click(within(dialog).getByRole("radio", { name: L().modeJson }));
    expect(within(dialog).getByRole("textbox", { name: L().jsonLabel })).toHaveValue("");
  });

  test("a failed tool list says why", async () => {
    onCommands({
      tools_list: () => {
        throw { code: "io", message: "Araçlar okunamadı." };
      },
    });
    render(<Panel />);
    expect(await screen.findByText("Araçlar okunamadı.")).toBeInTheDocument();
  });
});
