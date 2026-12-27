import { Activity, AlarmClock, AudioLines, BookHeart, BookOpenText, Brush, Clapperboard, Contact, Database, ExternalLink, Eye, FilePen, FilePlus2, FileSearch, FileText, FolderInput, Ghost, Globe, History, ImageIcon, Library, ListChecks, ListTree, MessageCircleQuestion, MessageSquareOff, MessagesSquare, MonitorSmartphone, Music, NotebookPen, PersonStanding, Plug, ScanFace, Search, Send, SquareTerminal, Trash2, UserRound, Users, Wrench, type LucideIcon } from "lucide-react";

import { activityName, toolName, worldTool } from "../../names";
import type { StepSummary } from "../../protocol";
import type { Lang } from "../i18n";
import { agentHits, fetched, host, imageHits, inputQueries, isSearchTool, parseJson, passages, photoHits, searchHits, webHits } from "./tool-results";
import { formatCount, locale, TOOL_WORDS } from "./tool-words";

export interface TraceStepLike {
  name: string;
  status: string;
  input: string;
  result: string | null;
  shortened?: boolean;
  summary?: StepSummary | null;
  pictures?: number;
}

export interface StepLook {
  icon: LucideIcon;
  title: string;
  tone: string;
}

export function isFailed(status: string): boolean {
  return status === "error" || status === "denied" || status === "declined";
}

export function isWebTool(name: string): boolean {
  return name === "web_search" || name === "web_fetch";
}

export function isDocumentTool(name: string): boolean {
  return name.startsWith("doc_") || name.startsWith("image_");
}

export function isAgentTool(name: string): boolean {
  return name.startsWith("memory_") || name.startsWith("received_") || name.startsWith("life_") || name === "person_update" || name === "speaker_set";
}

export function isArtifactTool(name: string): boolean {
  return name.startsWith("artifact_");
}

const WORK_PREFIXES = ["shell_", "file_", "task_", "trigger_", "agent_"];

export function isWorkTool(name: string): boolean {
  return name === "computer" || WORK_PREFIXES.some((p) => name.startsWith(p));
}

export function isWorldTool(name: string): boolean {
  return worldTool(name) !== null;
}

export function isServiceTool(name: string): boolean {
  return name.includes("__") && !isWorldTool(name);
}

export function isCollectiveTool(name: string): boolean {
  return name.startsWith("engram_") && !name.includes("__");
}

export function isPhotoTool(name: string): boolean {
  return ["view_photos", "search_photos", "list_photos", "see_own_face", "see_own_body"].includes(name);
}

export function kindLabel(kind: string, lang: Lang): string {
  return TOOL_WORDS[lang].kinds[kind] ?? humanized(kind, lang);
}

export function actionLabel(action: string, lang: Lang): string {
  return TOOL_WORDS[lang].actions[action] ?? humanized(action, lang);
}

export function humanized(id: string, lang: Lang): string {
  const words = id.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.\-]+/g, " ").trim().toLocaleLowerCase(locale(lang));
  return words.charAt(0).toLocaleUpperCase(locale(lang)) + words.slice(1);
}

export function toolLabel(name: string, lang: Lang): string {
  return toolName(name)?.[lang] ?? serviceLabel(name, lang) ?? humanized(name, lang);
}

export function serviceParts(name: string, lang: Lang): { server: string; tool: string } | null {
  const at = name.indexOf("__");
  if (at <= 0) return null;
  const slug = name.slice(0, at).replace(/_/g, " ");
  return { server: slug.charAt(0).toLocaleUpperCase(locale(lang)) + slug.slice(1), tool: name.slice(at + 2).replace(/_/g, " ").trim() };
}

function serviceLabel(name: string, lang: Lang): string | null {
  const parts = serviceParts(name, lang);
  return parts ? TOOL_WORDS[lang].toolCard.service(parts.server, parts.tool) : null;
}

export function toolTone(name: string): string {
  if (isWebTool(name)) return "bg-brand-cyan/12 text-brand-cyan ring-brand-cyan/25";
  if (isDocumentTool(name)) return "bg-warning/10 text-warning ring-warning/25";
  if (isAgentTool(name)) return "bg-success/12 text-success ring-success/25";
  if (isArtifactTool(name)) return "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25";
  if (isWorkTool(name)) return "bg-brand-pink/10 text-brand-pink ring-brand-pink/25";
  if (isServiceTool(name)) return "bg-brand-pink/12 text-brand-pink ring-brand-pink/25";
  if (isWorldTool(name)) return "bg-success/12 text-success ring-success/25";
  return "bg-brand-violet/12 text-brand-lavender ring-brand-violet/25";
}

