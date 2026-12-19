import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ToolServer } from "@/lib/api";
import { EMPTY_DRAFT, draftComplete, draftFrom, draftProblem, newPair, parseConfig, splitCommand, toInput } from "./mcp-config";

beforeEach(() => setDeviceLanguage("tr"));

describe("MCP server configuration", () => {
  test("a command line splits on spaces and keeps quoted parts together", () => {
    expect(splitCommand(`  npx -y "@modelcontextprotocol/server-filesystem" '/Users/elif/Belgeler ve Notlar'  `)).toEqual(["npx", "-y", "@modelcontextprotocol/server-filesystem", "/Users/elif/Belgeler ve Notlar"]);
    expect(splitCommand("")).toEqual([]);
  });

  test("a stored server becomes an editable draft that keeps secrets hidden", () => {
    const stdio = { id: "fs", name: "Dosyalar", transport: { type: "stdio", command: "npx", args: ["-y", "srv"], cwd: "/tmp" }, envKeys: ["TOKEN"], headerKeys: [] } as unknown as ToolServer;
    const draft = draftFrom(stdio);
    expect(draft).toMatchObject({ id: "fs", kind: "stdio", command: "npx", args: "-y\nsrv", cwd: "/tmp", url: "" });
    expect(draft.env[0]).toMatchObject({ key: "TOKEN", value: "", stored: true });
    const http = draftFrom({ id: "w", name: "Web", transport: { type: "http", url: "https://mcp.example.com" }, envKeys: [], headerKeys: ["Authorization"] } as unknown as ToolServer);
    expect(http).toMatchObject({ kind: "http", url: "https://mcp.example.com", command: "", args: "" });
    expect(http.headers[0].stored).toBe(true);
  });

  test("a draft is sent trimmed, an untouched stored secret stays as it is and blank rows are dropped", () => {
    const draft = { ...EMPTY_DRAFT, name: "  Dosyalar ", command: " npx ", args: "-y\n\n srv \n", cwd: "  ", env: [newPair("TOKEN", "", true), newPair("NEW", "x"), newPair("  ", "y")] };
    expect(toInput(draft)).toEqual({ id: null, name: "Dosyalar", transport: { type: "stdio", command: "npx", args: ["-y", "srv"], cwd: null }, env: [{ key: "TOKEN", value: null }, { key: "NEW", value: "x" }], headers: [] });
    const http = { ...EMPTY_DRAFT, name: "Web", kind: "http" as const, url: " https://x.dev/mcp ", headers: [newPair("Authorization", "Bearer 1")], env: [newPair("IGNORED", "1")] };
    expect(toInput(http)).toEqual({ id: null, name: "Web", transport: { type: "http", url: "https://x.dev/mcp" }, env: [], headers: [{ key: "Authorization", value: "Bearer 1" }] });
  });

  test("invalid keys, duplicate keys and bad addresses are explained", () => {
    const L = t.chat.tools;
    expect(draftProblem({ ...EMPTY_DRAFT, env: [newPair("1BAD")] })).toBe(L.envKeyInvalid("1BAD"));
    expect(draftProblem({ ...EMPTY_DRAFT, env: [newPair("Key"), newPair("KEY")] })).toBe(L.duplicateKey("KEY"));
    expect(draftProblem({ ...EMPTY_DRAFT, kind: "http", url: "ftp://x" })).toBe(L.urlInvalid);
    expect(draftProblem({ ...EMPTY_DRAFT, kind: "http", url: "https://x.dev", headers: [newPair("Bad Header")] })).toBe(L.headerKeyInvalid("Bad Header"));
    expect(draftProblem({ ...EMPTY_DRAFT, kind: "http", url: "https://x.dev", headers: [newPair("X-Key")] })).toBeNull();
    expect(draftComplete({ ...EMPTY_DRAFT, name: "x" })).toBe(false);
    expect(draftComplete({ ...EMPTY_DRAFT, name: "x", command: "npx" })).toBe(true);
    expect(draftComplete({ ...EMPTY_DRAFT, name: "x", kind: "http", url: "https://a" })).toBe(true);
  });

  test("pasted configurations from different apps are recognised", () => {
    const claude = parseConfig(JSON.stringify({ mcpServers: { files: { command: "npx", args: ["-y", "srv", 3], env: { TOKEN: "abc", N: 5, Z: null } }, web: { url: "https://mcp.example.com", headers: { Authorization: "Bearer x" } } } }));
    expect(claude.items.map((i) => i.name)).toEqual(["files", "web"]);
    expect(claude.items[0].draft).toMatchObject({ kind: "stdio", command: "npx", args: "-y\nsrv\n3" });
    expect(claude.items[0].draft.env.map((p) => [p.key, p.value])).toEqual([["TOKEN", "abc"], ["N", "5"], ["Z", ""]]);
    expect(claude.items[1].draft).toMatchObject({ kind: "http", url: "https://mcp.example.com" });
    expect(parseConfig(JSON.stringify({ servers: { vs: { type: "http", url: "https://vs.dev" } } })).items[0].draft.kind).toBe("http");
    expect(parseConfig(JSON.stringify({ name: "Tek", serverUrl: "https://one.dev" })).items[0].name).toBe("Tek");
    expect(parseConfig(JSON.stringify({ command: "uvx" })).items[0].name).toBe(t.chat.tools.newService);
    expect(parseConfig(JSON.stringify({ a: { command: "x" }, b: 3 })).items.map((i) => i.name)).toEqual(["a"]);
  });

  test("incomplete servers are skipped and reported, and broken JSON says where", () => {
    const L = t.chat.tools;
    const mixed = parseConfig(JSON.stringify({ mcpServers: { ok: { command: "npx" }, empty: { command: "" }, junk: 1 } }));
    expect(mixed.items.map((i) => i.name)).toEqual(["ok"]);
    expect(mixed.skipped).toEqual(["empty", "junk"]);
    expect(() => parseConfig(JSON.stringify({ mcpServers: { empty: { command: "" } } }))).toThrow(L.jsonSkipped("empty"));
    expect(() => parseConfig("[]")).toThrow(L.jsonNotObject);
    expect(() => parseConfig("{}")).toThrow(L.jsonNoServer);
    expect(() => parseConfig('{\n  "mcpServers": {\n    "a": { "command": "x", }\n  }\n}')).toThrow(/3/);
  });
});
