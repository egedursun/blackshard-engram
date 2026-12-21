import type { ArchiveItem, ArchiveQuery, Artifact } from "@/lib/api";

export const NOT_ARCHIVE = Symbol("not archive");

const now = Date.now();
const hour = 3_600_000;
const day = 24 * hour;

function sent(id: string, partial: Partial<ArchiveItem> & Pick<ArchiveItem, "kind" | "category" | "title">): ArchiveItem {
  return {
    id: id.repeat(32 / id.length),
    side: "sent",
    mime: null,
    bytes: 0,
    chars: 0,
    durationMs: null,
    heard: null,
    speaker: "Deniz",
    speakerName: null,
    sentByYou: false,
    source: "chat",
    sessionId: "c".repeat(32),
    sessionTitle: "Kapadokya planı",
    path: null,
    language: null,
    version: null,
    lines: null,
    files: null,
    excerpt: null,
    head: null,
    svg: null,
    thumb: null,
    textOnly: false,
    prompt: null,
    seed: null,
    reason: null,
    width: null,
    height: null,
    written: false,
    missing: false,
    song: null,
    createdAt: now - hour,
    updatedAt: now - hour,
    ...partial,
  };
}

const TRANSCRIPT = "Length: 1:28 · loudness: average -20 dBFS, peak -3 dBFS · language: tr · speakers: 2.\n\nSpeech:\n[0:00–0:06] Speaker 1: Balon turu sabah altıyı çeyrek geçe Göreme'den kalkıyormuş.\n[0:07–0:12] Speaker 2: O zaman beşte otelden çıkmamız lazım, değil mi?\n[0:13–0:20] Speaker 1: Evet, bir de sıcak bir şeyler alalım, yukarısı soğuk oluyor.\n\nNo speech: 0:20–0:24.";

let items: ArchiveItem[] = [
  sent("a1", { kind: "audio", category: "audio", title: "sesli-not-kapadokya.m4a", mime: "audio/mp4", bytes: 1_840_000, durationMs: 88_000, heard: "ready", excerpt: "Balon turu sabah altıyı çeyrek geçe Göreme'den kalkıyormuş. O zaman beşte otelden çıkmamız lazım, değil mi?", createdAt: now - 20 * 60_000 }),
  sent("b2", { kind: "video", category: "videos", title: "doğum günü.mp4", mime: "video/mp4", bytes: 48_200_000, heard: "pending", speaker: null, sessionTitle: "Yeni sohbet", createdAt: now - 40 * 60_000 }),
  sent("9a", { kind: "document", category: "documents", title: "Mimari Hizmet Teklifi Şablon.md", mime: "text/markdown", bytes: 3_100, chars: 2_884, speaker: "a1".repeat(16), speakerName: "Deniz Leyla Aksu", sessionTitle: "Deniz Leyla Aksu", createdAt: now - 18 * 60_000 }),
  sent("9b", { kind: "document", category: "documents", title: "Proje notları.md", mime: "text/markdown", bytes: 1_200, chars: 1_120, speaker: "a1".repeat(16), speakerName: "Deniz Leyla Aksu", sentByYou: true, sessionTitle: "Deniz Leyla Aksu", createdAt: now - 25 * 60_000 }),
  sent("c3", { kind: "document", category: "documents", title: "Kira sözleşmesi.pdf", mime: "application/pdf", bytes: 412_000, chars: 18_340, createdAt: now - 3 * hour }),
  sent("d4", { kind: "package", category: "packages", title: "tatil-fotograflari.zip", mime: "application/zip", bytes: 92_500_000, files: 3, createdAt: now - day }),
  sent("e5", { kind: "file", category: "other", title: "ev-plani.psd", mime: "image/vnd.adobe.photoshop", bytes: 27_400_000, speaker: "Mehmet", sessionId: null, sessionTitle: null, createdAt: now - 2 * day }),
  sent("f6", { kind: "image", category: "images", title: "Görsel 1.jpg", mime: "image/jpeg", bytes: 380_000, source: "api", speaker: null, sessionId: null, sessionTitle: null, createdAt: now - 3 * day }),
  sent("a7", { kind: "audio", category: "audio", title: "telefon-kaydı.mp3", mime: "audio/mpeg", bytes: 6_100_000, durationMs: 402_000, heard: "failed", sessionTitle: null, createdAt: now - 5 * day }),
  sent("b8", { kind: "document", category: "code", title: "hesap.py", mime: "text/x-python", bytes: 2_100, chars: 2_048, speaker: "Mehmet", sessionTitle: "Emeklilik", createdAt: now - 8 * day }),
];

