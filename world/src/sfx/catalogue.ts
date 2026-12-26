import data from "../../assets/sfx.json";
import type { Category } from "../audio/rules";
import { SFX_ROUTE, SFX_TRIM_MAX } from "./rules";

export type SfxCategory = Exclude<Category, "voice" | "music" | "ambient_music">;

export type SoundCategory = SfxCategory | "music";

export type Sound = {
  id: string;
  category: SoundCategory;
  what: string;
  title: string;
  author: string;
  licence: string;
  licence_url: string;
  licence_name: string;
  source: string;
  origin: string;
  attribution: boolean;
  checked: string;
  evidence: string;
  changes: string;
  loop: boolean;
  seconds: number;
  loop_seconds: number | null;
  bytes: number;
  lufs: number | null;
  peak: number;
  seam_db: number | null;
  pitch?: number | null;
};

export type SfxCatalogue = { lufs: number; peak: number; bitrate: string; sounds: Sound[] };

export const SFX_CATALOGUE = data as unknown as SfxCatalogue;

export const SFX_CATEGORIES: SfxCategory[] = ["footsteps", "water", "machines", "robots", "ambience", "life"];

export const CREDIT_GROUPS: SoundCategory[] = [...SFX_CATEGORIES, "music"];

const byId = new Map(SFX_CATALOGUE.sounds.map((s) => [s.id, s]));

export function soundById(id: string): Sound | null {
  return byId.get(id) ?? null;
}

export function trimOf(id: string): number {
  const s = byId.get(id);
  if (!s || s.lufs === null) return 1;
  return Math.min(SFX_TRIM_MAX, 10 ** ((SFX_CATALOGUE.lufs - s.lufs) / 20));
}

export function sfxUrl(sound: Pick<Sound, "id">): string {
  return `${SFX_ROUTE}${sound.id}.opus`;
}

export type SfxCredit = Pick<Sound, "title" | "author" | "licence" | "licence_url" | "source"> & { ids: string[] };

export type SfxCreditGroup = { key: SoundCategory; credits: SfxCredit[]; sounds: number };

export function shownTitle(title: string): string {
  return title
    .split(" + ")
    .map((part) => part.replace(/\.(wav|flac|aiff?|mp3|ogg|opus|m4a)$/i, "").trim())
    .join(" + ");
}

export function sfxCredits(): SfxCreditGroup[] {
  return CREDIT_GROUPS.map((key) => {
    const bySource = new Map<string, SfxCredit>();
    for (const s of SFX_CATALOGUE.sounds.filter((x) => x.category === key)) {
      const at = `${s.source}|${s.title}`;
      const c = bySource.get(at) ?? { title: shownTitle(s.title), author: s.author, licence: s.licence, licence_url: s.licence_url, source: s.source, ids: [] };
      c.ids.push(s.id);
      bySource.set(at, c);
    }
    const credits = [...bySource.values()].sort((a, b) => a.title.localeCompare(b.title, "en") || a.author.localeCompare(b.author, "en"));
    return { key, credits, sounds: credits.reduce((n, c) => n + c.ids.length, 0) };
  }).filter((g) => g.credits.length > 0);
}
