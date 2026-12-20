import { call, subscribe } from "./core";
import type { WritingCategory } from "./writings";

export type PostKind = "memory" | "writing" | "anecdote" | "person" | "experience";
export type PostSource = "chat" | "api" | "mcp" | "collective" | "auto" | "migration" | "owner";
export type Rol = "partner" | "ust" | "esit" | "alt";
export type Yakinlik = "yakin" | "uzak" | "hasim";

export const ROLES: Rol[] = ["partner", "ust", "esit", "alt"];
export const CLOSENESS: Yakinlik[] = ["yakin", "uzak", "hasim"];
export const WRITING_CATEGORIES: WritingCategory[] = ["eser", "mesaj", "mektup", "sosyal", "belge", "gorus", "not", "diger"];

export interface PostItem {
  kind: PostKind;
  id: string;
  key: string;
  title: string | null;
  body: string;
  dateSpec: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  category: WritingCategory | null;
  artifactId: string | null;
  personId: string | null;
  name: string | null;
  relation: string | null;
  rol: Rol | null;
  yakinlik: Yakinlik | null;
  jobTitle: string | null;
  organization: string | null;
  tellerPersonId: string | null;
  tellerName: string | null;
  summary: string | null;
  occurredOn: string | null;
  startTime: string | null;
  messageCount: number;
  wordCount: number;
  sessionId: string | null;
  messageSeq: number | null;
  speaker: string | null;
  source: PostSource;
  actor: string;
  ownerEditedAt: number | null;
  createdAt: number;
  updatedAt: number;
  sessionGone: boolean;
  transcript: string | null;
  segments?: PostSegment[] | null;
  piece?: PostPiece | null;
  caller?: string | null;
}

export interface PostPiece {
  kind: string;
  language: string | null;
  title: string;
  lines: number;
  chars: number;
}

export interface PostSegment {
  seq: number;
  atMs: number;
  label: string;
  isSelf: boolean;
  text: string;
}

export type PostSort = "newest" | "oldest" | "recent";
export type PostSourceFilter = "chat" | "owner" | "gone";

export interface PostFilter {
  sort?: PostSort;
  speaker?: string | null;
  source?: PostSourceFilter | null;
}

export interface PostPage {
  items: PostItem[];
  total: number;
}

export interface PostCounts {
  memories: number;
  writings: number;
  anecdotes: number;
  people: number;
  experiences: number;
  lastAt: number | null;
}

export interface PostInput {
  kind: PostKind | "note";
  body?: string | null;
  title?: string | null;
  when?: string | null;
  category?: WritingCategory | null;
  personId?: string | null;
  name?: string | null;
  relation?: string | null;
  rol?: Rol | null;
  yakinlik?: Yakinlik | null;
  jobTitle?: string | null;
  organization?: string | null;
  tellerPersonId?: string | null;
  tellerName?: string | null;
  summary?: string | null;
}

export interface ForgottenItem {
  recordKey: string;
  summary: string;
  sessionId: string | null;
  speaker: string | null;
  actor: string;
  forgottenAt: number;
}

export interface ForgottenPage {
  items: ForgottenItem[];
  total: number;
}

export const postApi = {
  postPage: (kind: PostKind | null, query: string, offset: number, limit: number, filter: PostFilter = {}) => call<PostPage>("post_page", { kind, query, offset, limit, sort: filter.sort ?? "newest", speaker: filter.speaker ?? null, source: filter.source ?? null }),
  postSpeakers: (kind: PostKind | null) => call<string[]>("post_speakers", { kind }),
  postGet: (key: string) => call<PostItem>("post_get", { key }),
  postCounts: () => call<PostCounts>("post_counts"),
  postAdd: (input: PostInput) => call<PostItem>("post_add", { input }),
  postUpdate: (key: string, input: PostInput) => call<PostItem>("post_update", { key, input }),
  postRemove: (key: string) => call<void>("post_remove", { key }),
  postForgotten: (offset: number, limit: number) => call<ForgottenPage>("post_forgotten", { offset, limit }),
  onPostChanged: (handler: () => void) => subscribe<unknown>("post://changed", () => handler()),
};
