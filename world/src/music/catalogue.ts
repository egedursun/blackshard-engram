import data from "../../assets/music.json";
import type { DayPart } from "../protocol/DayPart";
import type { Season } from "../protocol/Season";

export type Genre = (typeof data.genres)[number];

export type Ambient = { parts: DayPart[]; seasons: Season[] };

export type Track = {
  id: string;
  title: string;
  artist: string;
  genre: Genre | null;
  ambient: Ambient | null;
  seconds: number;
  bpm?: number;
  beat?: number;
  bytes: number;
  sha256: string;
  licence: string;
  licence_url: string;
  licence_name: string;
  source: string;
  origin: string;
  attribution: boolean;
  checked: string;
  evidence: string;
  lufs: number;
};

export type Catalogue = { lufs: number; bitrate: { music: string; ambient: string }; genres: Genre[]; tracks: Track[] };

export const MUSIC = data as unknown as Catalogue;

export const GENRES: Genre[] = MUSIC.genres;

export const MUSIC_ROUTE = "/music/";

export function musicUrl(track: Pick<Track, "id">): string {
  return `${MUSIC_ROUTE}${track.id}.opus`;
}

export function playerTracks(genre?: Genre | null): Track[] {
  return MUSIC.tracks.filter((t) => t.genre !== null && (!genre || t.genre === genre));
}

export function ambientTracks(): Track[] {
  return MUSIC.tracks.filter((t) => t.ambient !== null);
}

export function trackById(id: string | null | undefined): Track | null {
  return MUSIC.tracks.find((t) => t.id === id) ?? null;
}

export type CreditGroup = { key: Genre | "ambient"; tracks: Track[] };

export function credits(): CreditGroup[] {
  const byTitle = (a: Track, b: Track) => a.title.localeCompare(b.title, "en") || a.artist.localeCompare(b.artist, "en");
  const groups: CreditGroup[] = GENRES.map((g) => ({ key: g, tracks: playerTracks(g).sort(byTitle) }));
  groups.push({ key: "ambient", tracks: MUSIC.tracks.filter((t) => t.genre === null).sort(byTitle) });
  return groups.filter((g) => g.tracks.length > 0);
}
