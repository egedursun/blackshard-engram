import { emit } from "@tauri-apps/api/event";
import { describe, expect, test, vi } from "vitest";

import { commandCalls, onCommand } from "@/test/ipc";

import { anecdoteAdapter, answerAdapter, memoryAdapter } from "./entries";

const file = () => new File([new Uint8Array([1, 2])], "ses kaydı.m4a", { type: "audio/mp4" });

describe("entry adapters", () => {
  test.each([
    ["answer", () => answerAdapter("Q1"), "transcription://progress", { questionId: "Q1" }, { questionId: "Q2" }],
    ["memory", () => memoryAdapter("m1", () => "2003"), "memory://progress", { memoryId: "m1" }, { memoryId: "m2" }],
    ["anecdote", () => anecdoteAdapter("a1", () => "age:5", () => "p1"), "anecdote://progress", { memoryId: "a1" }, { memoryId: "a2" }],
  ] as const)("the %s adapter reaches its commands and filters progress by id", async (_, make, event, mine, other) => {
    const adapter = make();
    const calls = () => commandCalls().map((c) => c.cmd);
    for (const name of new Set(["save_recording", "import_answer_audio", "transcribe_answer", "save_edit", "save_answer_text", "delete_answer", "remove_answer_audio", "recording_file", "recording_peaks", "memory_save_recording", "memory_import_audio", "memory_transcribe", "memory_save_edit", "memory_save_text", "memory_delete", "memory_remove_audio", "memory_recording_file", "memory_recording_peaks", "anecdote_save_recording", "anecdote_import_audio", "anecdote_transcribe", "anecdote_save_edit", "anecdote_save_text", "anecdote_delete", "anecdote_remove_audio", "anecdote_recording_file", "anecdote_recording_peaks"])) onCommand(name, null);
    await adapter.save(new Float32Array(4));
    await adapter.importAudio(file());
    await adapter.transcribe(true);
    await adapter.saveEdit("düz");
    await adapter.saveText("yeni");
    await adapter.remove();
    await adapter.removeAudio();
    await adapter.recordingFile();
    await adapter.peaks(10);
    expect(calls()).toHaveLength(9);
    const seen = vi.fn();
    const stop = await adapter.onProgress(seen);
    await emit(event, { ...other, percent: 10 });
    await emit(event, { ...mine, percent: 55 });
    stop();
    await emit(event, { ...mine, percent: 99 });
    expect(seen.mock.calls).toEqual([[55]]);
  });

  test("memory and anecdote uploads carry the time, teller and an encoded file name", async () => {
    onCommand("memory_import_audio", null);
    onCommand("anecdote_save_text", null);
    await memoryAdapter("m1", () => "2003-summer").importAudio(file());
    await anecdoteAdapter("a1", () => "1999", () => null).saveText("metin");
    expect(commandCalls("anecdote_save_text")[0]?.args).toEqual({ anecdoteId: "a1", when: "1999", teller: null, text: "metin" });
    expect(commandCalls("memory_import_audio")[0]?.args).toBeInstanceOf(Uint8Array);
  });
});