const SEA = new URL("./preview-assets/sea.png", import.meta.url).href;
const OWN_MADE: ArchiveItem[] = [
  sent("dd", { side: "made", kind: "drawing", category: "images", title: "Denize bakan iskele", mime: "image/png", bytes: 1_240_000, path: SEA, thumb: SEA, prompt: "Suluboya, sakin bir sabah; denize uzanan ahşap bir iskele, açık turkuaz deniz, hafif bulutlu gökyüzü.", seed: 482913, reason: "request", width: 1024, height: 768, createdAt: now - 2 * hour, updatedAt: now - 2 * hour }),
  sent("dc", {
    side: "made",
    kind: "song",
    category: "audio",
    title: "Sabah çayı",
    mime: "audio/mpeg",
    bytes: 2_420_000,
    durationMs: 123_000,
    path: `${window.location.origin}/preview-song.mp3`,
    language: "tr",
    excerpt: "Deniz'le Kadıköy'deki sabahlar",
    prompt: "warm indie folk ballad, fingerpicked acoustic guitar, soft piano, brushed drums, intimate male vocal in his thirties",
    seed: 1234,
    reason: "proactive",
    song: {
      style: "warm indie folk ballad, fingerpicked acoustic guitar, soft piano, brushed drums, intimate male vocal in his thirties",
      lyrics: "[Verse 1]\nSabah çayı buğulanır camda\nBir şarkı kalır yarım ağzımda\n\n[Chorus]\nGel otur yanıma, anlat bana\nGünler geçer ama biz kalırız burada",
      voice: "own",
      about: "Deniz'le Kadıköy'deki sabahlar",
      bpm: 92,
      keyscale: "A minor",
      timesignature: "4",
    },
    createdAt: now - 90 * 60_000,
    updatedAt: now - 90 * 60_000,
  }),
  sent("ee", { side: "made", written: true, kind: "folder", category: "other", title: "tatil-sitesi", path: "/Users/elif/Documents/BlackShard/tatil-sitesi", reason: "shell", createdAt: now - 30 * 60_000, updatedAt: now - 30 * 60_000 }),
  sent("ef", { side: "made", written: true, kind: "document", category: "documents", title: "kapadokya-rotası.md", mime: "text/markdown", bytes: 2_310, path: "/Users/elif/Documents/BlackShard/kapadokya-rotası.md", reason: "file", createdAt: now - 50 * 60_000, updatedAt: now - 50 * 60_000 }),
  sent("fa", { side: "made", written: true, missing: true, kind: "video", category: "videos", title: "balon-turu.mp4", mime: "video/mp4", path: "/Users/elif/Documents/BlackShard/balon-turu.mp4", reason: "shell", createdAt: now - 4 * hour, updatedAt: now - 4 * hour }),
];

const TEXTS: Record<string, string> = {
  ["ee".repeat(16)]: ["tatil-sitesi", "index.html", "style.css", ...Array.from({ length: 298 }, (_, i) => `img/foto-${String(i + 1).padStart(3, "0")}.jpg`)].join("\n"),
  ["ef".repeat(16)]: "# Kapadokya rotası\n\n1. Gün: Göreme, balon turu, Açık Hava Müzesi.\n2. Gün: Ihlara Vadisi ve Derinkuyu yeraltı şehri.",
  ["a1".repeat(16)]: TRANSCRIPT,
  ["c3".repeat(16)]: "KİRA SÖZLEŞMESİ\n\nKiraya veren: Ayşe Yılmaz\nKiracı: Deniz Kaya\n\n1. Aylık kira bedeli 18.000 TL olup her ayın beşinde ödenir.\n2. Depozito iki aylık kira bedelidir.",
  ["d4".repeat(16)]: "tatil-fotograflari.zip\nkapadokya/balon.jpg\nkapadokya/peri-bacalari.jpg\nnotlar.txt",
  ["b8".repeat(16)]: "aylik = 2500\nyil = 15\nfaiz = 0.04",
};

