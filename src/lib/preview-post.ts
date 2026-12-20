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

function talk(L: (a: string, b: string) => string): PostItem["segments"] {
  const at = (h: number, m: number) => new Date(2026, 10, 20, h, m).getTime();
  const lines: [number, boolean, string, string][] = [
    [at(10, 12), false, "Haberin var mı, Elif kazandı!", "Have you heard, Elif got in!"],
    [at(10, 12), true, "Gerçekten mi? Ne güzel! Hangi üniversite?", "Really? How wonderful! Which university?"],
    [at(10, 13), false, "Ankara'da, tıp. Şimdi bir ev bakıyoruz.", "Ankara, medicine. Now we are looking for a flat."],
    [at(10, 14), true, "Kızılay'a yakın olsun derim; okula yürüyerek gider.", "I'd look near Kızılay; she can walk to school."],
    [at(10, 15), false, "Aynen öyle düşündük. Sen olsan bütçeyi nasıl ayarlardın?", "That's what we thought. How would you plan the budget?"],
    [at(10, 16), true, "Önce bursları bir araştıralım, sonra kirayı konuşuruz.", "Let's look at scholarships first, then talk about rent."],
  ];
  return lines.map(([atMs, isSelf, tr, en], seq) => ({ seq, atMs, label: isSelf ? L("Ben", "Me") : "Ayşe", isSelf, text: L(tr, en) }));
}

