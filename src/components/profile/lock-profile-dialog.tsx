import { Lock } from "lucide-react";

import { t } from "@/i18n";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

export function LockProfileDialog({ open, onOpenChange, onConfirm }: { open: boolean; onOpenChange: (open: boolean) => void; onConfirm: () => void }) {
  const L = t.account.session.lockConfirm;
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{L.title}</AlertDialogTitle>
          <AlertDialogDescription>{L.body}</AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="space-y-2 text-[13px] leading-5 text-muted-foreground">
          {L.items.map((item) => (
            <li key={item} className="flex gap-2.5">
              <span aria-hidden="true" className="mt-2 size-1 shrink-0 rounded-full bg-brand-lavender" />
              {item}
            </li>
          ))}
        </ul>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            tone="default"
            onClick={() => {
              onOpenChange(false);
              onConfirm();
            }}
          >
            <Lock /> {L.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
