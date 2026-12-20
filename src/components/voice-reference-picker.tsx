import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, BookHeart, Check, Loader2, MessagesSquare, Pause, Play, RotateCcw, SearchX, Info } from "lucide-react";

import { api, fileUrl, type AnswerDto, type MemoryDto } from "@/lib/api";
import { formatClock, formatInteger } from "@/lib/format";
import { memoryLabel } from "@/lib/memory-when";
import { isPreview } from "@/lib/preview-flag";
import { QUESTION_BY_ID } from "@/lib/questions";
import { cn } from "@/lib/utils";
import { locale, t } from "@/i18n";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { createDetachedAudio } from "@/components/clone/exclusive-audio";

export const REFERENCE_MIN_MS = 3_000;
const REFERENCE_CLIP_MS = 25_000;
const IDEAL_MS = 18_000;
const SHORT_MS = 10_000;
const PAGE_SIZE = 20;

type ReferenceFit = "ideal" | "trim" | "short" | "tooShort";
type Source = "all" | "answer" | "memory";
type Sort = "suggested" | "recent" | "oldest" | "shortest" | "longest";

export interface ReferenceCandidate {
  id: string;
  kind: "answer" | "memory";
  key: string;
  label: string;
  context: string | null;
  text: string | null;
  durationMs: number;
  updatedAt: number;
  fit: ReferenceFit;
}

const FIT: Record<ReferenceFit, { rank: number; className: string }> = {
  ideal: { rank: 0, className: "bg-success/10 text-success ring-success/35" },
  trim: { rank: 1, className: "bg-warning/10 text-warning ring-warning/40" },
  short: { rank: 2, className: "bg-foreground/[0.06] text-muted-foreground ring-border" },
  tooShort: { rank: 3, className: "bg-destructive/10 text-destructive ring-destructive/35" },
};

const SORTS: Sort[] = ["suggested", "recent", "oldest", "shortest", "longest"];

function fitFor(durationMs: number): ReferenceFit {
  if (durationMs < REFERENCE_MIN_MS) return "tooShort";
  if (durationMs > REFERENCE_CLIP_MS) return "trim";
  if (durationMs < SHORT_MS) return "short";
  return "ideal";
}

function suggestedScore(c: ReferenceCandidate): number {
  if (c.fit === "ideal") return Math.abs(c.durationMs - IDEAL_MS);
  if (c.fit === "trim") return c.durationMs;
  return -c.durationMs;
}

export function buildCandidates(answers: Record<string, AnswerDto>, memories: MemoryDto[]): ReferenceCandidate[] {
  const list: ReferenceCandidate[] = [];
  for (const a of Object.values(answers)) {
    if (!a.hasAudio) continue;
    list.push({
      id: `answer:${a.questionId}`,
      kind: "answer",
      key: a.questionId,
      label: a.questionId,
      context: QUESTION_BY_ID.get(a.questionId)?.text ?? null,
      text: a.editedText ?? a.rawText,
      durationMs: a.durationMs,
      updatedAt: a.updatedAt,
      fit: fitFor(a.durationMs),
    });
  }
  for (const m of memories) {
    if (!m.hasAudio) continue;
    list.push({
      id: `memory:${m.id}`,
      kind: "memory",
      key: m.id,
      label: memoryLabel(m),
      context: null,
      text: m.editedText ?? m.rawText,
      durationMs: m.durationMs,
      updatedAt: m.updatedAt,
      fit: fitFor(m.durationMs),
    });
  }
  return list;
}

function FitChip({ fit }: { fit: ReferenceFit }) {
  const meta = FIT[fit];
  const text = t.voice.picker.fit[fit];
  return (
    <span
      title={text.hint}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-4 font-medium ring-1 ring-inset", meta.className)}
    >
      {fit === "trim" && <AlertTriangle className="size-3" aria-hidden="true" />}
      {text.label}
    </span>
  );
}

