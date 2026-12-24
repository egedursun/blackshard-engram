import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { InlineError } from "../ui/inline-error";
import { useControlWords } from "./controls-words";
import { usePanel } from "./hooks";
import { problemOf, sayProblem } from "./library-api";

export type Pending = { kind: "task" | "helper" | "job"; name: string; run: () => Promise<unknown> };

export function ConfirmStop({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const w = useControlWords().confirm;
  const lang = usePanel((p) => p.ui.lang);
  const kept = useRef<Pending | null>(pending);
  if (pending) kept.current = pending;
  const shown = pending ?? kept.current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (pending) setError(null);
  }, [pending]);
  const copy = shown ? w[shown.kind] : null;
  return (
    <AlertDialog open={pending !== null} onOpenChange={(o) => !o && !busy && onClose()}>
      <AlertDialogContent data-confirm-stop={shown?.kind}>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
          <AlertDialogDescription className="[overflow-wrap:anywhere]">{shown && copy ? copy.body(shown.name) : ""}</AlertDialogDescription>
        </AlertDialogHeader>
        <InlineError message={error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{w.keep}</AlertDialogCancel>
          <AlertDialogAction
            data-confirm-stop-action
            className="bg-destructive-deep text-white hover:bg-destructive-deep/90"
            disabled={busy}
            onClick={(e) => {
              e.preventDefault();
              if (!pending) return;
              setBusy(true);
              setError(null);
              pending.run().then(
                () => {
                  setBusy(false);
                  onClose();
                },
                (err) => {
                  setBusy(false);
                  setError(sayProblem(problemOf(err), lang));
                },
              );
            }}
          >
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            {copy?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
