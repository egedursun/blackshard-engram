import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AudioLines, PersonStanding, ScanFace } from "lucide-react";

import { t } from "@/i18n";
import { api, convertFileSrc, type BodyClone, type BodyStatus, type FaceClone, type FaceStatus, type VoiceSample } from "@/lib/api";
import { formatDateTime, formatDecimal } from "@/lib/format";
import { ArcGauge } from "@/components/icons";
import { RecordingPlayer } from "@/components/recording-player";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";

import { SectionLink } from "./section-link";

function IconTile({ children }: { children: ReactNode }) {
  return (
    <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/30">
      {children}
    </div>
  );
}

export function VoiceCard({ state, samples, onOpen }: { state: "model" | "sample" | "ready"; samples: VoiceSample[]; onOpen: () => void }) {
  const v = t.overview.voice;
  const latest = samples[0] ?? null;
  const adapter = useMemo(
    () => (latest ? { recordingFile: async () => latest.path || null, peaks: (bins: number) => api.voiceAudioPeaks(latest.id, bins) } : null),
    [latest],
  );

  return (
    <Section
      title={v.title}
      description={state === "ready" ? v.ready : state === "model" ? v.noModel : v.noSample}
      actions={<SectionLink label={t.common.open} onClick={onOpen} />}
    >
      {state === "ready" && latest && adapter ? (
        <div className="space-y-2.5">
          <p className="line-clamp-2 text-[13px] leading-snug break-words text-foreground/85">“{latest.text}”</p>
          <RecordingPlayer adapter={adapter} version={latest.createdAt} />
          <Text variant="caption">{v.lastClip(samples.length)}</Text>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <IconTile>
            <AudioLines className="size-5" />
          </IconTile>
          <Text variant="small">{state === "ready" ? v.emptyReady : state === "model" ? v.emptyModel : v.emptySample}</Text>
        </div>
      )}
    </Section>
  );
}

export function FaceCard({ status, clone, onOpen }: { status: FaceStatus | null; clone: FaceClone | null; onOpen: () => void }) {
  const f = t.overview.face;
  return (
    <Section
      title={f.title}
      description={clone ? f.ready : status?.ready ? f.engineReady : f.noEngine}
      actions={<SectionLink label={t.common.open} onClick={onOpen} />}
    >
      <div className="flex items-center gap-4">
        {clone?.previewPath ? (
          <img
            src={`${convertFileSrc(clone.previewPath)}?v=${clone.createdAt}`}
            alt={f.alt}
            className="size-16 shrink-0 rounded-xl object-cover ring-1 ring-inset ring-border/70"
          />
        ) : (
          <IconTile>
            <ScanFace className="size-5" />
          </IconTile>
        )}
        <Text variant="small">
          {clone ? f.created(formatDateTime(clone.createdAt), clone.sourceKind) : status?.ready ? f.hintReady : f.hintNoEngine}
        </Text>
      </div>
    </Section>
  );
}

export function SpeedCard({ ratio, text }: { ratio: number; text: string }) {
  const s = t.overview.speed;
  return (
    <Section title={s.title} description={s.description}>
      <div className="flex justify-center py-2">
        <ArcGauge value={ratio} max={12} label={s.average} display={text} size={160} />
      </div>
    </Section>
  );
}

export function BodyCard({ status, clone, onOpen }: { status: BodyStatus | null; clone: BodyClone | null; onOpen: () => void }) {
  const b = t.overview.body;
  const [photos, setPhotos] = useState(0);
  useEffect(() => {
    if (clone) return;
    let live = true;
    api
      .bodyPhotos()
      .then((list) => live && setPhotos(list.filter(Boolean).length))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [clone]);
  return (
    <Section
      title={b.title}
      description={clone ? b.ready : status?.ready ? b.engineReady : b.noEngine}
      actions={<SectionLink label={t.common.open} onClick={onOpen} />}
    >
      <div className="flex items-center gap-4">
        <IconTile>
          <PersonStanding className="size-5" />
        </IconTile>
        <Text variant="small">
          {clone
            ? b.created(formatDateTime(clone.createdAt), formatDecimal(clone.heightCm))
            : status?.ready
              ? photos > 0
                ? b.photos(photos)
                : b.hintReady
              : b.hintNoEngine}
        </Text>
      </div>
    </Section>
  );
}