const FAILED_TONE = "bg-destructive/10 text-destructive ring-destructive/30";

const BODY_VIEWS = ["front", "front_right", "right", "back_right", "back", "back_left", "left", "front_left"];

function inputObject(step: TraceStepLike): Record<string, unknown> {
  const value = parseJson(step.input);
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function resultField(step: TraceStepLike, path: string[]): unknown {
  let value: unknown = parseJson(step.result);
  for (const key of path) value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
  return value;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function fileName(input: Record<string, unknown>): string | null {
  const path = text(input.path);
  return path ? (path.split(/[\\/]/).filter(Boolean).pop() ?? path) : null;
}

function firstLine(value: unknown, limit = 60): string | null {
  if (typeof value !== "string") return null;
  const line = value.trim().split("\n")[0] ?? "";
  return line ? (line.length > limit ? `${line.slice(0, limit)}…` : line) : null;
}

function artifactTitle(step: TraceStepLike, input: Record<string, unknown>): string {
  const title = resultField(step, ["artifact", "title"]) ?? input.title;
  return typeof title === "string" ? title.trim() : "";
}

export function describeStep(step: TraceStepLike, lang: Lang): StepLook {
  const L = TOOL_WORDS[lang].toolCard;
  const live = TOOL_WORDS[lang].live;
  const running = step.status === "running";
  const failed = isFailed(step.status);
  const input = inputObject(step);
  const { name } = step;
  const done = (base: string, extra?: string | null) => (failed ? L.failed(base) : extra ? `${base} · ${extra}` : base);
  const tally = (parsed: () => number): number | null => {
    const known = step.summary?.count;
    if (typeof known === "number") return known;
    return step.shortened ? null : parsed();
  };
  const look = (icon: LucideIcon, title: string): StepLook => ({ icon, title, tone: failed ? FAILED_TONE : toolTone(name) });
  switch (name) {
    case "web_search": {
      const count = tally(() => webHits(name, step.input, step.result).length);
      return look(Globe, running ? L.searchingWeb : done(L.searchedWeb, count ? L.results(count) : null));
    }
    case "web_fetch": {
      const page = fetched(name, step.input, step.result);
      const where = page ? (page.title ?? host(page.url)) : null;
      return look(Globe, running ? `${L.readingPage}${page ? ` · ${host(page.url)}` : ""}` : done(L.readPage, where));
    }
    case "doc_outline":
      return look(ListTree, running ? L.outlining : done(L.outlined));
    case "doc_search": {
      const count = tally(() => passages(name, step.input, step.result).length);
      return look(FileSearch, running ? L.docSearching : done(L.docSearched, count ? L.sections(count) : null));
    }
    case "doc_read": {
      const from = Number(input.offset ?? 0);
      return look(FileText, running ? L.docReading : done(L.docRead, from > 0 ? L.fromChar(formatCount(from, lang)) : null));
    }
    case "memory_search":
    case "received_search": {
      const count = tally(() => agentHits(name, step.input, step.result).length);
      return look(History, running ? L.agentSearching : done(L.agentSearched, count === null ? null : L.results(count)));
    }
    case "memory_list":
    case "received_list": {
      const count = tally(() => agentHits(name, step.input, step.result).length);
      return look(BookHeart, running ? L.agentListing : done(L.agentListed, count ? L.records(count) : null));
    }
    case "memory_read":
    case "received_read": {
      const count = tally(() => agentHits(name, step.input, step.result).length);
      return look(BookOpenText, running ? L.agentReading : failed ? L.failed(L.agentReading) : count === null ? L.agentRecalled : L.agentRead(count));
    }
    case "memory_store":
    case "life_save":
    case "person_update":
      return look(NotebookPen, running ? L.storing : done(L.stored));
    case "memory_update":
    case "life_update":
      return look(NotebookPen, running ? L.updatingNote : done(L.updatedNote));
    case "memory_delete":
    case "life_forget":
      return look(Trash2, running ? L.forgetting : done(L.forgot));
    case "speaker_set": {
      const who = text(input.name);
      return look(UserRound, running || !who ? L.speakerSetting : failed ? L.failed(L.speakerSetting) : L.speakerSet(who));
    }
    case "artifact_create": {
      const title = artifactTitle(step, input);
      return look(FilePlus2, running || !title ? L.artifactWriting : failed ? L.failed(L.artifactWriting) : L.artifactWrote(title));
    }
    case "artifact_view":
      return look(BookOpenText, running ? L.artifactReading : done(L.artifactRead, artifactTitle(step, input) || null));
    case "artifact_str_replace":
      return look(FilePen, running ? L.artifactEditing : done(L.artifactEdited, artifactTitle(step, input) || null));
    case "artifact_insert":
      return look(FilePen, running ? L.artifactAdding : done(L.artifactAdded, artifactTitle(step, input) || null));
    case "artifact_list":
      return look(Library, running ? L.artifactListing : done(L.artifactListed));
    case "shell_run": {
      const command = firstLine(input.command);
      const code = step.summary?.exit_code ?? resultField(step, ["exit_code"]);
      const exit = typeof code === "number" && code !== 0 ? L.exitCode(code) : null;
      if (input.background === true) return look(SquareTerminal, running ? L.shellStarting : done([L.shellStarted, command].filter(Boolean).join(" · ")));
      return look(SquareTerminal, running ? `${L.shellRunning}${command ? ` · ${command}` : ""}` : done([L.shellRan, command].filter(Boolean).join(" · "), exit));
    }
    case "file_view":
      return look(FileSearch, running ? L.fileReading : done(L.fileRead, fileName(input)));
    case "file_create":
      return look(FilePlus2, running ? L.fileWriting : done(L.fileWrote, fileName(input)));
    case "file_str_replace":
      return look(FilePen, running ? L.fileEditing : done(L.fileEdited, fileName(input)));
    case "file_insert":
      return look(FilePen, running ? L.fileAdding : done(L.fileAdded, fileName(input)));
    case "file_move":
      return look(FolderInput, running ? L.fileMoving : done(L.fileMoved, fileName(input)));
    case "file_delete":
      return look(Trash2, running ? L.fileDeleting : done(L.fileDeleted, fileName(input)));
    case "file_open":
      return look(ExternalLink, running ? L.fileOpening : done(L.fileOpened, fileName(input)));
    case "computer": {
      const action = text(input.action);
      const label = action ? actionLabel(action, lang) : null;
      return look(MonitorSmartphone, running ? `${L.screenUsing}${label ? ` · ${label}` : ""}` : done(L.screenUsed, label));
    }
    case "task_create": {
      const title = text(input.title);
      return look(ListChecks, running || !title ? L.taskCreating : failed ? L.failed(L.taskCreating) : L.taskCreated(title));
    }
    case "task_update":
      return look(ListChecks, running ? L.taskUpdating : done(L.taskUpdated, firstLine(resultField(step, ["task", "title"]))));
    case "task_list":
      return look(ListChecks, running ? L.taskListing : done(L.taskListed));
    case "trigger_create": {
      const trigger = text(input.name);
      return look(AlarmClock, running || !trigger ? L.triggerCreating : failed ? L.failed(L.triggerCreating) : L.triggerCreated(trigger));
    }
    case "trigger_history":
      return look(AlarmClock, running ? L.triggerHistoryReading : done(L.triggerHistoryRead));
    case "trigger_list":
      return look(AlarmClock, running ? L.triggerListing : done(L.triggerListed));
    case "trigger_delete":
      return look(AlarmClock, running ? L.triggerDeleting : done(L.triggerDeleted, firstLine(resultField(step, ["deleted"]))));
    case "trigger_update":
      return look(AlarmClock, running ? L.triggerUpdating : done(L.triggerUpdated, text(resultField(step, ["trigger", "name"]))));
    case "agent_run": {
      const n = Array.isArray(input.tasks) ? input.tasks.length : 0;
      return look(Users, running ? L.robotsRunning(n) : failed ? L.failed(L.robotsRunning(n)) : L.robotsRan(n));
    }
    case "shell_output":
      return look(SquareTerminal, running ? L.jobReading : done(L.jobRead));
    case "shell_stop":
      return look(SquareTerminal, running ? L.jobStopping : done(L.jobStopped));
    case "agent_wait":
      return look(Users, running ? L.robotsWaiting : done(L.robotsWaited));
    case "agent_stop":
      return look(Users, running ? L.robotsStopping : done(L.robotsStopped));
    case "agent_message":
      return look(Users, running ? L.robotMessaging : failed ? L.failed(L.robotMessaging) : resultField(step, ["sent"]) === "resumed" ? L.robotResumed : L.robotMessaged);
    case "agent_list":
      return look(Users, running ? L.robotsListing : done(L.robotsListed));
    case "agent_status":
      return look(Users, running ? L.robotsChecking : done(L.robotsChecked));
    case "reach_out":
      return look(Send, running ? L.reaching : done(L.reached));
    case "reach_out_list":
      return look(Send, running ? L.sentListing : done(L.sentListed));
    case "proactive_update":
      return look(AlarmClock, running ? L.proactiveUpdating : done(L.proactiveUpdated));
    case "ask_user":
      return look(MessageCircleQuestion, running ? L.asking : failed ? L.askUnanswered : L.asked);
    case "stay_silent":
      return look(MessageSquareOff, L.keptSilent);
    case "image_list":
    case "image_search": {
      const count = tally(() => imageHits(name, step.input, step.result).length);
      const shown = count === null ? null : L.images(count);
      return look(ImageIcon, name === "image_list" ? (running ? L.imageListing : done(L.imageListed, shown)) : running ? L.imageSearching : done(L.imageSearched, shown));
    }
    case "image_view": {
      const count = tally(() => imageHits(name, step.input, step.result).length);
      return look(Eye, running ? L.imageViewing : failed ? L.failed(L.imageViewing) : count === null ? L.imagesViewed : L.imageViewed(count));
    }
    case "IndexMappingTool":
      return look(ListTree, running ? L.mapping : done(L.mapped));
    case "ListIndexTool":
      return look(Database, running ? L.listingIndexes : done(L.listedIndexes));
    case "CountTool":
      return look(Database, running ? L.counting : done(L.counted));
    case "ExplainTool":
      return look(Database, running ? L.explaining : done(L.explained));
    case "search_photos":
    case "list_photos": {
      const hits = tally(() => photoHits(name, step.input, step.result).length);
      const count = step.pictures ? Math.max(hits ?? 0, step.pictures) : hits;
      const shown = count === null ? null : L.photos(count);
      return look(ImageIcon, name === "search_photos" ? (running ? L.photoSearching : done(L.photoSearched, shown)) : running ? L.photoListing : done(L.photoListed, shown));
    }
    case "view_photos": {
      const hits = tally(() => photoHits(name, step.input, step.result).length);
      const count = step.pictures ? Math.max(hits ?? 0, step.pictures) : hits;
      return look(Eye, running ? L.photoViewing : done(count === null ? L.photosViewed : L.photoViewed(count)));
    }
    case "see_own_face":
      return look(ScanFace, running ? L.faceViewing : done(L.faceViewed));
    case "see_own_body": {
      const view = BODY_VIEWS.indexOf(String(input.view ?? "front"));
      return look(PersonStanding, running ? L.bodyViewing : done(L.bodyViewed, view >= 0 ? L.directions[view] : null));
    }
    case "find_people": {
      const query = text(input.query) ?? "";
      const count = step.summary?.count ?? resultField(step, ["count"]);
      return look(Contact, running ? L.peopleFinding(query) : done(L.peopleFound(query), typeof count === "number" ? L.people(count) : null));
    }
    case "read_person": {
      const who = text(resultField(step, ["person", "name"]));
      return look(Contact, running ? L.personReading : failed ? L.failed(L.personReading) : who ? L.personReadNamed(who) : L.personRead);
    }
    case "listen_audio":
      return look(AudioLines, running ? L.audioListening : done(L.audioListened, fileName(input)));
    case "describe_video":
      return look(Clapperboard, running ? L.videoDescribing : done(L.videoDescribed, fileName(input)));
    case "search_video":
      return look(Clapperboard, running ? L.videoSearching : done(L.videoSearched, fileName(input)));
    case "describe_audio":
      return look(AudioLines, running ? L.soundDescribing : done(L.soundDescribed, fileName(input)));
    case "search_audio":
      return look(AudioLines, running ? L.soundSearching : done(L.soundSearched, fileName(input)));
    case "draw":
      return look(Brush, running ? L.drawing : failed ? L.failed(L.drawing) : L.drew);
    case "drawing_search":
      return look(Brush, running ? L.drawingSearching : done(L.drawingSearched));
    case "drawing_view":
      return look(Eye, running ? L.drawingViewing : done(L.drawingViewed));
    case "drawing_list":
      return look(Brush, running ? L.drawingListing : done(L.drawingListed));
    case "compose":
      return look(Music, running ? L.composing : failed ? L.failed(L.composing) : L.composed);
    case "song_search":
      return look(Music, running ? L.songSearching : done(L.songSearched));
    case "song_list":
      return look(Music, running ? L.songListing : done(L.songListed));
    case "song_open":
      return look(Music, running ? L.songOpening : done(L.songOpened));
    case "MsearchTool":
    case "SearchIndexTool": {
      const queries = inputQueries(name, step.input);
      const isRead = queries.length > 0 && queries.every((q) => /^(answer|memory|writing|experience|person|anecdote):/.test(q));
      if (isRead) return look(BookOpenText, running ? L.recordReading : done(L.recordRead));
      const count = tally(() => searchHits(name, step.input, step.result).length);
      return look(Search, running ? L.memorySearching(queries.length) : done(L.memorySearched(queries.length), count === null ? null : L.results(count)));
    }
    default: {
      const own = worldTool(name);
      if (own === "live") {
        const stop = input.stop === true;
        const doing = (Array.isArray(input.activities) ? input.activities : [])
          .map((a) => (a && typeof a === "object" ? (a as Record<string, unknown>) : null))
          .map((a) => {
            const type = a ? text(a.type) : null;
            const name = type ? (activityName(type)?.[lang] ?? null) : null;
            return name && a?.robot === true ? L.livingRobot(name) : name;
          })
          .filter((n): n is string => Boolean(n))
          .join(", ");
        if (stop) return look(Activity, running ? L.livingStopping : done(L.livingStopped));
        return look(Activity, running ? [L.livingStarting, doing].filter(Boolean).join(" · ") : done(L.livingStarted, doing || null));
      }
      if (own === "activity") return look(History, running ? L.worldActivityReading : done(L.worldActivityRead));
      if (own === "chat_history") return look(MessagesSquare, running ? L.worldChatsReading : done(L.worldChatsRead));
      if (own === "wake_settings") {
        const changes = ["enabled", "every", "unit", "quiet_from", "quiet_to"].some((k) => k in input);
        return look(AlarmClock, changes ? (running ? L.wakeChanging : done(L.wakeChanged)) : running ? L.wakeReading : done(L.wakeRead));
      }
      if (isCollectiveTool(name)) {
        const section = name === "engram_card" ? text(input.section) : null;
        return look(Ghost, running ? (live[name] ?? toolLabel(name, lang)) : done(toolLabel(name, lang), section));
      }
      const service = serviceLabel(name, lang);
      if (service) return look(Plug, done(service));
      const label = toolLabel(name, lang);
      return look(Wrench, running ? (live[name] ?? label) : done(label));
    }
  }
}

export function toolFailure(name: string, raw: string | null | undefined, lang: Lang, status = "error"): { summary: string; detail: string | null } {
  const E = TOOL_WORDS[lang].errors;
  const body = (raw ?? "").trim();
  const lower = body.toLowerCase();
  const clip = (value: string | null) => (value ? value.slice(0, 600) : null);
  if (status === "denied") return { summary: E.denied, detail: clip(body) };
  if (status === "declined") return { summary: E.declined, detail: clip(body) };
  if (name === "web_search") return { summary: /no results/.test(lower) ? E.noResults : E.enginesDown, detail: clip(body) };
  if (name === "web_fetch") return { summary: /blocked|private network/.test(lower) ? E.privateBlocked : /javascript|sign-in/.test(lower) ? E.noText : E.pageFailed, detail: clip(body) };
  if (name.startsWith("doc_")) return { summary: E.docFailed, detail: clip(body) };
  if (name.startsWith("image_")) return { summary: E.imageFailed, detail: clip(body) };
  if (isAgentTool(name)) return { summary: E.agentFailed, detail: clip(body) };
  if (isArtifactTool(name)) return { summary: E.artifactFailed, detail: clip(body) };
  if (isWorkTool(name)) return { summary: E.computerFailed, detail: clip(body) };
  if (isServiceTool(name)) return { summary: E.serviceFailed, detail: clip(body) };
  const reason = body.match(/"reason"\s*:\s*"([^"]+)"/)?.[1] ?? null;
  const summary = /parsing_exception|x_content_parse_exception|unknown key|failed to parse|illegal_argument|query_shard_exception|search_phase_execution_exception|status"?\s*:\s*400|requesterror\(400/.test(lower)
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
  return { summary, detail: clip(reason ?? (body ? body.replace(/^error[^:]*:\s*/i, "") : null)) };
}

export function traceHeader(steps: readonly { name: string; status: string }[], live: boolean, lang: Lang): { title: string; detail: string } {
  const L = TOOL_WORDS[lang].trace;
  const liveTitle = TOOL_WORDS[lang].live;
  const running = steps.find((s) => s.status === "running");
  const failed = steps.filter((s) => s.status === "error").length;
  const denied = steps.filter((s) => s.status === "denied").length;
  const declined = steps.filter((s) => s.status === "declined").length;
  const stopped = steps.filter((s) => s.status === "cancelled" || s.status === "cut").length;
  const ran = steps.length - denied - declined - stopped;
  const count = (test: (name: string) => boolean) => steps.filter((s) => test(s.name)).length;
  const searches = count(isSearchTool);
  const looked = count(isPhotoTool);
  const webSteps = count(isWebTool);
  const docSteps = count(isDocumentTool);
  const agentSteps = count(isAgentTool);
  const artifactSteps = count(isArtifactTool);
  const workSteps = count(isWorkTool);
  const serviceSteps = count(isServiceTool);
  const collectiveSteps = count(isCollectiveTool);
  const worldSteps = count(isWorldTool);
  const askSteps = count((name) => name === "ask_user");
  const memorySteps = steps.length - webSteps - docSteps - serviceSteps - agentSteps - artifactSteps - workSteps - collectiveSteps - worldSteps - looked - askSteps;
  const parts = (
    [
      [searches, L.searches],
      [looked, L.photoSteps],
      [agentSteps, L.agentSteps],
      [artifactSteps, L.artifactSteps],
      [workSteps, L.workSteps],
      [docSteps, L.docSteps],
      [webSteps, L.webSteps],
      [collectiveSteps, L.collectiveSteps],
      [worldSteps, L.worldSteps],
      [serviceSteps, L.serviceSteps],
    ] as [number, (n: number) => string][]
  ).filter(([n]) => n > 0);
  const redundant = parts.length === 1 && parts[0][0] === steps.length;
  const summary = redundant ? "" : parts.map(([n, word]) => word(n)).join(" · ");
  const only = (n: number) => n > 0 && n === steps.length;
  const C = TOOL_WORDS[lang].toolCard;
  const ONE_TOOL: Record<string, string> = { ask_user: C.asked, see_own_face: C.faceViewed, see_own_body: C.bodyViewed, search_photos: C.photoSearched, list_photos: C.photoListed, view_photos: C.photosViewed };
  const sameTool = steps.length > 0 && steps.every((s) => s.name === steps[0].name) ? ONE_TOOL[steps[0].name] : undefined;
  const doneTitle = sameTool ?? (only(looked) ? C.photosViewed : only(webSteps) ? L.doneWeb : only(docSteps) ? L.doneDoc : only(memorySteps) ? L.doneMemory : only(agentSteps) ? L.doneAgent : only(artifactSteps) ? L.doneArtifact : only(workSteps) ? L.doneWork : only(collectiveSteps) ? L.doneCollective : only(worldSteps) ? L.doneWorld : L.done);
  const service = running && isServiceTool(running.name) ? serviceParts(running.name, lang) : null;
  const title = running ? (liveTitle[worldTool(running.name) ?? running.name] ?? (service ? L.usingService(service.server) : L.researching)) : live ? L.recalling : ran > 0 || !steps.length ? doneTitle : declined > 0 && denied === 0 && stopped === 0 ? L.declinedAll : denied > 0 && declined === 0 && stopped === 0 ? L.deniedAll : denied + declined > 0 ? L.notRun : L.stoppedAll;
  const detail = [L.steps(steps.length), summary, failed > 0 ? L.errors(failed) : "", denied > 0 && title !== L.deniedAll ? L.denied(denied) : "", declined > 0 && title !== L.declinedAll ? L.declined(declined) : ""].filter(Boolean).join(" · ");
  return { title, detail };
}
