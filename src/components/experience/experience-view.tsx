import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, AudioLines, CalendarClock, Check, FileText, Loader2, RotateCcw, Trash2 } from "lucide-react";

import { api, fileUrl, toBackendError, type Experience, type ExperienceDetail, type ExperienceProgress, type ExperienceSegment, type Photo } from "@/lib/api";
import { durationLabel, etaLabel, experienceDate, experienceTime, experienceWeekday, progressPercent, stageLabel, todayIso, wordsLabel } from "@/lib/experiences";
import { formatClock } from "@/lib/format";
import { t } from "@/i18n";
import { AttachmentsSection } from "@/components/attachments-section";
import { Dialogue } from "@/components/experience/dialogue";
import { ExperiencePlayer, type PlayerHandle } from "@/components/experience/player";
import { Speakers } from "@/components/experience/speakers";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import { SpecterVisibility } from "@/components/specter-visibility";
import { SaveBar } from "@/components/ui/save-bar";

function ProgressCard({ experience, progress }: { experience: Experience; progress: ExperienceProgress | undefined }) {
  const percent = progressPercent(progress, experience);
  const eta = etaLabel(progress?.etaMs);
  const duration = progress?.durationMs || experience.durationMs;
  const processed = progress?.processedMs ?? experience.processedMs;
  const downloading = progress?.stage === "models" && (progress?.total ?? 0) > 0;
  return (
    <div className="space-y-3 rounded-xl bg-brand-cyan/[0.05] p-4 ring-1 ring-inset ring-brand-cyan/20">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-[13.5px] font-medium text-foreground">
          <Loader2 className="size-4 animate-spin text-brand-cyan" /> {stageLabel(progress, experience)}
        </span>
        {percent !== null && <span className="text-[13px] tabular-nums text-foreground/90">{t.experiences.percent(Math.floor(percent))}</span>}
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-foreground/[0.07]">
        {percent === null ? (
          <div className="relative h-full">
            <div className="absolute inset-y-0 w-1/3 animate-[indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-gradient-to-r from-transparent via-brand-cyan to-transparent" />
          </div>
        ) : (
          <div className="h-full rounded-full bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink transition-[width] duration-500" style={{ width: `${Math.max(2, percent)}%` }} />
        )}
      </div>
      <p className="text-[12px] leading-5 text-muted-foreground tabular-nums">
        {downloading
          ? t.experiences.progress.downloading(((progress?.downloaded ?? 0) / 1048576).toFixed(0), ((progress?.total ?? 0) / 1048576).toFixed(0))
          : [duration > 0 ? `${formatClock(processed)} / ${formatClock(duration)}` : null, eta].filter(Boolean).join(" · ") || t.experiences.progress.preparingRecording}
      </p>
      <p className="text-[11.5px] leading-4 text-muted-foreground/80">{t.experiences.progress.background}</p>
    </div>
  );
}

function WhenEditor({ experience, birthDate, onSaved, onClose }: { experience: Experience; birthDate: string | null; onSaved: (d: ExperienceDetail) => void; onClose: () => void }) {
  const [date, setDate] = useState(experience.occurredOn);
  const [time, setTime] = useState(experience.startTime ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = date !== experience.occurredOn || time !== (experience.startTime ?? "");
  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.experienceUpdateWhen(experience.id, date, time || null));
      onClose();
    } catch (err) {
      setError(toBackendError(err).message);
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-background/50 p-3 ring-1 ring-inset ring-border/60">
      <DateField label={t.experiences.when.date} value={date} onChange={setDate} min={birthDate ?? undefined} max={todayIso()} disabled={busy} size="sm" />
      <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={busy} aria-label={t.experiences.when.startTime} className="h-8 w-[104px] text-[13px] tabular-nums" />
      <SaveBar
        state={changed ? "dirty" : "waiting"}
        message={changed ? t.experiences.when.unsaved : t.experiences.when.unchanged}
        saveLabel={t.common.save}
        saveIcon={<Check />}
        saving={busy}
        canSave={changed && Boolean(date)}
        onSave={() => void save()}
        discardLabel={t.common.cancel}
        onDiscard={onClose}
        className="w-full"
      />
      {error && <p className="w-full text-[12px] text-destructive">{error}</p>}
    </div>
  );
}

