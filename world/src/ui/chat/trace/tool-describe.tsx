import type { ReactNode } from "react";
import { AlarmClock, AudioLines, BookHeart, BookOpenText, Brush, Clapperboard, Contact, Database, ExternalLink, Eye, FilePen, FilePlus2, FileSearch, FileText, FolderInput, Ghost, Globe, History, ImageIcon, Library, ListChecks, ListTree, MessageCircleQuestion, MessageSquareOff, MonitorSmartphone, Music, NotebookPen, PersonStanding, Plug, ScanFace, Search, Send, SquareTerminal, Trash2, UserRound, Users } from "lucide-react";

import { locale, t } from "../blackshard/i18n";
import type { ChatToolBlock } from "../blackshard/api";
import { formatInteger } from "../blackshard/format";
import type { ToolLabel } from "../blackshard/use-tools";
import { host, parseJson, type AgentHit, type Hit, type ImageHit, type Passage, type PhotoHit, type WebHit } from "./tool-results";

export interface ToolDetails {
  queries: string[];
  hits: Hit[];
  photos: PhotoHit[];
  web: WebHit[];
  page: { url: string; title: string | null; total: number | null } | null;
  found: Passage[];
  recalled: AgentHit[];
  images: ImageHit[];
}

export function isAgentTool(name: string): boolean {
  return name.startsWith("memory_") || name.startsWith("received_") || name.startsWith("life_") || name === "person_update" || name === "speaker_set";
}

const WORK_PREFIXES = ["shell_", "file_", "task_", "trigger_", "agent_"];

const COLLECTIVE_TOOLS = ["engram_search", "engram_inspect", "engram_card", "engram_contact", "engram_save", "engram_list", "engram_delete", "engram_block", "engram_offer_make", "engram_offer_deliver", "engram_offer_accept", "engram_offer_decline"] as const;
type CollectiveTool = (typeof COLLECTIVE_TOOLS)[number];

export function isCollectiveTool(name: string): name is CollectiveTool {
  return (COLLECTIVE_TOOLS as readonly string[]).includes(name);
}

export function isWorkTool(name: string): boolean {
  return name === "computer" || WORK_PREFIXES.some((p) => name.startsWith(p));
}

function fileName(block: ChatToolBlock): string | null {
  const path = (block.input as { path?: unknown } | null)?.path;
  return typeof path === "string" && path.trim() ? (path.split(/[\\/]/).filter(Boolean).pop() ?? path) : null;
}

function firstLine(value: unknown, limit = 60): string | null {
  if (typeof value !== "string") return null;
  const line = value.trim().split("\n")[0] ?? "";
  return line ? (line.length > limit ? `${line.slice(0, limit)}…` : line) : null;
}

function resultField(block: ChatToolBlock, path: string[]): unknown {
  let value: unknown = parseJson(block.result);
  for (const key of path) value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  return value;
}

export function isArtifactTool(name: string): boolean {
  return name.startsWith("artifact_");
}

function artifactTitle(block: ChatToolBlock): string {
  const result = parseJson(block.result) as { artifact?: { title?: unknown } } | null;
  const input = block.input as { title?: unknown } | null;
  const title = result?.artifact?.title ?? input?.title;
  return typeof title === "string" ? title.trim() : "";
}

export function isDocumentTool(name: string): boolean {
  return name.startsWith("doc_") || name.startsWith("image_");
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
  if (isDocumentTool(name)) return "bg-warning/10 text-warning ring-warning/25";
  if (isAgentTool(name)) return "bg-success/12 text-success ring-success/25";
  if (isArtifactTool(name)) return "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25";
  if (isWorkTool(name)) return "bg-brand-pink/10 text-brand-pink ring-brand-pink/25";
  if (name.includes("__")) return "bg-brand-pink/12 text-brand-pink ring-brand-pink/25";
  return "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25";
}

const BODY_VIEWS = ["front", "front_right", "right", "back_right", "back", "back_left", "left", "front_left"];

