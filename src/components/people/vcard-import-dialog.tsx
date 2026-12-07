import { useEffect, useMemo, useRef, useState } from "react";
import { Check, FileUp, Loader2, Minus } from "lucide-react";
import type { DragEvent } from "react";

import { api, toBackendError, type VcardCandidate, type VcardPreview, type VcardResult } from "@/lib/api";
import { compareNames, digits, initialOf, matchesQuery, personHaystack } from "@/lib/people";
import { cn } from "@/lib/utils";
import { t } from "@/i18n";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Pagination } from "@/components/ui/pagination";
import { SearchField } from "@/components/ui/search-field";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Text } from "@/components/ui/typography";
import { ShardAvatar } from "@/components/icons";

type Filter = "all" | "new" | "existing";
type Sort = "file" | "name";
const PAGE = 50;

function Box({ state, onToggle, label }: { state: "on" | "off" | "mixed"; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "mixed" ? "mixed" : state === "on"}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "grid size-[18px] shrink-0 cursor-pointer place-items-center rounded-[5px] ring-1 ring-inset outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        state === "off" ? "bg-input ring-border hover:ring-muted-foreground/50" : "bg-brand-violet text-white ring-brand-violet",
      )}
    >
      {state === "on" && <Check className="size-3" strokeWidth={3} />}
      {state === "mixed" && <Minus className="size-3" strokeWidth={3} />}
    </button>
  );
}

