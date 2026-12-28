import { createContext, useContext, useState } from "react";
import { ChevronDown, Globe } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { fetched, host, webHits, type StepLike } from "./tool-results";
import { LinkFailed, useOpenLink } from "./use-open-link";

export type Source = { url: string; title: string };

export type Citations = { cite: ReadonlyMap<string, string>; list: Source[] };

export function sourceKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/$/, "")}${u.search}`;
  } catch {
    return url;
  }
}

export function citationsOf(steps: readonly StepLike[], text: string): Citations {
  const known = new Map<string, Source>();
  const opened = new Set<string>();
  for (const s of steps) {
    if (s.status !== "done") continue;
    for (const hit of webHits(s.name, s.input, s.result)) if (!known.has(sourceKey(hit.url))) known.set(sourceKey(hit.url), { url: hit.url, title: hit.title });
    const page = fetched(s.name, s.input, s.result);
    if (page) {
      const key = sourceKey(page.url);
      known.set(key, { url: page.url, title: page.title ?? known.get(key)?.title ?? "" });
      opened.add(key);
    }
  }
  const linked = new Set<string>();
  for (const match of text.matchAll(/\]\((https?:\/\/[^)\s]+)\)/g)) linked.add(sourceKey(match[1]));
  for (const match of text.matchAll(/<(https?:\/\/[^>\s]+)>/g)) linked.add(sourceKey(match[1]));
  const cite = new Map<string, string>();
  const list: Source[] = [];
  for (const [key, source] of known) {
    if (linked.has(key)) cite.set(key, source.title);
    if (linked.has(key) || opened.has(key)) list.push(source);
  }
  return { cite, list };
}

const NO_CITES: ReadonlyMap<string, string> = new Map();

const CiteContext = createContext<ReadonlyMap<string, string>>(NO_CITES);

export const CiteProvider = CiteContext.Provider;

export function useCites(): ReadonlyMap<string, string> {
  return useContext(CiteContext);
}

export function useCitation(url: string): string | undefined {
  return useContext(CiteContext).get(sourceKey(url));
}

export function Sources({ list }: { list: Source[] }) {
  const L = useUi().sources;
  const [open, setOpen] = useState(false);
  const link = useOpenLink();
  if (!list.length) return null;
  return (
    <div data-sources>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex cursor-pointer items-center gap-1.5 rounded-full bg-background/50 px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground ring-1 ring-inset ring-border/60 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Globe className="size-3.5" /> {L.title(list.length)}
        <span className="flex -space-x-1">
          {list.slice(0, 3).map((s) => (
            <span key={s.url} className="grid size-4 place-items-center rounded-full bg-brand-cyan/15 text-[8.5px] font-semibold text-brand-cyan uppercase ring-1 ring-background">
              {host(s.url).slice(0, 1)}
            </span>
          ))}
        </span>
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ul className="mt-2 max-w-xl space-y-1 rounded-xl bg-background/30 p-1.5 ring-1 ring-inset ring-border/60">
          {list.map((s) => (
            <li key={s.url}>
              <button type="button" data-source onClick={() => link.open(s.url)} title={s.url} className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring">
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-brand-cyan/10 text-[10.5px] font-semibold text-brand-cyan uppercase ring-1 ring-inset ring-brand-cyan/25">{host(s.url).slice(0, 1)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-medium text-foreground/90">{s.title || host(s.url)}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{host(s.url)}</span>
                  <LinkFailed show={link.failed === s.url} className="block" />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
