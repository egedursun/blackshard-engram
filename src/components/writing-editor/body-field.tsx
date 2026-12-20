import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { FileCode2, FileText, Loader2, Upload, X } from "lucide-react";

import type { FormatGroup } from "@/lib/api";
import { language, t } from "@/i18n";
import { cn } from "@/lib/utils";
import { CATEGORY_BY_KEY } from "@/lib/writings";
import { Button } from "@/components/ui/button";
import { Text } from "@/components/ui/typography";
import { Textarea } from "@/components/ui/textarea";
import { loadFormats, sourceLabel, type Form } from "@/components/writing-editor/form";

interface Props {
  body: string;
  source: Form["source"];
  category: Form["category"];
  importing: string | null;
  disabled: boolean;
  onBodyChange: (body: string) => void;
  onSourceRemove: () => void;
  onFile: (file: File) => void;
  onError: (message: string) => void;
  children: ReactNode;
}

function hasFiles(e: DragEvent<HTMLElement>): boolean {
  return e.dataTransfer.types.includes("Files");
}

export function BodyField({ body, source, category, importing, disabled, onBodyChange, onSourceRemove, onFile, onError, children }: Props) {
  const [dragging, setDragging] = useState(false);
  const [formats, setFormats] = useState<FormatGroup[]>([]);
  const [showFormats, setShowFormats] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const isCode = source?.kind === "code";
  const label = category ? CATEGORY_BY_KEY.get(category)?.label : undefined;
  const accept = useMemo(() => formats.flatMap((g) => g.extensions.map((e) => `.${e}`)).join(","), [formats]);

  useEffect(() => {
    let cancelled = false;
    void loadFormats().then((list) => {
      if (!cancelled) setFormats(list);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function onDragEnter(e: DragEvent<HTMLElement>) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragging(true);
  }

  function onDragLeave(e: DragEvent<HTMLElement>) {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }

  function onDrop(e: DragEvent<HTMLElement>) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (importing !== null || disabled) return;
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 1) onError(t.writings.editor.oneFileOnly);
    else if (files[0]) onFile(files[0]);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!isCode || e.key !== "Tab" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    const el = e.currentTarget;
    const { selectionStart, selectionEnd, value } = el;
    onBodyChange(`${value.slice(0, selectionStart)}\t${value.slice(selectionEnd)}`);
    requestAnimationFrame(() => {
      el.selectionStart = el.selectionEnd = selectionStart + 1;
    });
  }

  return (
    <section className="space-y-3" onDragEnter={onDragEnter} onDragOver={(e) => hasFiles(e) && e.preventDefault()} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-0.5">
          <span className="block text-[12.5px] font-medium text-muted-foreground">{t.writings.editor.text}</span>
          <Text variant="caption">
            {t.writings.editor.textHint}{" "}
            <button
              type="button"
              onClick={() => setShowFormats((v) => !v)}
              aria-expanded={showFormats}
              className="cursor-pointer rounded text-brand-cyan underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t.writings.editor.supportedFormats}
            </button>
          </Text>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept={accept || undefined}
            className="hidden"
            aria-label={t.writings.editor.fileToImport}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onFile(file);
            }}
          />
          <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} disabled={importing !== null || disabled}>
            {importing ? <Loader2 className="animate-spin" /> : <Upload />} {t.writings.editor.importFromFile}
          </Button>
        </div>
      </div>

      {showFormats && (
        <div className="grid gap-x-6 gap-y-3 rounded-xl border border-border/70 bg-card/40 p-4 sm:grid-cols-2">
          {formats.length === 0 ? (
            <Text variant="small">{t.writings.editor.formatsFailed}</Text>
          ) : (
            formats.map((g) => (
              <div key={g.label} className="space-y-1">
                <span className="block text-[12.5px] font-medium text-foreground">{g.label}</span>
                <span className="block text-[12px] leading-5 break-words text-muted-foreground">{g.extensions.map((e) => `.${e}`).join("  ")}</span>
              </div>
            ))
          )}
          <Text variant="caption" className="sm:col-span-2">
            {t.writings.editor.formatsNote}
          </Text>
        </div>
      )}

      {source && (
        <div className="flex items-center gap-2.5 rounded-lg border border-border/70 bg-background/40 px-3 py-2">
          {source.kind === "code" ? (
            <FileCode2 className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
          ) : (
            <FileText className="size-4 shrink-0 text-brand-cyan" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate text-[13px] text-foreground" title={source.name}>
            {source.name}
          </span>
          <span className="shrink-0 text-[12px] text-muted-foreground">{sourceLabel(source)}</span>
          <button
            type="button"
            onClick={onSourceRemove}
            aria-label={t.writings.editor.removeSource}
            title={t.writings.editor.removeSourceHint}
            className="ml-auto grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      <div className="relative">
        <Textarea
          value={body}
          onChange={(e) => onBodyChange(e.target.value)}
          onKeyDown={onKeyDown}
          readOnly={importing !== null}
          spellCheck={!isCode}
          wrap={isCode ? "off" : "soft"}
          lang={isCode ? undefined : language()}
          aria-label={t.writings.editor.bodyLabel}
          aria-busy={importing !== null}
          placeholder={label ? t.writings.editor.bodyPlaceholderFor(label) : t.writings.editor.bodyPlaceholder}
          className={cn("min-h-80 rounded-xl bg-input px-5 py-4", isCode ? "font-mono text-[13px] leading-6 [tab-size:4] whitespace-pre" : "text-[15px] leading-7")}
        />
        {(dragging || importing) && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl bg-background/80 ring-2 ring-brand-violet/70 backdrop-blur-sm">
            <div className="flex max-w-[80%] flex-col items-center gap-2 text-center">
              {importing ? <Loader2 className="size-6 animate-spin text-brand-cyan" /> : <Upload className="size-6 text-brand-cyan" />}
              <Text variant="body" className="font-medium break-words text-foreground">
                {importing ? t.writings.editor.reading(importing) : t.writings.editor.dropHere}
              </Text>
            </div>
          </div>
        )}
      </div>
      {isCode && <Text variant="caption">{t.writings.editor.codeModeHint}</Text>}
      {children}
    </section>
  );
}
