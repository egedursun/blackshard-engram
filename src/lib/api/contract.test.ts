import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, test } from "vitest";

import { commandCalls, onCommand } from "@/test/ipc";
import { archiveApi } from "./archive";
import { artifactApi } from "./artifacts";
import { automationApi } from "./automation";
import { bodyApi } from "./body";
import { chatApi } from "./chat";
import { dnaApi } from "./dna";
import { engramApi } from "./engram";
import { engraveApi } from "./engrave";
import { entryApi } from "./entries";
import { experienceApi } from "./experiences";
import { faceApi } from "./face";
import { generationApi } from "./generation";
import { mediaApi } from "./media";
import { peopleApi } from "./people";
import { perceptionApi } from "./perception";
import { photoApi } from "./photos";
import { profilePhotoApi } from "./profile-photo";
import { profileApi } from "./profiles";
import { searchApi } from "./search";
import { styleApi } from "./style";
import { talkApi } from "./talk";
import { toolApi } from "./tools";
import { updatesApi } from "./updates";
import { voiceApi } from "./voice";
import { writingApi } from "./writings";

const ROOT = process.cwd();
const INJECTED = /^(tauri::|ipc::|tauri::ipc::)?(State|AppHandle|Window|WebviewWindow|Webview|Request|Channel)\b/;

function files(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full, ext) : ext.test(name) ? [full] : [];
  });
}

function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const c of text) {
    if ("(<[".includes(c)) depth += 1;
    if (")>]".includes(c)) depth -= 1;
    if (c === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += c;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

const camel = (s: string) => s.replace(/^_+/, "").replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

function rustCommands(): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const file of files(path.join(ROOT, "src-tauri/src"), /\.rs$/)) {
    const source = readFileSync(file, "utf8");
    const head = /#\[(?:tauri|crate)::command\]\s*(?:#\[[^\]]*\]\s*)*pub(?:\(crate\))?\s+(?:async\s+)?fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g;
    for (let m = head.exec(source); m; m = head.exec(source)) {
      let depth = 1;
      let j = head.lastIndex;
      while (depth > 0) {
        const c = source[j];
        if ("(<[".includes(c)) depth += 1;
        else if (")>]".includes(c)) depth -= 1;
        j += 1;
      }
      const params = splitTop(source.slice(head.lastIndex, j - 1))
        .filter((p) => p.includes(":"))
        .map((p) => [p.slice(0, p.indexOf(":")).replace(/^mut\s+/, "").trim(), p.slice(p.indexOf(":") + 1).trim()] as const)
        .filter(([, ty]) => !INJECTED.test(ty))
        .map(([name]) => camel(name));
      out.set(m[1], params);
    }
  }
  return out;
}

function registered(): Set<string> {
  const lib = readFileSync(path.join(ROOT, "src-tauri/src/lib.rs"), "utf8");
  const start = lib.indexOf("generate_handler![");
  const body = lib.slice(start + "generate_handler![".length, lib.indexOf("]", start));
  return new Set(body.split(",").map((s) => s.trim().split("::").pop() ?? "").filter(Boolean));
}

const RUST = rustCommands();
const REGISTERED = registered();

