import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Loader2, LocateFixed, Pencil, Trash2, UserPlus, UserRound, X } from "lucide-react";

import { api, toBackendError, type Experience, type ExperienceSegment } from "@/lib/api";
import { clockAt, speakerName, speakerTone } from "@/lib/experiences";
import { shortcutLabel } from "@/lib/platform";
import { locale, t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Delayed, ListSkeleton } from "@/components/ui/skeleton";
import { MenuButton } from "@/components/ui/menu-button";

const PAGE = 250;

interface Turn {
  speaker: string | null;
  segments: ExperienceSegment[];
  gapBefore: number;
  clock: string | null;
}

const GAP_MS = 5 * 60_000;

function gapLabel(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return t.experiences.dialogue.gapMinutes(minutes);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? t.experiences.dialogue.gapHoursMinutes(h, m) : t.experiences.dialogue.gapHours(h);
}

function initials(name: string): string {
  const letters = name
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toLocaleUpperCase(locale()))
    .join("");
  return letters || "?";
}

const Bubble = memo(function Bubble({
  segment,
  experience,
  mine,
  first,
  last,
  editable,
  active,
  onSeek,
  onChanged,
  onReload,
}: {
  segment: ExperienceSegment;
  experience: Experience;
  mine: boolean;
  first: boolean;
  last: boolean;
  editable: boolean;
  active: boolean;
  onSeek: ((ms: number) => void) | null;
  onChanged: (seq: number, patch: Partial<ExperienceSegment> | null) => void;
  onReload: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(segment.text);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const self = experience.speakers.find((s) => s.isSelf);

  useEffect(() => {
    if (!editing) setDraft(segment.text);
  }, [segment.text, editing]);

  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);

  useEffect(() => {
    const el = area.current;
    if (editing && el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, [editing, draft]);

  async function save() {
    const next = draft.trim();
    if (next === segment.text) {
      setEditing(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.experienceUpdateSegment(experience.id, segment.seq, { text: next });
      onChanged(segment.seq, next ? { text: next } : null);
      setEditing(false);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function reassign(key: string) {
    setError(null);
    try {
      const target = key === "__new__" ? await api.experienceNewSpeaker(experience.id) : key;
      await api.experienceUpdateSegment(experience.id, segment.seq, { speaker: target });
      onChanged(segment.seq, { speaker: target === "self" && self ? self.key : target });
      if (key === "__new__" || (key === "self" && !self)) onReload();
    } catch (err) {
      setError(toBackendError(err).message);
    }
  }

  const removing = draft.trim() === "";
  const corner = mine ? cn("rounded-2xl", !first && "rounded-tr-md", !last && "rounded-br-md") : cn("rounded-2xl", !first && "rounded-tl-md", !last && "rounded-bl-md");
  const surface = !segment.speaker ? "bg-card/70 ring-border/60" : mine ? "bg-gradient-to-br from-brand-violet/[0.22] to-brand-violet/[0.08] ring-brand-violet/30" : "bg-card/80 ring-border/70";

  return (
    <div data-seq={segment.seq} className={cn("group/bubble flex w-full scroll-my-40 items-center gap-1.5", mine ? "flex-row-reverse" : "flex-row")}>
      <div
        onClick={() => !editing && onSeek && segment.startMs !== null && onSeek(segment.startMs)}
        className={cn(
          "relative min-w-0 px-3.5 py-2 ring-1 ring-inset transition-[box-shadow,background-color] duration-300",
          editing ? "w-full max-w-[min(92%,760px)] ring-brand-violet/45" : "max-w-[min(78%,620px)]",
          corner,
          surface,
          !editing && onSeek && segment.startMs !== null && "cursor-pointer hover:brightness-110",
          active && "bg-brand-cyan/[0.12] shadow-[0_0_0_1.5px_var(--brand-cyan),0_0_28px_-8px_var(--brand-cyan)]",
        )}
      >
        {editing ? (
          <div className="w-full space-y-2 py-0.5">
            <textarea
              ref={area}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setDraft(segment.text);
                  setEditing(false);
                }
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
              }}
              disabled={busy}
              autoFocus
              rows={1}
              aria-label={t.experiences.dialogue.editLine}
              className="block w-full resize-none overflow-hidden bg-transparent p-0 text-[14.5px] leading-6 text-foreground outline-none placeholder:text-muted-foreground"
            />
            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
              <span className="text-[11px] text-muted-foreground">{t.experiences.dialogue.editHint(shortcutLabel("Enter"))}</span>
              <span className="flex gap-1">
                <button type="button" onClick={() => { setDraft(segment.text); setEditing(false); }} disabled={busy} aria-label={t.common.cancel} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                  <X className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={busy}
                  aria-label={removing ? t.experiences.dialogue.deleteLine : t.common.save}
                  title={removing ? t.experiences.dialogue.deleteLine : t.common.save}
                  className={cn(
                    "grid size-7 cursor-pointer place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    removing ? "bg-destructive/15 text-destructive hover:bg-destructive/25" : "bg-brand-violet/20 text-brand-lavender hover:bg-brand-violet/30",
                  )}
                >
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : removing ? <Trash2 className="size-3.5" /> : <Check className="size-3.5" />}
                </button>
              </span>
            </div>
          </div>
        ) : (
          <p className={cn("text-[14.5px] leading-6 break-words whitespace-pre-wrap transition-colors", active ? "text-foreground" : "text-foreground/90")}>{segment.text}</p>
        )}
        {error && <p className="mt-1 text-[11.5px] text-destructive">{error}</p>}
      </div>

      {!editing && (
        <div className={cn("flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/bubble:opacity-100 focus-within:opacity-100", mine ? "flex-row-reverse" : "flex-row")}>
          {segment.startMs !== null && onSeek && (
            <button type="button" onClick={() => onSeek(segment.startMs ?? 0)} className="rounded-md px-1.5 py-1 text-[11px] tabular-nums text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring" title={t.experiences.dialogue.listenFromHere}>
              {clockAt(experience.startTime, segment.startMs)}
            </button>
          )}
          {editable && (
            <>
              <button type="button" onClick={() => setEditing(true)} aria-label={t.common.edit} title={t.common.edit} className="grid size-7 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                <Pencil className="size-3.5" />
              </button>
              <MenuButton
                label={t.experiences.dialogue.changeLineSpeaker}
                title={t.experiences.dialogue.changeSpeaker}
                align={mine ? "end" : "start"}
                className="size-7 text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                items={[
                  ...(!self ? [{ key: "self", label: t.experiences.me, icon: <span className="size-2 rounded-full bg-brand-violet" />, checked: false, onSelect: () => void reassign("self") }] : []),
                  ...experience.speakers.map((s) => ({ key: s.key, label: s.isSelf ? t.experiences.me : speakerName(s), icon: <span className={cn("size-2 rounded-full", speakerTone(experience.speakers, s.key).dot)} />, checked: segment.speaker === s.key, onSelect: () => void reassign(s.key) })),
                  { key: "__new__", label: t.experiences.dialogue.newSpeaker, icon: <UserPlus className="size-3.5 text-brand-lavender" />, onSelect: () => void reassign("__new__") },
                ]}
              >
                <UserRound className="size-3.5" />
              </MenuButton>
            </>
          )}
        </div>
      )}
    </div>
  );
});

