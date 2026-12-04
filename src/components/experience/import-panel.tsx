import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, AudioLines, Check, ClipboardPaste, FileText, Loader2, X } from "lucide-react";

import { api, toBackendError, type PickedFile } from "@/lib/api";
import { durationLabel, todayIso } from "@/lib/experiences";
import { formatBytes } from "@/lib/format";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

function TimeField({ value, onChange, disabled, label }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string }) {
  return (
    <Input
      type="time"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      aria-label={label}
      className="h-9 w-[104px] font-mono text-[13px] tabular-nums [&::-webkit-calendar-picker-indicator]:opacity-50"
    />
  );
}

interface Row extends PickedFile {
  pickedDate: string;
  pickedTime: string;
  state: "idle" | "saving" | "done" | "error";
  message: string | null;
}

function PrivacyNote() {
  return (
    <p className="flex items-start gap-2 text-[11.5px] leading-4 text-muted-foreground">
      <AlertTriangle className="mt-px size-3.5 shrink-0 text-warning" />
      {t.experiences.importPanel.privacy}
    </p>
  );
}

function uniqueByPath(files: PickedFile[]): PickedFile[] {
  const seen = new Set<string>();
  return files.filter((f) => !seen.has(f.path) && Boolean(seen.add(f.path)));
}

export function FileImport({
  files,
  knownSources,
  birthDate,
  onBack,
  onDone,
}: {
  files: PickedFile[];
  knownSources: ReadonlySet<string>;
  birthDate: string | null;
  onBack: () => void;
  onDone: (ids: string[]) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => uniqueByPath(files).map((f) => ({ ...f, pickedDate: f.date ?? todayIso(), pickedTime: f.time ?? "", state: "idle", message: null })));
  const [duplicates] = useState(() => new Set(files.filter((f) => knownSources.has(f.name)).map((f) => f.path)));
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);
  const created = useRef<string[]>([]);
  const running = useRef(false);
  const mounted = useRef(true);
  const ready = rows.filter((r) => !r.error && r.state !== "done");
  const audioCount = rows.filter((r) => r.kind === "audio" && !r.error).length;
  const max = todayIso();

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const patch = (path: string, p: Partial<Row>) => setRows((list) => list.map((r) => (r.path === path ? { ...r, ...p } : r)));

  async function start() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    stopRef.current = false;
    let failed = 0;
    for (const row of ready) {
      if (stopRef.current || !mounted.current) break;
      patch(row.path, { state: "saving", message: null });
      try {
        const ids = await api.experienceImportFile(row.path, row.pickedDate, row.pickedTime || null);
        created.current.push(...ids);
        patch(row.path, { state: "done" });
      } catch (err) {
        failed += 1;
        patch(row.path, { state: "error", message: toBackendError(err).message });
      }
    }
    running.current = false;
    if (!mounted.current) return;
    setBusy(false);
    setStopping(false);
    if (created.current.length > 0 && failed === 0 && !stopRef.current) onDone(created.current);
  }

  function back() {
    if (created.current.length > 0) onDone(created.current);
    else onBack();
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <button type="button" onClick={back} disabled={busy} aria-label={t.common.back} className="-mt-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft className="size-4" />
        </button>
        <div>
          <h2 className="text-[17px] font-semibold tracking-tight text-foreground">{t.experiences.importPanel.title}</h2>
          <p className="text-[12.5px] text-muted-foreground">{t.experiences.importPanel.hint}</p>
        </div>
      </div>

      <ul className="divide-y divide-border/60 overflow-hidden rounded-xl ring-1 ring-inset ring-border/60">
        {rows.map((r) => {
          const Icon = r.kind === "audio" ? AudioLines : FileText;
          const meta = [r.kind === "audio" ? t.experiences.importPanel.kindAudio : t.experiences.importPanel.kindText, formatBytes(r.bytes), r.durationMs ? durationLabel(r.durationMs) : null, r.conversations > 1 ? t.experiences.importPanel.conversations(r.conversations) : null].filter(Boolean);
          return (
            <li key={r.path} className={cn("bg-background/40 px-4 py-3.5", r.error && "bg-destructive/[0.03]")}>
              <div className="flex items-center gap-3">
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl ring-1 ring-inset", r.kind === "audio" ? "bg-brand-cyan/10 text-brand-cyan ring-brand-cyan/20" : "bg-brand-violet/10 text-brand-lavender ring-brand-violet/20")}>
                  <Icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium text-foreground" title={r.name}>
                    {r.name}
                  </p>
                  <p className="text-[11.5px] text-muted-foreground tabular-nums">{meta.join(" · ")}</p>
                </div>
                {r.state === "saving" && <Loader2 className="size-4 animate-spin text-brand-cyan" />}
                {r.state === "done" && <Check className="size-4 text-success" />}
                {!r.error && r.state !== "done" && (
                  <div className="flex shrink-0 items-center gap-2">
                    {r.conversations > 1 ? (
                      <span className="text-[12px] text-muted-foreground">{t.experiences.importPanel.datesFromFile}</span>
                    ) : (
                      <>
                        <DateField label={t.experiences.importPanel.date} value={r.pickedDate} onChange={(v) => patch(r.path, { pickedDate: v })} min={birthDate ?? undefined} max={max} disabled={busy} size="sm" align="right" />
                        <TimeField label={t.experiences.importPanel.startTime} value={r.pickedTime} onChange={(v) => patch(r.path, { pickedTime: v })} disabled={busy} />
                      </>
                    )}
                  </div>
                )}
              </div>
              {(r.error || r.message) && <p className="mt-2 pl-12 text-[12px] leading-5 text-destructive">{r.error ?? r.message}</p>}
              {!r.error && !r.message && r.state !== "done" && duplicates.has(r.path) && <p className="mt-2 pl-12 text-[12px] leading-5 text-warning">{t.experiences.importPanel.duplicate}</p>}
            </li>
          );
        })}
      </ul>

      {audioCount > 0 && (
        <p className="rounded-lg bg-brand-cyan/[0.05] px-3.5 py-2.5 text-[12.5px] leading-5 text-foreground/85 ring-1 ring-inset ring-brand-cyan/15">
          {t.experiences.importPanel.audioNote}
        </p>
      )}
      <PrivacyNote />

      <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-4">
        {busy ? (
          <Button
            variant="ghost"
            onClick={() => {
              stopRef.current = true;
              setStopping(true);
            }}
            disabled={stopping}
          >
            {t.experiences.importPanel.stopRemaining}
          </Button>
        ) : (
          <Button variant="ghost" onClick={back}>
            {rows.some((r) => r.state === "done") ? t.common.close : t.common.cancel}
          </Button>
        )}
        <Button onClick={() => void start()} disabled={busy || ready.length === 0}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} {ready.length > 1 ? t.experiences.importPanel.importN(ready.length) : t.experiences.importPanel.import}
        </Button>
      </div>
    </div>
  );
}

