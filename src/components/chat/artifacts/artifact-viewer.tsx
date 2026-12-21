import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, History, Library, Loader2, MessageSquare, Pencil, RotateCcw, Trash2, X } from "lucide-react";

import { t } from "@/i18n";
import { api, toBackendError, type ArtifactFocus, type ArtifactKind, type ArtifactView } from "@/lib/api";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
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
import { CopyButton, IconButton } from "@/pages/chat/controls";
import { ArtifactBody } from "./artifact-body";
import { KindIcon, kindLabel } from "./artifact-meta";
import { SelectionAsk } from "./selection-ask";
import type { ArtifactPanel } from "./use-artifact-panel";
import { shortcutLabel } from "@/lib/platform";
import { BlockSkeleton, Delayed } from "@/components/ui/skeleton";

const FORMATS: Partial<Record<ArtifactKind, string[]>> = { slides: ["pptx", "md"], sheet: ["xlsx", "csv"] };

function ExportButton({ kind, onExport }: { kind: ArtifactKind; onExport: (format?: string) => void }) {
  const L = t.chat.artifacts;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const formats = FORMATS[kind];
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);
  if (!formats) {
    return (
      <IconButton label={L.download} onClick={() => onExport()}>
        <Download className="size-3.5" />
      </IconButton>
    );
  }
  return (
    <div ref={ref} className="relative">
      <IconButton label={L.download} onClick={() => setOpen((v) => !v)}>
        <Download className="size-3.5" />
      </IconButton>
      {open && (
        <div role="menu" aria-label={L.download} className="absolute top-full right-0 z-30 mt-1 w-56 overflow-hidden rounded-lg bg-popover p-1 shadow-lg ring-1 ring-border" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          {formats.map((format) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onExport(format);
              }}
              className="flex w-full cursor-pointer flex-col items-start rounded-md px-2.5 py-1.5 text-left outline-none hover:bg-accent focus-visible:bg-accent"
            >
              <span className="text-[12.5px] text-foreground">{L.formats[format as keyof typeof L.formats].title}</span>
              <span className="text-[11px] text-muted-foreground">{L.formats[format as keyof typeof L.formats].note}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ArtifactViewer({
  id,
  from,
  panel,
  editing: changing,
  name,
  activeSessionId,
  askDisabledReason,
  onAsk,
  onOpenSession,
}: {
  id: string;
  from: "chat" | "library";
  panel: ArtifactPanel;
  editing: boolean;
  name: string;
  activeSessionId: string | null;
  askDisabledReason: string | null;
  onAsk: (text: string, focus: ArtifactFocus) => Promise<boolean>;
  onOpenSession: (sessionId: string) => void;
}) {
  const L = t.chat.artifacts;
  const [view, setView] = useState<ArtifactView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [source, setSource] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [outdated, setOutdated] = useState(false);
  const draftRef = useRef<string | null>(null);
  draftRef.current = draft;
  const bodyRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const shownRef = useRef<number | null>(null);
  const request = useRef(0);
  const { setDirty, guard } = panel;

  const load = useCallback(
    async (version?: number) => {
      const ticket = ++request.current;
      try {
        const next = await api.artifactGet(id, version);
        if (ticket !== request.current) return;
        setView(next);
        setError(null);
        shownRef.current = next.version;
        following.current = next.version === next.artifact.version;
      } catch (err) {
        if (ticket === request.current) setError(toBackendError(err).message);
      }
    },
    [id],
  );

  useEffect(() => {
    setView(null);
    setGone(false);
    setDraft(null);
    setSource(false);
    following.current = true;
    void load();
  }, [load]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    api
      .onArtifactChanged((change) => {
        if (change.id !== id) return;
        if (change.version === 0) setGone(true);
        else if (draftRef.current !== null) setOutdated(true);
        else void load(following.current ? undefined : (shownRef.current ?? undefined));
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [id, load]);

  const dirty = draft !== null && view !== null && draft !== view.content;
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  useEffect(() => {
    if (!notice) return;
    const handle = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(handle);
  }, [notice]);

  const stopEditing = useCallback(() => {
    setDraft(null);
    if (outdated) {
      setOutdated(false);
      void load();
    }
  }, [outdated, load]);

  const save = useCallback(async () => {
    if (draft === null || saving) return;
    if (!dirty) {
      stopEditing();
      return;
    }
    setSaving(true);
    try {
      const saved = await api.artifactSave(id, draft);
      setView(saved);
      shownRef.current = saved.version;
      following.current = true;
      setDraft(null);
      setOutdated(false);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setSaving(false);
    }
  }, [draft, dirty, id, saving, stopEditing]);

  if (gone || (error && !view)) {
    return (
      <>
        <header className="flex h-14 shrink-0 items-center justify-end border-b border-border/60 px-3">
          <IconButton label={L.close} onClick={panel.close}>
            <X className="size-4" />
          </IconButton>
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="max-w-[320px] text-[13px] text-muted-foreground">{gone ? L.unavailable : error}</p>
          {from === "library" && (
            <Button variant="outline" size="sm" onClick={panel.library}>
              <ArrowLeft /> {L.back}
            </Button>
          )}
        </div>
      </>
    );
  }

  if (!view) {
    return (
      <div className="flex-1 p-5">
        <Delayed>
          <BlockSkeleton />
        </Delayed>
      </div>
    );
  }

  const { artifact, versions } = view;
  const total = versions.length;
  const position = versions.findIndex((v) => v.version === view.version);
  const shown = versions[position];
  const latest = view.version === artifact.version;
  const editing = draft !== null;
  const visual = artifact.kind === "html" || artifact.kind === "svg" || artifact.kind === "slides" || artifact.kind === "sheet";
  const editCell =
    latest && !changing && artifact.kind === "sheet"
      ? async (row: number, col: number, value: string) => {
          try {
            const next = await api.sheetSetCell(view.content, row, col, value);
            const saved = await api.artifactSave(id, next);
            setView(saved);
            shownRef.current = saved.version;
            following.current = true;
          } catch (err) {
            setError(toBackendError(err).message);
          }
        }
      : undefined;
  const meta = [kindLabel(artifact.kind, artifact.language), L.lines(view.content ? view.content.split("\n").length : 0), shown ? `${(L.ops as Record<string, string>)[shown.op] ?? shown.op} · ${formatRelative(shown.createdAt)}` : null].filter(Boolean).join(" · ");
  const step = (delta: number) => {
    const target = versions[position + delta];
    if (target) void load(target.version);
  };

  const ask = (text: string, selection: string) => onAsk(text, { id: artifact.id, version: view.version, selection });

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border/60 pr-3 pl-4">
        {from === "library" && !editing && (
          <IconButton label={L.back} onClick={panel.library}>
            <ArrowLeft className="size-4" />
          </IconButton>
        )}
        <KindIcon kind={artifact.kind} className="size-8" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-semibold text-foreground" title={artifact.title}>
            {artifact.title}
          </p>
          <p className="flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground tabular-nums" role={changing ? "status" : undefined}>
            {changing && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" />}
            {changing ? L.revising(name) : editing ? (dirty ? L.unsaved : meta) : meta}
          </p>
        </div>
        {editing ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => guard(stopEditing)} disabled={saving}>
              {L.cancel}
            </Button>
            <Button size="sm" onClick={() => void save()} disabled={saving} title={L.saveShortcut(shortcutLabel("S"))}>
              {saving && <Loader2 className="animate-spin" />} {L.save}
            </Button>
          </div>
        ) : (
          <div className="flex shrink-0 items-center gap-0.5">
            {total > 1 && (
              <div className="mr-1 flex items-center rounded-lg ring-1 ring-inset ring-border/70">
                <IconButton label={L.previous} onClick={() => step(-1)} disabled={position <= 0}>
                  <ChevronLeft className="size-3.5" />
                </IconButton>
                <span className="px-1 text-[11.5px] whitespace-nowrap text-muted-foreground tabular-nums">{L.version(position + 1, total)}</span>
                <IconButton label={L.next} onClick={() => step(1)} disabled={position >= total - 1}>
                  <ChevronRight className="size-3.5" />
                </IconButton>
              </div>
            )}
            {visual && <Segmented value={source ? "source" : "preview"} onChange={(v) => setSource(v === "source")} label={L.view} options={[{ value: "preview", label: L.preview }, { value: "source", label: L.source }]} className="mr-1" />}
            {latest && (
              <IconButton label={changing ? L.revising(name) : L.edit} onClick={() => setDraft(view.content)} disabled={changing}>
                <Pencil className="size-3.5" />
              </IconButton>
            )}
            <CopyButton text={view.content} />
            <ExportButton
              kind={artifact.kind}
              onExport={(format) =>
                void api
                  .artifactExport(artifact.id, view.version, format)
                  .then((path) => path && setNotice(L.downloaded(path)))
                  .catch((err) => setError(toBackendError(err).message))
              }
            />
            <IconButton label={L.delete} onClick={() => setDeleting(true)}>
              <Trash2 className="size-3.5" />
            </IconButton>
            {from === "chat" && (
              <IconButton label={L.library} onClick={panel.library}>
                <Library className="size-3.5" />
              </IconButton>
            )}
            <IconButton label={L.close} onClick={panel.close}>
              <X className="size-4" />
            </IconButton>
          </div>
        )}
      </header>

      {!latest && !editing && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 bg-brand-violet/[0.06] px-4 py-2 text-[12.5px]">
          <History className="size-3.5 shrink-0 text-brand-lavender" />
          <span className="min-w-[11rem] flex-1 text-foreground/85">{L.oldVersion(position + 1)}</span>
          <Button
            size="sm"
            variant="outline"
            disabled={changing}
            onClick={() => {
              const ticket = ++request.current;
              void api
                .artifactRestore(artifact.id, view.version)
                .then((next) => {
                  if (ticket !== request.current) return;
                  setView(next);
                  shownRef.current = next.version;
                  following.current = true;
                })
                .catch((err) => setError(toBackendError(err).message));
            }}
          >
            <RotateCcw /> {L.restore}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => void load()}>
            {L.latest}
          </Button>
        </div>
      )}

      {(error || notice) && (
        <div className={cn("flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2 text-[12px]", error ? "bg-destructive/[0.06] text-destructive" : "bg-success/[0.06] text-success")} role={error ? "alert" : "status"}>
          <span className="min-w-0 flex-1 truncate" title={error ?? notice ?? undefined}>
            {error ?? notice}
          </span>
          <button type="button" aria-label={t.common.close} onClick={() => (error ? setError(null) : setNotice(null))} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-3" />
          </button>
        </div>
      )}

      {editing && outdated && (
        <div className="flex shrink-0 items-start gap-2 border-b border-border/60 bg-warning/[0.07] px-4 py-2 text-[12.5px] text-warning" role="status">
          <History className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 flex-1">{L.outdated(name)}</span>
        </div>
      )}

      {editing ? (
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
              e.preventDefault();
              void save();
            }
          }}
          autoFocus
          spellCheck={artifact.kind === "document"}
          aria-label={artifact.title}
          className={cn(
            "min-h-0 w-full flex-1 resize-none bg-transparent px-6 py-5 text-foreground/90 outline-none scrollbar-thin",
            artifact.kind === "document" ? "text-[14.5px] leading-[1.75]" : "font-mono text-[12.5px] leading-[1.6] whitespace-pre",
          )}
        />
      ) : (
        <div className={cn("min-h-0 flex-1 scrollbar-thin", artifact.kind === "html" && !source ? "flex flex-col overflow-hidden" : "overflow-auto")}>
          <div ref={bodyRef} className={cn("relative flex flex-col", artifact.kind === "html" && !source ? "min-h-0 flex-1" : "min-h-full")}>
            <ArtifactBody kind={artifact.kind} language={artifact.language} text={view.content} source={source} title={artifact.title} onEditCell={editCell} />
            {latest && <SelectionAsk key={`${artifact.id}:${view.version}:${source}`} rootRef={bodyRef} name={name} disabledReason={askDisabledReason} onAsk={ask} />}
          </div>
        </div>
      )}

      {!editing && artifact.sessionId && artifact.sessionId !== activeSessionId && (
        <div className="shrink-0 border-t border-border/60 px-4 py-2">
          <button type="button" onClick={() => onOpenSession(artifact.sessionId!)} className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <MessageSquare className="size-3.5" /> {L.goToChat}
          </button>
        </div>
      )}

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{L.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{L.deleteBody(artifact.title)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{L.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void api.artifactDelete(artifact.id).catch((err) => setError(toBackendError(err).message))}>{L.delete}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
