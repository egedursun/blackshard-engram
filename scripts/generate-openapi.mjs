import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { httpPaths, httpSecurity, httpTag } from "./http-api.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const API_DIR = join(ROOT, "src/lib/api");
const OUT = join(ROOT, "docs/api/openapi.yaml");
const MODULES = ["profiles", "profile-photo", "entries", "photos", "media", "writings", "voice", "face", "body", "dna", "generation", "perception", "people", "post", "chat", "artifacts", "archive", "automation", "tools", "serve", "experiences", "search", "engram", "engrave", "style", "collective", "specters", "legal", "updates"];
const TAGS = {
  profiles: ["Users", "Users, sign-in, passwords and language."],
  "profile-photo": ["Profile photo", "The user's profile photo and the square crop used as the avatar."],
  entries: ["Answers and memories", "Recordings, transcription and text for interview answers and dated memories."],
  photos: ["Photos", "Photos attached to entries and standalone photo memories."],
  writings: ["Writings", "Letters, messages, posts, notes and other written texts, including file import."],
  voice: ["Voice clone", "Voice engine setup, voice sample and speech generation."],
  face: ["Face clone", "Face engine installation, face clone creation and facial animation tracks."],
  body: ["Body clone", "Body engine installation, the eight body photos and body clone creation."],
  dna: ["DNA", "DNA data pack installation, adding raw DNA files (by path, through the system picker or in chunks), the analysis queue, deleting and re-analysing files, and reading result sections from the best analysed file."],
  generation: ["Generation", "Local generation models turned on in the chat settings: image generation status, download and install, turning it on or off, and removing the model."],
  perception: ["Video and sound perception", "Local perception models turned on in the Media tab of the chat settings: status, download and install, turning it on or off, removing the models and retrying the files that failed. Indexing progress is part of the memory index status."],
  media: ["Video and audio", "Video and audio attachments of answers, memories, anecdotes, writings and experiences, and standalone video and audio memories. They are kept as they are; while video and sound perception is on, what they show and sound like is captioned and indexed."],
  post: ["After the clone", "What the clone lived after the person was cloned: memories, writings, anecdotes, people and experiences, with where each came from; the owner lists, adds, edits and deletes them."],
  people: ["People and anecdotes", "The people in the user's life, contacts import from vCard files, and the anecdotes they told about the user."],
  chat: ["Chat", "Chat sessions with the digital clone, providers, connections and settings."],
  artifacts: ["Artifacts", "Pieces the digital clone writes beside the chat: versions, direct edits, restore, delete and export."],
  archive: ["Archive", "Everything sent to the digital clone and everything it made: listing with search, filters, sorting and paging, file text, saving a copy and showing the file."],
  automation: ["Automation", "Tasks the digital clone keeps across conversations, triggers that start conversations by time or event, helpers working in parallel, tool approvals and computer access."],
  tools: ["Tools", "Built-in and MCP tool servers the digital clone can use."],
  serve: ["OpenAI-compatible API", "The local server that offers the digital clone to other apps, and its keys. The HTTP API itself is described in docs/en/http-api.md."],
  experiences: ["Experiences", "Imported conversations, transcription, speakers and people."],
  search: ["Memory index", "Status and maintenance of the local memory index."],
  engram: ["Engram and brain", "Encrypted export and import, brain statistics and model downloads."],
  collective: ["Obsidian Collective", "Cloud Sync to Obsidian Collective: creating, entering, moving and recovering credit keys, renewing a lost or leaked key, changing its recovery email, credit packages, purchases, gift codes and the balance, reservations and ledger, starting and running sync, syncing before locking or quitting, and opening a copy from Collective by its ID and password, or finding it by recovery email, to download it as a new profile, add credits to it or delete it with its lineage."],
  specters: ["Specters", "The profile's Specters: the four ready-made ones and the Customs, turning them on and off, pausing them all, price, access table and workspace settings, making and deleting Customs from the Engrave schema, what turning one on still needs, looking up a profile's public name and photo by ID, and records kept out of every Specter except Legacy."],
  legal: ["Terms", "Acceptance of the terms of use and the privacy notice, kept per app version."],
  updates: ["Updates", "The app's own updates: the current state, checking on request, restarting into a downloaded version once no long job is running, and leaving it to install when the app closes."],
  engrave: ["Engrave", "Building the identity card that enters every prompt: status, start, resume and cancel."],
  style: ["Style", "The style profile Engrave builds from the person's own paragraphs: paragraph counts per relationship and channel, the recipients of message and letter writings, and the owner's correction of where an Other writing counts."],
};

