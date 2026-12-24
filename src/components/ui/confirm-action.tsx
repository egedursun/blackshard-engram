import { useEffect, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { useAction } from "@/lib/use-action";
import { useLatched } from "@/lib/use-latched";
import { InlineError } from "@/components/ui/inline-error";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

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

export function ConfirmAction({ open, copy, run, onClose }: { open: boolean; copy: ConfirmCopy | null; run: () => unknown; onClose: () => void }) {
  const shown = useLatched(open ? copy : null);
  const action = useAction();
  const { clear } = action;

  useEffect(() => {
    if (open) clear();
  }, [open, clear]);

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && !action.busy && onClose()}>
      <AlertDialogContent {...shown?.content}>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">{shown?.title}</AlertDialogTitle>
          <AlertDialogDescription className="[overflow-wrap:anywhere]">{shown?.body}</AlertDialogDescription>
          {shown?.note}
        </AlertDialogHeader>
        <InlineError message={action.error} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={action.busy}>{shown?.cancel}</AlertDialogCancel>
          <AlertDialogAction
            {...shown?.confirm}
            tone={shown?.tone ?? "destructive"}
            disabled={action.busy}
            aria-busy={action.busy || undefined}
            onClick={(e) => {
              e.preventDefault();
              if (action.busy) return;
              void action.run(async () => {
                await run();
              }).then((ok) => ok && onClose());
            }}
          >
            {action.busy && <Loader2 className="animate-spin" />}
            {shown?.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
