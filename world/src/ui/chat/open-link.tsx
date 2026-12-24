import { createContext, useCallback, useContext, useEffect, useState, type MouseEvent } from "react";
import { AlertTriangle } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";

export type Opener = (url: string) => Promise<boolean>;

const OpenerContext = createContext<Opener | null>(null);

export const OpenerProvider = OpenerContext.Provider;

export const LINK_NOTICE_MS = 3_000;

export function useOpenLink(): { failed: string | null; onClick: (url: string) => (e: MouseEvent) => void } {
  const opener = useContext(OpenerContext);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    if (!failed) return;
    const id = setTimeout(() => setFailed(null), LINK_NOTICE_MS);
    return () => clearTimeout(id);
  }, [failed]);
  const onClick = useCallback(
    (url: string) => (e: MouseEvent) => {
      if (!opener || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      setFailed(null);
      void opener(url).then((ok) => !ok && setFailed(url));
    },
    [opener],
  );
  return { failed, onClick };
}

export function LinkFailed({ show, className }: { show: boolean; className?: string }) {
  const t = useUi();
  if (!show) return null;
  return (
    <span role="alert" data-link-failed className={cn("inline-flex items-center gap-1 text-[11.5px] font-normal text-warning", className)}>
      <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
      {t.links.failed}
    </span>
  );
}
