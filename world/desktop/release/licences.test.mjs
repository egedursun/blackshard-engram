import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { OUT, effects, music, render, sounds, tracks } from "./licences.mjs";

const world = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const catalogue = JSON.parse(readFileSync(join(world, "assets", "music.json"), "utf8"));

test("every shipped music track is credited in the third-party notices with its artist, licence and source", () => {
  const notices = readFileSync(OUT, "utf8");
  assert.ok(notices.includes("## Music"));
  for (const t of catalogue.tracks) {
    const row = `| ${t.title.replace(/\|/g, "\\|")} | ${t.artist.replace(/\|/g, "\\|")} | ${t.ambient ? "ambient" : t.genre} | [${t.licence}](${t.licence_url}) | [source](${t.source}) |`;
    assert.ok(notices.includes(row), `${t.id} is not credited`);
  }
  for (const url of new Set(catalogue.tracks.map((t) => t.licence_url))) assert.ok(notices.includes(`](${url})`), url);
});

test("the music section in the notices is the one the generator writes", () => {
  const notices = readFileSync(OUT, "utf8");
  const section = render([], tracks()).split("\n## Music\n")[1].split("\n## License texts")[0];
  assert.ok(notices.includes(section));
});

test("every track file in assets/music is in the catalogue, so none ships without credit", () => {
  const files = readFileSync(join(world, "desktop", "tauri.conf.json"), "utf8");
  assert.doesNotMatch(files, /"\.\.\/assets\/music\/"/);
  const ids = new Set(catalogue.tracks.map((t) => `${t.id}.opus`));
  for (const f of readdirSync(join(world, "assets", "music"))) assert.ok(ids.has(f), `${f} has no credit`);
});

test("tracks are grouped by kind and sorted by title", () => {
  const list = music({ tracks: [
    { id: "b", title: "B", artist: "x", genre: "rock", ambient: null, licence: "CC0 1.0", licence_url: "u", licence_name: "n", source: "s" },
    { id: "a", title: "A", artist: "y", genre: null, ambient: { parts: [], seasons: [] }, licence: "CC BY 4.0", licence_url: "u", licence_name: "n", source: "s" },
    { id: "c", title: "A", artist: "x", genre: "rock", ambient: null, licence: "CC0 1.0", licence_url: "u", licence_name: "n", source: "s" },
  ] });
  assert.deepEqual(list.map((t) => t.id), ["a", "c", "b"]);
});

test("every shipped sound effect is credited in the third-party notices with its author, licence and source", () => {
  const notices = readFileSync(OUT, "utf8");
  const list = sounds();
  const sfx = JSON.parse(readFileSync(join(world, "assets", "sfx.json"), "utf8")).sounds;
  const games = JSON.parse(readFileSync(join(world, "src", "panel", "games", "skill3d", "sounds.json"), "utf8"));
  assert.equal(list.length, sfx.length + games.length);
  for (const s of list) assert.ok(notices.includes(`| ${s.folder}${s.id} |`) && notices.includes(`](${s.source}) |`), `${s.folder}${s.id} is not credited`);
  const section = render([], [], list).split("\n## Sound effects\n")[1].split("\n## License texts")[0];
  assert.ok(notices.includes(section));
  const files = readFileSync(join(world, "desktop", "tauri.conf.json"), "utf8");
  assert.match(files, /"\.\.\/assets\/sfx\/": "sfx\/"/);
  const ids = new Set(sfx.map((s) => `${s.id}.opus`));
  for (const f of readdirSync(join(world, "assets", "sfx"))) assert.ok(ids.has(f), `${f} has no credit`);
  const own = new Set(games.map((s) => s.file));
  for (const f of readdirSync(join(world, "public", "sfx-games")).filter((f) => f.endsWith(".opus"))) assert.ok(own.has(f), `${f} has no credit`);
});

test("sound effects are grouped by kind and sorted by id", () => {
  const one = (id, category) => ({ id, category, what: "w", title: "t", author: "a", licence: "CC0 1.0", licence_url: "u", licence_name: "n", source: "s" });
  const list = effects({ sounds: [one("b", "water"), one("a", "water"), one("c", "life")] }, [{ ...one("a", "life"), file: "a.opus" }]);
  assert.deepEqual(list.map((s) => s.folder + s.id), ["sfx-games/a", "sfx/c", "sfx/a", "sfx/b"]);
});
