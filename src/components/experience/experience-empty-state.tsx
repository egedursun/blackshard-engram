import { ClipboardPaste, FileText, FolderOpen, Loader2, Mic2, Users, Waves } from "lucide-react";

import { t } from "@/i18n";
import { Button } from "@/components/ui/button";

export function ExperienceEmptyState({ onFiles, onPaste, busy, error }: { onFiles: () => void; onPaste: () => void; busy: boolean; error: string | null }) {
  return (
    <div className="mx-auto flex max-w-[620px] flex-col items-center pt-10 text-center">
      <span className="relative grid size-16 place-items-center">
        <span className="absolute inset-0 rounded-2xl bg-gradient-to-br from-brand-cyan/35 to-brand-violet/30 blur-xl" />
        <span className="relative grid size-16 place-items-center rounded-2xl bg-card ring-1 ring-inset ring-white/10">
          <Waves className="size-7 text-brand-cyan" />
        </span>
      </span>
      <h2 className="mt-6 text-[22px] font-semibold tracking-tight text-foreground">{t.experiences.emptyState.title}</h2>
      <p className="mt-2 max-w-[500px] text-[13.5px] leading-6 text-muted-foreground">{t.experiences.emptyState.body}</p>
      <div className="mt-7 grid w-full grid-cols-3 gap-2.5 text-left">
        {[
          { icon: Mic2, title: t.experiences.emptyState.audioTitle, body: t.experiences.emptyState.audioBody },
          { icon: FileText, title: t.experiences.emptyState.transcriptTitle, body: t.experiences.emptyState.transcriptBody },
          { icon: Users, title: t.experiences.emptyState.speakersTitle, body: t.experiences.emptyState.speakersBody },
        ].map((c) => (
          <div key={c.title} className="rounded-xl bg-background/40 px-3.5 py-3 ring-1 ring-inset ring-border/60">
            <c.icon className="size-4 text-brand-lavender" />
            <p className="mt-2 text-[13px] font-medium text-foreground">{c.title}</p>
            <p className="mt-0.5 text-[11.5px] leading-4 text-muted-foreground">{c.body}</p>
          </div>
        ))}
      </div>
      <div className="mt-6 flex gap-2">
        <Button onClick={onFiles} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <FolderOpen />} {t.experiences.emptyState.chooseFiles}
        </Button>
        <Button variant="outline" onClick={onPaste} disabled={busy}>
          <ClipboardPaste /> {t.experiences.emptyState.pasteText}
        </Button>
      </div>
      {error && <p className="mt-4 text-[12.5px] text-destructive">{error}</p>}
      <p className="mt-6 max-w-[460px] text-[11.5px] leading-4 text-muted-foreground/80">{t.experiences.emptyState.privacy}</p>
    </div>
  );
}
