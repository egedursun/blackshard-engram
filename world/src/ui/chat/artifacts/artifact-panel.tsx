import { useCallback, useEffect, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { setLanguage, t } from "../blackshard/i18n";
import { useLang } from "../../i18n";
import { Dialog, DialogContent } from "../../dialog";
import { FloatingLayerContext } from "../../floating-layer";
import { archiveItem } from "../blackshard/archive";
import { ArtifactViewer } from "./artifact-viewer";
import { ArtifactLibrary } from "./artifact-library";
import { MadeView } from "./made-view";
import type { ArtifactPanel as Panel } from "./panel-state";

function Frame({ docked, onClose, children }: { docked: boolean; onClose: () => void; children: ReactNode }) {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  if (!docked) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent hideClose aria-describedby={undefined} className="h-[min(88vh,56rem)] max-w-[960px]">
          <DialogPrimitive.Title className="sr-only">{t.chat.artifacts.library}</DialogPrimitive.Title>
          {children}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <DialogPrimitive.Root open modal={false} onOpenChange={(o) => !o && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          ref={setLayer}
          aria-describedby={undefined}
          onOpenAutoFocus={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          data-artifact-panel
          className="fixed top-4 right-[calc(var(--panel-w)+12px)] bottom-4 z-40 flex w-[min(460px,calc((100%-var(--panel-w))/2))] animate-panel-in flex-col overflow-hidden rounded-2xl border border-border bg-popover/95 shadow-2xl outline-none backdrop-blur-xl motion-reduce:animate-none"
        >
          <DialogPrimitive.Title className="sr-only">{t.chat.artifacts.library}</DialogPrimitive.Title>
          <FloatingLayerContext.Provider value={layer}>{children}</FloatingLayerContext.Provider>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

export type ChatOf = (id: string) => Promise<(() => void) | null>;

export function ArtifactPanelHost({ panel, docked, chatOf }: { panel: Panel; docked: boolean; chatOf?: ChatOf }) {
  setLanguage(useLang());
  const load = useCallback(async (id: string) => archiveItem(id), []);
  const view = panel.view;
  const id = view?.mode === "artifact" ? view.artifact.id : null;
  const [chat, setChat] = useState<{ id: string; go: () => void } | null>(null);
  useEffect(() => {
    setChat(null);
    if (!id || !chatOf) return;
    let live = true;
    chatOf(id).then(
      (go) => live && go && setChat({ id, go }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [id, chatOf]);
  if (!view) return null;
  if (view.mode === "artifact") {
    const go = chat && chat.id === view.artifact.id ? chat.go : null;
    return (
      <ArtifactViewer
        key={view.artifact.id ?? "new"}
        artifact={view.artifact}
        open
        docked={docked}
        editable={view.editable}
        onClose={panel.close}
        onBack={panel.library}
        onDeleted={panel.library}
        onGoToChat={
          go
            ? () => {
                panel.close();
                go();
              }
            : undefined
        }
      />
    );
  }
  return (
    <Frame docked={docked} onClose={panel.close}>
      {view.mode === "library" ? (
        <ArtifactLibrary
          activeSessionId={null}
          onOpen={(id) => {
            const item = archiveItem(id);
            if (item) panel.open({ id: item.id, title: item.title, kind: item.kind as never, content: null, language: item.language, version: item.version, op: null, at: item.updatedAt || null }, item.own);
          }}
          onOpenMade={panel.openMade}
          onClose={panel.close}
        />
      ) : (
        <MadeView key={view.id} id={view.id} panel={panel} load={load} />
      )}
    </Frame>
  );
}
