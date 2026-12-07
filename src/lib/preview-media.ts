import type { AttachmentsAdded, MediaItem, MediaKind, MediaOwnerKind } from "@/lib/api";

const DAY = 86_400_000;
const NOW = Date.now();
const hex = (n: number) => `${n.toString(16).padStart(8, "0")}6d65646961${"0".repeat(32)}`.slice(0, 32);
let counter = 0;
let picked: { token: string; names: string[] } | null = null;

function item(kind: MediaKind, ownerKind: MediaOwnerKind, ownerKey: string, originalName: string, caption: string | null, takenOn: string | null, daysAgo: number): MediaItem {
  counter += 1;
  const id = hex(counter);
  return {
    id,
    kind,
    ownerKind,
    ownerKey: ownerKind === "standalone" ? id : ownerKey,
    path: "",
    originalName,
    mime: kind === "video" ? "video/mp4" : "audio/mp4",
    byteSize: kind === "video" ? 48_000_000 + counter * 1_300_000 : 3_200_000 + counter * 410_000,
    caption,
    position: 0,
    takenOn,
    createdAt: NOW - daysAgo * DAY,
    updatedAt: NOW - daysAgo * DAY,
  };
}

let media: MediaItem[] = [
  item("audio", "standalone", "", "babamin-dogum-gunu.m4a", "Babamın altmışıncı doğum gününde söylediğim şarkı", "2022-02-12", 40),
  item("video", "standalone", "", "dans-provasi.mov", "Düğünden önceki dans provamız", "2019-09-14", 30),
  item("audio", "standalone", "", "ayvalik-dalgalar.m4a", null, "2018-08-03", 12),
  item("video", "standalone", "", "aras-ilk-adim.mp4", "Aras'ın ilk adımları", "2022-07-30", 5),
];

export function mediaCounts() {
  return { videos: media.filter((m) => m.kind === "video").length, audios: media.filter((m) => m.kind === "audio").length };
}

export function attachToFirst(memoryId: string | undefined) {
  if (!memoryId || media.some((m) => m.ownerKind === "memory")) return;
  media = [...media, { ...item("audio", "memory", memoryId, "ninni.m4a", "Annemin bana söylediği ninni", null, 2), ownerKey: memoryId }];
}

export const NOT_MEDIA = Symbol("not media");

export function mediaPreview(cmd: string, args: Record<string, unknown> | undefined): unknown {
  switch (cmd) {
    case "media_list":
      return media;
    case "attachments_add": {
      const ownerKind = args?.ownerKind as MediaOwnerKind;
      const ownerKey = String(args?.ownerKey ?? "");
      const added = [item("audio", ownerKind, ownerKey, "sarki.m4a", null, null, 0), item("video", ownerKind, ownerKey, "o-gun.mp4", null, null, 0)].map((m, i) => ({ ...m, position: media.filter((x) => x.ownerKind === ownerKind && x.ownerKey === ownerKey).length + i }));
      media = [...media, ...added];
      return { photos: [], media: added, rejected: [{ name: "notlar.txt", reason: "Bu dosya türü eklenemiyor." }] } satisfies AttachmentsAdded;
    }
    case "media_pick":
      picked = { token: hex(9000 + counter), names: args?.kind === "video" ? ["mezuniyet.mp4", "dans.mov"] : ["yaz-aksami.m4a", "ninni.mp3"] };
      return { token: picked.token, candidates: picked.names.map((name, index) => ({ index, name, kind: name.endsWith(".mp4") ? "video" : "audio", byteSize: 12_000_000, error: null })) };
    case "media_add_standalone": {
      const items = (args?.items as { index: number; caption: string | null; takenOn: string | null }[]) ?? [];
      const names = picked?.names ?? [];
      const added = items.map((x) => item(names[x.index]?.endsWith(".mp4") ? "video" : "audio", "standalone", "", names[x.index] ?? "dosya", x.caption, x.takenOn, 0));
      media = [...media, ...added];
      picked = null;
      return { photos: [], media: added, rejected: [] } satisfies AttachmentsAdded;
    }
    case "media_update_caption": {
      media = media.map((m) => (m.id === args?.mediaId ? { ...m, caption: (args?.caption as string | null) ?? null, updatedAt: Date.now() } : m));
      return media.find((m) => m.id === args?.mediaId);
    }
    case "media_update_date": {
      media = media.map((m) => (m.id === args?.mediaId ? { ...m, takenOn: (args?.takenOn as string | null) ?? null, updatedAt: Date.now() } : m));
      return media.find((m) => m.id === args?.mediaId);
    }
    case "media_delete":
      media = media.filter((m) => m.id !== args?.mediaId);
      return null;
    default:
      return NOT_MEDIA;
  }
}
