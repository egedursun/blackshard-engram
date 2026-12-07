import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { createBodyView, type BodyView } from "./body-view.js";

export interface BodyViewerHandle {
  reset: () => void;
}

export const BodyViewer = forwardRef<BodyViewerHandle, { url: string; className?: string }>(function BodyViewer({ url, className }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<BodyView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useImperativeHandle(ref, () => ({ reset: () => view.current?.reset() }), []);

  useEffect(() => {
    const el = host.current;
    if (!el || !url) return;
    setState("loading");
    const created = createBodyView(el, url, { onLoad: () => setState("ready"), onError: () => setState("failed") });
    view.current = created;
    return () => {
      created.dispose();
      view.current = null;
    };
  }, [url]);

  return (
    <div className={cn("relative overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_50%_38%,rgba(139,108,255,0.16),transparent_62%)] ring-1 ring-inset ring-border/70", className)}>
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {state === "loading" && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <Loader2 className="size-6 animate-spin text-brand-cyan" />
        </div>
      )}
      {state === "failed" && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <p className="text-[13px] text-destructive">{t.body.section.loadFailed}</p>
        </div>
      )}
    </div>
  );
});
