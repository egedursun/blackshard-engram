import { useMemo } from "react";

import type { ArtifactAsk } from "../ui/chat/artifact";
import { quoteOf } from "../ui/chat/selection-ask";
import { agentOf } from "./engram";
import { useController, usePanel, useTr } from "./hooks";

export function useArtifactAsk(): ArtifactAsk {
  const c = useController();
  const tr = useTr();
  const name = usePanel(agentOf);
  const block = usePanel((p) => p.sendBlock());
  return useMemo(
    () => ({
      name,
      disabledReason: block ? tr(block) : null,
      ask: async (text, focus) => {
        if (c.sendBlock()) return false;
        const kept = c.ui.draft;
        c.startWith(`${tr("askFrom", { title: focus.title })}\n${quoteOf(focus.selection)}\n\n${text}`);
        if (c.ui.draft.trim()) return false;
        if (kept.trim()) c.reuse(kept);
        return true;
      },
    }),
    [c, tr, name, block],
  );
}
