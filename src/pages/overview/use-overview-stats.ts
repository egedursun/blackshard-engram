import { useMemo } from "react";

import type { AnswerDto, MemoryDto, Photo, WritingCategory, WritingDto } from "@/lib/api";
import { formatSpeed } from "@/lib/format";
import { WRITING_CATEGORIES } from "@/lib/writings";

export function useTotals(answers: Record<string, AnswerDto>, memories: MemoryDto[], writings: WritingDto[]) {
  return useMemo(() => {
    let answered = 0;
    let audioMs = 0;
    let timedAudioMs = 0;
    let processingMs = 0;
    let words = 0;
    let oldestMemory: string | null = null;
    const add = (e: { durationMs: number; transcriptionMs: number | null; wordCount: number | null }) => {
      audioMs += e.durationMs;
      if (e.transcriptionMs !== null) {
        processingMs += e.transcriptionMs;
        timedAudioMs += e.durationMs;
      }
      words += e.wordCount ?? 0;
    };
    for (const a of Object.values(answers)) {
      answered += 1;
      add(a);
    }
    for (const m of memories) {
      add(m);
      if (oldestMemory === null || m.dateFrom < oldestMemory) oldestMemory = m.dateFrom;
    }
    const writingWords = writings.reduce((n, w) => n + w.wordCount, 0);
    const speedRatio = processingMs > 0 && timedAudioMs > 0 ? timedAudioMs / processingMs : 0;
    return {
      answered,
      audioMs,
      words: words + writingWords,
      writingWords,
      oldestMemory,
      speedRatio,
      speedText: formatSpeed(timedAudioMs, processingMs),
    };
  }, [answers, memories, writings]);
}

export type Totals = ReturnType<typeof useTotals>;

export function useWritingStats(writings: WritingDto[]) {
  return useMemo(() => {
    const counts = new Map<WritingCategory, number>();
    for (const w of writings) counts.set(w.category, (counts.get(w.category) ?? 0) + 1);
    const categories = WRITING_CATEGORIES.map((c) => ({ ...c, count: counts.get(c.key) ?? 0 })).filter((c) => c.count > 0);
    const latest = [...writings].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
    return { categories, latest };
  }, [writings]);
}

export type WritingStats = ReturnType<typeof useWritingStats>;

export function usePhotoStats(photos: Photo[]) {
  return useMemo(() => {
    const byKind: Record<Photo["ownerKind"], number> = { standalone: 0, answer: 0, memory: 0, writing: 0, experience: 0, person: 0, anecdote: 0 };
    for (const p of photos) byKind[p.ownerKind] += 1;
    const latest = [...photos].sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);
    return { byKind, latest };
  }, [photos]);
}

export type PhotoStats = ReturnType<typeof usePhotoStats>;
