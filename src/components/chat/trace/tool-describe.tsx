import type { ReactNode } from "react";
import { BookOpenText, Database, Eye, FileSearch, FileText, Globe, ImageIcon, ListTree, Plug, Search } from "lucide-react";

import { locale, t } from "@/i18n";
import type { ChatToolBlock } from "@/lib/api";
import { formatInteger } from "@/lib/format";
import type { ToolLabel } from "@/lib/use-tools";
import { host, type Hit, type Passage, type PhotoHit, type WebHit } from "@/components/chat/trace/tool-results";

export interface ToolDetails {
  queries: string[];
  hits: Hit[];
  photos: PhotoHit[];
  web: WebHit[];
  page: { url: string; title: string | null; total: number | null } | null;
  found: Passage[];
}

export function kindLabel(kind: string): string {
  return (t.chat.toolCard.kinds as Record<string, string>)[kind] ?? kind;
}

function serviceParts(name: string, label: ToolLabel | null | undefined): { server: string; tool: string } | null {
  if (label && !label.builtin) return { server: label.server, tool: label.title };
  const at = name.indexOf("__");
  if (at <= 0) return null;
  const slug = name.slice(0, at).replace(/_/g, " ");
  return { server: slug.charAt(0).toLocaleUpperCase(locale()) + slug.slice(1), tool: name.slice(at + 2).replace(/_/g, " ") };
}

export function tone(name: string): string {
  if (name === "web_search" || name === "web_fetch") return "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25";
  if (name.startsWith("doc_")) return "bg-warning/10 text-warning ring-warning/25";
  if (name.includes("__")) return "bg-brand-pink/12 text-brand-pink ring-brand-pink/25";
  return "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25";
}

export function describe(block: ChatToolBlock, details: ToolDetails, label: ToolLabel | null | undefined): { icon: ReactNode; title: string } {
  const { hits, photos, queries, web, page, found } = details;
  const L = t.chat.toolCard;
  const running = block.status === "running";
  const failed = block.status === "error";
  const done = (base: string, extra?: string | null) => (failed ? L.failed(base) : extra ? `${base} · ${extra}` : base);
  switch (block.name) {
    case "web_search": {
      const count = web.length;
      return { icon: <Globe className="size-3.5" />, title: running ? L.searchingWeb : done(L.searchedWeb, count ? L.results(count) : null) };
    }
    case "web_fetch": {
      const where = page ? (page.title ?? host(page.url)) : null;
      return { icon: <Globe className="size-3.5" />, title: running ? `${L.readingPage}${page ? ` · ${host(page.url)}` : ""}` : done(L.readPage, where) };
    }
    case "doc_outline":
      return { icon: <ListTree className="size-3.5" />, title: running ? L.outlining : done(L.outlined) };
    case "doc_search": {
      const count = found.length;
      return { icon: <FileSearch className="size-3.5" />, title: running ? L.docSearching : done(L.docSearched, count ? L.sections(count) : null) };
    }
    case "doc_read": {
      const input = block.input as { offset?: number; length?: number } | null;
      const from = Number(input?.offset ?? 0);
      return { icon: <FileText className="size-3.5" />, title: running ? L.docReading : done(L.docRead, from > 0 ? L.fromChar(formatInteger(from)) : null) };
    }
    case "IndexMappingTool":
      return { icon: <ListTree className="size-3.5" />, title: running ? L.mapping : done(L.mapped) };
    case "ListIndexTool":
      return { icon: <Database className="size-3.5" />, title: running ? L.listingIndexes : done(L.listedIndexes) };
    case "CountTool":
      return { icon: <Database className="size-3.5" />, title: running ? L.counting : done(L.counted) };
    case "ExplainTool":
      return { icon: <Database className="size-3.5" />, title: running ? L.explaining : done(L.explained) };
    case "search_photos":
      return { icon: <ImageIcon className="size-3.5" />, title: running ? L.photoSearching : done(L.photoSearched, L.photos(photos.length)) };
    case "view_photos":
      return { icon: <Eye className="size-3.5" />, title: running ? L.photoViewing : done(L.photoViewed(photos.length)) };
    case "MsearchTool":
    case "SearchIndexTool": {
      const isRead = queries.length > 0 && queries.every((q) => /^(answer|memory|writing|experience):/.test(q));
      if (isRead) return { icon: <BookOpenText className="size-3.5" />, title: running ? L.recordReading : done(L.recordRead) };
      return { icon: <Search className="size-3.5" />, title: running ? L.memorySearching(queries.length) : done(L.memorySearched(queries.length), L.results(hits.length)) };
    }
    default: {
      const service = serviceParts(block.name, label);
      if (service) return { icon: <Plug className="size-3.5" />, title: done(`${service.server} · ${service.tool}`) };
      return { icon: <Database className="size-3.5" />, title: block.name };
    }
  }
}

export function toolFailure(name: string, raw: string | null | undefined): { summary: string; detail: string | null } {
  const E = t.chat.toolCard.errors;
  const text = (raw ?? "").trim();
  const lower = text.toLowerCase();
  if (name === "web_search" || name === "web_fetch") {
    const summary =
      name === "web_search"
        ? /no results/.test(lower)
          ? E.noResults
          : E.enginesDown
        : /blocked|private network/.test(lower)
          ? E.privateBlocked
          : /javascript|sign-in/.test(lower)
            ? E.noText
            : E.pageFailed;
    return { summary, detail: text ? text.slice(0, 600) : null };
  }
  if (name.startsWith("doc_")) return { summary: E.docFailed, detail: text ? text.slice(0, 600) : null };
  if (name.includes("__")) return { summary: E.serviceFailed, detail: text ? text.slice(0, 600) : null };
  const reason = text.match(/"reason"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  const summary =
    /parsing_exception|x_content_parse_exception|unknown key|failed to parse|illegal_argument|query_shard_exception|search_phase_execution_exception|status"?\s*:\s*400|requesterror\(400/.test(lower)
      ? E.badQuery
      : /index_not_found|no such index/.test(lower)
        ? E.indexMissing
        : /401|403|unauthorized|forbidden|security_exception/.test(lower)
          ? E.accessDenied
          : /timed? ?out|timeout/.test(lower)
            ? E.timeout
            : /connection|refused|unreachable|reset by peer/.test(lower)
              ? E.unreachable
              : E.stepFailed;
  const detail = reason ?? (text ? text.replace(/^error[^:]*:\s*/i, "") : null);
  return { summary, detail: detail ? detail.slice(0, 600) : null };
}