function usePreviewPlayer() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const token = useRef(0);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);

  useEffect(() => {
    const { audio, release } = createDetachedAudio();
    audio.preload = "none";
    const stop = () => setPlayingId(null);
    audio.addEventListener("ended", stop);
    audio.addEventListener("pause", stop);
    audioRef.current = audio;
    return () => {
      token.current++;
      audio.removeEventListener("ended", stop);
      audio.removeEventListener("pause", stop);
      audioRef.current = null;
      release();
    };
  }, []);

  async function toggle(candidate: ReferenceCandidate) {
    const audio = audioRef.current;
    if (!audio || isPreview) return;
    if (playingId === candidate.id) {
      audio.pause();
      return;
    }
    const mine = ++token.current;
    audio.pause();
    setFailedId(null);
    setLoadingId(candidate.id);
    try {
      const path = candidate.kind === "answer" ? await api.recordingFile(candidate.key) : await api.memoryRecordingFile(candidate.key);
      if (!path) throw new Error("missing");
      if (mine !== token.current) return;
      audio.src = fileUrl(path);
      await audio.play();
      if (mine === token.current) setPlayingId(candidate.id);
    } catch {
      if (mine === token.current) setFailedId(candidate.id);
    } finally {
      if (mine === token.current) setLoadingId(null);
    }
  }

  return { playingId, loadingId, failedId, toggle };
}

