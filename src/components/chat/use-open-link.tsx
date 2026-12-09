import { useCallback, useEffect, useRef, useState } from "react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { openSafe } from "@/components/chat/links";

export function useOpenLink() {
  const [failed, setFailed] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const open = useCallback((href: string | null | undefined, protocols?: string[]) => {
    void openSafe(href, protocols).then((ok) => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (ok) return setFailed(null);
      setFailed(href ?? "");
      timer.current = window.setTimeout(() => setFailed(null), 3000);
    });
  }, []);

  return { open, failed };
}

export function LinkFailed({ show, className }: { show: boolean; className?: string }) {
  if (!show) return null;
  return (
    <span role="alert" className={cn("text-[11.5px] font-normal text-destructive", className)}>
      {t.chat.linkFailed}
    </span>
  );
}
