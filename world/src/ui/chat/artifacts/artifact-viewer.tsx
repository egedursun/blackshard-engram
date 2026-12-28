import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, History, Library, Loader2, MessageSquare, Pencil, RotateCcw, Trash2, X } from "lucide-react";

import { setLanguage, t } from "../blackshard/i18n";
import { useLang } from "../../i18n";
import { formatRelative } from "../blackshard/format";
import { cn } from "../../utils";
import { Button } from "../../button";
import { Dialog, DialogContent } from "../../dialog";
import { FloatingLayerContext } from "../../floating-layer";
import { announceInset } from "../../scene-inset";
import { Segmented } from "../../segmented";
import { ConfirmAction } from "../../confirm-action";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../../alert-dialog";
import { BlockSkeleton, Delayed } from "../../skeleton";
import { Markdown } from "../markdown-blocks";
import { CopyButton, IconButton } from "../controls";
import { ArtifactBody, CodeView } from "./artifact-body";
import { KindIcon, kindLabel } from "./artifact-meta";
import { SelectionAsk } from "./selection-ask";
import { ArtifactAskContext, ArtifactSourceContext, sourceFormat, type Artifact, type ArtifactKind, type ArtifactSaved, type ArtifactVersioned, type ViewerProps } from "../artifact";

const FORMATS: Partial<Record<ArtifactKind, string[]>> = { slides: ["pptx", "md"], sheet: ["xlsx", "csv"] };

const MIN_ROOM = 160;

function useRoomBelow(anchor: RefObject<HTMLElement | null>, open: boolean, margin = 20): number | undefined {
  const [room, setRoom] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = anchor.current?.getBoundingClientRect();
      if (rect) setRoom(Math.max(MIN_ROOM, Math.floor(window.innerHeight - rect.bottom - margin)));
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [anchor, open, margin]);
  return room;
}

