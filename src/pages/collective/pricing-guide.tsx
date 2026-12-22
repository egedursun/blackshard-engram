import { useCallback, useEffect, useRef, useState } from "react";
import { Check, FileUp, Loader2, RotateCcw } from "lucide-react";

import { t } from "@/i18n";
import { api, type PricingGuide } from "@/lib/api";
import { errorText } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { LoadError } from "@/components/ui/load-error";
import { Delayed, PanelSkeleton } from "@/components/ui/skeleton";

const TOKEN = "{credit_usd}";

const DOCUMENT_FALLBACK = ".txt,.md,.rtf,.doc,.docx,.odt,.pdf,.html,.htm,.pages,.epub";

let documentAccept: Promise<string> | null = null;

function documentTypes(): Promise<string> {
  documentAccept ??= api
    .importFormats()
    .then((groups) => groups.flatMap((g) => g.extensions).map((e) => (e.startsWith(".") ? e : `.${e}`)).join(","))
    .catch(() => DOCUMENT_FALLBACK);
  return documentAccept;
}

function same(a: string, b: string): boolean {
  return a.replace(/\r\n?/g, "\n").trim() === b.replace(/\r\n?/g, "\n").trim();
}

type Status = { kind: "idle" } | { kind: "saving" } | { kind: "saved"; note: string } | { kind: "error"; message: string };

export function PricingGuideField({ specterId, name, disabled }: { specterId: string; name: string; disabled?: boolean }) {
  const L = t.collective.specters.pricing;
  const [guide, setGuide] = useState<PricingGuide | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [reading, setReading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [kind, setKind] = useState<"reset" | "upload">("reset");
  const ask = (next: "reset" | "upload") => {
    setKind(next);
    setConfirming(true);
  };
  const [accept, setAccept] = useState(DOCUMENT_FALLBACK);
  const pending = useRef<string | null>(null);
  const turn = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    setGuide(null);
    setLoadError(null);
    api.spectersPricingGuide(specterId).then(
      (g) => {
        if (!live) return;
        setGuide(g);
        setText(g.text);
      },
      (err) => live && setLoadError(errorText(err)),
    );
    return () => {
      live = false;
    };
  }, [specterId, attempt]);

  useEffect(() => {
    void documentTypes().then(setAccept);
  }, []);

  const save = useCallback(
    async (value: string | null, note: string) => {
      pending.current = null;
      const mine = ++turn.current;
      setStatus({ kind: "saving" });
      try {
        const next = await api.spectersSetPricingGuide(specterId, value);
        if (mine !== turn.current) return;
        setGuide(next);
        setStatus({ kind: "saved", note });
      } catch (err) {
        if (mine === turn.current) setStatus({ kind: "error", message: errorText(err) });
      }
    },
    [specterId],
  );

  const flush = useCallback(() => {
    if (pending.current !== null) void save(pending.current, L.saved);
  }, [save, L.saved]);

  useEffect(
    () => () => {
      if (pending.current !== null) void api.spectersSetPricingGuide(specterId, pending.current).catch(() => undefined);
    },
    [specterId],
  );

  const change = (value: string) => {
    setText(value);
    if (status.kind !== "idle") setStatus({ kind: "idle" });
    pending.current = value;
  };

  const reset = () => {
    if (!guide) return;
    setText(guide.template);
    void save(null, L.resetDone);
  };

  const upload = async (file: File) => {
    setReading(true);
    setStatus({ kind: "idle" });
    try {
      const result = await api.extractFile(file);
      const body = result.text.trim();
      setText(body);
      await save(body, L.uploaded(result.fileName));
    } catch (err) {
      setStatus({ kind: "error", message: errorText(err) });
    } finally {
      setReading(false);
    }
  };

  if (!guide) {
    return loadError ? (
      <LoadError
        compact
        title={t.ui.loadError.section}
        detail={loadError}
        onRetry={() => {
          setLoadError(null);
          setAttempt((n) => n + 1);
        }}
        className="py-4"
      />
    ) : (
      <Delayed>
        <PanelSkeleton lines={3} />
      </Delayed>
    );
  }

  const isDefault = same(text, guide.template);
  const busy = disabled || reading;
  const id = `specter-${specterId}-pricing`;
  const C = kind === "upload" ? L.uploadConfirm : L.resetConfirm;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <label htmlFor={id} className="text-[13px] font-medium text-foreground">
          {L.title}
        </label>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", isDefault ? "bg-accent/60 text-muted-foreground ring-border/60" : "bg-brand-violet/12 text-brand-lavender ring-brand-violet/30")}>{isDefault ? L.template : L.custom}</span>
      </div>
      <p id={`${id}-hint`} className="text-[12px] leading-5 text-muted-foreground">
        {L.body}
      </p>
      <Textarea
        id={id}
        aria-label={L.label(name)}
        aria-describedby={`${id}-hint ${id}-usd`}
        value={text}
        disabled={busy}
        spellCheck
        onChange={(e) => change(e.target.value)}
        onBlur={flush}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            flush();
          }
        }}
        className="min-h-64 text-[13.5px] leading-6 max-md:min-h-48"
      />
      <p id={`${id}-usd`} className="text-[11.5px] leading-4 text-muted-foreground">
        {isDefault ? L.templateNote : L.customNote}{" "}
        {L.creditUsd.split(TOKEN).map((part, i) => (
          <span key={i}>
            {i > 0 && <code className="rounded bg-background/70 px-1 py-px font-mono text-[11px] text-foreground/85 ring-1 ring-inset ring-border/60">{TOKEN}</code>}
            {part}
          </span>
        ))}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInput}
          type="file"
          accept={accept}
          className="hidden"
          data-testid="pricing-guide-file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void upload(file);
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => (isDefault ? fileInput.current?.click() : ask("upload"))}>
          {reading ? <Loader2 className="animate-spin" /> : <FileUp />} {reading ? L.uploading : L.upload}
        </Button>
        {!isDefault && (
          <button type="button" disabled={busy} onClick={() => ask("reset")} className="inline-flex cursor-pointer items-center gap-1 rounded px-1 text-[12px] text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60 max-md:min-h-11 max-md:px-2">
            <RotateCcw className="size-3.5" /> {L.reset}
          </button>
        )}
        <span aria-live="polite" className="ml-auto min-h-5 text-[12px]">
          {status.kind === "saving" ? (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> {L.saving}
            </span>
          ) : status.kind === "saved" ? (
            <span className="flex items-center gap-1.5 text-success">
              <Check className="size-3.5" /> {status.note}
            </span>
          ) : status.kind === "error" ? (
            <span role="alert" className="text-destructive">
              {status.message}
            </span>
          ) : null}
        </span>
      </div>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{C.title}</AlertDialogTitle>
            <AlertDialogDescription>{C.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <Button
              variant={kind === "reset" ? "destructive" : "default"}
              onClick={() => {
                setConfirming(false);
                if (kind === "reset") reset();
                else fileInput.current?.click();
              }}
            >
              {kind === "upload" ? <FileUp /> : <RotateCcw />} {C.action}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
