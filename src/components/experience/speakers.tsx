import { useEffect, useState } from "react";
import { Eraser, Loader2, Sparkles, UserRound, X } from "lucide-react";

import { api, toBackendError, type Experience, type ExperienceDetail, type ExperienceSpeaker, type Photo, type PersonRecord } from "@/lib/api";
import { photoOf } from "@/lib/people";
import { speakerName, speakerTone } from "@/lib/experiences";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { PersonSearch } from "@/components/people/person-search";
import { notifyPeopleChanged } from "@/lib/people";

function SpeakerEditor({ experience, speaker, onSaved, onClose }: { experience: Experience; speaker: ExperienceSpeaker; onSaved: (d: ExperienceDetail) => void; onClose: () => void }) {
  const [people, setPeople] = useState<PersonRecord[] | null>(null);
  const [photos, setPhotos] = useState<Map<string, Photo>>(new Map());
  const [remember, setRemember] = useState(experience.source === "audio");
  const [busy, setBusy] = useState<"save" | "self" | "clear" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canRemember = experience.source === "audio";

  useEffect(() => {
    let alive = true;
    Promise.all([api.peopleAll(), api.listPhotos()])
      .then(([list, all]) => {
        if (!alive) return;
        setPeople(list);
        setPhotos(photoOf(all, "person"));
      })
      .catch((err) => alive && setError(toBackendError(err).message));
    return () => {
      alive = false;
    };
  }, []);

  async function apply(kind: "save" | "self" | "clear", run: () => Promise<ExperienceDetail>) {
    setBusy(kind);
    setError(null);
    try {
      onSaved(await run());
      notifyPeopleChanged();
      onClose();
    } catch (err) {
      setError(toBackendError(err).message);
      setBusy(null);
    }
  }

  function save(person: PersonRecord | null) {
    return person
      ? apply("save", () => api.experienceSetSpeaker(experience.id, speaker.key, person.name, false, remember && canRemember, person.id))
      : apply("self", () => api.experienceSetSpeaker(experience.id, speaker.key, null, true, false));
  }

  const named = !speaker.isSelf && (speaker.personId !== null || Boolean(speaker.label));

  return (
    <div className="space-y-3 rounded-xl bg-background/60 p-3.5 ring-1 ring-inset ring-border/70">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-muted-foreground">{t.experiences.speakerEditor.nameLabel}</span>
        <button type="button" onClick={onClose} aria-label={t.common.close} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-4" />
        </button>
      </div>
      {people === null ? (
        <div className="flex items-center gap-2 py-3 text-[12.5px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> {t.common.loading}
        </div>
      ) : busy === "save" ? (
        <div className="flex items-center gap-2 py-3 text-[12.5px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> {t.common.save}
        </div>
      ) : (
        <PersonSearch autoFocus people={people} photos={photos} selectedId={speaker.isSelf ? null : speaker.personId} onPick={(p) => void save(p)}
          onCreated={(p) => {
            setPeople((prev) => [...(prev ?? []), p]);
            notifyPeopleChanged();
          }}
          onLabel={(label) => void apply("save", () => api.experienceSetSpeaker(experience.id, speaker.key, label, false, false))}
        />
      )}
      {canRemember && (
        <Toggle
          checked={remember}
          onChange={setRemember}
          label={t.experiences.speakerEditor.rememberVoice}
          description={t.experiences.speakerEditor.rememberHint}
          disabled={busy !== null}
        />
      )}
      {!speaker.isSelf && (
        <button type="button" onClick={() => void save(null)} disabled={busy !== null} className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-brand-lavender outline-none hover:underline focus-visible:underline disabled:opacity-50">
          {busy === "self" ? <Loader2 className="size-3.5 animate-spin" /> : <UserRound className="size-3.5" />} {t.experiences.speakerEditor.thisIsMe}
        </button>
      )}
      {named && (
        <button type="button" onClick={() => void apply("clear", () => api.experienceSetSpeaker(experience.id, speaker.key, null, false, false))} disabled={busy !== null} className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:underline disabled:opacity-50">
          {busy === "clear" ? <Loader2 className="size-3.5 animate-spin" /> : <Eraser className="size-3.5" />} {t.experiences.speakerEditor.clearName}
        </button>
      )}
      {error && <p className="text-[12px] text-destructive">{error}</p>}
    </div>
  );
}

export function Speakers({ detail, onSaved }: { detail: ExperienceDetail; onSaved: (d: ExperienceDetail) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const { experience } = detail;
  const speakers = experience.speakers.filter((s) => s.segments > 0);
  const total = speakers.reduce((n, s) => n + (s.speakMs || s.segments), 0);
  if (speakers.length === 0) return null;
  const current = speakers.find((s) => s.key === editing);
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[13.5px] font-semibold text-foreground">{t.experiences.speakers.title}</h3>
        <span className="text-[12px] text-muted-foreground">{t.experiences.speakers.hint}</span>
      </div>
      {!experience.speakers.some((s) => s.isSelf) && (
        <p className="flex items-start gap-2 rounded-lg bg-brand-violet/[0.07] px-3 py-2 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-brand-violet/20">
          <UserRound className="mt-0.5 size-3.5 shrink-0 text-brand-lavender" />
          {t.experiences.speakers.selfNotRecognized}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {speakers.map((s) => {
          const tone = speakerTone(experience.speakers, s.key);
          const share = total > 0 ? Math.round(((s.speakMs || s.segments) / total) * 100) : 0;
          const recognized = s.automatic && (s.isSelf || s.personId);
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setEditing(editing === s.key ? null : s.key)}
              aria-expanded={editing === s.key}
              className={cn("group flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring", editing === s.key ? cn(tone.soft, tone.ring) : "bg-background/40 ring-border/60 hover:bg-accent/40")}
            >
              <span className={cn("size-2.5 shrink-0 rounded-full", tone.dot)} />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[13.5px] font-medium text-foreground">
                  {speakerName(s)}
                  {s.isSelf && <span className="rounded-md bg-brand-violet/15 px-1.5 py-px text-[10.5px] font-medium text-brand-lavender">{t.experiences.speakers.you}</span>}
                </span>
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                  {s.speakMs > 0 ? t.experiences.speakers.share(share) : t.experiences.speakers.lines(s.segments)}
                  {recognized && (
                    <span className="inline-flex items-center gap-0.5 text-success">
                      · <Sparkles className="size-3" /> {t.experiences.speakers.recognized}
                    </span>
                  )}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {current && <SpeakerEditor key={current.key} experience={experience} speaker={current} onSaved={onSaved} onClose={() => setEditing(null)} />}
    </section>
  );
}
