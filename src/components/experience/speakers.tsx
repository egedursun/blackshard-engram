import { useState, type FormEvent } from "react";
import { Check, Loader2, Sparkles, UserRound, X } from "lucide-react";

import { api, toBackendError, type Experience, type ExperienceDetail, type ExperienceSpeaker } from "@/lib/api";
import { speakerName, speakerTone } from "@/lib/experiences";
import { locale, t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Toggle } from "@/components/chat/toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function SpeakerEditor({ experience, speaker, people, onSaved, onClose }: { experience: Experience; speaker: ExperienceSpeaker; people: ExperienceDetail["people"]; onSaved: (d: ExperienceDetail) => void; onClose: () => void }) {
  const [name, setName] = useState(speaker.isSelf ? "" : (speaker.personId ? speaker.name : (speaker.label ?? "")));
  const [remember, setRemember] = useState(experience.source === "audio");
  const [busy, setBusy] = useState<"save" | "self" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canRemember = experience.source === "audio";
  const known = people.find((p) => p.name.toLocaleLowerCase(locale()) === name.trim().toLocaleLowerCase(locale()));

  async function submit(e?: FormEvent, self = false) {
    e?.preventDefault();
    const asSelf = self || (name.trim() !== "" && name.trim().toLocaleLowerCase(locale()) === t.experiences.me.toLocaleLowerCase(locale()));
    setBusy(asSelf ? "self" : "save");
    setError(null);
    try {
      onSaved(await api.experienceSetSpeaker(experience.id, speaker.key, asSelf ? null : name.trim() || null, asSelf, asSelf ? false : remember && canRemember && Boolean(name.trim())));
      onClose();
    } catch (err) {
      setError(toBackendError(err).message);
      setBusy(null);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl bg-background/60 p-3.5 ring-1 ring-inset ring-border/70">
      <div className="flex items-center gap-2">
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} list="experience-people" placeholder={t.experiences.speakerEditor.placeholder} maxLength={80} disabled={busy !== null} className="h-9 text-[13.5px]" aria-label={t.experiences.speakerEditor.nameLabel} />
        <datalist id="experience-people">
          {people.map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
        <Button type="submit" size="sm" disabled={busy !== null}>
          {busy === "save" ? <Loader2 className="animate-spin" /> : <Check />} {t.common.save}
        </Button>
        <button type="button" onClick={onClose} aria-label={t.common.close} className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <X className="size-4" />
        </button>
      </div>
      {canRemember && (
        <Toggle
          checked={remember}
          onChange={setRemember}
          label={t.experiences.speakerEditor.rememberVoice}
          description={known?.hasVoice ? t.experiences.speakerEditor.rememberKnown(known.name) : t.experiences.speakerEditor.rememberHint}
          disabled={busy !== null || !name.trim()}
        />
      )}
      {!speaker.isSelf && (
        <button type="button" onClick={() => void submit(undefined, true)} disabled={busy !== null} className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-brand-lavender outline-none hover:underline focus-visible:underline disabled:opacity-50">
          {busy === "self" ? <Loader2 className="size-3.5 animate-spin" /> : <UserRound className="size-3.5" />} {t.experiences.speakerEditor.thisIsMe}
        </button>
      )}
      {error && <p className="text-[12px] text-destructive">{error}</p>}
    </form>
  );
}

export function Speakers({ detail, onSaved }: { detail: ExperienceDetail; onSaved: (d: ExperienceDetail) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const { experience, people } = detail;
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
      {current && <SpeakerEditor key={current.key} experience={experience} speaker={current} people={people} onSaved={onSaved} onClose={() => setEditing(null)} />}
    </section>
  );
}
