import { t } from "@/i18n";
import type { ArtifactFocus } from "@/lib/api";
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
import type { ArtifactActivity } from "@/pages/chat/helpers";
import { ArtifactLibrary } from "./artifact-library";
import { ArtifactLive } from "./artifact-live";
import { ArtifactViewer } from "./artifact-viewer";
import { MadeView } from "./made-view";
import type { ArtifactPanel as Panel } from "./use-artifact-panel";

export function ArtifactPanel({
  panel,
  activity,
  name,
  activeSessionId,
  askDisabledReason,
  onAsk,
  onOpenSession,
}: {
  panel: Panel;
  activity: ArtifactActivity;
  name: string;
  activeSessionId: string | null;
  askDisabledReason: string | null;
  onAsk: (text: string, focus: ArtifactFocus) => Promise<boolean>;
  onOpenSession: (sessionId: string) => void;
}) {
  const L = t.chat.artifacts;
  const { view } = panel;
  if (!view) return null;
  return (
    <section aria-label={L.library} className="flex min-h-0 min-w-0 flex-[1.15_1_0] flex-col overflow-hidden rounded-2xl bg-card/30 ring-1 ring-inset ring-border/70 animate-panel-in motion-reduce:animate-none">
      {view.mode === "library" ? (
        <ArtifactLibrary activeSessionId={activeSessionId} onOpen={(id) => panel.open(id, "library")} onOpenMade={panel.openMade} onClose={panel.close} />
      ) : view.mode === "made" ? (
        <MadeView key={view.id} id={view.id} panel={panel} />
      ) : view.mode === "live" ? (
        activity.draft && <ArtifactLive draft={activity.draft} onClose={panel.close} />
      ) : (
        <ArtifactViewer key={view.id} id={view.id} from={view.from} panel={panel} editing={activity.editing.has(view.id)} name={name} activeSessionId={activeSessionId} askDisabledReason={askDisabledReason} onAsk={onAsk} onOpenSession={onOpenSession} />
      )}
      <AlertDialog open={panel.pending} onOpenChange={(o) => !o && panel.cancelDiscard()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{L.discardTitle}</AlertDialogTitle>
            <AlertDialogDescription>{L.discardBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{L.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={panel.confirmDiscard}>{L.discardAction}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
