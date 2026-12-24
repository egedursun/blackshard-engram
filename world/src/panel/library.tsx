import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, ExternalLink, FileText, Folder, Library, ListX, Loader2, MessageSquare, X } from "lucide-react";

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { InlineError } from "../ui/inline-error";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { useUi } from "../ui/i18n";
import { LoadError, LoadNotice } from "../ui/load-error";
import { NoResults } from "../ui/no-results";
import { SearchField } from "../ui/search-field";
import { Segmented } from "../ui/segmented";
import { Delayed, ListSkeleton } from "../ui/skeleton";
import { cn } from "../ui/utils";
import { ArtifactSourceProvider, ArtifactViewer, KindIcon, sourceFormat, type Artifact, type ArtifactSource } from "../ui/chat/artifact";
import { IconButton } from "../ui/chat/controls";
import { ChatImage, formatClock, MediaProvider, SongCard } from "../ui/chat/media";
import { artifactUrl } from "./client";
import { nameOf } from "./engram";
import { useController, usePanel } from "./hooks";
import { controls, editing } from "./controls-api";
import { listMade, madeFileUrl, madeSource, madeWhere, problemOf, sayProblem, type MadeArtifact, type MadeDrawing, type MadeKind, type MadeSong, type MadeWritten, type Problem } from "./library-api";

const WORDS = {
  tr: {
    button: "Yapıtlar",
    title: "Yapıtlar",
    hint: "Ajanının senin için ürettiği her şey",
    tabs: "Yapıt türü",
    artifacts: "Yazdıkları",
    drawings: "Çizimleri",
    songs: "Şarkıları",
    written: "Dosyaları",
    search: "Yapıtlarda ara",
    empty: {
      artifacts: "Ajanın senin için bir mektup, liste ya da hikâye yazdığında burada birikir.",
      drawings: "Ajanın senin için bir şey çizdiğinde burada birikir.",
      songs: "Ajanın senin için bir şarkı yaptığında burada birikir.",
      written: "Ajanın bu evrenden bilgisayarında bir dosya yazdığında burada birikir.",
    },
    forget: "Listeden kaldır",
    forgetNamed: (title: string) => `Listeden kaldır: ${title}`,
    forgetTitle: "Listeden kaldırılsın mı?",
    forgetBody: "Yalnızca bu listeden kalkar; dosyanın kendisi bilgisayarında olduğu gibi kalır.",
    keep: "Vazgeç",
    where: "Yeri",
    sizeLabel: "Boyut",
    updated: "Son değişiklik",
    folder: "Klasör",
    missing: "Bu dosya artık bilgisayarında bu yolda yok; taşınmış ya da silinmiş olabilir.",
    noun: { one: "yapıt", other: "yapıt" },
    loadError: "Yapıtlar okunamadı",
    searchError: "Arama yapılamadı",
    moreError: "Devamı okunamadı",
    more: "Daha fazla göster",
    loading: "Yükleniyor…",
    open: "Aç",
    openNamed: (title: string) => `Aç: ${title}`,
    copy: "Kopyala",
    copyNamed: (title: string) => `Kopyala: ${title}`,
    copied: "Kopyalandı",
    copyFailed: "Kopyalanamadı",
    goToChat: "Sohbete git",
    goToChatNamed: (title: string) => `Sohbete git: ${title}`,
    finding: "Sohbet aranıyor…",
    noChat: "Yapıldığı sohbet artık burada yok.",
    chatFailed: "Sohbet bulunamadı, yeniden dene.",
    version: (v: number) => `Sürüm ${v}`,
    size: (w: number, h: number) => `${w} × ${h}`,
    bpm: (n: number) => `${n} BPM`,
  },
  en: {
    button: "Made",
    title: "Made",
    hint: "Everything your agent has made for you",
    tabs: "Kind of work",
    artifacts: "Writing",
    drawings: "Drawings",
    songs: "Songs",
    written: "Files",
    search: "Search what it made",
    empty: {
      artifacts: "When your agent writes you a letter, a list or a story, it gathers here.",
      drawings: "When your agent draws something for you, it gathers here.",
      songs: "When your agent makes you a song, it gathers here.",
      written: "When your agent writes a file on your computer from this world, it gathers here.",
    },
    forget: "Remove from list",
    forgetNamed: (title: string) => `Remove ${title} from the list`,
    forgetTitle: "Remove from the list?",
    forgetBody: "It only leaves this list; the file itself stays on your computer as it is.",
    keep: "Keep it",
    where: "Location",
    sizeLabel: "Size",
    updated: "Last changed",
    folder: "Folder",
    missing: "This file is no longer at this path on your computer; it may have been moved or deleted.",
    noun: { one: "piece", other: "pieces" },
    loadError: "Couldn't read what it made",
    searchError: "Couldn't search",
    moreError: "Couldn't read the rest",
    more: "Show more",
    loading: "Loading…",
    open: "Open",
    openNamed: (title: string) => `Open ${title}`,
    copy: "Copy",
    copyNamed: (title: string) => `Copy ${title}`,
    copied: "Copied",
    copyFailed: "Couldn't copy",
    goToChat: "Go to chat",
    goToChatNamed: (title: string) => `Go to the chat of ${title}`,
    finding: "Finding the chat…",
    noChat: "The chat it was made in is no longer here.",
    chatFailed: "Couldn't find the chat, try again.",
    version: (v: number) => `Version ${v}`,
    size: (w: number, h: number) => `${w} × ${h}`,
    bpm: (n: number) => `${n} BPM`,
  },
};

