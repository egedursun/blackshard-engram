import { useCallback, useEffect, useMemo, useState } from "react";

import { t } from "@/i18n";
import { api, type EngraveStatus, type SpecterBook, type SpecterKind } from "@/lib/api";
import { specterName } from "@/pages/collective/use-specters";

export interface ChatSpecterOption {
  id: string;
  kind: SpecterKind;
  name: string;
  ready: boolean;
  workspace: boolean;
}

export function useChatSpecters(status: EngraveStatus | null) {
  const [book, setBook] = useState<SpecterBook | null>(null);

  const refresh = useCallback(async () => {
    try {
      setBook(await api.spectersGet());
    } catch {
      setBook((current) => current);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const off = api.onChatSettings(() => void refresh());
    return () => {
      void off.then((un) => un());
    };
  }, [refresh]);

  const engraved = Boolean(status?.card);
  const missing = status?.missingCards;
  const options = useMemo<ChatSpecterOption[]>(
    () =>
      (book?.specters ?? []).map((s) => ({
        id: s.id,
        kind: s.kind,
        name: specterName(s),
        ready: engraved && !(missing ?? []).includes(s.id),
        workspace: s.workspace && Boolean(book?.workspaceSupported),
      })),
    [book, engraved, missing],
  );

  const nameOf = useCallback((id: string) => options.find((o) => o.id === id)?.name ?? t.chat.settings.specter.deleted, [options]);
  const find = useCallback((id: string) => options.find((o) => o.id === id) ?? null, [options]);

  return { options, engraved, loaded: book !== null, nameOf, find, refresh };
}

export type ChatSpecters = ReturnType<typeof useChatSpecters>;
