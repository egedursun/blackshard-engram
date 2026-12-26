import { createHash } from "node:crypto";
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { MUSIC, GENRES, ambientTracks, credits, musicUrl, playerTracks } from "../src/music/catalogue";
import { GENRE_NAMES } from "../src/music/genres";
import { AMBIENT, MUSIC_RULES } from "../src/music/rules";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "assets", "music");

function head(file: string, n: number): Buffer {
  const fd = openSync(file, "r");
  const buf = Buffer.alloc(n);
  readSync(fd, buf, 0, n, 0);
  closeSync(fd);
  return buf;
}

function licenceUrl(licence: string): RegExp {
  if (licence === "CC0 1.0") return /^https:\/\/creativecommons\.org\/publicdomain\/zero\/1\.0\/$/;
  if (licence === "PDM 1.0") return /^https:\/\/creativecommons\.org\/publicdomain\/mark\/1\.0\/$/;
  const m = licence.match(/^CC BY (\d\.\d)(?: ([A-Z]{2}))?$/)!;
  return new RegExp(`^https://creativecommons\\.org/licenses/by/${m[1].replace(".", "\\.")}/${m[2] ? `${m[2].toLowerCase()}/` : ""}$`);
}

describe("the music manifest", () => {
  it("ships only CC0, the Public Domain Mark and CC BY, never a non-commercial, no-derivatives or share-alike licence", () => {
    for (const t of MUSIC.tracks) {
      expect(t.licence, t.id).toMatch(MUSIC_RULES.licence);
      expect(`${t.licence} ${t.licence_url} ${t.licence_name}`, t.id).not.toMatch(/\b(NC|ND|SA)\b|-nc|-nd|-sa|noncommercial|nonderiv|sharealike|share-alike/i);
      expect(t.licence_url, t.id).toMatch(licenceUrl(t.licence));
      expect(t.licence_name.length, t.id).toBeGreaterThan(0);
      expect(t.attribution, t.id).toBe(t.licence.startsWith("CC BY"));
    }
  });

  it("names for every track where it came from, when its licence was checked and on what evidence", () => {
    for (const t of MUSIC.tracks) {
      expect(new URL(t.source).protocol, t.id).toBe("https:");
      expect(MUSIC_RULES.hosts, t.id).toContain(new URL(t.source).hostname);
      expect(new URL(t.origin).protocol, t.id).toBe("https:");
      expect(t.checked, t.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(t.evidence.length, t.id).toBeGreaterThan(10);
      expect(t.title.trim().length, t.id).toBeGreaterThan(0);
      expect(t.artist.trim().length, t.id).toBeGreaterThan(0);
      expect(t.title, t.id).not.toMatch(/\.(mp3|ogg|wav)$/i);
    }
  });

  it("keeps every track as an Opus file of the listed size, and no file outside the list", () => {
    const listed = new Set(MUSIC.tracks.map((t) => `${t.id}.opus`));
    expect(readdirSync(dir).filter((f) => !f.startsWith(".")).sort()).toEqual([...listed].sort());
    for (const t of MUSIC.tracks) {
      const file = join(dir, `${t.id}.opus`);
      expect(statSync(file).size, t.id).toBe(t.bytes);
      const h = head(file, 64);
      expect(h.subarray(0, 4).toString("latin1"), t.id).toBe("OggS");
      expect(h.includes(Buffer.from("OpusHead")), t.id).toBe(true);
      expect(musicUrl(t)).toBe(`/music/${t.id}.opus`);
      expect(t.id).toMatch(/^[a-z0-9][a-z0-9-]{0,90}$/);
    }
  });

  it("lists the sha256 of every file, so the app can fetch it once and check it", () => {
    for (const t of MUSIC.tracks) expect(createHash("sha256").update(readFileSync(join(dir, `${t.id}.opus`))).digest("hex"), t.id).toBe(t.sha256);
    expect(new Set(MUSIC.tracks.map((t) => t.sha256)).size).toBe(MUSIC.tracks.length);
  });

  it("is loudness-normalised to one level and trimmed to real tracks", () => {
    expect(MUSIC.lufs).toBe(MUSIC_RULES.lufs);
    for (const t of MUSIC.tracks) {
      expect(Math.abs(t.lufs - MUSIC.lufs), t.id).toBeLessThanOrEqual(MUSIC_RULES.lufsSlack);
      expect(t.seconds, t.id).toBeGreaterThanOrEqual(MUSIC_RULES.shortest);
    }
  });

  it("has twenty genres with six to ten tracks each and a calm ambient set for every part of the day", () => {
    expect(GENRES).toEqual(MUSIC_RULES.genres);
    for (const g of GENRES) {
      const n = playerTracks(g).length;
      expect(n, g).toBeGreaterThanOrEqual(MUSIC_RULES.perGenre[0]);
      expect(n, g).toBeLessThanOrEqual(MUSIC_RULES.perGenre[1]);
      expect(GENRE_NAMES[g].tr.length * GENRE_NAMES[g].en.length).toBeGreaterThan(0);
    }
    const ambient = ambientTracks();
    expect(ambient.length).toBeGreaterThanOrEqual(MUSIC_RULES.ambient[0]);
    expect(ambient.length).toBeLessThanOrEqual(MUSIC_RULES.ambient[1]);
    for (const part of AMBIENT.parts)
      for (const season of ["winter", "spring", "summer", "autumn"] as const)
        expect(ambient.filter((t) => t.ambient!.parts.includes(part) && t.ambient!.seasons.includes(season)).length, `${part} ${season}`).toBeGreaterThanOrEqual(AMBIENT.minPool);
    for (const t of ambient) expect(t.ambient!.parts.length * t.ambient!.seasons.length, t.id).toBeGreaterThan(0);
    for (const t of MUSIC.tracks) expect(t.genre !== null || t.ambient !== null, t.id).toBe(true);
  });

  it("fits the shipped size the spec gives", () => {
    const total = MUSIC.tracks.reduce((a, t) => a + t.bytes, 0);
    expect(total).toBeGreaterThanOrEqual(MUSIC_RULES.totalBytes[0]);
    expect(total).toBeLessThanOrEqual(MUSIC_RULES.totalBytes[1]);
  });

  it("credits every CC BY track once, with its title, artist, licence and source", () => {
    const listed = credits().flatMap((g) => g.tracks);
    expect(new Set(listed.map((t) => t.id)).size).toBe(listed.length);
    for (const t of MUSIC.tracks.filter((x) => x.attribution)) expect(listed.map((x) => x.id), t.id).toContain(t.id);
    expect(listed.length).toBe(MUSIC.tracks.length);
  });
});