export function ExperienceView({
  experience: listed,
  progress,
  birthDate,
  photos,
  onChanged,
  onDeleted,
  onPhotoAdded,
  onPhotoUpdated,
  onPhotoRemoved,
}: {
  experience: Experience;
  progress: ExperienceProgress | undefined;
  birthDate: string | null;
  photos: Photo[];
  onChanged: () => void;
  onDeleted: (id: string) => void;
  onPhotoAdded: (p: Photo) => void;
  onPhotoUpdated: (p: Photo) => void;
  onPhotoRemoved: (id: string) => void;
}) {
  const [detail, setDetail] = useState<ExperienceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingWhen, setEditingWhen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [activeSeq, setActiveSeq] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const player = useRef<PlayerHandle>(null);
  const processing = listed.status === "queued" || listed.status === "processing";

  const latestLoad = useRef(0);

  const load = useCallback(() => {
    const ticket = ++latestLoad.current;
    api
      .experienceGet(listed.id)
      .then((d) => {
        if (ticket !== latestLoad.current) return;
        setDetail(d);
        setError(null);
      })
      .catch((err) => {
        if (ticket === latestLoad.current) setError(toBackendError(err).message);
      });
  }, [listed.id]);

  const applyDetail = useCallback(
    (d: ExperienceDetail) => {
      latestLoad.current += 1;
      setDetail(d);
      onChanged();
    },
    [onChanged],
  );

  useEffect(() => {
    load();
  }, [load, listed.status]);

  useEffect(() => {
    if (!processing) return;
    const id = window.setInterval(load, 8000);
    return () => window.clearInterval(id);
  }, [processing, load]);

  const experience = detail?.experience ?? listed;
  const segments = useMemo(() => detail?.segments ?? [], [detail]);
  const audible = Boolean(detail?.audioPath) && experience.status === "ready" && segments.length > 0;
  const seek = useCallback((ms: number) => player.current?.seek(ms, true), []);

  useEffect(() => {
    if (!audible) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.key !== " " || e.metaKey || e.ctrlKey || e.altKey) return;
      if (target && (target.closest("input, textarea, select, button, video, audio, [role=slider], [contenteditable=true]") || target.isContentEditable)) return;
      if (document.querySelector('[aria-modal="true"], [role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      player.current?.toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [audible]);
  const owned = useMemo(() => photos.filter((p) => p.ownerKind === "experience" && p.ownerKey === listed.id), [photos, listed.id]);

  const patchSegment = useCallback(
    (seq: number, patch: Partial<ExperienceSegment> | null) => {
      latestLoad.current += 1;
      setDetail((d) => (d ? { ...d, segments: patch === null ? d.segments.filter((s) => s.seq !== seq) : d.segments.map((s) => (s.seq === seq ? { ...s, ...patch } : s)) } : d));
      onChanged();
    },
    [onChanged],
  );

  async function remove() {
    setDeleting(true);
    try {
      await api.experienceDelete(listed.id);
      onDeleted(listed.id);
    } catch (err) {
      setError(toBackendError(err).message);
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  async function retry() {
    setRetrying(true);
    try {
      await api.experienceRetry(listed.id);
      onChanged();
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setRetrying(false);
    }
  }

  const meta = [durationLabel(experience.durationMs), experience.wordCount > 0 ? wordsLabel(experience.wordCount) : null].filter(Boolean) as string[];
  const SourceIcon = experience.source === "audio" ? AudioLines : FileText;

  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-baseline gap-x-3 text-[26px] leading-tight font-semibold tracking-tight text-foreground">
              {experienceDate(experience.occurredOn)}
              <span className="text-[15px] font-normal text-muted-foreground tabular-nums">{[experienceWeekday(experience.occurredOn), experienceTime(experience.startTime)].filter(Boolean).join(", ")}</span>
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => setEditingWhen((v) => !v)}>
              <CalendarClock /> {t.experiences.view.dateAndTime}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} className="hover:bg-destructive/10 hover:text-destructive">
              <Trash2 /> {t.common.delete}
            </Button>
          </div>
        </div>
        {meta.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span title={experience.sourceName ?? undefined} className="inline-flex items-center gap-1.5 rounded-md bg-background/50 px-2 py-0.5 text-[12px] text-foreground/80 ring-1 ring-inset ring-border/60">
              <SourceIcon className="size-3.5 text-muted-foreground" /> {experience.source === "audio" ? t.experiences.view.sourceAudio : t.experiences.view.sourceText}
            </span>
            {meta.map((m) => (
              <span key={m} className="max-w-[260px] truncate rounded-md bg-background/50 px-2 py-0.5 text-[12px] text-muted-foreground ring-1 ring-inset ring-border/60 tabular-nums" title={m}>
                {m}
              </span>
            ))}
          </div>
        )}
        {editingWhen && <WhenEditor experience={experience} birthDate={birthDate} onSaved={applyDetail} onClose={() => setEditingWhen(false)} />}
      </header>

      {processing && <ProgressCard experience={experience} progress={progress} />}

      {experience.status === "failed" && (
        <div className="flex items-start gap-3 rounded-xl bg-destructive/[0.05] p-4 ring-1 ring-inset ring-destructive/25">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-[13.5px] font-medium text-foreground">{t.experiences.view.failedTitle}</p>
            {experience.error && <p className="text-[12.5px] leading-5 whitespace-pre-line text-muted-foreground">{experience.error}</p>}
            <Button size="sm" variant="outline" onClick={() => void retry()} disabled={retrying}>
              {retrying ? <Loader2 className="animate-spin" /> : <RotateCcw />} {experience.processedMs > 0 ? t.experiences.view.retryFromHere : t.common.retry}
            </Button>
          </div>
        </div>
      )}

      {error && <p className="rounded-lg bg-destructive/[0.06] px-3 py-2 text-[12.5px] text-destructive ring-1 ring-inset ring-destructive/25">{error}</p>}

      {detail && experience.status === "ready" && <Speakers detail={detail} onSaved={applyDetail} />}

      {audible && detail?.audioPath && (
        <div className="sticky top-0 z-30 bg-gradient-to-b from-background via-background/95 to-background/0 pt-1 pb-4">
          <ExperiencePlayer ref={player} src={fileUrl(detail.audioPath)} durationMs={experience.durationMs} segments={segments} speakers={experience.speakers} onActiveChange={setActiveSeq} onPlayingChange={setPlaying} />
        </div>
      )}

      {!(experience.status === "failed" && segments.length === 0) && <Dialogue experience={experience} segments={segments} loading={!detail} processing={processing} activeSeq={activeSeq} playing={playing} onSeek={audible ? seek : null} onChanged={patchSegment} onReload={load} />}

      <AttachmentsSection owner={{ kind: "experience", key: listed.id }} photos={owned} hasOwner onAdded={onPhotoAdded} onUpdated={onPhotoUpdated} onRemoved={onPhotoRemoved} />

      <SpecterVisibility recordKey={`experience:${listed.id}`} className="border-t border-border pt-5" />

      <AlertDialog open={confirmDelete} onOpenChange={(o) => !deleting && setConfirmDelete(o)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.experiences.view.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.experiences.view.confirmBody(experienceDate(experience.occurredOn), experience.hasAudio)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void remove();
              }}
              disabled={deleting}
              className="bg-destructive/15 text-destructive ring-1 ring-inset ring-destructive/30 hover:bg-destructive/25"
            >
              {deleting && <Loader2 className="animate-spin" />} {t.experiences.view.deleteForever}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
