import { useEffect, useMemo, useState } from "react";
import { Library, Loader2, X } from "lucide-react";

import { t } from "@/i18n";
import { api, fileUrl, toBackendError, type ArchiveItem, type Artifact } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SearchField } from "@/components/ui/search-field";
import { IconButton } from "@/pages/chat/controls";
import { kindName } from "@/pages/archive/archive-card";
import { KindIcon, kindLabel } from "./artifact-meta";
import { MadeIcon } from "./made-view";

function thumbSrc(item: ArchiveItem): string {
  const path = item.missing ? null : (item.thumb ?? (item.kind === "drawing" ? item.path : null));
  return path ? fileUrl(path) : "";
}

async function ownMade(query: string): Promise<ArchiveItem[]> {
  const found: ArchiveItem[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await api.archiveList({ side: "made", category: "all", query, sort: "newest", speaker: null, unnamed: false, source: null, offset, limit: 200 });
    found.push(...page.items.filter((i) => i.kind === "drawing" || i.written));
    if (offset + 200 >= page.total) return found;
  }
}

export function ArtifactLibrary({ activeSessionId, onOpen, onOpenMade, onClose }: { activeSessionId: string | null; onOpen: (id: string) => void; onOpenMade: (id: string) => void; onClose: () => void }) {
  const L = t.chat.artifacts;
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Artifact[] | null>(null);
  const [others, setOthers] = useState<ArchiveItem[] | null>(null);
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
        ownMade(query.trim())
          .then((list) => !cancelled && setOthers(list))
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
    const offs: (() => void)[] = [];
    api
      .onArtifactChanged(() => setTick((n) => n + 1))
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    for (const listen of [api.onDrawingChanged, api.onMadeFileChanged])
      listen(() => setTick((n) => n + 1))
        .then((fn) => {
          if (cancelled) fn();
          else offs.push(fn);
        })
        .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
      offs.forEach((off) => off());
    };
  }, []);

  const rows = useMemo(() => {
    if (items === null || others === null) return null;
    const all: ({ type: "artifact"; at: number; artifact: Artifact } | { type: "made"; at: number; made: ArchiveItem })[] = [
      ...items.map((artifact) => ({ type: "artifact" as const, at: artifact.updatedAt, artifact })),
      ...others.map((made) => ({ type: "made" as const, at: made.updatedAt, made })),
    ];
    return all.sort((a, b) => b.at - a.at);
  }, [items, others]);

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
        ) : rows === null ? (
          <div className="flex justify-center py-16" role="status" aria-label={L.loading}>
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        ) : rows.length === 0 ? (
          <p className="mx-auto max-w-[300px] px-2 py-16 text-center text-[13px] leading-relaxed text-muted-foreground">{query.trim() ? L.noMatch : L.empty}</p>
        ) : (
          <ul className="space-y-1">
            {rows.map((row) =>
              row.type === "made" ? (
                <li key={`m-${row.made.id}`}>
                  <button
                    type="button"
                    onClick={() => onOpenMade(row.made.id)}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {thumbSrc(row.made) ? <img src={thumbSrc(row.made)} alt="" loading="lazy" className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-inset ring-border/60" /> : <MadeIcon item={row.made} className="size-9" />}
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium text-foreground/90">{row.made.title}</span>
                        {row.made.sessionId && row.made.sessionId === activeSessionId && <span className="size-1.5 shrink-0 rounded-full bg-brand-cyan" aria-hidden="true" />}
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground tabular-nums">
                        {[kindName(row.made), row.made.missing ? t.archive.card.missing : null, formatRelative(row.made.updatedAt), row.made.speaker, row.made.source !== "chat" ? L.fromApi : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ) : (
                <li key={row.artifact.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(row.artifact.id)}
                    className="group flex w-full cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none transition-colors hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <KindIcon kind={row.artifact.kind} className="size-9" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-medium text-foreground/90">{row.artifact.title}</span>
                        {row.artifact.sessionId && row.artifact.sessionId === activeSessionId && <span className="size-1.5 shrink-0 rounded-full bg-brand-cyan" aria-hidden="true" />}
                      </span>
                      <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground tabular-nums">
                        {[kindLabel(row.artifact.kind, row.artifact.language), L.lines(row.artifact.lines), formatRelative(row.artifact.updatedAt), row.artifact.speaker, row.artifact.source !== "chat" ? L.fromApi : null].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <span className={cn("shrink-0 rounded-md bg-accent/60 px-1.5 py-px text-[10.5px] text-muted-foreground tabular-nums", row.artifact.version < 2 && "invisible")}>{L.versionOnly(row.artifact.version)}</span>
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </>
  );
}
