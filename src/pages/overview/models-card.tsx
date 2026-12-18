import type { ReactNode } from "react";
import { AudioLines, Brush, Captions, ChevronRight, Clapperboard, Dna, Music, PersonStanding, ScanEye, ScanFace, Tags } from "lucide-react";

import { t } from "@/i18n";
import type { BodyStatus, DnaStatus, FaceStatus, ImageStatus, ModelStatus, MusicStatus, PerceptionEngineStatus, VisionStatus, VoiceModelStatus } from "@/lib/api";
import { formatBytes } from "@/lib/format";
import type { InstallTask } from "@/lib/use-install-task";
import { cn } from "@/lib/utils";
import type { PageKey } from "@/shell/app-shell";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { InlineError } from "@/components/ui/inline-error";

type RowState = "ready" | "downloading" | "paused" | "missing" | "unsupported" | "off";

interface Row {
  key: "speech" | "tagging" | "vision" | "voice" | "face" | "body" | "dna" | "image" | "music" | "perception";
  page: PageKey;
  open?: () => void;
  label?: string;
  icon: ReactNode;
  state: RowState;
  percent: number;
  done: number;
  total: number;
}

const PILL: Record<RowState, { pill: string; dot: string }> = {
  ready: { pill: "bg-success/10 text-success ring-success/30", dot: "bg-success" },
  downloading: { pill: "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/30", dot: "bg-brand-cyan animate-pulse" },
  paused: { pill: "bg-warning/10 text-warning ring-warning/30", dot: "bg-warning" },
  missing: { pill: "bg-muted text-muted-foreground ring-border", dot: "bg-muted-foreground/70" },
  unsupported: { pill: "bg-muted text-muted-foreground/80 ring-border", dot: "bg-muted-foreground/40" },
  off: { pill: "bg-muted text-muted-foreground ring-border", dot: "bg-muted-foreground/40" },
};

interface Source {
  ready: boolean;
  supported: boolean;
  downloadedBytes: number;
  expectedBytes: number;
  paused?: boolean;
  optional?: boolean;
}

function rowOf(key: Row["key"], page: PageKey, icon: ReactNode, source: Source | null, task: InstallTask<{ downloadedBytes: number; totalBytes: number }>): Row | null {
  if (!source) return null;
  const total = task.progress?.totalBytes || source.expectedBytes;
  const done = source.ready ? total : (task.progress?.downloadedBytes ?? source.downloadedBytes);
  const percent = total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0;
  const state: RowState = source.ready
    ? "ready"
    : !source.supported
      ? "unsupported"
      : task.active
        ? "downloading"
        : source.paused || source.downloadedBytes > 0
          ? "paused"
          : source.optional
            ? "off"
            : "missing";
  return { key, page, icon, state, percent, done, total };
}

type Task = InstallTask<{ downloadedBytes: number; totalBytes: number }>;

function slice(task: Task, from: number, size: number): Task {
  const done = task.progress ? task.progress.downloadedBytes - from : null;
  return { ...task, active: task.active && done !== null && done >= 0 && done < size, progress: done === null ? task.progress : { downloadedBytes: Math.min(size, Math.max(0, done)), totalBytes: size } };
}

function StatePill({ row }: { row: Row }) {
  const s = t.overview.models.state;
  const label =
    row.state === "downloading" ? s.downloading(row.percent) : row.state === "paused" ? s.paused(row.percent) : s[row.state];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap tabular-nums ring-1 ring-inset", PILL[row.state].pill)}>
      <span className={cn("size-1.5 rounded-full", PILL[row.state].dot)} />
      {label}
    </span>
  );
}

