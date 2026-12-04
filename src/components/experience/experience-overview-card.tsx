import { useMemo } from "react";
import { ArrowRight, AudioLines, FileText, Loader2, Waves } from "lucide-react";

import { durationLabel, experienceLabel, progressPercent, speakerName, SPEAKER_TONES, useExperiences } from "@/lib/experiences";
import { formatInteger } from "@/lib/format";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";

export function ExperienceOverviewCard({ onOpen, onOpenExperience }: { onOpen: () => void; onOpenExperience: (id: string) => void }) {
  const state = useExperiences();
  const items = useMemo(() => state.items ?? [], [state.items]);
  const stats = useMemo(() => {
    const byPerson = new Map<string, number>();
    let audio = 0;
    for (const e of items) {
      if (e.source === "audio") audio += e.durationMs;
      for (const s of e.speakers) {
        if (s.isSelf || s.segments === 0 || !(s.personId || s.label)) continue;
        byPerson.set(s.name, (byPerson.get(s.name) ?? 0) + Math.max(s.speakMs, s.segments * 4000));
      }
    }
    const people = [...byPerson.entries()].sort((a, b) => b[1] - a[1]);
    const top = people.slice(0, 5);
    const rest = people.slice(5).reduce((n, [, v]) => n + v, 0);
    const total = people.reduce((n, [, v]) => n + v, 0);
    return { audio, people: people.length, top, rest, total };
  }, [items]);
  const processing = items.filter((e) => e.status === "queued" || e.status === "processing");
  const latest = items.filter((e) => e.status === "ready").slice(0, 3);

  return (
    <Section
      title={t.experiences.overview.title}
      description={t.experiences.overview.description}
      actions={
        <button type="button" onClick={onOpen} className="flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[12.5px] text-muted-foreground outline-none transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {t.common.open} <ArrowRight className="size-3.5" />
        </button>
      }
    >
      {state.items === null ? (
        <div className="flex items-center gap-2 py-2 text-[12.5px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> {t.common.loading}
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-center gap-3 py-2">
          <Waves className="size-5 shrink-0 text-muted-foreground" />
          <Text variant="small">{t.experiences.overview.empty}</Text>
        </div>
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-3 gap-2">
            {[
              { label: t.experiences.overview.statExperiences, value: formatInteger(items.length) },
              { label: t.experiences.overview.statRecorded, value: durationLabel(stats.audio) ?? "—" },
              { label: t.experiences.overview.statPeople, value: formatInteger(stats.people) },
            ].map((s) => (
              <div key={s.label} className="rounded-lg bg-background/40 px-2.5 py-2 ring-1 ring-inset ring-border/60">
                <dt className="text-[11.5px] text-muted-foreground">{s.label}</dt>
                <dd className="text-[17px] leading-6 font-semibold tabular-nums text-foreground">{s.value}</dd>
              </div>
            ))}
          </dl>
          {stats.total > 0 && (
            <div className="space-y-2.5">
              <p className="text-[12px] text-muted-foreground">{t.experiences.overview.peopleTalked}</p>
              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-foreground/[0.07]" role="img" aria-label={t.experiences.overview.chartLabel}>
                {stats.top.map(([name, v], i) => (
                  <span key={name} className={cn("h-full", SPEAKER_TONES[i % SPEAKER_TONES.length].dot)} style={{ width: `${(v / stats.total) * 100}%` }} />
                ))}
                {stats.rest > 0 && <span className="h-full bg-muted-foreground/40" style={{ width: `${(stats.rest / stats.total) * 100}%` }} />}
              </div>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {stats.top.map(([name], i) => (
                  <li key={name} className="flex items-center gap-1.5 text-[12.5px] text-foreground/85">
                    <span className={cn("size-2 rounded-full", SPEAKER_TONES[i % SPEAKER_TONES.length].dot)} />
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {processing.length > 0 && (
            <p className="flex items-center gap-2 rounded-lg bg-brand-cyan/[0.06] px-3 py-2 text-[12.5px] text-foreground/85 ring-1 ring-inset ring-brand-cyan/20">
              <Loader2 className="size-3.5 animate-spin text-brand-cyan" />
              {processing.length === 1 ? t.experiences.overview.processingOne : t.experiences.overview.processingN(processing.length)}
              {(() => {
                const p = progressPercent(state.progress.get(processing[0].id), processing[0]);
                return p !== null ? <span className="font-mono tabular-nums text-muted-foreground">· {t.experiences.percent(Math.floor(p))}</span> : null;
              })()}
            </p>
          )}
          {latest.length > 0 && (
            <ul className="-mx-3 space-y-0.5 border-t border-border/60 pt-3">
              {latest.map((e) => (
                <li key={e.id}>
                  <button type="button" onClick={() => onOpenExperience(e.id)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring">
                    {e.source === "audio" ? <AudioLines className="size-3.5 shrink-0 text-brand-cyan" /> : <FileText className="size-3.5 shrink-0 text-brand-lavender" />}
                    <span className="min-w-0 flex-1 truncate text-[13.5px] text-foreground">{experienceLabel(e)}</span>
                    <span className="shrink-0 truncate text-[12px] text-muted-foreground">
                      {e.speakers.filter((s) => !s.isSelf && s.segments > 0 && (s.personId || s.label)).map(speakerName).slice(0, 2).join(", ") || (durationLabel(e.durationMs) ?? "")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  );
}
