import { lazy, Suspense, useState } from "react";
import { Library, ListChecks } from "lucide-react";

import { IconButton } from "../ui/chat/controls";
import { useArtifactPanel } from "../ui/chat/artifacts/panel-state";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { BlockSkeleton } from "../ui/skeleton";
import { useTr } from "./hooks";

const TasksDialog = lazy(() => import("./tasks").then((m) => ({ default: m.TasksDialog })));

export function DialogPending({ title, onClose }: { title: string; onClose: () => void }) {
  const tr = useTr();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[min(94vw,44rem)]">
        <div data-dialog-pending className="space-y-4 px-6 py-5">
          <DialogTitle className="text-[15px]">{title}</DialogTitle>
          <DialogDescription className="sr-only">{tr("loadingDialog")}</DialogDescription>
          <BlockSkeleton blocks={3} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function TasksHost({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tr = useTr();
  if (!open) return null;
  return (
    <Suspense fallback={<DialogPending title={tr("tasksTitle")} onClose={onClose} />}>
      <TasksDialog onClose={onClose} />
    </Suspense>
  );
}

export function LibraryButton() {
  const tr = useTr();
  const panel = useArtifactPanel();
  const open = panel?.view != null;
  return (
    <IconButton label={tr("libraryButton")} onClick={() => (open ? panel?.close() : panel?.library())} active={open} className="size-8">
      <Library className="size-4" aria-hidden="true" />
    </IconButton>
  );
}

export function TasksButton() {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton label={tr("tasksTitle")} onClick={() => setOpen(true)} active={open} className="size-8">
        <ListChecks className="size-4" aria-hidden="true" />
      </IconButton>
      {open && <TasksOpen onClose={() => setOpen(false)} />}
    </>
  );
}

export function TasksOpen({ onClose }: { onClose: () => void }) {
  const tr = useTr();
  return (
    <Suspense fallback={<DialogPending title={tr("tasksTitle")} onClose={onClose} />}>
      <TasksDialog onClose={onClose} />
    </Suspense>
  );
}