function made(a: Artifact, content: string): ArchiveItem {
  return {
    id: a.id,
    speakerName: null,
    sentByYou: false,
    side: "made",
    category: a.kind === "document" || a.kind === "slides" || a.kind === "sheet" ? "documents" : a.kind === "svg" ? "images" : "code",
    kind: a.kind,
    title: a.title,
    mime: null,
    bytes: a.chars,
    chars: a.chars,
    durationMs: null,
    heard: null,
    speaker: a.speaker,
    source: a.source,
    sessionId: a.sessionId,
    sessionTitle: a.sessionId ? "Deniz'le sohbet" : null,
    path: `/preview/artifacts/${a.id}`,
    language: a.language,
    version: a.version,
    lines: a.lines,
    files: null,
    excerpt: null,
    head: a.kind === "svg" || a.kind === "slides" ? null : content.split("\n").filter((line, i, all) => i > 0 || line.trim() || all.length === 1).slice(0, 10).map((line) => line.slice(0, 120)).join("\n").trimEnd() || null,
    svg: a.kind === "svg" ? content : null,
    thumb: null,
    textOnly: false,
    prompt: null,
    seed: null,
    reason: null,
    width: null,
    height: null,
    written: false,
    missing: false,
    song: null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

function fold(text: string): string {
  return text.toLocaleLowerCase("tr");
}

function tally(list: ArchiveItem[], categories: string[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(categories.map((c) => [c, 0]));
  out.all = list.length;
  for (const item of list) out[item.category] = (out[item.category] ?? 0) + 1;
  return out;
}

export function clearSentPreview() {
  items = [];
}

export function archivePreview(cmd: string, args: Record<string, unknown> | undefined, artifacts: () => { artifact: Artifact; content: string }[]): unknown {
  switch (cmd) {
    case "archive_unmoved":
      return { count: 0, folders: [] };
    case "archive_list": {
      const q = args?.query as ArchiveQuery;
      const madeItems = [...artifacts().map((a) => made(a.artifact, a.content)), ...OWN_MADE];
      const side = q.side === "made" ? madeItems : items;
      const cats = ["documents", "code", "images", "audio", "videos", "packages", "other"];
      let pool = side.slice();
      const speakers = [...new Set(pool.flatMap((i) => (i.speaker ? [i.speaker] : [])))].sort();
      const sources = [...new Set(pool.map((i) => i.source))].sort();
      if (q.unnamed) pool = pool.filter((i) => !i.speaker);
      else if (q.speaker) pool = pool.filter((i) => fold(i.speaker ?? "") === fold(q.speaker ?? ""));
      if (q.source) pool = pool.filter((i) => i.source === q.source);
      const needle = fold(q.query.trim());
      const words = needle.split(/\s+/).filter(Boolean);
      if (words.length) pool = pool.filter((i) => words.every((w) => fold([i.title, i.speaker ?? "", i.sessionTitle ?? "", i.excerpt ?? "", TEXTS[i.id] ?? ""].join(" ")).includes(w)));
      const shown = tally(pool, cats);
      if (q.category !== "all") pool = pool.filter((i) => i.category === q.category);
      const order: Record<string, (a: ArchiveItem, b: ArchiveItem) => number> = {
        oldest: (a, b) => a.createdAt - b.createdAt,
        updated: (a, b) => b.updatedAt - a.updatedAt,
        name: (a, b) => a.title.localeCompare(b.title, "tr"),
        largest: (a, b) => b.bytes - a.bytes,
        newest: (a, b) => b.createdAt - a.createdAt,
      };
      pool.sort(order[q.sort] ?? order.newest);
      const offset = pool.length > 0 && q.offset >= pool.length ? Math.floor((pool.length - 1) / q.limit) * q.limit : q.offset;
      return {
        items: pool.slice(offset, offset + q.limit),
        total: pool.length,
        offset,
        counts: { sent: tally(items, cats), made: tally(madeItems, cats), shown },
        speakers,
        sources,
        listening: items.filter((i) => i.heard === "pending").length,
      };
    }
    case "archive_item": {
      const madeItems = [...artifacts().map((a) => made(a.artifact, a.content)), ...OWN_MADE];
      return [...items, ...madeItems].find((i) => i.id === args?.id) ?? null;
    }
    case "archive_text":
      return TEXTS[String(args?.id)] ?? "";
    case "archive_entries": {
      const lines = (TEXTS[String(args?.id)] ?? "").split("\n").slice(1).filter(Boolean);
      return lines.map((path, i) => ({ path, bytes: String(args?.id).startsWith("ee") ? 18_000 + i * 731 : null }));
    }
    case "archive_entry_text":
      return String(args?.path).endsWith(".css") ? "h1 {\n  color: teal;\n  font-family: Georgia, serif;\n}\n" : '<!doctype html>\n<html lang="tr">\n  <head>\n    <title>Kapadokya</title>\n    <link rel="stylesheet" href="style.css" />\n  </head>\n  <body>\n    <h1>Kapadokya tatili</h1>\n  </body>\n</html>\n';
    case "archive_entry_reveal":
      return undefined;
    case "archive_file_forget":
      OWN_MADE.splice(OWN_MADE.findIndex((i) => i.id === args?.id) >>> 0, 1);
      return undefined;
    case "archive_save_copy":
      return "/Users/elif/Masaüstü/" + (items.find((i) => i.id === args?.id)?.title ?? "dosya");
    case "archive_reveal":
      return undefined;
    case "agent_memory_remove":
      if (items.some((i) => i.id === args?.id)) {
        items = items.filter((i) => i.id !== args?.id);
        return undefined;
      }
      return NOT_ARCHIVE;
    default:
      return NOT_ARCHIVE;
  }
}
