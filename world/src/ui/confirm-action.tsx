import { useEffect, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./alert-dialog";
import { InlineError } from "./inline-error";

export type DataAttributes = { [key: `data-${string}`]: string | boolean | undefined };

export type ConfirmCopy = {
  title: string;
  body: ReactNode;
  note?: ReactNode;
  action: string;
  cancel: string;
  tone?: "destructive" | "default";
  content?: DataAttributes;
  confirm?: DataAttributes;
};

export function ConfirmAction({ open, copy, run, failure, onClose }: { open: boolean; copy: ConfirmCopy | null; run: () => unknown; failure: (err: unknown) => string; onClose: () => void }) {
  const kept = useRef<ConfirmCopy | null>(copy);
  if (open && copy) kept.current = copy;
  const shown = open && copy ? copy : kept.current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  useEffect(() => {
    if (open) setError(null);
  }, [open]);
  const confirm = () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    Promise.resolve()
      .then(run)
      .then(
        () => {
          if (!live.current) return;
          setBusy(false);
          onClose();
        },
        (err: unknown) => {
          if (!live.current) return;
          setBusy(false);
          setError(failure(err));
        },
      );
  };
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent {...shown?.content}>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">{shown?.title}</AlertDialogTitle>
          <AlertDialogDescription className="[overflow-wrap:anywhere]">{shown?.body}</AlertDialogDescription>
          {shown?.note}
        </AlertDialogHeader>
        <InlineError message={error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{shown?.cancel}</AlertDialogCancel>
          <AlertDialogAction
            {...shown?.confirm}
            tone={shown?.tone ?? "destructive"}
            disabled={busy}
            aria-busy={busy || undefined}
            onClick={(e) => {
              e.preventDefault();
              confirm();
            }}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {shown?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