const program = ts.createProgram(
  MODULES.map((m) => join(API_DIR, `${m}.ts`)),
  { target: ts.ScriptTarget.ES2021, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, strict: true, baseUrl: ROOT, paths: { "@/*": ["./src/*"] }, resolveJsonModule: true, skipLibCheck: true, noEmit: true, jsx: ts.JsxEmit.ReactJSX },
);
const checker = program.getTypeChecker();
const schemas = new Map();

function words(name) {
  const text = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isNamedObject(type) {
  const symbol = type.aliasSymbol ?? type.getSymbol();
  if (!symbol) return null;
  const decl = symbol.declarations?.[0];
  if (!decl) return null;
  const file = decl.getSourceFile().fileName;
  if (!file.startsWith(API_DIR)) return null;
  if (ts.isInterfaceDeclaration(decl) || ts.isTypeAliasDeclaration(decl)) return symbol.getName();
  return null;
}

function literalSchema(types) {
  const values = types.map((t) => t.value);
  const kind = typeof values[0] === "number" ? "number" : "string";
  return { type: kind, enum: values };
}

function toSchema(type, depth = 0) {
  if (depth > 12) return {};
  const flags = type.getFlags();
  if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
  if (flags & ts.TypeFlags.Null) return { type: "null" };
  if (flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)) return { type: "null" };
  if (flags & ts.TypeFlags.String) return { type: "string" };
  if (flags & ts.TypeFlags.Number) return { type: "number" };
  if (flags & ts.TypeFlags.Boolean) return { type: "boolean" };
  if (flags & ts.TypeFlags.StringLiteral) return { type: "string", enum: [type.value] };
  if (flags & ts.TypeFlags.NumberLiteral) return { type: "number", enum: [type.value] };
  if (flags & ts.TypeFlags.BooleanLiteral) return { type: "boolean", enum: [checker.typeToString(type) === "true"] };
  if (type.isUnion()) {
    const parts = type.types.filter((t) => !(t.getFlags() & ts.TypeFlags.Undefined));
    const nullable = parts.some((t) => t.getFlags() & ts.TypeFlags.Null);
    const rest = parts.filter((t) => !(t.getFlags() & ts.TypeFlags.Null));
    let schema;
    if (rest.length > 0 && rest.every((t) => t.getFlags() & (ts.TypeFlags.StringLiteral | ts.TypeFlags.NumberLiteral))) schema = literalSchema(rest);
    else if (rest.length > 0 && rest.every((t) => t.getFlags() & ts.TypeFlags.BooleanLiteral)) schema = { type: "boolean" };
    else if (rest.length === 1) schema = toSchema(rest[0], depth + 1);
    else schema = { oneOf: rest.map((t) => toSchema(t, depth + 1)) };
    if (!nullable) return schema;
    if (schema.$ref || schema.oneOf) return { oneOf: [...(schema.oneOf ?? [schema]), { type: "null" }] };
    return { ...schema, type: [schema.type, "null"] };
  }
  if (checker.isArrayType(type)) return { type: "array", items: toSchema(checker.getTypeArguments(type)[0], depth + 1) };
  if (checker.isTupleType(type)) return { type: "array", prefixItems: checker.getTypeArguments(type).map((t) => toSchema(t, depth + 1)) };
  const name = checker.typeToString(type);
  if (name === "Uint8Array" || name === "Blob" || name === "File" || name === "Float32Array") return { type: "string", format: "binary" };
  const named = isNamedObject(type);
  if (named && depth > 0) {
    if (!schemas.has(named)) {
      schemas.set(named, null);
      schemas.set(named, objectSchema(type, depth));
    }
    return { $ref: `#/components/schemas/${named}` };
  }
  return objectSchema(type, depth);
}

function objectSchema(type, depth) {
  const index = type.getStringIndexType();
  const props = checker.getPropertiesOfType(type);
  if (index && props.length === 0) return { type: "object", additionalProperties: toSchema(index, depth + 1) };
  const properties = {};
  const required = [];
  for (const prop of props) {
    const decl = prop.valueDeclaration ?? prop.declarations?.[0];
    const propType = decl ? checker.getTypeOfSymbolAtLocation(prop, decl) : checker.getDeclaredTypeOfSymbol(prop);
    if (propType.getCallSignatures().length > 0) continue;
    properties[prop.getName()] = toSchema(propType, depth + 1);
    if (!(prop.getFlags() & ts.SymbolFlags.Optional)) required.push(prop.getName());
  }
  const schema = { type: "object", properties };
  if (required.length) schema.required = required;
  if (index) schema.additionalProperties = toSchema(index, depth + 1);
  return schema;
}

