import { describe, expect, test, vi } from "vitest";

import type { ForgottenPage, PostCounts, PostItem, PostPage } from "@/lib/api";

import { NOT_POST, postPreview } from "./preview-post";

describe("preview data for the life after the snapshot", () => {
  const emit = vi.fn();
  const run = <T>(cmd: string, args?: Record<string, unknown>) => postPreview(cmd, args, emit) as T;

  test("seeds every kind, pages, filters and searches, newest first", () => {
    const counts = run<PostCounts>("post_counts");
    expect(counts).toMatchObject({ memories: 3, writings: 3, experiences: 2, people: 2, anecdotes: 1 });
    expect(counts.lastAt).toBeGreaterThan(0);
    const all = run<PostPage>("post_page", { kind: null, query: "", offset: 0, limit: 5 });
    expect(all.total).toBe(11);
    expect(all.items).toHaveLength(5);
    const day = (i: PostItem) => i.dateFrom ?? i.occurredOn ?? new Date(i.createdAt).toISOString().slice(0, 10);
    expect(all.items.map(day)).toEqual([...all.items.map(day)].sort().reverse());
    const oldest = run<PostPage>("post_page", { kind: "memory", query: "", offset: 0, limit: 20, sort: "oldest" }).items.map(day);
    expect(oldest).toEqual([...oldest].sort());
    expect(run<PostPage>("post_page", { kind: "memory", query: "", offset: 0, limit: 20, speaker: "Ayşe" }).items.every((i) => i.speaker === "Ayşe")).toBe(true);
    expect(run<PostPage>("post_page", { kind: "memory", query: "", offset: 0, limit: 20, source: "owner" }).items.every((i) => i.source === "owner")).toBe(true);
    expect(run<PostPage>("post_page", { kind: "memory", query: "", offset: 0, limit: 20, source: "gone" }).items.every((i) => i.sessionGone)).toBe(true);
    expect(run<PostPage>("post_page", { kind: "memory", query: "", offset: 0, limit: 20, source: "chat" }).items.every((i) => i.source !== "owner" && !i.sessionGone)).toBe(true);
    expect(run<string[]>("post_speakers", { kind: "memory" })).toEqual(["Ayşe"]);
    expect(run<PostItem>("post_get", { key: `artifact:${"e".repeat(32)}` }).artifactId).toBe("e".repeat(32));
    const people = run<PostPage>("post_page", { kind: "person", query: "", offset: 0, limit: 20 });
    expect(people.items.every((i) => i.kind === "person" && i.rol && i.yakinlik)).toBe(true);
    expect(run<PostPage>("post_page", { kind: "memory", query: "elif", offset: 0, limit: 20 }).total).toBe(1);
    expect(run<PostPage>("post_page", { kind: null, query: "ayşe", offset: 0, limit: 20 }).total).toBeGreaterThan(3);
    expect(run<PostPage>("post_page", { kind: "experience", query: "", offset: 0, limit: 20 }).items.some((i) => i.transcript)).toBe(true);
    expect(run<PostPage>("post_page", { kind: "writing", query: "", offset: 0, limit: 20 }).items.some((i) => i.artifactId && !i.category)).toBe(true);
    expect(run<PostPage>("post_page", { kind: "memory", query: "", offset: 0, limit: 20 }).items.some((i) => i.sessionGone)).toBe(true);
  });

  test("the owner adds, edits and deletes, and what is deleted shows as forgotten", async () => {
    const note = run<PostItem>("post_add", { input: { kind: "note", title: "Liste", body: "Süt, ekmek" } });
    expect(note).toMatchObject({ kind: "writing", category: "not", title: "Liste", body: "Süt, ekmek", source: "owner", actor: "owner" });
    const met = run<PostItem>("post_add", { input: { kind: "person", name: "Deniz", rol: "esit", yakinlik: "uzak" } });
    expect(met).toMatchObject({ kind: "person", name: "Deniz", rol: "esit", yakinlik: "uzak", personId: null });
    const lived = run<PostItem>("post_add", { input: { kind: "experience", summary: "Bayram", when: "2026-12-01" } });
    expect(lived.occurredOn).toBe("2026-12-01");
    expect(run<PostItem>("post_add", { input: { kind: "experience", summary: "Bugün" } }).occurredOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(run<PostItem>("post_get", { key: note.key })).toEqual(note);
    const edited = run<PostItem>("post_update", { key: note.key, input: { kind: "note", body: "Süt, ekmek, yumurta" } });
    expect(edited.body).toBe("Süt, ekmek, yumurta");
    expect(edited.ownerEditedAt).not.toBeNull();
    expect(run<undefined>("post_remove", { key: note.key })).toBeUndefined();
    run<undefined>("post_remove", { key: "memory:missing" });
    const forgotten = run<ForgottenPage>("post_forgotten", { offset: 0, limit: 20 });
    expect(forgotten.total).toBe(1);
    expect(forgotten.items[0]).toMatchObject({ recordKey: note.key, summary: "Süt, ekmek, yumurta", actor: "owner" });
    await expect(run<Promise<unknown>>("post_get", { key: note.key })).rejects.toMatchObject({ code: "validation" });
    expect(emit).toHaveBeenCalledWith("post://changed", null);
    expect(emit.mock.calls.length).toBe(7);
  });

  test("leaves every other command alone", () => {
    expect(postPreview("chat_list", undefined, emit)).toBe(NOT_POST);
  });
});
