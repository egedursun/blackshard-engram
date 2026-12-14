import { Loader2, Trash2, X } from "lucide-react";

import type { Specter } from "@/lib/api";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SpecterArt } from "./specter-art";
import { specterName } from "./use-specters";

export function SpecterDelete({ specter, busy, onClose, onConfirm }: { specter: Specter | null; busy: boolean; onClose: () => void; onConfirm: () => void }) {
  const L = t.collective.specters;
  const name = specter ? specterName(specter) : "";
  return (
    <Dialog open={specter !== null} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-w-[460px]">
        {specter && (
          <div className="min-h-0 overflow-y-auto scrollbar-thin">
            <div className="relative">
              <SpecterArt kind={specter.kind} seed={specter.id} className="block aspect-[16/7] w-full opacity-70 grayscale-[0.4]" />
              <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-t from-popover via-popover/40 to-transparent" />
            </div>
            <div className="px-6 pt-3 pb-6">
              <DialogTitle className="text-[18px]">{L.custom.deleteTitle(name)}</DialogTitle>
              <DialogDescription className="sr-only">{L.custom.deleteBody}</DialogDescription>
              <ul className="mt-3.5 space-y-2">
                {L.deleteDialog.points.map((point) => (
                  <li key={point} className="flex items-start gap-2.5 text-[13px] leading-5 text-foreground/85">
                    <X className="mt-0.5 size-3.5 shrink-0 text-destructive/80" aria-hidden="true" />
                    {point}
                  </li>
                ))}
              </ul>
              <div className="mt-6 flex justify-end gap-2">
                <Button variant="ghost" onClick={onClose} disabled={busy}>
                  {t.common.cancel}
                </Button>
                <Button variant="destructive" onClick={onConfirm} disabled={busy}>
                  {busy ? <Loader2 className="animate-spin" /> : <Trash2 />} {L.deleteDialog.confirm}
                </Button>
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