const TurnBlock = memo(function TurnBlock({
  turn,
  selfName,
  experience,
  editable,
  activeSeq,
  onSeek,
  onChanged,
  onReload,
}: {
  turn: Turn;
  selfName?: string;
  experience: Experience;
  editable: boolean;
  activeSeq: number | null;
  onSeek: ((ms: number) => void) | null;
  onChanged: (seq: number, patch: Partial<ExperienceSegment> | null) => void;
  onReload: () => void;
}) {
  const speaker = experience.speakers.find((s) => s.key === turn.speaker);
  const mine = Boolean(speaker?.isSelf);
  const tone = speakerTone(experience.speakers, turn.speaker);
  const name = speaker ? (speaker.isSelf && selfName ? selfName : speakerName(speaker)) : null;
  return (
    <li className={cn("flex gap-2.5 pb-2 [content-visibility:auto] [contain-intrinsic-size:auto_120px]", mine ? "flex-row-reverse" : "flex-row")}>
      {!mine && (
        <span className={cn("mt-6 grid size-8 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold ring-1 ring-inset", turn.speaker ? cn(tone.soft, tone.text, tone.ring) : "bg-muted text-muted-foreground ring-border")} aria-hidden="true">
          {name ? initials(name) : <UserRound className="size-3.5" />}
        </span>
      )}
      <div className={cn("flex min-w-0 flex-1 flex-col gap-1", mine ? "items-end" : "items-start")}>
        <div className={cn("flex items-baseline gap-2 px-1", mine ? "flex-row-reverse" : "flex-row")}>
          {name ? <span className={cn("text-[12.5px] font-semibold", tone.text)}>{name}</span> : <span className="text-[12px] text-muted-foreground">{t.experiences.dialogue.speakerTbd}</span>}
          {turn.clock && <span className="text-[11px] tabular-nums text-muted-foreground/80">{turn.clock}</span>}
        </div>
        {turn.segments.map((s, i) => (
          <div key={s.seq} className={cn("flex w-full", mine ? "justify-end" : "justify-start")}>
            <Bubble segment={s} experience={experience} mine={mine} first={i === 0} last={i === turn.segments.length - 1} editable={editable} active={s.seq === activeSeq} onSeek={onSeek} onChanged={onChanged} onReload={onReload} />
          </div>
        ))}
      </div>
    </li>
  );
});

