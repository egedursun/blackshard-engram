import { createContext, useContext, useState } from "react";
import { ChevronDown, ExternalLink, Globe } from "lucide-react";

import { useUi } from "../i18n";
import { cn } from "../utils";
import { fetched, host, webHits, type StepLike } from "./tool-results";
import { LinkFailed, useOpenLink } from "./open-link";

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
  const t = useUi();
  const [open, setOpen] = useState(false);
  const link = useOpenLink();
  if (!list.length) return null;
  return (
    <div data-sources>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full bg-background/50 px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground ring-1 ring-inset ring-border/60 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Globe className="size-3.5" aria-hidden="true" /> {t.sources.title(list.length)}
        <span className="flex -space-x-1" aria-hidden="true">
          {list.slice(0, 3).map((s) => (
            <span key={s.url} className="grid size-4 place-items-center rounded-full bg-brand-cyan/15 text-[8.5px] font-semibold text-brand-cyan uppercase ring-1 ring-background">
              {host(s.url).slice(0, 1)}
            </span>
          ))}
        </span>
        <ChevronDown className={cn("size-3.5 transition-transform motion-reduce:transition-none", open && "rotate-180")} aria-hidden="true" />
      </button>
      {open && (
        <ul className="mt-2 max-w-xl space-y-1 rounded-xl bg-background/30 p-1.5 ring-1 ring-inset ring-border/60">
          {list.map((s) => (
            <li key={s.url}>
              <a
                data-source
                href={s.url}
                onClick={link.onClick(s.url)}
                target="_blank"
                rel="noopener noreferrer nofollow"
                title={s.url}
                className="group flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="grid size-6 shrink-0 place-items-center rounded-md bg-brand-cyan/10 text-[10.5px] font-semibold text-brand-cyan uppercase ring-1 ring-inset ring-brand-cyan/25" aria-hidden="true">
                  {host(s.url).slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 block text-[12.5px] leading-5 font-medium [overflow-wrap:anywhere] text-foreground/90">{s.title || host(s.url)}</span>
                  <span className="block text-[11px] [overflow-wrap:anywhere] text-muted-foreground">{host(s.url)}</span>
                  <LinkFailed show={link.failed === s.url} className="block" />
                </span>
                <ExternalLink className="size-3.5 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                <span className="sr-only">{t.sources.newTab}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CitationLink({ href, title, children }: { href: string; title: string; children: React.ReactNode }) {
  const link = useOpenLink();
  return (
    <>
    <a
      data-citation
      href={href}
      onClick={link.onClick(href)}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={title ? `${title} · ${host(href)}` : href}
      className="ml-0.5 inline-flex max-w-full translate-y-[-1px] cursor-pointer items-center gap-1 rounded-full bg-brand-cyan/10 px-2 py-px align-baseline text-[12.5px] leading-5 font-medium text-brand-cyan ring-1 ring-inset ring-brand-cyan/25 transition-colors hover:bg-brand-cyan/15 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <Globe className="size-3 shrink-0" aria-hidden="true" />
      <span className="[overflow-wrap:anywhere]">{children}</span>
    </a>
    <LinkFailed show={link.failed === href} className="mr-1" />
    </>
  );
}