function seed(): PostItem[] {
  const tr = !/[?&]lang=en/.test(window.location.search);
  const L = (a: string, b: string) => (tr ? a : b);
  return [
    item("memory", 1, { body: L("Ayşe'nin kızı Elif Ankara'da tıp kazandı; Ayşe sevinçten ağladı.", "Ayşe's daughter Elif got into medicine in Ankara; Ayşe cried with joy."), dateSpec: "2026-11", dateFrom: "2026-11-01", dateTo: "2026-11-30", speaker: "Ayşe", sessionId: session, messageSeq: 4 }),
    item("memory", 2, { body: L("Torunum Deniz ilk adımlarını attı.", "My grandson Deniz took his first steps."), dateSpec: "2026-12-14", dateFrom: "2026-12-14", dateTo: "2026-12-14", source: "owner", actor: "owner", ownerEditedAt: now - 2 * DAY }),
    item("memory", 3, { body: L("Komşunun kedisi Pamuk kayboldu, sokakta arıyorlar.", "The neighbour's cat Pamuk went missing; they are searching the street."), dateSpec: "2026-12-02", dateFrom: "2026-12-02", dateTo: "2026-12-02", sessionId: "d".repeat(32), sessionGone: true }),
    item("writing", 4, { title: L("Kahve", "Coffee"), body: L("Sabah kahvesi her zaman şekersiz ve sade.", "Morning coffee is always plain, no sugar."), category: "not", speaker: "Ayşe", sessionId: session }),
    item("writing", 5, { body: L("# Mimari Hizmet Teklifi – Şablon\n\nSayın **Ege Bey**,\n\nBu teklif, konut projesinin avan ve uygulama aşamalarını kapsar.\n\n## Kapsam\n- Avan proje\n- Uygulama projesi\n- Şantiye denetimi\n\n## Ücret\nToplam ücret üç taksitte ödenir.\n\nSaygılarımla,\nDeniz", "# Architecture Services Proposal – Template\n\nDear **Mr. Ege**,\n\nThis proposal covers the preliminary and construction drawings for the house.\n\n## Scope\n- Preliminary design\n- Construction drawings\n- Site supervision\n\n## Fee\nThe fee is paid in three instalments.\n\nKind regards,\nDeniz"), category: "mektup", artifactId: "e".repeat(32), speaker: "Ege Dogan Dursun", caller: "4d48d8627cc947af98846163ca2eb276", sessionId: session, piece: { kind: "document", language: null, title: L("Mimari Hizmet Teklifi – Şablon", "Architecture Services Proposal – Template"), lines: 18, chars: 380 } }),
    item("writing", 16, { body: "Ürün,Fiyat,Stok\nKahve,120,14\nÇay,80,30\nSüt,35,22\nEkmek,15,40\nPeynir,210,8\nZeytin,160,12\nBal,320,5\nReçel,95,9\nYumurta,4,120\nUn,45,18", artifactId: "1".repeat(32), speaker: "Ali", source: "api", piece: { kind: "sheet", language: null, title: L("Ürün Fiyatları", "Product prices"), lines: 11, chars: 140 } }),
    item("writing", 17, { body: "def rampa_egimi(yukseklik, uzunluk):\n    if uzunluk <= 0:\n        raise ValueError(\"uzunluk pozitif olmalı\")\n    return yukseklik / uzunluk * 100\n\n\nfor h in (10, 20, 30):\n    print(h, rampa_egimi(h, 120))\n", artifactId: "2".repeat(32), piece: { kind: "code", language: "python", title: L("Rampa eğimi hesaplayıcı", "Ramp slope calculator"), lines: 8, chars: 190 } }),
    item("writing", 18, { body: L("# Hafta sonu\n\n- Cumartesi: pazar\n- Pazar: bahçe\n\n---\n\n# Bahçe planı\n\n- Domates\n- Biber", "# Weekend\n\n- Saturday: market\n- Sunday: garden\n\n---\n\n# Garden plan\n\n- Tomatoes\n- Peppers"), artifactId: "3".repeat(32), speaker: "Ali", source: "mcp", piece: { kind: "slides", language: null, title: L("Hafta sonu", "Weekend"), lines: 11, chars: 120 } }),
    item("writing", 19, { body: "<!doctype html><html><body style=\"font-family:sans-serif;padding:24px\"><h1>Deneme sayfası</h1><p>Merhaba!</p></body></html>", artifactId: "4".repeat(32), speaker: "Ege Dursun", piece: { kind: "html", language: null, title: L("Deneme sayfası", "Test page"), lines: 1, chars: 120 } }),
    item("writing", 20, { body: "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 120 80\"><rect width=\"120\" height=\"80\" fill=\"#efe7ff\"/><circle cx=\"60\" cy=\"40\" r=\"24\" fill=\"#7c5cff\"/></svg>", artifactId: "5".repeat(32), speaker: "Ege Dursun", piece: { kind: "svg", language: null, title: L("Deneme çizimi", "Test drawing"), lines: 1, chars: 160 } }),
    item("writing", 6, { body: L("Sofrada herkes, çay buğusu...", "Everyone at the table, steam from the tea..."), artifactId: "f".repeat(32), piece: { kind: "document", language: null, title: L("Bayram şiiri", "A holiday poem"), lines: 1, chars: 30 } }),
    item("experience", 7, { title: L("Ayşe ile kahve sohbeti", "Coffee talk with Ayşe"), summary: L("Ayşe, Elif'in tıp kazandığını anlattı; birlikte Ankara'daki ev arayışını konuştuk.", "Ayşe told me Elif got into medicine; we talked about finding her a home in Ankara."), occurredOn: "2026-11-20", startTime: "10:12", messageCount: 14, speaker: "Ayşe", sessionId: session, source: "auto", actor: "auto", transcript: L("[10:12] Ayşe: Haberin var mı, Elif kazandı!\n[10:12] Ben: Gerçekten mi? Ne güzel!", "[10:12] Ayşe: Have you heard, Elif got in!\n[10:12] Me: Really? How wonderful!"), segments: talk(L) }),
    item("experience", 8, { title: L("Engram'la ilk sohbet", "First talk with the engram"), summary: L("Sahibimle yeni hafızamı konuştuk.", "Talked with my owner about my new memory."), occurredOn: "2026-12-01", startTime: "21:40", messageCount: 6, source: "auto", actor: "auto" }),
    item("experience", 12, { title: "Ege Dogan Dursun", summary: L("**Konuştuğum kişi:**\n- Ege (ID: 4d48d8627cc947af98846163ca2eb276). Bana \"Deniz Hanım\" diye hitap ediyor.\n\n**Olanlar:**\n- Bana \"Dene\" diye bir dosya gönderdi; birlikte baktık.\n- Bir teklif üzerinde çalışıyor.\n\nTone and feelings:\n- Sıcak ve saygılı.", "**The person I talked with:**\n- Ege (ID: 4d48d8627cc947af98846163ca2eb276). Calls me \"Deniz Hanım\".\n\n**What happened:**\n- He sent me a file called \"Dene\"; we looked at it together.\n- He is working on a proposal."), occurredOn: "2026-12-17", startTime: "00:40", messageCount: 10, speaker: "Ege Dogan Dursun", caller: "4d48d8627cc947af98846163ca2eb276", sessionId: session, source: "collective", actor: "auto" }),
    item("experience", 13, { title: "Ege Dogan Dursun · MCP", summary: L("Person I'm talking to:\n- Unknown.\n\nWhat happened:\n- Asked for the **budget** sheet; I made it.", "Person I'm talking to:\n- Unknown.\n\nWhat happened:\n- Asked for the **budget** sheet; I made it."), occurredOn: "2026-12-15", startTime: "21:20", messageCount: 4, source: "chat", actor: "auto" }),
    item("experience", 14, { title: "94e2c9d43b994b56864cd509e1cf3a94", summary: L("Konuştuğum kişi:\n- Sistemde kimliği yalnızca \"94e2c9d43b994b56864cd509e1cf3a94\" olarak görünüyor.", "The person I talked with:\n- Shown only as \"94e2c9d43b994b56864cd509e1cf3a94\"."), occurredOn: "2026-12-14", startTime: "09:05", messageCount: 2, speaker: "94e2c9d43b994b56864cd509e1cf3a94", caller: "94e2c9d43b994b56864cd509e1cf3a94", source: "collective", actor: "auto", sessionId: "e".repeat(32), sessionGone: true }),
    item("experience", 15, { title: L("Kendiliğinden · Ali", "On its own · Ali"), summary: null, occurredOn: "2026-12-13", startTime: "08:00", messageCount: 1, speaker: "Ali", source: "chat", actor: "proactive" }),
    item("person", 9, { personId: previewPersonId(2), name: "Ahmet Yılmaz", relation: L("Ayşe'nin damadı", "Ayşe's son-in-law"), rol: "esit", yakinlik: "yakin", body: L("Ayşe ile evlendiler.", "He and Ayşe got married."), speaker: "Ayşe", sessionId: session }),
    item("person", 10, { name: L("Deniz Hanım", "Mrs. Deniz"), relation: L("yeni komşum", "my new neighbour"), rol: "esit", yakinlik: "uzak", source: "owner", actor: "owner", ownerEditedAt: now - 3 * DAY }),
    item("anecdote", 11, { body: L("Seni bisiklet sürerken düşerken hatırlıyorum; dizin kanamıştı ama ağlamamıştın.", "I remember you falling off your bike; your knee was bleeding but you didn't cry."), dateSpec: "1975", dateFrom: "1975-01-01", dateTo: "1975-12-31", tellerName: "Ayşe", speaker: "Ayşe", sessionId: session }),
  ];
}