export function Dialogue({
  experience,
  segments,
  loading,
  processing,
  activeSeq,
  playing,
  onSeek,
  onChanged,
  onReload,
  readOnly = false,
  selfName,
}: {
  experience: Experience;
  segments: ExperienceSegment[];
  readOnly?: boolean;
  selfName?: string;
  loading: boolean;
  processing: boolean;
  activeSeq: number | null;
  playing: boolean;
  onSeek: ((ms: number) => void) | null;
  onChanged: (seq: number, patch: Partial<ExperienceSegment> | null) => void;
  onReload: () => void;
}) {
  const [shown, setShown] = useState(PAGE);
  const [detached, setDetached] = useState(false);
  const list = useRef<HTMLOListElement | null>(null);
  const sentinel = useRef<HTMLLIElement | null>(null);
  const lastManual = useRef(0);
  const editable = !readOnly && experience.status === "ready";

  useEffect(() => {
    if (!playing) return;
    const manual = () => {
      lastManual.current = Date.now();
      setDetached(true);
    };
    const keys = (e: KeyboardEvent) => {
      if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(e.key) && !(e.target instanceof HTMLTextAreaElement)) manual();
    };
    window.addEventListener("wheel", manual, { passive: true });
    window.addEventListener("touchmove", manual, { passive: true });
    window.addEventListener("keydown", keys);
    const timer = window.setInterval(() => {
      if (lastManual.current && Date.now() - lastManual.current > 6000) {
        lastManual.current = 0;
        setDetached(false);
      }
    }, 1000);
    return () => {
      window.removeEventListener("wheel", manual);
      window.removeEventListener("touchmove", manual);
      window.removeEventListener("keydown", keys);
      window.clearInterval(timer);
    };
  }, [playing]);

  const focusActive = useCallback(
    (smooth: boolean) => {
      if (activeSeq === null) return;
      const index = segments.findIndex((s) => s.seq === activeSeq);
      if (index >= shown) {
        setShown(index + PAGE);
        return;
      }
      const el = list.current?.querySelector(`[data-seq="${activeSeq}"]`);
      el?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
    },
    [activeSeq, segments, shown],
  );

  useEffect(() => {
    if (playing && !detached) focusActive(true);
  }, [focusActive, playing, detached]);

  const seekTo = useCallback(
    (ms: number) => {
      lastManual.current = 0;
      setDetached(false);
      onSeek?.(ms);
    },
    [onSeek],
  );
  const jump = onSeek ? seekTo : null;
  const visible = useMemo(() => segments.slice(0, shown), [segments, shown]);
  const turns = useMemo(() => {
    const out: Turn[] = [];
    for (const s of visible) {
      const last = out[out.length - 1];
      const previous = last?.segments[last.segments.length - 1];
      const gap = previous && previous.endMs !== null && s.startMs !== null ? s.startMs - previous.endMs : 0;
      const breaks = gap >= GAP_MS;
      if (last && !breaks && last.speaker === s.speaker && s.speaker !== null) last.segments.push(s);
      else if (last && !breaks && s.speaker === null && last.speaker === null && last.segments.length < 6) last.segments.push(s);
      else out.push({ speaker: s.speaker, segments: [s], gapBefore: breaks ? gap : 0, clock: null });
    }
    let shown: string | null = null;
    for (const turn of out) {
      const start = turn.segments[0].startMs;
      const label = start === null ? null : clockAt(experience.startTime, start);
      turn.clock = label !== null && (label !== shown || turn.gapBefore > 0) ? label : null;
      if (label !== null) shown = label;
    }
    return out;
  }, [visible, experience.startTime]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown((n) => n + PAGE);
    }, { rootMargin: "800px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown, segments.length]);

  return (
    <section className="space-y-4">
      {!readOnly && <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13.5px] font-semibold text-foreground">{t.experiences.dialogue.title}</h3>
        {segments.length > 0 && (
          <span className="text-[12px] text-muted-foreground tabular-nums">
            {t.experiences.dialogue.lineCount(segments.length)} · {editable ? t.experiences.dialogue.editableHint : t.experiences.dialogue.editableLater}
          </span>
        )}
      </div>}
      {processing && !readOnly && segments.length > 0 && (
        <p className="rounded-lg bg-background/40 px-3 py-2 text-[12px] leading-5 text-muted-foreground ring-1 ring-inset ring-border/60">
          {t.experiences.dialogue.readOnly}
        </p>
      )}
      {loading ? (
        <Delayed>
          <ListSkeleton rows={5} lines={2} lead className="py-2" />
        </Delayed>
      ) : segments.length === 0 ? (
        <p className="py-6 text-[13px] text-muted-foreground">{processing ? t.experiences.dialogue.firstLinesSoon : t.experiences.dialogue.noSpeech}</p>
      ) : (
        <ol ref={list} className="space-y-3 pb-2">
          {turns.map((turn) => (
            <Fragment key={turn.segments[0].seq}>
              {turn.gapBefore > 0 && (
                <li className="flex items-center gap-3 py-1" aria-label={gapLabel(turn.gapBefore)}>
                  <span className="h-px flex-1 bg-gradient-to-r from-transparent to-border" />
                  <span className="rounded-full bg-background/60 px-2.5 py-0.5 text-[11.5px] text-muted-foreground ring-1 ring-inset ring-border/70 tabular-nums">
                    {turn.segments[0].startMs !== null && <span className="font-mono text-foreground/80">{clockAt(experience.startTime, turn.segments[0].startMs)}</span>} · {gapLabel(turn.gapBefore)}
                  </span>
                  <span className="h-px flex-1 bg-gradient-to-l from-transparent to-border" />
                </li>
              )}
              <TurnBlock turn={turn} selfName={selfName} experience={experience} editable={editable} activeSeq={activeSeq !== null && turn.segments.some((s) => s.seq === activeSeq) ? activeSeq : null} onSeek={jump} onChanged={onChanged} onReload={onReload} />
            </Fragment>
          ))}
          {shown < segments.length && (
            <li ref={sentinel} className="flex items-center justify-center gap-2 py-6 text-[12px] text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> {t.experiences.dialogue.moreLines(segments.length - shown)}
            </li>
          )}
        </ol>
      )}
      {playing && detached && activeSeq !== null && (
        <div className="pointer-events-none sticky bottom-5 z-20 flex justify-center">
          <button
            type="button"
            onClick={() => {
              lastManual.current = 0;
              setDetached(false);
              focusActive(true);
            }}
            className="pointer-events-auto inline-flex cursor-pointer items-center gap-2 rounded-full bg-card/95 px-3.5 py-2 text-[12.5px] font-medium text-foreground shadow-[0_10px_30px_-10px_rgb(0_0_0/0.9)] ring-1 ring-brand-cyan/40 backdrop-blur outline-none transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LocateFixed className="size-3.5 text-brand-cyan" /> {t.experiences.dialogue.backToCurrent}
          </button>
        </div>
      )}
    </section>
  );
}