describe("frontend and backend agree on the IPC surface", () => {
  test("every command the frontend calls is registered with the argument names the backend reads", () => {
    const problems: string[] = [];
    const call = /\b(call|upload)(?:<[^(]*?>)?\(\s*"(\w+)"\s*(?:,\s*\{([^}]*)\})?/g;
    for (const file of files(path.join(ROOT, "src"), /\.tsx?$/)) {
      if (/\.test\.|[\\/]preview|[\\/]test[\\/]/.test(file)) continue;
      const source = readFileSync(file, "utf8");
      for (let m = call.exec(source); m; m = call.exec(source)) {
        const [, kind, cmd, body] = m;
        const where = path.relative(ROOT, file);
        if (!REGISTERED.has(cmd)) problems.push(`${where}: "${cmd}" is not in generate_handler!`);
        const params = RUST.get(cmd);
        if (!params) {
          problems.push(`${where}: "${cmd}" has no #[command] function`);
          continue;
        }
        if (kind !== "call" || body === undefined || body.includes("...")) continue;
        const keys = splitTop(body).map((p) => p.split(/[:\s]/)[0]);
        const missing = params.filter((p) => !keys.includes(p));
        const extra = keys.filter((k) => !params.includes(k));
        if (missing.length || extra.length) problems.push(`${where}: "${cmd}" sends [${keys.join(", ")}], backend reads [${params.join(", ")}]`);
      }
    }
    expect(problems).toEqual([]);
  });

  test("every event the frontend listens to is emitted somewhere in the backend", () => {
    const rust = files(path.join(ROOT, "src-tauri/src"), /\.rs$/)
      .map((f) => readFileSync(f, "utf8"))
      .join("\n");
    const missing: string[] = [];
    const listen = /\bsubscribe(?:<[^(]*?>)?\(\s*"([^"]+)"/g;
    for (const file of files(path.join(ROOT, "src"), /\.tsx?$/)) {
      if (/\.test\.|[\\/]preview/.test(file)) continue;
      const source = readFileSync(file, "utf8");
      for (let m = listen.exec(source); m; m = listen.exec(source)) if (!rust.includes(`"${m[1]}"`)) missing.push(`${path.relative(ROOT, file)}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });
});

const MODULES = { archiveApi, artifactApi, automationApi, bodyApi, chatApi, dnaApi, engramApi, engraveApi, entryApi, experienceApi, faceApi, generationApi, mediaApi, peopleApi, perceptionApi, photoApi, profilePhotoApi, profileApi, searchApi, styleApi, talkApi, toolApi, updatesApi, voiceApi, writingApi };

function argFor(name: string): unknown {
  if (/samples/i.test(name)) return new Float32Array([0, 0.5]);
  if (/^(file|blob)$/i.test(name)) return new File([new Uint8Array([1, 2])], "kayıt.wav", { type: "audio/wav" });
  if (/bytes/i.test(name)) return new Uint8Array([1, 2, 3]);
  if (/handler|^on[A-Z]/.test(name)) return () => undefined;
  if (/^(details|change|input|settings|draft|answer|owner|photo|options|crop|person|patch|limits|focus|artifact|payload|rule|config|meta|spec|values|update|fields|filter|request)$/i.test(name)) return {};
  if (/^(paths|ids|items|picks|blocked|attachments|list)$/i.test(name)) return [];
  if (/^(force|enabled|on|discard|refresh|remember|isSelf|paused|hidden|restoreFiles|versionOnly)$/.test(name)) return true;
  if (/^(bins|offset|limit|index|seq|score|since|slot|heightCm|weightKg|position|page|size|n)$/.test(name)) return 1;
  return "x";
}

function paramNames(fn: (...args: unknown[]) => unknown): string[] {
  const source = fn.toString();
  const match = /^(?:async\s*)?(?:function\s*\w*)?\(([^)]*)\)|^(?:async\s+)?(\w+)\s*=>/.exec(source);
  const list = match?.[1] ?? match?.[2] ?? "";
  return splitTop(list).map((p) => p.split("=")[0].trim());
}

describe("every API wrapper reaches a registered command", () => {
  for (const [moduleName, module] of Object.entries(MODULES)) {
    test(moduleName, async () => {
      for (const cmd of REGISTERED) onCommand(cmd, null);
      onCommand("plugin:event|listen", 1);
      onCommand("plugin:event|unlisten", null);
      const problems: string[] = [];
      for (const [name, fn] of Object.entries(module as Record<string, unknown>)) {
        if (typeof fn !== "function") continue;
        const before = commandCalls().length;
        const args = paramNames(fn as (...a: unknown[]) => unknown).map(argFor);
        if (/^on[A-Z]/.test(name)) {
          const stop = await (fn as (...a: unknown[]) => Promise<unknown>)(...args);
          if (typeof stop !== "function") problems.push(`${name} does not return an unlisten function`);
          else (stop as () => void)();
          continue;
        }
        try {
          await (fn as (...a: unknown[]) => unknown)(...args);
        } catch {
          undefined;
        }
        const made = commandCalls().slice(before);
        if (made.length === 0) problems.push(`${name} made no IPC call`);
        for (const { cmd, args: sent } of made) {
          if (cmd.startsWith("plugin:")) continue;
          if (!REGISTERED.has(cmd)) problems.push(`${name} → unregistered "${cmd}"`);
          if (sent && !(sent instanceof Uint8Array) && !ArrayBuffer.isView(sent) && typeof sent === "object") {
            const params = RUST.get(cmd) ?? [];
            const keys = Object.keys(sent);
            const wrong = keys.filter((k) => !params.includes(k)).concat(params.filter((p) => !keys.includes(p)));
            if (wrong.length) problems.push(`${name} → "${cmd}" argument mismatch: ${wrong.join(", ")}`);
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }
});