export function PasteImport({ birthDate, onBack, onDone }: { birthDate: string | null; onBack: () => void; onDone: (id: string) => void }) {
  const [text, setText] = useState("");
  const [date, setDate] = useState(todayIso());
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const deferred = useDeferredValue(text);
  const stats = useMemo(() => {
    const lines = deferred.split("\n").filter((l) => l.trim());
    const tagged = lines.filter((l) => /^[\p{L}][\p{L} .'-]{0,30}:\s+\S/u.test(l.trim())).length;
    return { words: deferred.split(/\s+/).filter(Boolean).length, dialogue: lines.length >= 2 && tagged / lines.length >= 0.6 };
  }, [deferred]);

  const saving = useRef(false);

  async function save() {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      onDone(await api.experienceImportText(text, date, time || null));
    } catch (err) {
      setError(toBackendError(err).message);
      setBusy(false);
      saving.current = false;
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <button type="button" onClick={onBack} disabled={busy} aria-label={t.common.back} className="-mt-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          <ArrowLeft className="size-4" />
        </button>
        <div>
          <h2 className="text-[17px] font-semibold tracking-tight text-foreground">{t.experiences.importPanel.pasteTitle}</h2>
          <p className="text-[12.5px] text-muted-foreground">{t.experiences.importPanel.pasteHint}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <DateField label={t.experiences.importPanel.date} value={date} onChange={setDate} min={birthDate ?? undefined} max={todayIso()} disabled={busy} size="sm" />
        <TimeField label={t.experiences.importPanel.startTime} value={time} onChange={setTime} disabled={busy} />
        <span className="text-[12px] text-muted-foreground">{t.experiences.importPanel.timeOptional}</span>
      </div>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} disabled={busy} rows={14} placeholder={t.experiences.importPanel.pastePlaceholder} className="min-h-72 text-[14px] leading-6" aria-label={t.experiences.importPanel.pasteLabel} />
      <div className="flex items-center justify-between gap-3 text-[12px] text-muted-foreground">
        <span className="tabular-nums">{t.experiences.importPanel.words(stats.words)}</span>
        {text.trim() && <span className={cn("inline-flex items-center gap-1.5", stats.dialogue ? "text-success" : "")}>{stats.dialogue ? <Check className="size-3.5" /> : <ClipboardPaste className="size-3.5" />}{stats.dialogue ? t.experiences.importPanel.speakersFound : t.experiences.importPanel.noSpeakers}</span>}
      </div>
      <PrivacyNote />
      {error && <p className="rounded-lg bg-destructive/[0.06] px-3 py-2 text-[12.5px] text-destructive ring-1 ring-inset ring-destructive/25">{error}</p>}
      <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-4">
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          <X /> {t.common.cancel}
        </Button>
        <Button onClick={() => void save()} disabled={busy || !text.trim() || !date}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} {t.common.add}
        </Button>
      </div>
    </div>
  );
}
