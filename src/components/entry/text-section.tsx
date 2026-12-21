import type { KeyboardEvent } from "react";
import { FileText, Loader2, RotateCcw } from "lucide-react";

import { language, t } from "@/i18n";
import { formatDateTime } from "@/lib/format";
import type { EntryRecord } from "@/lib/entries";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import { Textarea } from "@/components/ui/textarea";
import { SaveBar, isSaveShortcut } from "@/components/ui/save-bar";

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
    if (isSaveShortcut(e)) {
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
          {canRevert && (
            <Button variant="ghost" size="sm" onClick={() => onDraftChange(entry.rawText ?? "")} disabled={busy} className="text-muted-foreground hover:text-foreground">
              <RotateCcw /> {text.revert}
            </Button>
          )}
          {hasText ? <Badge variant="success">{text.saved}</Badge> : hasAudio ? <Badge variant="warning">{text.missing}</Badge> : null}
        </>
      }
      footer={
        <SaveBar
          state={unsaved ? "dirty" : hasText ? "saved" : "waiting"}
          message={`${unsaved ? text.unsaved : hasText ? text.allSaved : text.empty} · ${text.counts(draft.length, countWords(draft))}`}
          short={unsaved ? text.unsaved : hasText ? text.allSaved : text.empty}
          shortcut={text.saveKeys}
          saveLabel={text.save}
          saving={saving}
          canSave={dirty && filled && !busy}
          onSave={onSave}
          discardLabel={dirty && (hasText || filled) ? text.discard : undefined}
          onDiscard={dirty && (hasText || filled) ? onDiscard : undefined}
          disabled={busy && !saving}
        />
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
    </Section>
  );
}
