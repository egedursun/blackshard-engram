import { useEffect, useState } from "react";
import { Library, Loader2, X } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type Artifact } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SearchField } from "@/components/ui/search-field";
import { IconButton } from "@/pages/chat/controls";
import { KindIcon, kindLabel } from "./artifact-meta";

export function ArtifactLibrary({ activeSessionId, onOpen, onClose }: { activeSessionId: string | null; onOpen: (id: string) => void; onClose: () => void }) {
  const L = t.chat.artifacts;
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Artifact[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(
      () => {
        api
          .artifacts(query.trim() || undefined)
          .then((list) => {
            if (cancelled) return;
            setItems(list);
            setError(null);
          })
          .catch((err) => !cancelled && setError(toBackendError(err).message));
      },
      query ? 180 : 0,
    );
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query, tick]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    api
      .onArtifactChanged(() => setTick((n) => n + 1))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/60 pr-3 pl-5">
        <Library className="size-4 shrink-0 text-brand-lavender" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-foreground">{L.library}</p>
          <p className="truncate text-[11.5px] text-muted-foreground">{L.libraryHint}</p>
        </div>
        <IconButton label={L.close} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>
      <div className="shrink-0 px-4 pt-4 pb-2">
        <SearchField value={query} onChange={setQuery} placeholder={L.search} label={L.search} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 scrollbar-thin">
        {error ? (
          <p className="px-2 py-6 text-center text-[12.5px] text-destructive" role="alert">
            {error}
          </p>
        ) : items === null ? (
          <div className="flex justify-center py-16" role="status" aria-label={L.loading}>
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <p className="mx-auto max-w-[300px] px-2 py-16 text-center text-[13px] leading-relaxed text-muted-foreground">{query.trim() ? L.noMatch : L.empty}</p>
        ) : (
          <ul className="space-y-1">
            {items.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => onOpen(a.id)}
                  className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <KindIcon kind={a.kind} className="size-9" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[13.5px] font-medium text-foreground/90">{a.title}</span>
                      {a.sessionId && a.sessionId === activeSessionId && <span className="size-1.5 shrink-0 rounded-full bg-brand-cyan" aria-hidden="true" />}
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground tabular-nums">
                      {[kindLabel(a.kind, a.language), L.lines(a.lines), formatRelative(a.updatedAt), a.speaker, a.source !== "chat" ? L.fromApi : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className={cn("shrink-0 rounded-md bg-accent/60 px-1.5 py-px text-[10.5px] text-muted-foreground tabular-nums", a.version < 2 && "invisible")}>{L.versionOnly(a.version)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