let records: PostItem[] | null = null;
let forgotten: ForgottenItem[] = [];

function mode(): string {
  return new URLSearchParams(window.location.search).get("post") ?? "";
}

function many(): PostItem[] {
  const tr = !/[?&]lang=en/.test(window.location.search);
  const people = ["Ayşe", "Mert", "Deniz", null];
  return Array.from({ length: 1000 }, (_, i) => {
    const day = new Date(now - i * DAY).toISOString().slice(0, 10);
    return item("memory", 200 + i, { body: tr ? `Klondan sonraki ${i + 1}. anı: kısa bir not, o günün küçük bir ayrıntısı.` : `Memory ${i + 1} after the clone: a short note, a small detail of that day.`, dateSpec: day, dateFrom: day, dateTo: day, speaker: people[i % 4], sessionId: i % 4 === 3 ? null : session, source: i % 4 === 3 ? "owner" : "chat", actor: i % 4 === 3 ? "owner" : "clone" });
  });
}

function all(): PostItem[] {
  if (!records) {
    records = mode() === "empty" ? [] : mode() === "many" ? many() : seed();
    if (mode() === "many") forgotten = records.slice(0, 26).map((r, i) => ({ recordKey: r.key, summary: r.body, sessionId: r.sessionId, speaker: r.speaker, actor: i % 3 === 0 ? "owner" : i % 3 === 1 ? "clone" : "rewind", forgottenAt: now - i * 3_600_000 }));
  }
  return records;
}

function day(r: PostItem): string {
  return r.dateFrom ?? r.occurredOn ?? new Date(r.createdAt).toISOString().slice(0, 10);
}

function gone(r: PostItem): boolean {
  return r.sessionGone;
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
      if (mode() === "error") return Promise.reject({ code: "internal", message: "database is locked" });
      if (mode() === "loading") return new Promise(() => undefined);
      const q = String(args?.query ?? "").toLocaleLowerCase();
      const oldest = args?.sort === "oldest";
      const list = all()
        .filter((r) => !args?.kind || r.kind === args.kind)
        .filter((r) => !q || [r.body, r.title, r.name, r.summary, r.speaker].join(" ").toLocaleLowerCase().includes(q))
        .filter((r) => !args?.speaker || r.speaker === args.speaker)
        .filter((r) => !args?.source || (args.source === "owner" ? r.source === "owner" : args.source === "gone" ? gone(r) : r.source !== "owner" && !gone(r)))
        .sort((a, b) => (args?.sort === "recent" ? b.updatedAt - a.updatedAt : (oldest ? day(a).localeCompare(day(b)) : day(b).localeCompare(day(a))) || b.updatedAt - a.updatedAt));
      const offset = Number(args?.offset ?? 0);
      return { items: list.slice(offset, offset + Number(args?.limit ?? 20)), total: list.length };
    }
    case "post_speakers":
      return [...new Set(all().filter((r) => !args?.kind || r.kind === args.kind).map((r) => r.speaker).filter((s): s is string => Boolean(s)))].sort((a, b) => a.localeCompare(b));
    case "post_get":
      if (mode() === "loading") return new Promise(() => undefined);
      if (String(args?.key).startsWith("artifact:")) {
        const wanted = String(args?.key).slice("artifact:".length);
        return all().find((r) => r.artifactId === wanted) ?? all().find((r) => r.artifactId) ?? Promise.reject({ code: "validation", message: "not found" });
      }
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
      all();
      const offset = Number(args?.offset ?? 0);
      return { items: forgotten.slice(offset, offset + Number(args?.limit ?? 20)), total: forgotten.length };
    }
    default:
      return NOT_POST;
  }
}
