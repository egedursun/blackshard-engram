import type { KeyboardEvent } from "react";
import { FileText, Loader2, RotateCcw, Save, Undo2 } from "lucide-react";

import { language, t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatDateTime } from "@/lib/format";
import { shortcutLabel } from "@/lib/platform";
import type { EntryRecord } from "@/lib/entries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Text } from "@/components/ui/typography";
import { Textarea } from "@/components/ui/textarea";

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function describe(entry: EntryRecord | undefined): string {
  const text = t.questions.entry.text;
  if (entry?.rawText != null) {
    if (entry.editedAt) return text.edited(formatDateTime(entry.editedAt));
    if (entry.transcribedAt) return text.transcribed(formatDateTime(entry.transcribedAt));
    return text.typed(formatDateTime(entry.updatedAt));
  }
  return entry?.hasAudio ? text.hintWithAudio : text.hintNoAudio;
}

interface Props {
  entry: EntryRecord | undefined;
  draft: string;
  placeholder: string;
  busy: boolean;
  locked: boolean;
  saving: boolean;
  onDraftChange: (text: string) => void;
  onSave: () => void;
  onDiscard: () => void;
  onImport: () => void;
  importing: boolean;
}

export function TextSection({ entry, draft, placeholder, busy, locked, saving, onDraftChange, onSave, onDiscard, onImport, importing }: Props) {
  const text = t.questions.entry.text;
  const hasText = entry?.rawText != null;
  const hasAudio = entry?.hasAudio ?? false;
  const savedText = entry?.editedText ?? entry?.rawText ?? "";
  const dirty = draft !== savedText;
  const filled = draft.trim().length > 0;
  const unsaved = dirty && filled;
  const canRevert = entry?.editedText != null && entry.rawText != null && draft !== entry.rawText;

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      onSave();
    }
  }

  return (
    <Section
      title={text.title}
      description={describe(entry)}
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={onImport} disabled={busy || locked} title={t.questions.entry.importing.documentHint} className="text-muted-foreground hover:text-foreground">
            {importing ? <Loader2 className="animate-spin" /> : <FileText />} {importing ? t.questions.entry.importing.reading : t.questions.entry.importing.document}
          </Button>
          {hasText ? <Badge variant="success">{text.saved}</Badge> : hasAudio ? <Badge variant="warning">{text.missing}</Badge> : null}
        </>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Text variant="caption" className="tabular-nums" aria-live="polite">
            <span className={cn(unsaved && "text-warning")}>{unsaved ? text.unsaved : hasText ? text.allSaved : text.empty}</span>
            {` · ${text.counts(draft.length, countWords(draft))}`}
          </Text>
          <div className="flex flex-wrap items-center gap-2">
            {dirty && (hasText || filled) && (
              <Button variant="ghost" size="sm" onClick={onDiscard} disabled={busy}>
                <Undo2 /> {text.discard}
              </Button>
            )}
            {canRevert && (
              <Button variant="ghost" size="sm" onClick={() => onDraftChange(entry.rawText ?? "")} disabled={busy}>
                <RotateCcw /> {text.revert}
              </Button>
            )}
            <Button size="sm" onClick={onSave} disabled={!dirty || !filled || busy}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />} {text.save}
            </Button>
          </div>
        </div>
      }
    >
      <Textarea
        value={draft}
        onChange={(e) => onDraftChange(e.target.value)}
        onKeyDown={onKeyDown}
        spellCheck
        lang={language()}
        placeholder={placeholder}
        aria-label={text.title}
        disabled={locked}
        className="min-h-60 rounded-xl bg-input px-5 py-4 text-[15px] leading-7"
      />
      <Text variant="caption" className="mt-2 block max-md:hidden">
        {text.shortcut(shortcutLabel("S"))}
      </Text>
    </Section>
  );
}