type Words = (typeof WORDS)["tr"];

const KINDS: MadeKind[] = ["artifacts", "drawings", "songs", "written"];

const PAGE = 40;

const DEBOUNCE_MS = 200;

type Row = MadeArtifact | MadeDrawing | MadeSong | MadeWritten;

type Shelf = { rows: Row[] | null; total: number | null; next: number | null; error: Problem | null; moreError: Problem | null; busy: boolean; query: string };

const BLANK: Shelf = { rows: null, total: null, next: null, error: null, moreError: null, busy: false, query: "" };

function sourceFor(lang: "tr" | "en"): ArtifactSource {
  return {
    latest: (id, format) => madeSource(artifactUrl(id, format)),
    exportUrl: (id, format) => artifactUrl(id, format, true),
    ...editing(lang),
  };
}

export function bytesText(n: number, lang: "tr" | "en"): string {
  const locale = lang === "tr" ? "tr-TR" : "en-GB";
  const units = ["B", "KB", "MB", "GB"];
  let value = n;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toLocaleString(locale, { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

const NAMED = {
  tr: (name: string) => ({
    hint: `${name} senin için ne ürettiyse burada`,
    empty: {
      artifacts: `${name} senin için bir mektup, liste ya da hikâye yazdığında burada birikir.`,
      drawings: `${name} senin için bir şey çizdiğinde burada birikir.`,
      songs: `${name} senin için bir şarkı yaptığında burada birikir.`,
      written: `${name} bu evrenden bilgisayarında bir dosya yazdığında burada birikir.`,
    },
  }),
  en: (name: string) => ({
    hint: `Everything ${name} has made for you`,
    empty: {
      artifacts: `When ${name} writes you a letter, a list or a story, it gathers here.`,
      drawings: `When ${name} draws something for you, it gathers here.`,
      songs: `When ${name} makes you a song, it gathers here.`,
      written: `When ${name} writes a file on your computer from this world, it gathers here.`,
    },
  }),
};

function useWords(): Words {
  const lang = usePanel((p) => p.ui.lang);
  const name = usePanel(nameOf);
  return useMemo(() => {
    const base = WORDS[lang] ?? WORDS.en;
    return name ? { ...base, ...NAMED[lang === "tr" ? "tr" : "en"](name) } : base;
  }, [lang, name]);
}

function useLangCode(): "tr" | "en" {
  return usePanel((p) => p.ui.lang);
}

function relative(lang: "tr" | "en", at: number): string {
  if (!at) return "";
  const rtf = new Intl.RelativeTimeFormat(lang === "tr" ? "tr-TR" : "en-GB", { numeric: "auto", style: "short" });
  const s = Math.round((at - Date.now()) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 7 * 86_400) return rtf.format(Math.round(s / 86_400), "day");
  return new Date(at).toLocaleDateString(lang === "tr" ? "tr-TR" : "en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function LibraryButton() {
  const w = useWords();
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton label={w.button} onClick={() => setOpen(true)} active={open} className="size-8">
        <Library className="size-4" aria-hidden="true" />
      </IconButton>
      {open && <LibraryDialog open={open} onClose={() => setOpen(false)} />}
    </>
  );
}

export function LibraryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const w = useWords();
  const lang = useLangCode();
  const [tab, setTab] = useState<MadeKind>("artifacts");
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [shelves, setShelves] = useState<Record<MadeKind, Shelf>>({ artifacts: BLANK, drawings: BLANK, songs: BLANK, written: BLANK });
  const asked = useRef(query);
  asked.current = query;

  const put = useCallback((kind: MadeKind, change: (s: Shelf) => Shelf) => setShelves((all) => ({ ...all, [kind]: change(all[kind]) })), []);

  useEffect(() => {
    if (!open) return;
    let live = true;
    const wanted = query;
    const handle = window.setTimeout(
      () => {
        for (const kind of KINDS) {
          listMade(kind, 0, PAGE, wanted).then(
            (page) => live && put(kind, () => ({ ...BLANK, rows: page.items, total: page.total, next: page.next_offset, query: wanted })),
            (err) => live && put(kind, () => ({ ...BLANK, error: problemOf(err), query: wanted })),
          );
        }
      },
      wanted.trim() ? DEBOUNCE_MS : 0,
    );
    return () => {
      live = false;
      window.clearTimeout(handle);
    };
  }, [open, query, attempt, put]);

  const more = useCallback(
    (kind: MadeKind) => {
      const shelf = shelves[kind];
      if (shelf.busy || shelf.next === null) return;
      const wanted = shelf.query;
      put(kind, (s) => ({ ...s, busy: true, moreError: null }));
      listMade(kind, shelf.next, PAGE, wanted).then(
        (page) => {
          if (asked.current !== wanted) return;
          put(kind, (s) => {
            const old = s.rows ?? [];
            const merged = [...old, ...page.items.filter((i) => !old.some((o) => o.id === i.id))];
            return { ...s, rows: merged, total: page.total, next: page.next_offset, busy: false };
          });
        },
        (err) => {
          if (asked.current !== wanted) return;
          put(kind, (s) => ({ ...s, busy: false, moreError: problemOf(err) }));
        },
      );
    },
    [shelves, put],
  );

  const retry = () => {
    setShelves((all) => {
      const next = { ...all };
      for (const kind of KINDS) if (next[kind].error) next[kind] = { ...next[kind], error: null };
      return next;
    });
    setAttempt((n) => n + 1);
  };

  const drop = useCallback((kind: MadeKind, id: string) => put(kind, (s) => ({ ...s, rows: (s.rows ?? []).filter((r) => r.id !== id), total: s.total === null ? null : Math.max(0, s.total - 1) })), [put]);
  const shelf = shelves[tab];
  const options = KINDS.map((kind) => ({ value: kind, label: w[kind], count: shelves[kind].total ?? undefined }));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[min(94vw,44rem)]">
        <div data-library className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="flex items-start gap-3 space-y-0">
            <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-brand-violet/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
              <Library className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle>{w.title}</DialogTitle>
              <DialogDescription>{w.hint}</DialogDescription>
            </div>
          </DialogHeader>
          <div className="space-y-3 border-b border-border/60 px-6 pt-4 pb-3 max-md:px-4">
            <Segmented<MadeKind> value={tab} onChange={setTab} label={w.tabs} options={options} fill />
            <SearchField value={query} onChange={setQuery} placeholder={w.search} label={w.search} />
          </div>
          <div data-library-list={tab} className="min-h-0 flex-1 overflow-y-auto px-3 py-3 scrollbar-thin max-md:px-2">
            {shelf.error && shelf.rows === null ? (
              <div data-library-error>
                <LoadError compact title={shelf.query.trim() ? w.searchError : w.loadError} hint={sayProblem(shelf.error, lang)} onRetry={retry} />
              </div>
            ) : shelf.rows === null ? (
              <Delayed>
                <ListSkeleton rows={5} lines={2} lead className="px-1 pt-1" />
              </Delayed>
            ) : shelf.rows.length === 0 && shelf.query.trim() ? (
              <NoResults compact noun={w.noun} onClear={() => setQuery("")} className="py-14" />
            ) : shelf.rows.length === 0 ? (
              <p role="status" data-library-empty className="mx-auto max-w-[340px] px-2 py-14 text-center text-[13px] leading-relaxed text-muted-foreground">
                {w.empty[tab]}
              </p>
            ) : (
              <MediaProvider>
                <ul className="space-y-1">
                  {shelf.rows.map((row) =>
                    tab === "artifacts" ? (
                      <ArtifactRow key={row.id} item={row as MadeArtifact} onGone={onClose} onDeleted={() => drop("artifacts", row.id)} />
                    ) : tab === "written" ? (
                      <WrittenRow key={row.id} item={row as MadeWritten} onForgot={() => drop("written", row.id)} />
                    ) : tab === "drawings" ? (
                      <DrawingRow key={row.id} item={row as MadeDrawing} onGone={onClose} />
                    ) : (
                      <SongRow key={row.id} item={row as MadeSong} onGone={onClose} />
                    ),
                  )}
                </ul>
                {shelf.moreError && <LoadNotice className="mx-2 mt-3" title={w.moreError} detail={sayProblem(shelf.moreError, lang)} onRetry={() => more(tab)} />}
                {shelf.next !== null && (
                  <div className="flex justify-center pt-3 pb-1">
                    <Button data-library-more variant="outline" size="sm" disabled={shelf.busy} onClick={() => more(tab)}>
                      {shelf.busy && <Loader2 className="animate-spin" aria-hidden="true" />} {shelf.busy ? w.loading : w.more}
                    </Button>
                  </div>
                )}
              </MediaProvider>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GoToChat({ id, title, onGone }: { id: string; title: string; onGone: () => void }) {
  const w = useWords();
  const c = useController();
  const [state, setState] = useState<"idle" | "finding" | "none" | "failed">("idle");
  const go = () => {
    setState("finding");
    madeWhere(id).then(
      (found) => {
        if (found.conversation_id === null) {
          setState("none");
          return;
        }
        setState("idle");
        onGone();
        void c.select(found.conversation_id);
      },
      () => setState("failed"),
    );
  };
  const note = state === "none" ? w.noChat : state === "failed" ? w.chatFailed : null;
  return (
    <>
      <Button data-library-chat variant="ghost" size="sm" disabled={state === "finding" || state === "none"} onClick={go} aria-label={w.goToChatNamed(title)} title={note ?? undefined}>
        {state === "finding" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <MessageSquare aria-hidden="true" />} {w.goToChat}
      </Button>
      <span role="status" className={cn("basis-full text-[11.5px]", state === "failed" ? "text-destructive" : "text-muted-foreground", !note && state !== "finding" && "sr-only")}>
        {state === "finding" ? <span className="sr-only">{w.finding}</span> : note}
      </span>
    </>
  );
}

function CopySource({ item }: { item: MadeArtifact }) {
  const w = useWords();
  const [state, setState] = useState<"idle" | "busy" | "copied" | "failed">("idle");
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  const show = (next: "copied" | "failed") => {
    setState(next);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 1400);
  };
  const copy = () => {
    setState("busy");
    madeSource(artifactUrl(item.id, sourceFormat(item.kind, item.language)))
      .then((text) => navigator.clipboard.writeText(text))
      .then(
        () => show("copied"),
        () => show("failed"),
      );
  };
  return (
    <Button data-library-copy variant="ghost" size="sm" disabled={state === "busy"} onClick={copy} aria-label={w.copyNamed(item.title)} aria-live="polite">
      {state === "copied" ? <Check className="text-success" aria-hidden="true" /> : state === "failed" ? <X className="text-destructive" aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {state === "copied" ? w.copied : state === "failed" ? w.copyFailed : w.copy}
    </Button>
  );
}

function ArtifactRow({ item, onGone, onDeleted }: { item: MadeArtifact; onGone: () => void; onDeleted: () => void }) {
  const w = useWords();
  const t = useUi();
  const lang = useLangCode();
  const [open, setOpen] = useState(false);
  const source = useMemo(() => sourceFor(lang), [lang]);
  const artifact = useMemo<Artifact>(() => ({ id: item.id, title: item.title, kind: item.kind, content: null, language: item.language, version: item.version, op: null, at: item.updated_at || null }), [item]);
  const meta = [t.artifacts.kinds[item.kind] ?? item.kind, item.kind === "code" ? item.language : null, item.lines !== null ? t.artifacts.lines(item.lines) : null, w.version(item.version), relative(lang, item.updated_at)].filter(Boolean).join(" · ");
  return (
    <li data-library-row="artifact" className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-accent/30">
      <KindIcon kind={item.kind} className="mt-0.5 size-9" />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{item.title}</p>
        <p className="mt-0.5 text-[11.5px] text-muted-foreground tabular-nums [overflow-wrap:anywhere]">{meta}</p>
        <div className="mt-1.5 -ml-2 flex flex-wrap items-center gap-1">
          <Button data-library-open variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={w.openNamed(item.title)}>
            <ExternalLink aria-hidden="true" /> {w.open}
          </Button>
          <CopySource item={item} />
          <GoToChat id={item.id} title={item.title} onGone={onGone} />
        </div>
      </div>
      {open && (
        <ArtifactSourceProvider value={source}>
          <ArtifactViewer artifact={artifact} open={open} editable={item.own === true} onDeleted={onDeleted} onClose={() => setOpen(false)} />
        </ArtifactSourceProvider>
      )}
    </li>
  );
}

function DrawingRow({ item, onGone }: { item: MadeDrawing; onGone: () => void }) {
  const w = useWords();
  const lang = useLangCode();
  const meta = [item.width && item.height ? w.size(item.width, item.height) : null, relative(lang, item.created_at)].filter(Boolean).join(" · ");
  return (
    <li data-library-row="drawing" className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-accent/30">
      <ChatImage id={`made-${item.id}`} url={madeFileUrl(item.id, "png")} name={item.title} className="size-16 shrink-0" imageClassName="size-16 max-h-16 object-cover" />
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{item.title}</p>
        {item.prompt && item.prompt !== item.title && (
          <p title={item.prompt} className="mt-0.5 line-clamp-2 text-[12px] leading-[18px] text-foreground/70 [overflow-wrap:anywhere]">
            {item.prompt}
          </p>
        )}
        <p className="mt-0.5 text-[11.5px] text-muted-foreground tabular-nums">{meta}</p>
        <div className="mt-1 -ml-2 flex flex-wrap items-center gap-1">
          <GoToChat id={item.id} title={item.title} onGone={onGone} />
        </div>
      </div>
    </li>
  );
}

function SongRow({ item, onGone }: { item: MadeSong; onGone: () => void }) {
  const w = useWords();
  const lang = useLangCode();
  const meta = [item.duration_ms ? formatClock(item.duration_ms / 1000) : null, item.bpm ? w.bpm(item.bpm) : null, item.key, relative(lang, item.created_at)].filter(Boolean).join(" · ");
  return (
    <li data-library-row="song" className="rounded-xl px-2.5 py-2 transition-colors hover:bg-accent/30">
      <SongCard url={madeFileUrl(item.id, "mp3")} name={`${item.title}.mp3`} seconds={item.duration_ms ? item.duration_ms / 1000 : undefined} />
      <div className="-mt-1.5 space-y-0.5 px-1">
        {item.style && (
          <p title={item.style} className="line-clamp-2 text-[12px] leading-[18px] text-foreground/70 [overflow-wrap:anywhere]">
            {item.style}
          </p>
        )}
        <p className="text-[11.5px] text-muted-foreground tabular-nums">{meta}</p>
        <div className="-ml-2 flex flex-wrap items-center gap-1">
          <GoToChat id={item.id} title={item.title} onGone={onGone} />
        </div>
      </div>
    </li>
  );
}

function WrittenRow({ item, onForgot }: { item: MadeWritten; onForgot: () => void }) {
  const w = useWords();
  const lang = useLangCode();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const Icon = item.folder ? Folder : FileText;
  const facts: [string, string][] = [[w.where, item.path]];
  if (!item.missing && !item.folder) facts.push([w.sizeLabel, bytesText(item.bytes, lang)]);
  if (item.updated_at) facts.push([w.updated, relative(lang, item.updated_at)]);
  const forget = () => {
    setBusy(true);
    setError(null);
    controls.forget(item.id).then(
      () => {
        setBusy(false);
        setAsking(false);
        onForgot();
      },
      (err) => {
        setBusy(false);
        setAsking(false);
        setError(sayProblem(problemOf(err), lang));
      },
    );
  };
  return (
    <li data-library-row="written" data-written-missing={item.missing || undefined} className="flex items-start gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-accent/30">
      <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand-violet/25 to-brand-cyan/15 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
        <Icon className="size-[55%]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{item.title}</p>
        {item.folder && <p className="text-[11.5px] text-muted-foreground">{w.folder}</p>}
        <dl data-written-facts className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5 text-[12px]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className={cn("[overflow-wrap:anywhere] text-foreground/85", label === w.where && "font-mono text-[11.5px]")}>{value}</dd>
            </div>
          ))}
        </dl>
        {item.missing && <p className="mt-1 text-[12px] text-warning">{w.missing}</p>}
        <div className="mt-1.5 -ml-2 flex flex-wrap items-center gap-1">
          <Button data-written-forget variant="ghost" size="sm" onClick={() => setAsking(true)} aria-label={w.forgetNamed(item.title)}>
            <ListX aria-hidden="true" /> {w.forget}
          </Button>
        </div>
        <InlineError message={error} className="mt-1" />
      </div>
      <AlertDialog open={asking} onOpenChange={(o) => !busy && setAsking(o)}>
        <AlertDialogContent data-written-forget-dialog>
          <AlertDialogHeader>
            <AlertDialogTitle>{w.forgetTitle}</AlertDialogTitle>
            <AlertDialogDescription>{w.forgetBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{w.keep}</AlertDialogCancel>
            <AlertDialogAction
              data-written-forget-confirm
              disabled={busy}
              onClick={(e) => {
                e.preventDefault();
                forget();
              }}
            >
              {busy && <Loader2 className="animate-spin" aria-hidden="true" />} {w.forget}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
