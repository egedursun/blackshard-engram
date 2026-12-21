import type { PersonRecord } from "@/lib/api";
import { t } from "@/i18n";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { PersonPicker } from "./person-combobox";

export function AnecdoteDialog({
  open,
  onOpenChange,
  onPicked,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPicked: (person: PersonRecord) => void;
  onCreated: (person: PersonRecord) => void;
}) {
  const Q = t.people.quick;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(94vw,32rem)]">
        <DialogHeader>
          <DialogTitle>{Q.title}</DialogTitle>
          <DialogDescription>{Q.description}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {open && (
            <PersonPicker
              autoFocus
              onCreated={onCreated}
              onPick={(person) => {
                onOpenChange(false);
                onPicked(person);
              }}
            />
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