function MergeChoice({ asNew, onChange }: { asNew: boolean; onChange: (asNew: boolean) => void }) {
  const V = t.people.vcard;
  const option = (value: boolean, label: string) => (
    <button
      type="button"
      aria-pressed={asNew === value}
      onClick={(e) => {
        e.stopPropagation();
        onChange(value);
      }}
      className={cn(
        "cursor-pointer rounded-md px-2 py-1 text-[11.5px] font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        asNew === value ? "bg-background text-foreground shadow-sm ring-1 ring-inset ring-border" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
  return (
    <span role="group" aria-label={V.mergeChoice} className="inline-flex items-center gap-0.5 rounded-lg bg-muted/60 p-0.5">
      {option(false, V.mergeUpdate)}
      {option(true, V.mergeAsNew)}
    </span>
  );
}

function Row({ c, checked, asNew, onToggle, onMode }: { c: VcardCandidate; checked: boolean; asNew: boolean; onToggle: () => void; onMode: (asNew: boolean) => void }) {
  const V = t.people.vcard;
  const first = c.person.contacts.find((x) => x.kind === "phone") ?? c.person.contacts.find((x) => x.kind === "email");
  const work = [c.person.title, c.person.organization].filter(Boolean).join(" · ");
  return (
    <li>
      <div
        role="presentation"
        onClick={onToggle}
        className={cn("flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 transition-colors", checked ? "bg-brand-violet/[0.07] ring-1 ring-inset ring-brand-violet/20" : "hover:bg-accent/40")}
      >
        <span onClick={(e) => e.stopPropagation()}>
          <Box state={checked ? "on" : "off"} onToggle={onToggle} label={c.person.name} />
        </span>
        {c.thumbnail ? (
          <img src={c.thumbnail} alt="" className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-inset ring-white/10" />
        ) : (
          <ShardAvatar seed={`${c.index}:${c.person.name}`} initial={initialOf(c.person.name)} className="size-9 rounded-lg text-[12px]" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium text-foreground">{c.person.name}</span>
          <span className="block truncate text-[12px] text-muted-foreground">{[work || null, first?.value ?? null].filter(Boolean).join(" · ") || "—"}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {c.person.dates.length > 0 && <Badge variant="outline">{V.dates(c.person.dates.length)}</Badge>}
          {c.existing && (
            <Badge variant="warning" title={V.mergeHint}>
              {V.exists(c.existing.name)}
            </Badge>
          )}
          {c.existing && checked && <MergeChoice asNew={asNew} onChange={onMode} />}
        </span>
      </div>
    </li>
  );
}

export function VcardImportDialog({ open, onOpenChange, onImported }: { open: boolean; onOpenChange: (open: boolean) => void; onImported: (result: VcardResult) => void }) {
  const V = t.people.vcard;
  const [preview, setPreview] = useState<VcardPreview | null>(null);
  const [reading, setReading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VcardResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [asNew, setAsNew] = useState<Set<number>>(new Set());
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = preview && !result ? preview.token : null;
  useEffect(() => () => void (tokenRef.current && api.vcardDiscard(tokenRef.current).catch(() => undefined)), []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("file");
  const [page, setPage] = useState(1);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const files = (e: DragEvent<HTMLElement>) => e.dataTransfer.types.includes("Files");

  useEffect(() => {
    if (open) return;
    if (preview && !result) void api.vcardDiscard(preview.token).catch(() => undefined);
    setPreview(null);
    setResult(null);
    setError(null);
    setSelected(new Set());
    setAsNew(new Set());
    setQuery("");
    setFilter("all");
    setSort("file");
    setPage(1);
  }, [open]);

  const index = useMemo(() => (preview?.candidates ?? []).map((c) => ({ c, hay: personHaystack(c.person), num: c.person.contacts.map((x) => digits(x.value)).join(" ") })), [preview]);
  const counts = useMemo(() => {
    const existing = index.filter((x) => x.c.existing).length;
    return { all: index.length, new: index.length - existing, existing };
  }, [index]);
  const visible = useMemo(() => {
    const found = index.filter((x) => (filter === "all" || (filter === "new") === !x.c.existing) && matchesQuery(x.hay, x.num, query)).map((x) => x.c);
    return sort === "name" ? [...found].sort((a, b) => compareNames(a.person.name, b.person.name)) : found;
  }, [index, filter, query, sort]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE));
  const current = Math.min(page, pageCount);
  const shown = visible.slice((current - 1) * PAGE, current * PAGE);
  const visibleSelected = visible.filter((c) => selected.has(c.index)).length;
  const headState = visibleSelected === 0 ? "off" : visibleSelected === visible.length ? "on" : "mixed";

  useEffect(() => {
    setPage(1);
  }, [query, filter, sort]);

  async function read(file: File | undefined) {
    if (!file) return;
    setReading(true);
    setError(null);
    try {
      const next = await api.vcardRead(file);
      setPreview(next);
      setSelected(new Set(next.candidates.filter((c) => !c.existing).map((c) => c.index)));
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setReading(false);
    }
  }

  function toggle(i: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function toggleVisible() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (headState === "on") visible.forEach((c) => next.delete(c.index));
      else visible.forEach((c) => next.add(c.index));
      return next;
    });
  }

  async function run() {
    if (!preview || selected.size === 0) return;
    setImporting(true);
    setError(null);
    try {
      const byIndex = new Map(preview.candidates.map((c) => [c.index, c]));
      const picks = [...selected].sort((a, b) => a - b).map((index) => ({ index, mergeInto: asNew.has(index) ? null : (byIndex.get(index)?.existing?.id ?? null) }));
      const done = await api.vcardImport(preview.token, picks);
      setResult(done);
      onImported(done);
    } catch (err) {
      setError(toBackendError(err).message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !importing && onOpenChange(next)}>
      <DialogContent className={preview && !result ? "w-[min(96vw,60rem)]" : "w-[min(94vw,40rem)]"}>
        <DialogHeader>
          <DialogTitle>{V.title}</DialogTitle>
          <DialogDescription>{V.description}</DialogDescription>
        </DialogHeader>
        {preview && !result && (
          <div className="space-y-3 border-b border-border/70 px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <SearchField value={query} onChange={setQuery} placeholder={V.search} label={V.search} className="min-w-56 flex-1" />
              <Select aria-label={t.people.list.sortLabel} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-9 w-48">
                {(["file", "name"] as const).map((k) => (
                  <option key={k} value={k}>
                    {V.sorts[k]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmented
                label={t.people.list.filterLabel}
                value={filter}
                onChange={setFilter}
                options={(["all", "new", "existing"] as const).map((k) => ({ value: k, label: V.filters[k], count: counts[k] }))}
              />
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                  <Box state={headState} onToggle={toggleVisible} label={headState === "on" ? V.selectNone : V.selectAll} />
                  <button type="button" onClick={toggleVisible} className="cursor-pointer outline-none hover:text-foreground focus-visible:underline" disabled={visible.length === 0}>
                    {headState === "on" ? V.selectNone : V.selectAll}
                  </button>
                </span>
                <Text variant="caption" className="tabular-nums" aria-live="polite">
                  {V.selected(selected.size, counts.all)}
                </Text>
              </div>
            </div>
          </div>
        )}
        <DialogBody className={cn(preview && !result && "min-h-72")}>
          <div ref={listRef}>
            {error && (
              <Alert tone="destructive" onDismiss={() => setError(null)} className="mb-4">
                {error}
              </Alert>
            )}
            {result ? (
              <div className="grid place-items-center gap-3 py-12 text-center">
                <span className="grid size-12 place-items-center rounded-full bg-success/10 text-success ring-1 ring-inset ring-success/30">
                  <Check className="size-6" />
                </span>
                <Text variant="h3">{V.done(result.created, result.merged, result.photos)}</Text>
                {result.failed > 0 && <Text variant="small">{V.failed(result.failed)}</Text>}
              </div>
            ) : !preview ? (
              <div className="space-y-6">
                <input ref={fileRef} type="file" accept=".vcf,.vcard,text/vcard,text/x-vcard" className="hidden" onChange={(e) => void read(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={reading}
                  onDragEnter={(e) => {
                    if (!files(e)) return;
                    e.preventDefault();
                    depth.current += 1;
                    setDragging(true);
                  }}
                  onDragOver={(e) => files(e) && e.preventDefault()}
                  onDragLeave={(e) => {
                    if (!files(e)) return;
                    depth.current = Math.max(0, depth.current - 1);
                    if (depth.current === 0) setDragging(false);
                  }}
                  onDrop={(e) => {
                    if (!files(e)) return;
                    e.preventDefault();
                    depth.current = 0;
                    setDragging(false);
                    void read(e.dataTransfer.files[0]);
                  }}
                  className={cn(
                    "flex w-full cursor-pointer flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-10 text-center outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-wait",
                    dragging ? "border-brand-violet bg-brand-violet/10" : "border-border bg-card/30 hover:border-brand-violet/50 hover:bg-brand-violet/[0.05]",
                  )}
                >
                  <span className="grid size-12 place-items-center rounded-2xl bg-brand-violet/12 text-brand-lavender ring-1 ring-inset ring-brand-violet/25">
                    {reading ? <Loader2 className="size-5 animate-spin" /> : <FileUp className="size-5" />}
                  </span>
                  <span className="space-y-1">
                    <span className="block text-[15px] font-medium text-foreground">{reading ? V.reading : V.drop}</span>
                    <span className="block text-[12.5px] text-muted-foreground">{V.dropHint}</span>
                  </span>
                </button>
                <div className="space-y-3">
                  <Text variant="caption" className="font-medium text-foreground/80">
                    {V.howTitle}
                  </Text>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(["iphone", "android", "google", "mac"] as const).map((k) => (
                      <div key={k} className="rounded-xl bg-card/40 px-3.5 py-3 ring-1 ring-inset ring-border/70">
                        <p className="text-[13px] font-medium text-foreground">{V.how[k].title}</p>
                        <p className="mt-0.5 text-[12.5px] leading-5 text-muted-foreground">{V.how[k].body}</p>
                      </div>
                    ))}
                  </div>
                  <Text variant="caption">{V.howNote}</Text>
                </div>
              </div>
            ) : visible.length === 0 ? (
              <Text variant="small" className="py-12 text-center">
                {t.people.list.noMatches}
              </Text>
            ) : (
              <ul className="space-y-1">
                {shown.map((c) => (
                  <Row
                    key={c.index}
                    c={c}
                    checked={selected.has(c.index)}
                    asNew={asNew.has(c.index)}
                    onToggle={() => toggle(c.index)}
                    onMode={(value) =>
                      setAsNew((prev) => {
                        const next = new Set(prev);
                        if (value) next.add(c.index);
                        else next.delete(c.index);
                        return next;
                      })
                    }
                  />
                ))}
              </ul>
            )}
          </div>
        </DialogBody>
        {(preview || result) && (
        <DialogFooter>
          {preview && !result ? (
            <Pagination
              page={current}
              pageCount={pageCount}
              onPageChange={(next) => {
                setPage(next);
                listRef.current?.parentElement?.scrollTo({ top: 0 });
              }}
            />
          ) : (
            <span />
          )}
          <div className="ml-auto flex items-center gap-2">
            {result ? (
              <Button onClick={() => onOpenChange(false)}>{t.common.close}</Button>
            ) : (
              <>
                <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={importing}>
                  {V.cancel}
                </Button>
                {preview && (
                  <Button onClick={() => void run()} disabled={importing || selected.size === 0}>
                    {importing ? <Loader2 className="animate-spin" /> : null} {importing ? V.importing : V.import(selected.size)}
                  </Button>
                )}
              </>
            )}
          </div>
        </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