export function VoiceReferencePicker({
  candidates,
  selectedId,
  onSelect,
  disabled,
}: {
  candidates: ReferenceCandidate[];
  selectedId: string | null;
  onSelect: (candidate: ReferenceCandidate) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<Source>("all");
  const [sort, setSort] = useState<Sort>("suggested");
  const [page, setPage] = useState(1);
  const listRef = useRef<HTMLDivElement>(null);
  const player = usePreviewPlayer();

  const counts = useMemo(
    () => ({
      all: candidates.length,
      answer: candidates.filter((c) => c.kind === "answer").length,
      memory: candidates.filter((c) => c.kind === "memory").length,
    }),
    [candidates],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale());
    const list = candidates.filter((c) => {
      if (source !== "all" && c.kind !== source) return false;
      if (!q) return true;
      return [c.label, c.key, c.context ?? "", c.text ?? ""].some((v) => v.toLocaleLowerCase(locale()).includes(q));
    });
    const sorted = [...list];
    if (sort === "suggested") sorted.sort((a, b) => FIT[a.fit].rank - FIT[b.fit].rank || suggestedScore(a) - suggestedScore(b));
    if (sort === "recent") sorted.sort((a, b) => b.updatedAt - a.updatedAt);
    if (sort === "oldest") sorted.sort((a, b) => a.updatedAt - b.updatedAt);
    if (sort === "shortest") sorted.sort((a, b) => a.durationMs - b.durationMs);
    if (sort === "longest") sorted.sort((a, b) => b.durationMs - a.durationMs);
    return sorted;
  }, [candidates, query, source, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const filtersActive = query.trim() !== "" || source !== "all" || sort !== "suggested";

  useEffect(() => {
    setPage(1);
  }, [query, source, sort]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [current, query, source, sort]);

  if (candidates.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/80 px-6 py-10 text-center">
        <MessagesSquare className="size-6 text-muted-foreground" aria-hidden="true" />
        <Text variant="body" className="font-medium text-foreground">{t.voice.picker.emptyTitle}</Text>
        <Text variant="small" className="max-w-sm">
          {t.voice.picker.emptyBody}
        </Text>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-background/30">
      <div className="flex flex-wrap items-center gap-2 border-b border-border/70 p-3">
        <SearchField value={query} onChange={setQuery} placeholder={t.voice.picker.searchPlaceholder} label={t.voice.picker.searchLabel} className="min-w-[14rem] flex-1" />
        <Segmented<Source>
          label={t.voice.picker.sourceLabel}
          value={source}
          onChange={setSource}
          options={[
            { value: "all", label: t.voice.picker.all, count: counts.all },
            { value: "answer", label: t.voice.picker.answers, count: counts.answer },
            { value: "memory", label: t.voice.picker.memories, count: counts.memory },
          ]}
        />
        <div className="w-48">
          <Select aria-label={t.voice.picker.sortLabel} value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {t.voice.picker.sorts[s]}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <p className="flex items-start gap-2 border-b border-border/70 px-3.5 py-2.5 text-[12.5px] leading-5 text-muted-foreground">
        <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        {t.voice.picker.fitNote}
      </p>
      <div ref={listRef} role="radiogroup" aria-label={t.voice.picker.listLabel} className="h-[26rem] overflow-y-auto scrollbar-thin">
        {visible.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <SearchX className="size-6 text-muted-foreground" aria-hidden="true" />
            <Text variant="small">{t.voice.picker.noMatch}</Text>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setSource("all");
                setSort("suggested");
              }}
              className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-brand-cyan outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RotateCcw className="size-3.5" /> {t.voice.picker.clearFilters}
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-border/50">
            {visible.map((c) => {
              const selected = c.id === selectedId;
              const unusable = c.fit === "tooShort";
              const playing = player.playingId === c.id;
              const loading = player.loadingId === c.id;
              return (
                <li key={c.id} className={cn("relative flex items-start gap-3 px-3 py-3 transition-colors", selected ? "bg-brand-violet/[0.09]" : "hover:bg-accent/40")}>
                  {selected && <span className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-gradient-to-b from-brand-violet to-brand-cyan" />}
                  <button
                    type="button"
                    onClick={() => void player.toggle(c)}
                    disabled={isPreview}
                    aria-label={playing ? t.voice.picker.stop : t.voice.picker.play}
                    title={isPreview ? t.voice.picker.previewNoAudio : player.failedId === c.id ? t.voice.picker.playFailed : undefined}
                    className={cn(
                      "mt-0.5 grid size-8 shrink-0 cursor-pointer place-items-center rounded-full ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40",
                      playing ? "bg-brand-violet text-white ring-brand-violet" : "bg-background/60 text-foreground ring-border hover:bg-accent",
                      player.failedId === c.id && "text-destructive ring-destructive/50",
                    )}
                  >
                    {loading ? <Loader2 className="size-3.5 animate-spin" /> : playing ? <Pause className="size-3.5 fill-current" /> : <Play className="ml-0.5 size-3.5 fill-current" />}
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={disabled || unusable}
                    onClick={() => onSelect(c)}
                    className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
                  >
                    <span className={cn("min-w-0 flex-1 space-y-1", unusable && "opacity-55")}>
                      <span className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5 text-foreground/90">
                          {c.kind === "answer" ? (
                            <MessagesSquare className="size-3.5 text-brand-cyan" aria-hidden="true" />
                          ) : (
                            <BookHeart className="size-3.5 text-brand-pink" aria-hidden="true" />
                          )}
                          <span className={cn(c.kind === "answer" && "font-mono")}>{c.label}</span>
                        </span>
                        <span className="font-mono tabular-nums">{formatClock(c.durationMs)}</span>
                        {(c.fit === "short" || c.fit === "tooShort") && <FitChip fit={c.fit} />}
                      </span>
                      {c.context && <span className="line-clamp-1 block text-[12.5px] text-muted-foreground">{c.context}</span>}
                      <span className={cn("line-clamp-2 block text-[13.5px] leading-5", c.text ? "text-foreground/90" : "text-muted-foreground italic")}>
                        {c.text ?? t.voice.picker.noText}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "mt-1 grid size-5 shrink-0 place-items-center rounded-full ring-1 ring-inset transition-colors",
                        selected ? "bg-brand-violet text-white ring-brand-violet" : "ring-border",
                      )}
                    >
                      {selected && <Check className="size-3" strokeWidth={3} />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 px-3 py-2">
        <Text variant="caption" className="tabular-nums" aria-live="polite">
          {filtered.length === 0
            ? t.voice.picker.none
            : t.voice.picker.range(
                formatInteger((current - 1) * PAGE_SIZE + 1),
                formatInteger(Math.min(current * PAGE_SIZE, filtered.length)),
                formatInteger(filtered.length),
              )}
          {filtersActive && filtered.length !== candidates.length ? ` · ${t.voice.picker.total(formatInteger(candidates.length))}` : ""}
        </Text>
        <Pagination page={current} pageCount={pageCount} onPageChange={setPage} />
      </div>
    </div>
  );
}
