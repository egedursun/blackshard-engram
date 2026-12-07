import { useState } from "react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export type ConfirmKind = "rerecord" | "importAudio" | "transcribe" | "removeAudio" | "deleteEntry" | "discardText";

interface Context {
  hasText: boolean;
  modelReady: boolean;
  unsavedDraft: boolean;
  deleteTitle: string;
  removeAudioWithEntry: string;
}

function copy(kind: ConfirmKind, ctx: Context): { title: string; body: string; action: string; destructive: boolean } {
  const c = t.questions.entry.confirm;
  switch (kind) {
    case "rerecord":
      return {
        title: c.rerecordTitle,
        body: ctx.hasText ? (ctx.modelReady ? `${c.rerecordWithText} ${c.rerecordAutoTranscribe}` : c.rerecordWithText) : c.rerecordAudioOnly,
        action: c.rerecordAction,
        destructive: true,
      };
    case "importAudio":
      return {
        title: c.importTitle,
        body: ctx.hasText ? (ctx.modelReady ? `${c.rerecordWithText} ${c.rerecordAutoTranscribe}` : c.rerecordWithText) : c.rerecordAudioOnly,
        action: c.importAction,
        destructive: true,
      };
    case "transcribe":
      return { title: c.transcribeTitle, body: ctx.unsavedDraft ? c.transcribeUnsaved : c.transcribeSaved, action: c.transcribeAction, destructive: true };
    case "removeAudio":
      return { title: c.removeAudioTitle, body: ctx.hasText ? c.removeAudioKeepText : ctx.removeAudioWithEntry, action: c.removeAudioAction, destructive: true };
    case "deleteEntry":
      return { title: ctx.deleteTitle, body: c.deleteBody, action: c.deleteAction, destructive: true };
    case "discardText":
      return { title: c.discardTitle, body: c.discardBody, action: c.discardAction, destructive: false };
  }
}

export function EntryConfirm({ kind, context, onCancel, onConfirm }: { kind: ConfirmKind | null; context: Context; onCancel: () => void; onConfirm: (kind: ConfirmKind) => void }) {
  const [shown, setShown] = useState(kind);
  if (kind && kind !== shown) setShown(kind);
  const active = shown ? copy(shown, context) : null;
  return (
    <AlertDialog open={kind !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{active?.title}</AlertDialogTitle>
          <AlertDialogDescription>{active?.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>{t.questions.entry.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className={cn(active?.destructive && "bg-none bg-destructive text-white shadow-none hover:bg-destructive/90 hover:brightness-100")}
            onClick={() => kind && onConfirm(kind)}
          >
            {active?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
