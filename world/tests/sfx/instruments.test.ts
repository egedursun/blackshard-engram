import { describe, expect, it } from "vitest";

import { Actor } from "../../src/anim/actor";
import { animation } from "../../src/anim/animations";
import { PLAY, track } from "../../src/anim/kits/music/common";
import { SCORES, beatSeconds, loopSeconds, type Instrument } from "../../src/anim/kits/music/score";
import { MUSIC_CATEGORIES } from "../../src/audio/rules";
import { house } from "../../src/house";
import { aheadHits, chordOf, scoredInstruments } from "../../src/sfx/ahead";
import { soundById } from "../../src/sfx/catalogue";
import { INSTRUMENTS, SHIFT_MAX } from "../../src/sfx/rules";
import { seenOf } from "../../src/sfx/start";
import { sfxRig, warm } from "./fake";

const NAMES = Object.keys(SCORES) as Instrument[];

const sounding = (name: Instrument) => SCORES[name].notes.filter((n) => (name === "guitar" ? n.bow !== undefined : true));

describe("the music room's instruments", () => {
  it("has a sound decision for every scored instrument, from music-slider samples that keep playing in the background", () => {
    expect(scoredInstruments()).toEqual([...NAMES].sort());
    for (const name of NAMES) {
      expect(INSTRUMENTS[name], name).toBeDefined();
      for (const id of INSTRUMENTS[name].samples) {
        const s = soundById(id)!;
        expect(s, id).not.toBeNull();
        expect(s.category, id).toBe("music");
        expect(MUSIC_CATEGORIES, id).toContain(s.category);
        expect(s.pitch, id).toBeGreaterThan(0);
        expect(s.loop, id).toBe(false);
      }
    }
  });

  it("plays every note the hands play, at its beat, never shifting a sample more than half an octave", () => {
    for (const name of NAMES) {
      const score = SCORES[name];
      const beat = beatSeconds(score);
      const hits = aheadHits(name, "loop")!;
      const notes = sounding(name);
      const want = name === "guitar" ? notes.flatMap((n) => chordOf(n.pitch).map((_, i) => n.at * beat + i * INSTRUMENTS.guitar.strum)) : notes.map((n) => n.at * beat);
      expect(hits.map((h) => h.t).sort((a, b) => a - b), name).toEqual(want.sort((a, b) => a - b));
      for (const h of hits) {
        const shift = 12 * Math.log2(h.rate!);
        expect(Math.abs(shift), `${name} ${h.sounds[0]}`).toBeLessThanOrEqual(SHIFT_MAX + 1e-9);
        expect(h.t, name).toBeLessThan(loopSeconds(score));
        expect(h.dur!, name).toBeGreaterThan(0);
      }
      expect(aheadHits(name, "enter"), name).toEqual([]);
      expect(aheadHits(name, "exit"), name).toEqual([]);
    }
  });

  it("sounds each note as the playing hand presses it in the animation", () => {
    for (const name of ["piano", "harp", "flute", "guitar"] as Instrument[]) {
      const score = SCORES[name];
      for (const n of sounding(name)) {
        const pick = name === "guitar" ? (x: typeof n) => x.bow !== undefined : undefined;
        const tr = track(score, n.hand, n.at + PLAY.attack, PLAY.travel, pick);
        expect(tr.press, `${name} ${n.hand} at beat ${n.at}`).toBeGreaterThan(0.5);
        expect(tr.c.prev, `${name} at beat ${n.at}`).toBe(n);
      }
    }
  });

  it("plays the piano's notes through the director at the moments the engram plays them", async () => {
    const r = sfxRig();
    const samples = INSTRUMENTS.piano.samples;
    await warm(r.bank, samples);
    const piano = house.items.find((i) => i.item === "piano")!;
    const a = animation("piano");
    const actor = new Actor({ start: { x: piano.stand[0], y: piano.stand[1], heading: 0 } });
    actor.push({ type: "animation_start", start: 0, animation: "piano", item: piano.id });
    const heard: { t: number; rate: number }[] = [];
    let seen = 0;
    for (let t = 0; t <= a.enter! + a.loop! - 0.05; t += 1 / 60) {
      r.director.frame([seenOf("agent", actor.at(t))], [], t);
      const now = r.ctx.sources.filter((s) => s.started && samples.includes(s.buffer!.id));
      for (const s of now.slice(seen)) heard.push({ t, rate: s.playbackRate.value });
      seen = now.length;
    }
    const beat = beatSeconds(SCORES.piano);
    const want = SCORES.piano.notes.map((n) => a.enter! + n.at * beat).filter((t) => t > a.enter! + 1 / 30).sort((x, y) => x - y);
    const got = heard.map((h) => h.t).filter((t) => t > a.enter! + 1 / 30);
    expect(got.length).toBe(want.length);
    got.forEach((t, i) => expect(Math.abs(t - want[i]), `note ${i}`).toBeLessThanOrEqual(1 / 30));
    for (const h of heard) expect(Math.abs(12 * Math.log2(h.rate))).toBeLessThanOrEqual(SHIFT_MAX + 1e-9);
  });
});