export function ModelsCard({
  speech,
  speechTask,
  vision,
  visionTask,
  voice,
  voiceTask,
  face,
  faceTask,
  body,
  bodyTask,
  dna,
  dnaTask,
  image,
  imageError,
  onRetryImage,
  imageTask,
  music,
  musicTask,
  perception,
  perceptionTask,
  onOpenGeneration,
  onOpenMedia,
  onNavigate,
}: {
  speech: ModelStatus | null;
  speechTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  vision: VisionStatus | null;
  visionTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  voice: VoiceModelStatus | null;
  voiceTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  face: FaceStatus | null;
  faceTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  body: BodyStatus | null;
  bodyTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  dna: DnaStatus | null;
  dnaTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  image: ImageStatus | null;
  imageTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  music: MusicStatus | null;
  musicTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  perception: PerceptionEngineStatus | null;
  perceptionTask: InstallTask<{ downloadedBytes: number; totalBytes: number }>;
  imageError: string | null;
  onRetryImage: () => void;
  onOpenGeneration: () => void;
  onOpenMedia: () => void;
  onNavigate: (page: PageKey) => void;
}) {
  const m = t.overview.models;
  const speechBytes = speech ? speech.expectedBytes - speech.taggingBytes : 0;
  const rows = [
    rowOf("speech", "experiences", <Captions className="size-[18px]" />, speech && { ready: speech.complete, supported: true, downloadedBytes: Math.min(speech.downloadedBytes, speechBytes), expectedBytes: speechBytes }, slice(speechTask, 0, speechBytes)),
    rowOf("tagging", "chat", <Tags className="size-[18px]" />, speech && { ready: speech.taggingReady, supported: true, downloadedBytes: speech.taggingReady ? speech.taggingBytes : Math.max(0, speech.downloadedBytes - speechBytes), expectedBytes: speech.taggingBytes }, slice(speechTask, speechBytes, speech?.taggingBytes ?? 0)),
    rowOf("vision", "gallery", <ScanEye className="size-[18px]" />, vision && { ready: vision.ready, supported: vision.supported, downloadedBytes: vision.downloadedBytes, expectedBytes: vision.expectedBytes, paused: vision.paused }, visionTask),
    rowOf("voice", "voice", <AudioLines className="size-[18px]" />, voice && { ready: voice.ready, supported: voice.engineAvailable, downloadedBytes: voice.downloadedBytes, expectedBytes: voice.expectedBytes }, voiceTask),
    rowOf("face", "face", <ScanFace className="size-[18px]" />, face && { ready: face.ready, supported: face.engineAvailable, downloadedBytes: face.downloadedBytes, expectedBytes: face.expectedBytes }, faceTask),
    rowOf("body", "body", <PersonStanding className="size-[18px]" />, body && { ready: body.ready, supported: body.engineAvailable && body.supported, downloadedBytes: body.downloadedBytes, expectedBytes: body.expectedBytes }, bodyTask),
    rowOf("dna", "dna", <Dna className="size-[18px]" />, dna && { ready: dna.ready, supported: dna.engineAvailable, downloadedBytes: dna.downloadedBytes, expectedBytes: dna.expectedBytes }, dnaTask),
    rowOf("image", "chat", <Brush className="size-[18px]" />, image && { ready: image.ready, supported: image.engineAvailable && image.supported, downloadedBytes: image.downloadedBytes, expectedBytes: image.expectedBytes, optional: true }, imageTask),
    rowOf("music", "chat", <Music className="size-[18px]" />, music && { ready: music.ready, supported: music.engineAvailable && music.supported, downloadedBytes: music.downloadedBytes, expectedBytes: music.expectedBytes, optional: true }, musicTask),
    rowOf("perception", "chat", <Clapperboard className="size-[18px]" />, perception && { ready: perception.ready, supported: perception.engineAvailable && perception.supported, downloadedBytes: perception.downloadedBytes, expectedBytes: perception.expectedBytes, optional: true }, perceptionTask),
  ]
    .filter((r): r is Row => r !== null)
    .map((r) => (r.key === "image" || r.key === "music" ? { ...r, open: onOpenGeneration } : r.key === "perception" ? { ...r, open: onOpenMedia, label: m.openMedia } : r));
  if (rows.length === 0) return null;

  const counted = rows.filter((r) => r.state !== "unsupported" && r.state !== "off");
  const ready = counted.filter((r) => r.state === "ready").length;
  const allReady = ready === counted.length;
  const busy = rows.some((r) => r.state === "downloading");
  const tone = allReady ? PILL.ready : busy ? PILL.downloading : PILL.missing;
  const used = counted.reduce((sum, r) => sum + (r.state === "ready" ? r.total : Math.min(r.done, r.total)), 0);
  const total = counted.reduce((sum, r) => sum + r.total, 0);

  return (
    <Section
      title={m.title}
      description={m.description}
      actions={
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums ring-1 ring-inset", tone.pill)}>
          <span className={cn("size-1.5 rounded-full", tone.dot)} />
          {m.summary(ready, counted.length)}
        </span>
      }
    >
      <div className="space-y-3">
        <ul className="divide-y divide-border/60 overflow-hidden rounded-xl bg-background/40 ring-1 ring-inset ring-border/60">
          {rows.map((row) => {
            const name = m.rows[row.key].name;
            const progressing = row.state === "downloading" || row.state === "paused";
            return (
              <li key={row.key} className="relative">
                <button
                  type="button"
                  onClick={() => (row.open ? row.open() : onNavigate(row.page))}
                  aria-label={`${name} · ${row.label ?? (row.open ? m.openGeneration : m.open(t.shell.nav[row.page as keyof typeof t.shell.nav]))}`}
                  className="group flex w-full cursor-pointer items-center gap-3.5 px-4 py-3 text-left outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-lg ring-1 ring-inset transition-colors",
                      row.state === "ready" ? "bg-brand-violet/15 text-brand-lavender ring-brand-violet/30" : "bg-muted/60 text-muted-foreground ring-border/70",
                    )}
                  >
                    {row.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] leading-5 font-medium text-foreground max-md:whitespace-normal">{name}</span>
                    <span className="block truncate text-[12px] leading-4 text-muted-foreground">{m.rows[row.key].models}</span>
                  </span>
                  <span className="hidden w-20 shrink-0 text-right text-[12.5px] text-muted-foreground tabular-nums sm:block">{formatBytes(row.total)}</span>
                  <span className="flex w-36 shrink-0 justify-end">
                    <StatePill row={row} />
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground/50 transition-all group-hover:translate-x-0.5 group-hover:text-foreground" aria-hidden="true" />
                </button>
                {progressing && (
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-border/40" aria-hidden="true">
                    <div
                      className={cn("h-full transition-[width] duration-500", row.state === "downloading" ? "bg-gradient-to-r from-brand-violet via-brand-cyan to-brand-pink" : "bg-warning/70")}
                      style={{ width: `${row.percent}%` }}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <InlineError message={imageError && m.imageUnavailable(imageError)} onRetry={onRetryImage} />
        <Text variant="caption" className="tabular-nums">
          {m.disk(formatBytes(used), formatBytes(total))}
        </Text>
      </div>
    </Section>
  );
}
