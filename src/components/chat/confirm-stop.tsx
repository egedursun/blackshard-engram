import { Loader2 } from "lucide-react";
import { useEffect } from "react";

import { t } from "@/i18n";
import { useAction } from "@/lib/use-action";
import { useLatched } from "@/lib/use-latched";
import { InlineError } from "@/components/ui/inline-error";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export type Pending = { kind: "task" | "helper" | "job"; name: string; run: () => void | Promise<unknown> };

export function ConfirmStop({ pending, onClose }: { pending: Pending | null; onClose: () => void }) {
  const L = t.chat.activity.confirm;
  const shown = useLatched(pending);
  const action = useAction();
  const { clear } = action;
  const copy = shown ? L[shown.kind] : null;

  useEffect(() => {
    if (pending) clear();
  }, [pending, clear]);

  return (
    <AlertDialog open={pending !== null} onOpenChange={(o) => !o && !action.busy && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{copy?.title}</AlertDialogTitle>
          <AlertDialogDescription>{shown && copy ? copy.body(shown.name) : ""}</AlertDialogDescription>
        </AlertDialogHeader>
        <InlineError message={action.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={action.busy}>{L.keep}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive-deep text-white hover:bg-destructive-deep/90"
            disabled={action.busy}
            onClick={(e) => {
              e.preventDefault();
              if (!pending) return;
              void action.run(async () => {
                await pending.run();
              }).then((ok) => ok && onClose());
            }}
          >
            {action.busy && <Loader2 className="animate-spin" />}
            {copy?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
