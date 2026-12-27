import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8");

const BLACKSHARD = source("../../src-tauri/src/serve/collective.rs");
const BLACKSHARD_ROOMS = source("../../src-tauri/src/collective/rooms.rs");
const BLACKSHARD_THREADS = source("../../src-tauri/src/collective/threads.rs");
const BLACKSHARD_TS = source("../../src/lib/api/talk.ts");
const WORLD = source("../server/src/collective.rs");
const WORLD_HTTP = source("../server/src/http.rs");
const WORLD_TS = source("../src/ui/chat/collective/api.ts");

function between(text: string, start: RegExp, end: RegExp): string {
  const from = start.exec(text);
  if (!from) throw new Error(`no ${start}`);
  const rest = text.slice(from.index + from[0].length);
  const to = end.exec(rest);
  return to ? rest.slice(0, to.index) : rest;
}

function jsonKeys(text: string): string[] {
  return [...text.matchAll(/"(\w+)":/g)].map((m) => m[1]);
}

function rustList(name: string): string[] {
  const body = between(WORLD, new RegExp(`pub const ${name}: \\[&str; \\d+\\] = \\[`), /\];/);
  return [...body.matchAll(/"(\w+)"/g)].map((m) => m[1]);
}

function camel(snake: string): string {
  return snake.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
}

function structFields(text: string, name: string): string[] {
  const body = between(text, new RegExp(`pub struct ${name} \\{`), /\n\}/);
  return [...body.matchAll(/pub (\w+):/g)].map((m) => camel(m[1]));
}

function tsKeys(text: string, start: RegExp): string[] {
  const body = between(text, start, /\};?\n/);
  return [...body.matchAll(/(?:^\s*|[{;,]\s*)(\w+)\??:/g)].map((m) => m[1]);
}

const sorted = (l: string[]) => [...new Set(l)].sort();

describe("World's room route reads BlackShard's room route field for field", () => {
  const rooms = between(BLACKSHARD, /pub fn rooms\(/, /\n\}\n/);

  it("World asks the same path, with the same cursors, that BlackShard serves", () => {
    expect(BLACKSHARD).toContain('"/v1/collective/rooms/{chat}"');
    expect(WORLD).toContain('"{BLACKSHARD_COLLECTIVE}rooms/{}{}{}"');
    expect(WORLD_HTTP).toContain('"/api/collective/{chat}/rooms"');
    const cursors = [...rooms.matchAll(/cursor\(args, "(\w+)"\)/g)].map((m) => m[1]);
    expect(sorted(rustList("ROOM_QUERY"))).toEqual(sorted(["limit", ...cursors]));
  });

  it("a person in the room has exactly BlackShard's fields, and never a photo", () => {
    const person = jsonKeys(between(BLACKSHARD, /fn person_line\(/, /\n\}\n/));
    expect(rustList("ROOM_PERSON_KEYS")).toEqual(person);
    expect(person).not.toContain("photo");
    expect(sorted(tsKeys(WORLD_TS, /export type RoomPerson = \{/))).toEqual(sorted(person));
  });

  it("a transcript line has exactly BlackShard's fields, and World adds only its own message", () => {
    const line = jsonKeys(between(rooms, /json!\(\{\s*"seq"/, /\}\)/));
    expect(rustList("ROOM_LINE_KEYS")).toEqual(["seq", ...line]);
    expect(sorted(tsKeys(WORLD_TS, /export type RoomLine = \{/))).toEqual(sorted(["seq", ...line, "world"]));
  });

  it("a room page carries BlackShard's room, people, messages, lines and page fields, and World adds only its notes", () => {
    const page = jsonKeys(between(rooms, /out\.push\(json!\(\{/, /\}\)\);/));
    expect(sorted(page)).toEqual(sorted(["room", "people", "messages", "said", ...rustList("ROOM_PAGE_KEYS")]));
    expect(sorted(tsKeys(WORLD_TS, /export type RoomPage = \{/))).toEqual(sorted([...page, "notes"]));
    const room = structFields(BLACKSHARD_ROOMS, "Room");
    expect(sorted(rustList("ROOM_KEYS"))).toEqual(sorted(room.filter((f) => f !== "sessionId")));
    expect(sorted(tsKeys(WORLD_TS, /export type RoomRecord = \{/))).toEqual(sorted(rustList("ROOM_KEYS")));
  });

  it("a room message is BlackShard's tracked message, the same in Rust, in BlackShard's TypeScript and in World's", () => {
    const tracked = structFields(BLACKSHARD_THREADS, "Tracked");
    expect(rustList("TALK_KEYS")).toEqual(tracked);
    expect(sorted(tsKeys(BLACKSHARD_TS, /export interface TalkMessage \{/))).toEqual(sorted(tracked));
    expect(sorted(tsKeys(WORLD_TS, /export type TalkMessage = \{/))).toEqual(sorted(tracked));
  });
});