function parsed(result: string | undefined): Record<string, unknown> | null {
  if (!result) return null;
  try {
    const value = JSON.parse(result) as unknown;
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function peopleFound(result: string | undefined): number | null {
  const count = parsed(result)?.count;
  return typeof count === "number" ? count : null;
}

function personRead(result: string | undefined): string | null {
  const person = parsed(result)?.person as { name?: unknown } | undefined;
  return typeof person?.name === "string" ? person.name : null;
}

export function describe(block: ChatToolBlock, details: ToolDetails, label: ToolLabel | null | undefined): { icon: ReactNode; title: string } {
  const { hits, photos, queries, web, page, found, recalled, images } = details;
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
    case "memory_search":
    case "received_search":
      return { icon: <History className="size-3.5" />, title: running ? L.agentSearching : done(L.agentSearched, L.results(recalled.length)) };
    case "memory_list":
    case "received_list":
      return { icon: <BookHeart className="size-3.5" />, title: running ? L.agentListing : done(L.agentListed, recalled.length ? L.records(recalled.length) : null) };
    case "memory_read":
    case "received_read":
      return { icon: <BookOpenText className="size-3.5" />, title: running ? L.agentReading : failed ? L.failed(L.agentReading) : L.agentRead(recalled.length) };
    case "memory_store":
    case "life_save":
    case "person_update":
      return { icon: <NotebookPen className="size-3.5" />, title: running ? L.storing : done(L.stored) };
    case "memory_update":
    case "life_update":
      return { icon: <NotebookPen className="size-3.5" />, title: running ? L.updatingNote : done(L.updatedNote) };
    case "memory_delete":
    case "life_forget":
      return { icon: <Trash2 className="size-3.5" />, title: running ? L.forgetting : done(L.forgot) };
    case "speaker_set": {
      const name = typeof (block.input as { name?: unknown } | null)?.name === "string" ? String((block.input as { name: string }).name).trim() : "";
      return { icon: <UserRound className="size-3.5" />, title: running || !name ? L.speakerSetting : failed ? L.failed(L.speakerSetting) : L.speakerSet(name) };
    }
    case "artifact_create": {
      const title = artifactTitle(block);
      return { icon: <FilePlus2 className="size-3.5" />, title: running || !title ? L.artifactWriting : failed ? L.failed(L.artifactWriting) : L.artifactWrote(title) };
    }
    case "artifact_view":
      return { icon: <BookOpenText className="size-3.5" />, title: running ? L.artifactReading : done(L.artifactRead, artifactTitle(block) || null) };
    case "artifact_str_replace":
      return { icon: <FilePen className="size-3.5" />, title: running ? L.artifactEditing : done(L.artifactEdited, artifactTitle(block) || null) };
    case "artifact_insert":
      return { icon: <FilePen className="size-3.5" />, title: running ? L.artifactAdding : done(L.artifactAdded, artifactTitle(block) || null) };
    case "artifact_list":
      return { icon: <Library className="size-3.5" />, title: running ? L.artifactListing : done(L.artifactListed) };
    case "shell_run": {
      const command = firstLine((block.input as { command?: unknown } | null)?.command);
      const code = resultField(block, ["exit_code"]);
      const exit = typeof code === "number" && code !== 0 ? L.exitCode(code) : null;
      const background = (block.input as { background?: unknown } | null)?.background === true;
      if (background) return { icon: <SquareTerminal className="size-3.5" />, title: running ? L.shellStarting : done([L.shellStarted, command].filter(Boolean).join(" · ")) };
      return { icon: <SquareTerminal className="size-3.5" />, title: running ? `${L.shellRunning}${command ? ` · ${command}` : ""}` : done([L.shellRan, command].filter(Boolean).join(" · "), exit) };
    }
    case "file_view":
      return { icon: <FileSearch className="size-3.5" />, title: running ? L.fileReading : done(L.fileRead, fileName(block)) };
    case "file_create":
      return { icon: <FilePlus2 className="size-3.5" />, title: running ? L.fileWriting : done(L.fileWrote, fileName(block)) };
    case "file_str_replace":
      return { icon: <FilePen className="size-3.5" />, title: running ? L.fileEditing : done(L.fileEdited, fileName(block)) };
    case "file_insert":
      return { icon: <FilePen className="size-3.5" />, title: running ? L.fileAdding : done(L.fileAdded, fileName(block)) };
    case "file_move":
      return { icon: <FolderInput className="size-3.5" />, title: running ? L.fileMoving : done(L.fileMoved, fileName(block)) };
    case "file_delete":
      return { icon: <Trash2 className="size-3.5" />, title: running ? L.fileDeleting : done(L.fileDeleted, fileName(block)) };
    case "file_open":
      return { icon: <ExternalLink className="size-3.5" />, title: running ? L.fileOpening : done(L.fileOpened, fileName(block)) };
    case "computer": {
      const action = (block.input as { action?: unknown } | null)?.action;
      const label = typeof action === "string" ? ((t.chat.computerLive.actions as Record<string, string>)[action] ?? action) : null;
      return { icon: <MonitorSmartphone className="size-3.5" />, title: running ? `${L.screenUsing}${label ? ` · ${label}` : ""}` : done(L.screenUsed, label) };
    }
    case "task_create": {
      const title = (block.input as { title?: unknown } | null)?.title;
      return { icon: <ListChecks className="size-3.5" />, title: running || typeof title !== "string" ? L.taskCreating : failed ? L.failed(L.taskCreating) : L.taskCreated(title) };
    }
    case "task_update":
      return { icon: <ListChecks className="size-3.5" />, title: running ? L.taskUpdating : done(L.taskUpdated, firstLine(resultField(block, ["task", "title"]))) };
    case "task_list":
      return { icon: <ListChecks className="size-3.5" />, title: running ? L.taskListing : done(L.taskListed) };
    case "trigger_create": {
      const name = (block.input as { name?: unknown } | null)?.name;
      return { icon: <AlarmClock className="size-3.5" />, title: running || typeof name !== "string" ? L.triggerCreating : failed ? L.failed(L.triggerCreating) : L.triggerCreated(name) };
    }
    case "trigger_history":
      return { icon: <AlarmClock className="size-3.5" />, title: running ? L.triggerHistoryReading : done(L.triggerHistoryRead) };
    case "trigger_list":
      return { icon: <AlarmClock className="size-3.5" />, title: running ? L.triggerListing : done(L.triggerListed) };
    case "trigger_delete":
      return { icon: <AlarmClock className="size-3.5" />, title: running ? L.triggerDeleting : done(L.triggerDeleted, firstLine(resultField(block, ["deleted"]))) };
    case "agent_run": {
      const tasks = (block.input as { tasks?: unknown } | null)?.tasks;
      const n = Array.isArray(tasks) ? tasks.length : 0;
      return { icon: <Users className="size-3.5" />, title: running ? L.agentsRunning(n) : failed ? L.failed(L.agentsRunning(n)) : L.agentsRan(n) };
    }
    case "shell_output":
      return { icon: <SquareTerminal className="size-3.5" />, title: running ? L.jobReading : done(L.jobRead) };
    case "shell_stop":
      return { icon: <SquareTerminal className="size-3.5" />, title: running ? L.jobStopping : done(L.jobStopped) };
    case "agent_wait":
      return { icon: <Users className="size-3.5" />, title: running ? L.helpersWaiting : done(L.helpersWaited) };
    case "agent_stop":
      return { icon: <Users className="size-3.5" />, title: running ? L.helpersStopping : done(L.helpersStopped) };
    case "agent_message": {
      const sent = resultField(block, ["sent"]);
      return { icon: <Users className="size-3.5" />, title: running ? L.helperMessaging : failed ? L.failed(L.helperMessaging) : sent === "resumed" ? L.helperResumed : L.helperMessaged };
    }
    case "agent_list":
      return { icon: <Users className="size-3.5" />, title: running ? L.helpersListing : done(L.helpersListed) };
    case "agent_status":
      return { icon: <Users className="size-3.5" />, title: running ? L.helpersChecking : done(L.helpersChecked) };
    case "trigger_update": {
      const name = resultField(block, ["trigger", "name"]);
      return { icon: <AlarmClock className="size-3.5" />, title: running ? L.triggerUpdating : done(L.triggerUpdated, typeof name === "string" ? name : null) };
    }
    case "reach_out":
      return { icon: <Send className="size-3.5" />, title: running ? L.reaching : done(L.reached) };
    case "reach_out_list":
      return { icon: <Send className="size-3.5" />, title: running ? L.sentListing : done(L.sentListed) };
    case "proactive_update":
      return { icon: <AlarmClock className="size-3.5" />, title: running ? L.proactiveUpdating : done(L.proactiveUpdated) };
    case "ask_user":
      return { icon: <MessageCircleQuestion className="size-3.5" />, title: running ? L.asking : failed ? L.askUnanswered : L.asked };
    case "stay_silent":
      return { icon: <MessageSquareOff className="size-3.5" />, title: L.keptSilent };
    case "image_list":
      return { icon: <ImageIcon className="size-3.5" />, title: running ? L.imageListing : done(L.imageListed, L.images(images.length)) };
    case "image_search":
      return { icon: <ImageIcon className="size-3.5" />, title: running ? L.imageSearching : done(L.imageSearched, L.images(images.length)) };
    case "image_view":
      return { icon: <Eye className="size-3.5" />, title: running ? L.imageViewing : failed ? L.failed(L.imageViewing) : L.imageViewed(images.length) };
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
    case "list_photos":
      return { icon: <ImageIcon className="size-3.5" />, title: running ? L.photoListing : done(L.photoListed, L.photos(photos.length)) };
    case "view_photos":
      return { icon: <Eye className="size-3.5" />, title: running ? L.photoViewing : done(L.photoViewed(photos.length)) };
    case "see_own_face":
      return { icon: <ScanFace className="size-3.5" />, title: running ? L.faceViewing : done(L.faceViewed) };
    case "find_people": {
      const query = typeof (block.input as { query?: unknown } | null)?.query === "string" ? String((block.input as { query: string }).query).trim() : "";
      const count = peopleFound(block.result);
      return { icon: <Contact className="size-3.5" />, title: running ? L.peopleFinding(query) : done(L.peopleFound(query), count !== null ? L.people(count) : null) };
    }
    case "read_person": {
      const name = personRead(block.result);
      return { icon: <Contact className="size-3.5" />, title: running ? L.personReading : failed ? L.failed(L.personReading) : name ? L.personReadNamed(name) : L.personRead };
    }
    case "listen_audio": {
      const path = String((block.input as { path?: unknown } | null)?.path ?? "");
      const name = path.split(/[\\/]/).filter(Boolean).pop() ?? null;
      return { icon: <AudioLines className="size-3.5" />, title: running ? L.audioListening : done(L.audioListened, name) };
    }
    case "describe_video":
    case "describe_audio":
    case "search_video":
    case "search_audio": {
      const path = String((block.input as { path?: unknown } | null)?.path ?? "");
      const name = path.split(/[\\/]/).filter(Boolean).pop() ?? null;
      const [doing, did] = {
        describe_video: [L.videoDescribing, L.videoDescribed],
        describe_audio: [L.soundDescribing, L.soundDescribed],
        search_video: [L.videoSearching, L.videoSearched],
        search_audio: [L.soundSearching, L.soundSearched],
      }[block.name];
      const icon = block.name.endsWith("video") ? <Clapperboard className="size-3.5" /> : <AudioLines className="size-3.5" />;
      return { icon, title: running ? doing : done(did, name) };
    }
    case "draw":
      return { icon: <Brush className="size-3.5" />, title: running ? L.drawing : failed ? L.failed(L.drawing) : L.drew };
    case "drawing_search":
      return { icon: <Brush className="size-3.5" />, title: running ? L.drawingSearching : done(L.drawingSearched) };
    case "drawing_view":
      return { icon: <Eye className="size-3.5" />, title: running ? L.drawingViewing : done(L.drawingViewed) };
    case "compose":
      return { icon: <Music className="size-3.5" />, title: running ? L.composing : failed ? L.failed(L.composing) : L.composed };
    case "song_search":
      return { icon: <Music className="size-3.5" />, title: running ? L.songSearching : done(L.songSearched) };
    case "song_list":
      return { icon: <Music className="size-3.5" />, title: running ? L.songListing : done(L.songListed) };
    case "drawing_list":
      return { icon: <Brush className="size-3.5" />, title: running ? L.drawingListing : done(L.drawingListed) };
    case "song_open":
      return { icon: <Music className="size-3.5" />, title: running ? L.songOpening : done(L.songOpened) };
    case "see_own_body": {
      const view = BODY_VIEWS.indexOf(String((block.input as { view?: unknown } | null)?.view ?? "front"));
      return { icon: <PersonStanding className="size-3.5" />, title: running ? L.bodyViewing : done(L.bodyViewed, view >= 0 ? t.body.directions[view] : null) };
    }
    case "MsearchTool":
    case "SearchIndexTool": {
      const isRead = queries.length > 0 && queries.every((q) => /^(answer|memory|writing|experience|person|anecdote):/.test(q));
      if (isRead) return { icon: <BookOpenText className="size-3.5" />, title: running ? L.recordReading : done(L.recordRead) };
      return { icon: <Search className="size-3.5" />, title: running ? L.memorySearching(queries.length) : done(L.memorySearched(queries.length), L.results(hits.length)) };
    }
    default: {
      if (isCollectiveTool(block.name)) {
        const doing = t.chat.trace.live[block.name];
        const section = block.name === "engram_card" ? String((block.input as { section?: unknown } | null)?.section ?? "").trim() || null : null;
        return { icon: <Ghost className="size-3.5" />, title: running ? doing : done(t.chat.toolTitles[block.name], section) };
      }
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
  if (name.startsWith("image_")) return { summary: E.imageFailed, detail: text ? text.slice(0, 600) : null };
  if (isAgentTool(name)) return { summary: E.agentFailed, detail: text ? text.slice(0, 600) : null };
  if (isArtifactTool(name)) return { summary: E.artifactFailed, detail: text ? text.slice(0, 600) : null };
  if (isWorkTool(name)) return { summary: E.computerFailed, detail: text ? text.slice(0, 600) : null };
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

