import { previewPersonId } from "@/lib/preview-people";
import type { ForgottenItem, PostInput, PostItem, PostKind } from "@/lib/api";

export const NOT_POST = Symbol("not-post");

const DAY = 86_400_000;
const now = Date.now();
const id = (n: number) => n.toString(16).padStart(32, "a");
const session = "c".repeat(32);

function item(kind: PostKind, n: number, fields: Partial<PostItem>): PostItem {
  return {
    kind,
    id: id(n),
    key: `${kind}:${id(n)}`,
    title: null,
    body: "",
    dateSpec: null,
    dateFrom: null,
    dateTo: null,
    category: null,
    artifactId: null,
    personId: null,
    name: null,
    relation: null,
    rol: null,
    yakinlik: null,
    jobTitle: null,
    organization: null,
    tellerPersonId: null,
    tellerName: null,
    summary: null,
    occurredOn: null,
    startTime: null,
    messageCount: 0,
    wordCount: 0,
    sessionId: null,
    messageSeq: null,
    speaker: null,
    source: "chat",
    actor: "clone",
    ownerEditedAt: null,
    createdAt: now - n * DAY,
    updatedAt: now - n * DAY,
    sessionGone: false,
    transcript: null,
    ...fields,
  };
}

function seed(): PostItem[] {
  const tr = !/[?&]lang=en/.test(window.location.search);
  const L = (a: string, b: string) => (tr ? a : b);
  return [
    item("memory", 1, { body: L("Ayşe'nin kızı Elif Ankara'da tıp kazandı; Ayşe sevinçten ağladı.", "Ayşe's daughter Elif got into medicine in Ankara; Ayşe cried with joy."), dateSpec: "2026-11", dateFrom: "2026-11-01", dateTo: "2026-11-30", speaker: "Ayşe", sessionId: session, messageSeq: 4 }),
    item("memory", 2, { body: L("Torunum Deniz ilk adımlarını attı.", "My grandson Deniz took his first steps."), dateSpec: "2026-12-14", dateFrom: "2026-12-14", dateTo: "2026-12-14", source: "owner", actor: "owner", ownerEditedAt: now - 2 * DAY }),
    item("memory", 3, { body: L("Komşunun kedisi Pamuk kayboldu, sokakta arıyorlar.", "The neighbour's cat Pamuk went missing; they are searching the street."), dateSpec: "2026-12-02", dateFrom: "2026-12-02", dateTo: "2026-12-02", sessionId: "d".repeat(32), sessionGone: true }),
    item("writing", 4, { title: L("Kahve", "Coffee"), body: L("Sabah kahvesi her zaman şekersiz ve sade.", "Morning coffee is always plain, no sugar."), category: "not", speaker: "Ayşe", sessionId: session }),
    item("writing", 5, { title: L("Torunuma mektup", "A letter to my grandson"), body: L("Sevgili Deniz, bugün ilk adımını attın...", "Dear Deniz, today you took your first step..."), category: "mektup", artifactId: "e".repeat(32), sessionId: session }),
    item("writing", 6, { title: L("Bayram şiiri", "A holiday poem"), body: L("Sofrada herkes, çay buğusu...", "Everyone at the table, steam from the tea..."), artifactId: "f".repeat(32) }),
    item("experience", 7, { title: L("Ayşe ile kahve sohbeti", "Coffee talk with Ayşe"), summary: L("Ayşe, Elif'in tıp kazandığını anlattı; birlikte Ankara'daki ev arayışını konuştuk.", "Ayşe told me Elif got into medicine; we talked about finding her a home in Ankara."), occurredOn: "2026-11-20", startTime: "10:12", messageCount: 14, speaker: "Ayşe", sessionId: session, source: "auto", actor: "auto", transcript: L("[10:12] Ayşe: Haberin var mı, Elif kazandı!\n[10:12] Ben: Gerçekten mi? Ne güzel!", "[10:12] Ayşe: Have you heard, Elif got in!\n[10:12] Me: Really? How wonderful!") }),
    item("experience", 8, { title: L("Engram'la ilk sohbet", "First talk with the engram"), summary: L("Sahibimle yeni hafızamı konuştuk.", "Talked with my owner about my new memory."), occurredOn: "2026-12-01", startTime: "21:40", messageCount: 6, source: "auto", actor: "auto" }),
    item("person", 9, { personId: previewPersonId(2), name: "Ahmet Yılmaz", relation: L("Ayşe'nin damadı", "Ayşe's son-in-law"), rol: "esit", yakinlik: "yakin", body: L("Ayşe ile evlendiler.", "He and Ayşe got married."), speaker: "Ayşe", sessionId: session }),
    item("person", 10, { name: L("Deniz Hanım", "Mrs. Deniz"), relation: L("yeni komşum", "my new neighbour"), rol: "esit", yakinlik: "uzak", source: "owner", actor: "owner", ownerEditedAt: now - 3 * DAY }),
    item("anecdote", 11, { body: L("Seni bisiklet sürerken düşerken hatırlıyorum; dizin kanamıştı ama ağlamamıştın.", "I remember you falling off your bike; your knee was bleeding but you didn't cry."), dateSpec: "1975", dateFrom: "1975-01-01", dateTo: "1975-12-31", tellerName: "Ayşe", speaker: "Ayşe", sessionId: session }),
  ];
}

