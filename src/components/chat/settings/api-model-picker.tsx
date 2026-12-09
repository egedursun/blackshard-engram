import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Loader2, RefreshCw, Search, Wrench } from "lucide-react";

import { locale, t } from "@/i18n";
import type { ApiModel } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Choice } from "./fields";

const MODEL_PAGE = 100;

export function formatContext(tokens: number | null) {
  if (!tokens) return null;
  return tokens >= 1_000_000 ? `${(tokens / 1_000_000).toLocaleString(locale(), { maximumFractionDigits: 1 })}M` : `${Math.round(tokens / 1000)}K`;
}

export function ApiModelPicker({ models, value, onChange, loading, error, onRefresh }: { models: ApiModel[] | null; value: string; onChange: (id: string) => void; loading: boolean; error: string | null; onRefresh: () => void }) {
  const L = t.chat.settings;
  const [query, setQuery] = useState("");
  const [toolsOnly, setToolsOnly] = useState(true);
  const pinned = useRef(value).current;
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase(locale());
    return (models ?? [])
      .filter((m) => (!toolsOnly || m.tools) && (!q || m.name.toLocaleLowerCase(locale()).includes(q) || m.id.toLowerCase().includes(q)))
      .sort((a, b) => Number(b.id === pinned) - Number(a.id === pinned) || a.name.localeCompare(b.name, locale()));
  }, [models, query, toolsOnly, pinned]);
  const hiddenNoTools = (models ?? []).filter((m) => !m.tools).length;
  const [shown, setShown] = useState(MODEL_PAGE);
  const box = useRef<HTMLDivElement | null>(null);
  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => setShown(MODEL_PAGE), [query, toolsOnly, models]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || shown >= filtered.length) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setShown((n) => n + MODEL_PAGE), { root: box.current, rootMargin: "200px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown, filtered.length]);
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={L.searchModels} className="h-9 pl-8 text-[13px]" aria-label={L.searchModelsLabel} />
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading} aria-label={L.refreshModels} title={L.refreshList}>
          <RefreshCw className={cn(loading && "animate-spin")} />
        </Button>
      </div>
      <div className="flex items-center justify-between gap-3 text-[11.5px] text-muted-foreground">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={toolsOnly} onChange={(e) => setToolsOnly(e.target.checked)} className="size-3.5 accent-[var(--brand-violet)]" />
          {L.toolsOnly}{hiddenNoTools > 0 && toolsOnly ? ` (${L.hidden(hiddenNoTools)})` : ""}
        </label>
        {models && <span className="tabular-nums">{L.modelCount(filtered.length)}</span>}
      </div>
      <div ref={box} className="max-h-[252px] space-y-1.5 overflow-y-auto pr-1 scrollbar-thin" role="listbox" aria-label={L.apiModelsLabel}>
        {loading && !models ? (
          <div className="flex items-center gap-2 px-1 py-4 text-[12.5px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> {L.loadingModels}
          </div>
        ) : error ? (
          <p className="rounded-lg bg-destructive/[0.06] px-3 py-2 text-[12.5px] leading-5 text-destructive ring-1 ring-inset ring-destructive/25">{error}</p>
        ) : filtered.length === 0 ? (
          <p className="px-1 py-4 text-[12.5px] text-muted-foreground">{L.noModelMatch}</p>
        ) : (
          filtered.slice(0, shown).map((m) => (
            <Choice
              key={m.id}
              selected={m.id === value}
              onSelect={() => onChange(m.id)}
              title={m.name}
              note={<span className="font-mono text-[11px]">{m.id}</span>}
              meta={
                <span className="flex shrink-0 items-center gap-1.5">
                  {m.vision && (
                    <span title={L.visionTitle} className="inline-flex items-center gap-1 rounded-md bg-brand-cyan/10 px-1.5 py-0.5 text-[10.5px] font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/20">
                      <Eye className="size-3" /> {L.vision}
                    </span>
                  )}
                  {!m.tools && (
                    <span title={L.noToolsTitle} className="inline-flex items-center gap-1 rounded-md bg-warning/10 px-1.5 py-0.5 text-[10.5px] font-medium text-warning ring-1 ring-inset ring-warning/20">
                      <Wrench className="size-3" /> {L.noTools}
                    </span>
                  )}
                  {formatContext(m.contextLength) && <span className="w-11 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{formatContext(m.contextLength)}</span>}
                </span>
              }
            />
          ))
        )}
        {shown < filtered.length && <div ref={sentinel} className="h-4" aria-hidden="true" />}
      </div>
    </div>
  );
}
