import type { Photo, PersonRecord } from "@/lib/api";
import { t } from "@/i18n";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { PersonSearch } from "./person-search";

export function AnecdoteDialog({
  open,
  onOpenChange,
  people,
  photos,
  onPicked,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  people: PersonRecord[];
  photos: Map<string, Photo>;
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
            <PersonSearch
              autoFocus
              people={people}
              photos={photos}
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