function ExportButton({ kind, onExport }: { kind: ArtifactKind; onExport: (format?: string) => void }) {
  const L = t.chat.artifacts;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const room = useRoomBelow(ref, open);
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
        <div role="menu" aria-label={L.download} style={{ maxHeight: room }} className="absolute top-full right-0 z-30 mt-1 w-56 overflow-y-auto overscroll-contain scrollbar-thin rounded-lg bg-popover p-1 shadow-lg ring-1 ring-border" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
          {formats.map((format) => (
            <button
              key={format}
              type="button"
              role="menuitem"
              data-artifact-download={format}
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

type Latest = { content: string | null; state: "local" | "loading" | "fresh" | "stale" | "missing" };

function useLatest(a: Artifact, open: boolean): Latest {
  const source = useContext(ArtifactSourceContext);
  const [fetched, setFetched] = useState<{ key: string; content: string | null; failed: boolean } | null>(null);
  const key = `${a.id}|${a.version}|${a.content?.length ?? -1}`;
  useEffect(() => {
    if (!open || !a.id || !source) return;
    let on = true;
    source.latest(a.id, sourceFormat(a.kind, a.language)).then(
      (content) => on && setFetched({ key, content, failed: false }),
      () => on && setFetched({ key, content: null, failed: true }),
    );
    return () => {
      on = false;
    };
  }, [open, a.id, a.kind, a.language, source, key]);
  if (!a.id || !source) return { content: a.content, state: "local" };
  if (!fetched || fetched.key !== key) return { content: a.content, state: "loading" };
  if (fetched.failed) return { content: a.content, state: a.content === null ? "missing" : "stale" };
  return { content: fetched.content, state: "fresh" };
}

function shortcutLabel(key: string): string {
  const nav = globalThis.navigator;
  const mac = /Mac|iPhone|iPad/.test(nav?.platform ?? "") || /Mac OS X/.test(nav?.userAgent ?? "");
  return mac ? `⌘${key}` : `Ctrl+${key}`;
}

function reason(err: unknown): string | null {
  return err instanceof Error && err.message ? err.message : null;
}

function download(href: string, name?: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = name ?? "";
  link.rel = "noopener";
  link.click();
}

function saveBlob(a: Artifact, content: string) {
  const blob = new Blob([content], { type: a.kind === "html" ? "text/html" : a.kind === "svg" ? "image/svg+xml" : "text/plain" });
  const url = URL.createObjectURL(blob);
  download(url, `${a.title.replace(/[\\/:*?"<>|]+/g, " ").trim() || "artifact"}.${sourceFormat(a.kind, a.language)}`);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DockInset({ layer }: { layer: HTMLElement | null }) {
  useEffect(() => {
    if (!layer) return;
    const doc = layer.ownerDocument;
    const tell = () => {
      const canvas = doc.getElementById("world");
      const right = canvas ? canvas.getBoundingClientRect().right - layer.getBoundingClientRect().left : layer.getBoundingClientRect().width;
      announceInset(doc, right);
    };
    tell();
    const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(tell);
    seen?.observe(layer);
    doc.defaultView?.addEventListener("resize", tell);
    return () => {
      seen?.disconnect();
      doc.defaultView?.removeEventListener("resize", tell);
      announceInset(doc, 0);
    };
  }, [layer]);
  return null;
}

function Title({ children, className, title }: { children: ReactNode; className: string; title?: string }) {
  return (
    <DialogPrimitive.Title asChild>
      <p className={className} title={title}>
        {children}
      </p>
    </DialogPrimitive.Title>
  );
}

function Closed({ message, onClose, onBack }: { message: string; onClose: () => void; onBack?: () => void }) {
  const L = t.chat.artifacts;
  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-end border-b border-border/60 px-3">
        <IconButton label={L.close} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
        <DialogPrimitive.Title asChild>
          <p data-artifact-gone className="max-w-[320px] text-[13px] text-muted-foreground">
            {message}
          </p>
        </DialogPrimitive.Title>
        {onBack && (
          <Button variant="outline" size="sm" onClick={onBack}>
            <ArrowLeft /> {L.back}
          </Button>
        )}
      </div>
    </>
  );
}

export function ArtifactLive({ artifact, onClose }: { artifact: Artifact; onClose: () => void }) {
  const L = t.chat.artifacts;
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const content = artifact.content ?? "";
  const lines = content ? content.split("\n").length : 0;

  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [content]);

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border/60 pr-3 pl-4">
        <KindIcon kind={artifact.kind} className="size-8" />
        <div className="min-w-0 flex-1">
          <Title className="truncate text-[14px] font-semibold text-foreground">{artifact.title || L.writing}</Title>
          <p data-artifact-writing className="flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground tabular-nums" role="status">
            <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" />
            {[L.writing, kindLabel(artifact.kind, artifact.language), lines ? L.lines(lines) : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        <IconButton label={L.close} onClick={onClose}>
          <X className="size-4" />
        </IconButton>
      </header>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
        className={cn("flex min-h-0 flex-1 flex-col overflow-auto scrollbar-thin")}
        aria-busy="true"
      >
        {artifact.kind === "document" ? (
          <div className="mx-auto w-full max-w-[720px] px-8 py-7">
            <Markdown text={content} document className="text-[15px] leading-[1.75]" />
          </div>
        ) : (
          <CodeView text={content} lang={artifact.kind === "html" ? "html" : artifact.kind === "svg" ? "xml" : artifact.language} />
        )}
      </div>
    </>
  );
}

export function viewerMeta(artifact: Artifact, content: string, fresh: boolean, savedAt: number | null): string {
  const L = t.chat.artifacts;
  const same = savedAt !== null || !fresh || content === artifact.content;
  const done = savedAt !== null ? `${L.ops.edit} · ${formatRelative(savedAt)}` : same && artifact.op ? (artifact.at ? `${L.ops[artifact.op] ?? artifact.op} · ${formatRelative(artifact.at)}` : (L.ops[artifact.op] ?? artifact.op)) : null;
  return [kindLabel(artifact.kind, artifact.language), L.lines(content ? content.split("\n").length : 0), done].filter(Boolean).join(" · ");
}

type Look = { state: string; editing: boolean };

function Viewer({ artifact, open, onClose, onBack, onLibrary, onGoToChat, running, editable, onDeleted, guard, setDirty, onLook }: { artifact: Artifact; open: boolean; onClose: () => void; onBack?: () => void; onLibrary?: () => void; onGoToChat?: () => void; running: boolean; editable: boolean; onDeleted?: () => void; guard: (action: () => void) => void; setDirty: (dirty: boolean) => void; onLook: (look: Look) => void }) {
  const L = t.chat.artifacts;
  const source = useContext(ArtifactSourceContext);
  const asker = useContext(ArtifactAskContext);
  const name = asker?.name ?? "";
  const latest = useLatest(artifact, open);
  const [saved, setSaved] = useState<(ArtifactSaved & { at: number }) | null>(null);
  const [source_, setSource] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<ArtifactVersioned | null>(null);
  const request = useRef(0);
  const bodyRef = useRef<HTMLDivElement>(null);
  const current = saved?.content ?? latest.content;
  const state = saved ? "fresh" : latest.state;
  const older = history !== null && history.version !== history.latest;
  const content = older ? history.content : current;
  const changing = running;
  const canChange = editable && !gone && artifact.id !== null && source !== null && (state === "fresh" || state === "local");
  const canEdit = canChange && Boolean(source?.save) && content !== null;
  const canDelete = canChange && Boolean(source?.remove);
  const editing = draft !== null;
  const dirty = editing && draft !== content;
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);
  const loadVersion = useCallback(
    async (version?: number) => {
      if (!source?.versions || !artifact.id) return;
      const ticket = ++request.current;
      try {
        const next = await source.versions(artifact.id, version);
        if (ticket === request.current) setHistory(next);
      } catch (err) {
        if (ticket === request.current) setError(reason(err) ?? L.unreadable);
      }
    },
    [source, artifact.id, L],
  );
  const reread = state === "fresh" || state === "local";
  const known = history?.latest ?? null;
  const knownRef = useRef(known);
  knownRef.current = known;
  useEffect(() => {
    if (!open || !reread) return;
    if (saved && knownRef.current === saved.version) return;
    void loadVersion();
  }, [open, reread, loadVersion, artifact.version, saved]);
  const look = gone ? "gone" : state;
  useEffect(() => onLook({ state: look, editing }), [look, editing, onLook]);

  const save = useCallback(async () => {
    if (draft === null || saving || !source?.save || !artifact.id) return;
    if (!dirty) {
      setDraft(null);
      return;
    }
    setSaving(true);
    try {
      const next = await source.save(artifact.id, draft);
      setSaved({ ...next, at: Date.now() });
      setDraft(null);
    } catch (err) {
      setError(reason(err) ?? L.saveFailed);
    } finally {
      setSaving(false);
    }
  }, [draft, saving, source, artifact.id, dirty, L]);

  if (gone || (state === "missing" && content === null)) return <Closed message={gone ? L.unavailable : L.unreadable} onClose={onClose} onBack={onBack} />;

  if (content === null) {
    return (
      <div className="flex-1 p-5">
        <DialogPrimitive.Title className="sr-only">{artifact.title}</DialogPrimitive.Title>
        <Delayed>
          <BlockSkeleton />
        </Delayed>
      </div>
    );
  }

  const versions = history?.versions ?? [];
  const total = versions.length;
  const position = history ? versions.findIndex((v) => v.version === history.version) : -1;
  const shown = position >= 0 ? versions[position] : null;
  const meta = shown ? [kindLabel(artifact.kind, artifact.language), L.lines(content ? content.split("\n").length : 0), `${L.ops[shown.op] ?? shown.op} · ${formatRelative(shown.created_at)}`].join(" · ") : viewerMeta(artifact, content, state === "fresh", saved?.at ?? null);
  const step = (delta: number) => {
    const target = versions[position + delta];
    if (target) void loadVersion(target.version);
  };
  const restore = async () => {
    if (!history || !source?.restore || !artifact.id) return;
    const ticket = ++request.current;
    try {
      const next = await source.restore(artifact.id, history.version);
      if (ticket !== request.current) return;
      setHistory(next);
      setSaved({ version: next.version, content: next.content, at: Date.now() });
    } catch (err) {
      setError(reason(err) ?? L.saveFailed);
    }
  };
  const visual = artifact.kind === "html" || artifact.kind === "svg" || artifact.kind === "slides" || artifact.kind === "sheet";
  const editCell =
    canChange && !older && !changing && artifact.kind === "sheet" && source?.setCell
      ? async (row: number, col: number, value: string) => {
          try {
            const next = await source.setCell!(artifact.id!, row, col, value);
            setSaved({ ...next, at: Date.now() });
          } catch (err) {
            setError(reason(err) ?? L.saveFailed);
          }
        }
      : undefined;
  const onExport = (format?: string) => {
    if (artifact.id && source) download(source.exportUrl(artifact.id, format ?? sourceFormat(artifact.kind, artifact.language)));
    else saveBlob(artifact, content);
  };
  const ask = asker && !gone ? (text: string, selection: string) => asker.ask(text, { title: artifact.title, selection }) : null;

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-2.5 border-b border-border/60 pr-3 pl-4">
        {onBack && !editing && (
          <IconButton label={L.back} onClick={onBack}>
            <ArrowLeft className="size-4" />
          </IconButton>
        )}
        <KindIcon kind={artifact.kind} className="size-8" />
        <div className="min-w-0 flex-1">
          <Title className="truncate text-[14px] font-semibold text-foreground" title={artifact.title}>
            {artifact.title}
          </Title>
          <p data-artifact-meta className="flex items-center gap-1.5 truncate text-[11.5px] text-muted-foreground tabular-nums" role={changing ? "status" : undefined}>
            {changing && <Loader2 className="size-3 shrink-0 animate-spin text-brand-cyan" />}
            {changing ? L.revising(name) : editing ? (dirty ? L.unsaved : meta) : meta}
          </p>
        </div>
        {editing ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button size="sm" variant="ghost" data-artifact-cancel onClick={() => guard(() => setDraft(null))} disabled={saving}>
              {L.cancel}
            </Button>
            <Button size="sm" data-artifact-save onClick={() => void save()} disabled={saving} title={L.saveShortcut(shortcutLabel("S"))}>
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
            {visual && <Segmented value={source_ ? "source" : "preview"} onChange={(v) => setSource(v === "source")} label={L.view} options={[{ value: "preview", label: L.preview }, { value: "source", label: L.source }]} className="mr-1" />}
            {canEdit && !older && (
              <IconButton label={changing ? L.revising(name) : L.edit} onClick={() => setDraft(content)} disabled={changing}>
                <Pencil className="size-3.5" />
              </IconButton>
            )}
            <CopyButton text={content} />
            <ExportButton kind={artifact.kind} onExport={onExport} />
            {canDelete && (
              <IconButton label={L.delete} onClick={() => setDeleting(true)}>
                <Trash2 className="size-3.5" />
              </IconButton>
            )}
            {onLibrary && (
              <IconButton label={L.library} onClick={onLibrary}>
                <Library className="size-3.5" />
              </IconButton>
            )}
            <IconButton label={L.close} onClick={onClose}>
              <X className="size-4" />
            </IconButton>
          </div>
        )}
      </header>

      {older && !editing && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 bg-brand-violet/[0.06] px-4 py-2 text-[12.5px]">
          <History className="size-3.5 shrink-0 text-brand-lavender" />
          <span className="min-w-[11rem] flex-1 text-foreground/85">{L.oldVersion(position + 1)}</span>
          {canChange && source?.restore && (
            <Button size="sm" variant="outline" disabled={changing} onClick={() => void restore()}>
              <RotateCcw /> {L.restore}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => void loadVersion()}>
            {L.latest}
          </Button>
        </div>
      )}

      {state === "stale" && !editing && (
        <div data-artifact-stale className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 bg-brand-violet/[0.06] px-4 py-2 text-[12.5px]" role="status">
          <History className="size-3.5 shrink-0 text-brand-lavender" />
          <span className="min-w-[11rem] flex-1 text-foreground/85">{L.staleNote}</span>
        </div>
      )}

      {error && (
        <div data-artifact-note="error" className={cn("flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2 text-[12px]", "bg-destructive/[0.06] text-destructive")} role="alert">
          <span className="min-w-0 flex-1 truncate" title={error}>
            {error}
          </span>
          <button type="button" aria-label={t.common.close} onClick={() => setError(null)} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
            <X className="size-3" />
          </button>
        </div>
      )}

      {editing ? (
        <textarea
          data-artifact-draft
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
        <div className={cn("min-h-0 flex-1 scrollbar-thin", artifact.kind === "html" && !source_ ? "flex flex-col overflow-hidden" : "overflow-auto")}>
          <div ref={bodyRef} className={cn("relative flex flex-col", artifact.kind === "html" && !source_ ? "min-h-0 flex-1" : "min-h-full")}>
            <ArtifactBody kind={artifact.kind} language={artifact.language} text={content} source={source_} title={artifact.title} onEditCell={editCell} />
            {ask && !older && <SelectionAsk key={`${artifact.id}:${saved?.version ?? artifact.version}:${source_}`} rootRef={bodyRef} name={name} disabledReason={asker?.disabledReason ?? null} onAsk={ask} />}
          </div>
        </div>
      )}

      {!editing && onGoToChat && (
        <div className="shrink-0 border-t border-border/60 px-4 py-2">
          <button type="button" onClick={onGoToChat} className="flex cursor-pointer items-center gap-1.5 rounded-md text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
            <MessageSquare className="size-3.5" /> {L.goToChat}
          </button>
        </div>
      )}

      <ConfirmAction
        open={deleting}
        copy={{ title: L.deleteTitle, body: L.deleteBody(artifact.title), action: L.delete, cancel: L.cancel, content: { "data-artifact-delete-dialog": true }, confirm: { "data-artifact-delete-confirm": true } }}
        run={async () => {
          if (!source?.remove || !artifact.id) return;
          await source.remove(artifact.id);
          setGone(true);
          onDeleted?.();
        }}
        failure={(err) => reason(err) ?? L.deleteFailed}
        onClose={() => setDeleting(false)}
      />
    </>
  );
}

function useGuard(): { guard: (action: () => void) => void; setDirty: (dirty: boolean) => void; discard: ReactNode } {
  const L = t.chat.artifacts;
  const dirty = useRef(false);
  const [pending, setPending] = useState<(() => void) | null>(null);
  const setDirty = useCallback((next: boolean) => {
    dirty.current = next;
  }, []);
  const guard = useCallback((action: () => void) => {
    if (dirty.current) setPending(() => action);
    else action();
  }, []);
  const discard = (
    <AlertDialog open={pending !== null} onOpenChange={(o) => !o && setPending(null)}>
      <AlertDialogContent data-artifact-discard>
        <AlertDialogHeader>
          <AlertDialogTitle>{L.discardTitle}</AlertDialogTitle>
          <AlertDialogDescription>{L.discardBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{L.cancel}</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              const run = pending;
              dirty.current = false;
              setPending(null);
              run?.();
            }}
          >
            {L.discardAction}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { guard, setDirty, discard };
}

export function ArtifactViewer({ artifact, open, onClose, onBack, onLibrary, onGoToChat, running = false, docked = false, editable = false, onDeleted, onTouched }: ViewerProps) {
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [look, setLook] = useState<Look>({ state: running && !artifact.id ? "writing" : "loading", editing: false });
  const { guard, setDirty, discard } = useGuard();
  setLanguage(useLang());
  const close = () => guard(onClose);
  const back = onBack ? () => guard(onBack) : undefined;
  const library = onLibrary ? () => guard(onLibrary) : undefined;
  const live = running && !artifact.id;
  const inner = (
    <div data-artifact-frame data-artifact-viewer data-artifact-state={live ? "writing" : look.state} data-artifact-editing={(!live && look.editing) || undefined} data-artifact-docked={docked || undefined} className="flex min-h-0 flex-1 flex-col">
      {live ? <ArtifactLive artifact={artifact} onClose={close} /> : <Viewer artifact={artifact} open={open} onClose={close} onBack={back} onLibrary={library} onGoToChat={onGoToChat ? () => guard(onGoToChat) : undefined} running={running} editable={editable} onDeleted={onDeleted} guard={guard} setDirty={setDirty} onLook={setLook} />}
      {discard}
    </div>
  );
  if (docked) {
    return (
      <>
        <DockInset layer={open ? layer : null} />
        <DialogPrimitive.Root open={open} modal={false} onOpenChange={(o) => !o && close()}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Content
              ref={setLayer}
              aria-describedby={undefined}
              onOpenAutoFocus={(e) => e.preventDefault()}
              onCloseAutoFocus={(e) => e.preventDefault()}
              onInteractOutside={(e) => e.preventDefault()}
              onPointerDownCapture={onTouched}
              onKeyDownCapture={onTouched}
              data-artifact-dock
              className="fixed top-4 right-[calc(var(--panel-w)+12px)] bottom-4 z-40 flex w-[min(460px,calc((100%-var(--panel-w))/2))] animate-panel-in flex-col overflow-hidden rounded-2xl border border-border bg-popover/95 shadow-2xl outline-none backdrop-blur-xl motion-reduce:animate-none"
            >
              <FloatingLayerContext.Provider value={layer}>{inner}</FloatingLayerContext.Provider>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </>
    );
  }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent hideClose aria-describedby={undefined} className="h-[min(88vh,56rem)] max-w-[960px]">
        {inner}
      </DialogContent>
    </Dialog>
  );
}
