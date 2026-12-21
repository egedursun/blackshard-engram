import type { ForgottenItem, PostCounts, PostInput, PostItem, PostKind } from "@/lib/api";

import { onCommands, type CommandHandler } from "./ipc";

export const EDITED_AT = 1_800_000_000_000;

export function post(kind: PostKind, n: number, over: Partial<PostItem> = {}): PostItem {
  const id = String(n).padStart(32, "0");
  return {
    kind,
    id,
    key: `${kind}:${id}`,
    title: null,
    body: "",
    dateSpec: null,
    dateFrom: null,
    dateTo: null,
    category: null,
    artifactId: null,
    personId: null,
    name: null,
    relation: null,
    rol: null,
    yakinlik: null,
    jobTitle: null,
    organization: null,
    tellerPersonId: null,
    tellerName: null,
    summary: null,
    occurredOn: null,
    startTime: null,
    messageCount: 0,
    wordCount: 0,
    sessionId: null,
    messageSeq: null,
    speaker: null,
    source: "chat",
    actor: "clone",
    ownerEditedAt: null,
    createdAt: 1_700_000_000_000 + n,
    updatedAt: 1_700_000_000_000 + n,
    sessionGone: false,
    transcript: null,
    ...over,
  };
}

export function counts(over: Partial<PostCounts> = {}): PostCounts {
  return { memories: 0, writings: 0, anecdotes: 0, people: 0, experiences: 0, lastAt: null, ...over };
}

function text(item: PostItem): string {
  return [item.body, item.title, item.name, item.summary].filter(Boolean).join(" ");
}

export interface PostStore {
  rows: () => PostItem[];
  forgotten: ForgottenItem[];
}

export function postBackend(items: PostItem[], overrides: Record<string, CommandHandler | unknown> = {}): PostStore {
  let rows = [...items];
  const forgotten: ForgottenItem[] = [];
  let next = 500;
  onCommands({
    post_page: (args: Record<string, unknown> | undefined) => {
      const query = String(args?.query ?? "");
      const list = rows
        .filter((r) => !args?.kind || r.kind === args.kind)
        .filter((r) => !query || text(r).includes(query))
        .filter((r) => !args?.speaker || r.speaker === args.speaker)
        .filter((r) => !args?.source || (args.source === "owner" ? r.source === "owner" : args.source === "gone" ? r.sessionGone : r.source !== "owner" && !r.sessionGone));
      if (args?.sort === "oldest") list.reverse();
      const offset = Number(args?.offset ?? 0);
      return { items: list.slice(offset, offset + Number(args?.limit ?? 20)), total: list.length };
    },
    post_get: (args: Record<string, unknown> | undefined) => {
      const found = rows.find((r) => r.key === args?.key);
      if (!found) throw { code: "validation", message: "not found" };
      return found;
    },
    post_counts: () => counts(),
    people_search: () => ({ items: [], total: 0 }),
    person_get: () => null,
    post_speakers: () => [...new Set(rows.map((r) => r.speaker).filter(Boolean))],
    post_add: (args: Record<string, unknown> | undefined) => {
      const input = args?.input as PostInput;
      const kind = (input.kind === "note" ? "writing" : input.kind) as PostKind;
      const made = post(kind, ++next, {
        body: input.body ?? "",
        title: input.title ?? null,
        summary: input.summary ?? null,
        name: input.name ?? null,
        personId: input.personId ?? null,
        relation: input.relation ?? null,
        rol: input.rol ?? null,
        yakinlik: input.yakinlik ?? null,
        tellerPersonId: input.tellerPersonId ?? null,
        tellerName: input.tellerName ?? null,
        category: input.category ?? null,
        dateFrom: input.when ?? null,
        source: "owner",
        actor: "owner",
        ownerEditedAt: EDITED_AT,
      });
      rows = [made, ...rows];
      return made;
    },
    post_update: (args: Record<string, unknown> | undefined) => {
      const input = args?.input as PostInput;
      rows = rows.map((r) => (r.key === args?.key ? { ...r, body: input.body ?? r.body, summary: input.summary ?? r.summary, title: input.title ?? r.title, rol: input.rol ?? null, yakinlik: input.yakinlik ?? null, ownerEditedAt: EDITED_AT, updatedAt: EDITED_AT } : r));
      return rows.find((r) => r.key === args?.key);
    },
    post_remove: (args: Record<string, unknown> | undefined) => {
      const gone = rows.find((r) => r.key === args?.key);
      if (gone) forgotten.unshift({ recordKey: gone.key, summary: text(gone), sessionId: gone.sessionId, speaker: gone.speaker, actor: "owner", forgottenAt: EDITED_AT });
      rows = rows.filter((r) => r.key !== args?.key);
      return null;
    },
    post_forgotten: (args: Record<string, unknown> | undefined) => {
      const offset = Number(args?.offset ?? 0);
      return { items: forgotten.slice(offset, offset + Number(args?.limit ?? 20)), total: forgotten.length };
    },
    ...overrides,
  });
  return { rows: () => rows, forgotten };
}