let records: PostItem[] | null = null;
let forgotten: ForgottenItem[] = [];

function all(): PostItem[] {
  if (!records) records = seed();
  return records;
}

function apply(item: PostItem, input: PostInput): PostItem {
  return {
    ...item,
    body: input.body ?? item.body,
    title: input.title ?? item.title,
    dateFrom: input.when ?? item.dateFrom,
    dateSpec: input.when ?? item.dateSpec,
    category: input.category ?? item.category,
    name: input.name ?? item.name,
    relation: input.relation ?? item.relation,
    rol: input.rol ?? item.rol,
    yakinlik: input.yakinlik ?? item.yakinlik,
    jobTitle: input.jobTitle ?? item.jobTitle,
    organization: input.organization ?? item.organization,
    summary: input.summary ?? item.summary,
    tellerName: input.tellerName ?? item.tellerName,
    ownerEditedAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export function postPreview(cmd: string, args: Record<string, unknown> | undefined, emit: (event: string, payload: unknown) => void): unknown {
  switch (cmd) {
    case "post_page": {
      const q = String(args?.query ?? "").toLocaleLowerCase();
      const list = all()
        .filter((r) => !args?.kind || r.kind === args.kind)
        .filter((r) => !q || [r.body, r.title, r.name, r.summary, r.speaker].join(" ").toLocaleLowerCase().includes(q))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      const offset = Number(args?.offset ?? 0);
      return { items: list.slice(offset, offset + Number(args?.limit ?? 20)), total: list.length };
    }
    case "post_get":
      return all().find((r) => r.key === args?.key) ?? Promise.reject({ code: "validation", message: "not found" });
    case "post_counts": {
      const n = (k: PostKind) => all().filter((r) => r.kind === k).length;
      return { memories: n("memory"), writings: n("writing"), anecdotes: n("anecdote"), people: n("person"), experiences: n("experience"), lastAt: Math.max(...all().map((r) => r.updatedAt)) };
    }
    case "post_add": {
      const input = args?.input as PostInput;
      const kind = (input.kind === "note" ? "writing" : input.kind) as PostKind;
      const made = apply(item(kind, all().length + 100, { source: "owner", actor: "owner", createdAt: Date.now(), category: kind === "writing" ? (input.category ?? "not") : null, personId: input.personId ?? null, tellerPersonId: input.tellerPersonId ?? null, occurredOn: kind === "experience" ? (input.when ?? new Date().toISOString().slice(0, 10)) : null }), input);
      records = [made, ...all()];
      emit("post://changed", null);
      return made;
    }
    case "post_update": {
      const input = args?.input as PostInput;
      records = all().map((r) => (r.key === args?.key ? apply(r, input) : r));
      emit("post://changed", null);
      return all().find((r) => r.key === args?.key);
    }
    case "post_remove": {
      const gone = all().find((r) => r.key === args?.key);
      if (gone) forgotten = [{ recordKey: gone.key, summary: gone.body || gone.title || gone.name || "", sessionId: gone.sessionId, speaker: gone.speaker, actor: "owner", forgottenAt: Date.now() }, ...forgotten];
      records = all().filter((r) => r.key !== args?.key);
      emit("post://changed", null);
      return undefined;
    }
    case "post_forgotten": {
      const offset = Number(args?.offset ?? 0);
      return { items: forgotten.slice(offset, offset + Number(args?.limit ?? 20)), total: forgotten.length };
    }
    default:
      return NOT_POST;
  }
}