function findCall(node) {
  let found = null;
  const visit = (n) => {
    if (found) return;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && ["call", "upload", "subscribe"].includes(n.expression.text)) {
      found = n;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

function headerNames(options, sourceFile) {
  if (!options || !ts.isObjectLiteralExpression(options)) return [];
  const prop = options.properties.find((p) => p.name && p.name.getText(sourceFile) === "headers");
  if (!prop || !ts.isPropertyAssignment(prop)) return [];
  if (ts.isObjectLiteralExpression(prop.initializer)) return prop.initializer.properties.map((p) => p.name.getText(sourceFile).replace(/["']/g, ""));
  if (ts.isCallExpression(prop.initializer)) {
    const fn = checker.getSymbolAtLocation(prop.initializer.expression)?.declarations?.[0];
    if (fn) return [...fn.getText().matchAll(/"(x-[a-z-]+)"/g)].map((m) => m[1]).filter((v, i, all) => all.indexOf(v) === i);
  }
  return [];
}

const operations = [];
const events = [];

for (const module of MODULES) {
  const sourceFile = program.getSourceFile(join(API_DIR, `${module}.ts`));
  ts.forEachChild(sourceFile, (node) => {
    if (!ts.isVariableStatement(node)) return;
    for (const decl of node.declarationList.declarations) {
      if (!decl.initializer || !ts.isObjectLiteralExpression(decl.initializer) || !decl.name.getText(sourceFile).endsWith("Api")) continue;
      for (const prop of decl.initializer.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const method = prop.name.getText(sourceFile);
        const fn = prop.initializer;
        if (!ts.isArrowFunction(fn)) continue;
        const callNode = findCall(fn.body);
        if (!callNode || !ts.isStringLiteral(callNode.arguments[0])) continue;
        const kind = callNode.expression.text;
        const name = callNode.arguments[0].text;
        const resultType = callNode.typeArguments?.[0] ? checker.getTypeFromTypeNode(callNode.typeArguments[0]) : null;
        if (kind === "subscribe") {
          events.push({ module, method, name, payload: resultType ? toSchema(resultType, 1) : {} });
          continue;
        }
        const params = new Map(fn.parameters.map((p) => [p.name.getText(sourceFile), checker.getTypeAtLocation(p)]));
        const op = { module, method, name, kind, result: resultType ? toSchema(resultType, 1) : {}, args: null, headers: [] };
        if (kind === "call" && callNode.arguments[1] && ts.isObjectLiteralExpression(callNode.arguments[1])) {
          const properties = {};
          const required = [];
          for (const p of callNode.arguments[1].properties) {
            const key = p.name.getText(sourceFile);
            const type = ts.isShorthandPropertyAssignment(p) ? params.get(key) ?? checker.getTypeAtLocation(p.name) : checker.getTypeAtLocation(p.initializer);
            const schema = toSchema(type, 1);
            properties[key] = schema;
            const optional = type.isUnion() && type.types.some((t) => t.getFlags() & ts.TypeFlags.Undefined);
            if (!optional) required.push(key);
          }
          op.args = { type: "object", properties, ...(required.length ? { required } : {}) };
        }
        if (kind === "upload") op.headers = headerNames(callNode.arguments[2], sourceFile);
        operations.push(op);
      }
    }
  });
}

const libRs = readFileSync(join(ROOT, "src-tauri/src/lib.rs"), "utf8");
const registered = new Set([...libRs.matchAll(/commands::(?:[a-z_]+::)?([a-z0-9_]+),/g)].map((m) => m[1]));
const used = new Set(operations.map((o) => o.name));
const missing = [...used].filter((n) => !registered.has(n));
const unused = [...registered].filter((n) => !used.has(n));
if (missing.length) {
  console.error(`Commands used by the client but not registered in lib.rs: ${missing.join(", ")}`);
  process.exit(1);
}

const errorSchema = {
  type: "object",
  required: ["code", "message"],
  properties: {
    code: { type: "string", enum: ["db", "io", "validation", "model", "transcription", "network", "internal", "cancelled"], description: "Machine-readable error category." },
    message: { type: "string", description: "Human-readable message in the active language." },
  },
};

const seen = new Set();
const paths = {};
for (const op of operations.sort((a, b) => MODULES.indexOf(a.module) - MODULES.indexOf(b.module) || a.name.localeCompare(b.name))) {
  if (seen.has(op.name)) continue;
  seen.add(op.name);
  const entry = {
    tags: [TAGS[op.module][0]],
    operationId: op.name,
    summary: words(op.method),
    "x-client-method": `api.${op.method}`,
  };
  if (op.kind === "upload") {
    entry.description = "The request body is raw bytes. Recordings are 16 kHz mono PCM as little-endian 32-bit floats; files and images are sent as-is.";
    if (op.headers.length) entry.parameters = op.headers.map((h) => ({ name: h, in: "header", required: false, schema: { type: "string" } }));
    entry.requestBody = { required: true, content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } };
  } else if (op.args) {
    entry.requestBody = { required: true, content: { "application/json": { schema: op.args } } };
  }
  const empty = op.result.type === "null";
  entry.responses = {
    200: empty ? { description: "Done. The command returns no value (null)." } : { description: "Success.", content: { "application/json": { schema: op.result } } },
    default: { description: "The command failed.", content: { "application/json": { schema: { $ref: "#/components/schemas/AppError" } } } },
  };
  paths[`/${op.name}`] = { post: entry };
}

const webhooks = {};
for (const ev of events.sort((a, b) => a.name.localeCompare(b.name))) {
  webhooks[ev.name] = {
    post: {
      tags: [TAGS[ev.module][0]],
      operationId: `event_${ev.name.replace(/[^a-z0-9]+/g, "_")}`,
      summary: words(ev.method.replace(/^on/, "")),
      "x-client-method": `api.${ev.method}`,
      requestBody: { content: { "application/json": { schema: ev.payload } } },
      responses: { 200: { description: "Events need no response." } },
    },
  };
}

for (const [path, entry] of Object.entries(httpPaths)) paths[path] = entry;

const components = { schemas: { AppError: errorSchema }, securitySchemes: httpSecurity };
for (const [name, schema] of [...schemas.entries()].sort((a, b) => a[0].localeCompare(b[0]))) components.schemas[name] = schema;

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
const doc = {
  openapi: "3.1.0",
  info: {
    title: "BlackShard IPC API",
    version: pkg.version,
    summary: "Commands and events between the BlackShard interface and its Rust core.",
    description:
      "Its React interface talks to the Rust core through Tauri IPC: every command below is invoked with `invoke(\"<command>\", args)` from `@tauri-apps/api/core`, which Tauri carries as a POST request to `ipc://localhost/<command>` with a JSON body (or raw bytes for uploads). Argument names are camelCase. Results are JSON; failures reject with an `AppError`. Events are pushed from the core with Tauri's event system and are listed under `webhooks`. The paths tagged HTTP API are the local network server's BlackShard endpoints (each with its own `servers` entry and a bearer key), next to the OpenAI-compatible API and MCP described in docs/en/http-api.md.\n\nThis file is generated from the typed client in `src/lib/api` by `npm run docs:api`. Do not edit it by hand.",
    license: { name: "Apache-2.0", identifier: "Apache-2.0" },
  },
  servers: [{ url: "ipc://localhost", description: "Tauri IPC inside the desktop app" }],
  tags: [...MODULES.map((m) => ({ name: TAGS[m][0], description: TAGS[m][1] })), httpTag],
  paths,
  webhooks,
  components,
};

function yamlKey(key) {
  return /^[A-Za-z_$][\w$-]*$/.test(key) ? key : JSON.stringify(key);
}

function yamlScalar(value) {
  if (value === null) return "null";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (/^[A-Za-z][\w .,/()-]*$/.test(value) && !/^(true|false|null|yes|no|on|off)$/i.test(value) && !/[:#]\s|\s$/.test(value)) return value;
  return JSON.stringify(value);
}

function toYaml(value, indent = 0) {
  const pad = "  ".repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return value
      .map((item) => {
        if (item !== null && typeof item === "object" && Object.keys(item).length) {
          const inner = toYaml(item, indent + 1).replace(/^\s+/, "");
          return `${pad}- ${inner}`;
        }
        return `${pad}- ${item !== null && typeof item === "object" ? (Array.isArray(item) ? "[]" : "{}") : yamlScalar(item)}`;
      })
      .join("\n");
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    return entries
      .map(([k, v]) => {
        if (v !== null && typeof v === "object" && (Array.isArray(v) ? v.length : Object.keys(v).length)) return `${pad}${yamlKey(k)}:\n${toYaml(v, indent + 1)}`;
        if (v !== null && typeof v === "object") return `${pad}${yamlKey(k)}: ${Array.isArray(v) ? "[]" : "{}"}`;
        if (typeof v === "string" && v.includes("\n")) return `${pad}${yamlKey(k)}: |-\n${v.split("\n").map((l) => (l ? `${pad}  ${l}` : "")).join("\n")}`;
        return `${pad}${yamlKey(k)}: ${yamlScalar(v)}`;
      })
      .join("\n");
  }
  return yamlScalar(value);
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${toYaml(doc)}\n`);
console.log(`${Object.keys(paths).length} commands, ${Object.keys(webhooks).length} events, ${schemas.size} schemas → docs/api/openapi.yaml`);
if (unused.length) console.log(`Registered but not used by the client: ${unused.join(", ")}`);
