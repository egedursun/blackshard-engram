import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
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
import type { PendingImport } from "@/components/writing-editor/use-file-import";

const DESTRUCTIVE = "bg-none bg-destructive-deep text-white shadow-none hover:bg-destructive-deep/90 hover:brightness-100";

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            className={DESTRUCTIVE}
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ImportChoiceDialog({
  pending,
  onClose,
  onChoose,
}: {
  pending: PendingImport | null;
  onClose: () => void;
  onChoose: (pending: PendingImport, mode: "replace" | "append") => void;
}) {
  function choose(mode: "replace" | "append") {
    if (pending) onChoose(pending, mode);
    onClose();
  }

  return (
    <AlertDialog open={pending !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t.writings.editor.importTitle}</AlertDialogTitle>
          <AlertDialogDescription className="break-words">{t.writings.editor.importBody(pending?.source.name ?? "")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
          <Button variant="secondary" onClick={() => choose("append")}>
            {t.writings.editor.append}
          </Button>
          <AlertDialogAction className={DESTRUCTIVE} onClick={() => choose("replace")}>
            {t.writings.editor.replace}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
