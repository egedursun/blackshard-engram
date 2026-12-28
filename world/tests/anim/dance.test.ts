import { describe, expect, it } from "vitest";
import { band, beatOf, bpmOf, beatsAt, folded, planOf, rate, songsOf, stopIndex, timeOf, type Plan } from "../../src/dance/clock";
import { DANCE } from "../../src/dance/rules";
import { playerTracks, trackById } from "../../src/music/catalogue";
import { move } from "../../src/anim/kits";
import { buildCtx } from "../../src/anim/actor";
import { copyId } from "../../src/anim/spots";
import { toWorld, type Frame } from "../../src/anim/frame";
import { ANKLE } from "../../src/anim/ik";
import { DANCE_ENTER, DANCE_LOOP, PRACTICE_ENTER, danceAt } from "../../src/anim/kits/dance/moves";
import type { Ctx } from "../../src/anim/kits/types";

const TRACKS = ["house-1000-handz-no-more", "funk-andrew-codeman-bear-with-a-guitar", "jazz-holiznacc0-4-jazz", "hiphop-black-ant-1982", "rock-1st-contact-rim-of-time", "disco-anthem-of-rain-so-my-love-instrumental-lower-key", "classical-bach-jesus-bleibet-meine-freude-bwv-147"];
const FPS = 240;
const GROUND = ANKLE + 0.001;
const SLIP = 0.0015;

function ctxOf(kind: string, track: string | null, copy = 0): Ctx {
  const m = move(kind);
  const item = copyId(m.item!, copy);
  return { ...buildCtx(m, item, { x: 0, y: 0, heading: 0 }, null, false), track };
}

function feetOf(f: Frame): Record<"L" | "R", [number, number, number]> {
  const w = (side: "L" | "R") => toWorld(f, f.feet[side]!.p);
  return { L: w("L"), R: w("R") };
}

function centreSpan(p: Plan, phrases = 1): [number, number] {
  const w = p.centre[0];
  const s = p.songs[w.song];
  return [timeOf(s, w.from), Math.min(timeOf(s, w.from + DANCE.phrase * phrases), timeOf(s, w.to))];
}

describe("tempo from the music system", () => {
  it("gives every player track a measured tempo, folded into 72 to 144, at a rate within 8% of the band its moves were authored at", () => {
    const tracks = playerTracks();
    expect(tracks.length).toBe(161);
    for (const t of tracks) {
      expect(t.bpm, t.id).toBeTypeOf("number");
      const b = bpmOf(t);
      expect(b, t.id).toBeGreaterThanOrEqual(DANCE.fold[0]);
      expect(b, t.id).toBeLessThan(DANCE.fold[1]);
      expect(Math.abs(rate(b) - 1), t.id).toBeLessThanOrEqual(DANCE.slack);
      expect(beatOf(t), t.id).toBeLessThan(60 / b);
    }
    expect(folded(150)).toBe(75);
    expect(folded(60)).toBe(120);
    expect(band(83)).toBe(78);
    expect(band(140)).toBe(136);
  });

  it("chains the chosen song with the rest of its genre in catalogue order, timed from the moment the studio starts it", () => {
    const g = playerTracks("jazz");
    const songs = songsOf(g[2].id);
    expect(songs.map((s) => s.id)).toEqual([...g.slice(2), ...g.slice(0, 2)].map((t) => t.id));
    expect(songs[0].start).toBe(DANCE.song);
    expect(songs[1].start).toBeCloseTo(DANCE.song + g[2].seconds, 9);
  });

  it("agrees with the server on when the practice leaves the barre for the mark", () => {
    const expected: Record<string, number> = { "house-1000-handz-no-more": 69.2449, "jazz-holiznacc0-4-jazz": 55.9485, "classical-bach-jesus-bleibet-meine-freude-bwv-147": 59.2401 };
    for (const [id, end] of Object.entries(expected)) {
      expect(planOf(DANCE.practice, id).barreEnd, id).toBeCloseTo(end, 3);
      expect(stopIndex(DANCE.practice, id, end + DANCE.centreWalk / 2 - 0.01)).toBe(0);
      expect(stopIndex(DANCE.practice, id, end + DANCE.centreWalk / 2 + 0.01)).toBe(1);
      expect(stopIndex(DANCE.dance, id, 600)).toBe(0);
    }
  });
});

describe("the dance follows the song's beat", () => {
  for (const id of TRACKS)
    it(`${id}: plants every step on a beat and loops every 64 beats exactly`, () => {
      const ctx = ctxOf(DANCE.dance, id);
      const p = planOf(DANCE.dance, id);
      const [a, b] = centreSpan(p);
      const s = p.songs[0];
      const period = 60 / s.bpm;
      let lands = 0;
      let onBeat = 0;
      let prev = feetOf(danceAt(ctx, DANCE.dance, a));
      for (let t = a + 1 / FPS; t < b; t += 1 / FPS) {
        const now = feetOf(danceAt(ctx, DANCE.dance, t));
        for (const side of ["L", "R"] as const) {
          if (prev[side][1] > GROUND && now[side][1] <= GROUND) {
            lands++;
            const eighths = beatsAt(s, t) * 2;
            const off = (eighths - Math.round(eighths)) / 2;
            expect(Math.abs(off) * period, `${side} lands ${(off * period * 1000).toFixed(0)} ms off the beat grid at ${t.toFixed(3)}`).toBeLessThan(2 / FPS + 1e-6);
            if (Math.round(eighths) % 2 === 0) onBeat++;
          }
        }
        prev = now;
      }
      expect(lands).toBeGreaterThanOrEqual(33);
      expect(onBeat / lands, "most steps land on the beat itself, the turn's quick steps on the half beat").toBeGreaterThan(0.6);
      const loop = DANCE.phrase * period;
      for (const t of [a + 3.1, a + 11.7]) {
        if (t + loop > timeOf(s, p.centre[0].to)) continue;
        const f = danceAt(ctx, DANCE.dance, t);
        const g = danceAt(ctx, DANCE.dance, t + loop);
        expect(Math.hypot(f.x - g.x, f.y - g.y), "root").toBeLessThan(1e-6);
        for (const side of ["L", "R"] as const) expect(Math.hypot(...feetOf(f)[side].map((v, k) => v - feetOf(g)[side][k])), side).toBeLessThan(1e-6);
      }
    });
});

describe("the dance moves are smooth and keep their feet", () => {
  for (const id of [TRACKS[0], TRACKS[1], TRACKS[2], TRACKS[6]])
    for (const kind of [DANCE.dance, DANCE.practice])
      it(`${kind} at ${id}: no planted foot slides and no limb jumps across blocks, phrases and the song change`, () => {
        const ctx = ctxOf(kind, id);
        const p = planOf(kind, id);
        const first = p.songs[0];
        const spans: [number, number][] = [[0, Math.min(140, first.end)]];
        if (Number.isFinite(first.end)) spans.push([first.end - 12, first.end + 12]);
        for (const [a, b] of spans) {
          let prev = danceAt(ctx, kind, a);
          for (let t = a + 1 / FPS; t < b; t += 1 / FPS) {
            const f = danceAt(ctx, kind, t);
            const walking = kind === DANCE.practice && t > p.barreEnd && t < p.barreEnd + DANCE.centreWalk;
            expect(Math.hypot(f.x - prev.x, f.y - prev.y), `root at ${t.toFixed(3)}`).toBeLessThan(3 / FPS);
            const pf = feetOf(prev);
            const nf = feetOf(f);
            for (const side of ["L", "R"] as const) {
              const d = Math.hypot(nf[side][0] - pf[side][0], nf[side][2] - pf[side][2]);
              expect(d, `${side} foot jumps at ${t.toFixed(3)}`).toBeLessThan(0.05);
              if (!walking && pf[side][1] <= GROUND && nf[side][1] <= GROUND) expect(d, `${side} foot slides at ${t.toFixed(3)}`).toBeLessThan(SLIP);
              const h = f.hands[side];
              const q = prev.hands[side];
              if (h && q && !walking) {
                expect(Math.hypot(h.p[0] - q.p[0], h.p[1] - q.p[1], h.p[2] - q.p[2]) * Math.min(h.w, q.w), `${side} hand at ${t.toFixed(3)}`).toBeLessThan(0.04);
                expect(Math.abs(h.w - q.w), `${side} hand weight at ${t.toFixed(3)}`).toBeLessThan(0.05);
                if (h.elbow && q.elbow) expect(Math.hypot(h.elbow[0] - q.elbow[0], h.elbow[1] - q.elbow[1], h.elbow[2] - q.elbow[2]), `${side} elbow at ${t.toFixed(3)}`).toBeLessThan(0.08);
              }
            }
            prev = f;
          }
        }
      });
});

describe("the dance faces the mirror", () => {
  it("dances facing north toward the mirror, turning away only in the stepped turn, and practises side-on at the barre", () => {
    const ctx = ctxOf(DANCE.dance, TRACKS[0]);
    const p = planOf(DANCE.dance, TRACKS[0]);
    const [a, b] = centreSpan(p);
    let off = 0;
    let n = 0;
    for (let t = a; t < b; t += 0.05) {
      const f = danceAt(ctx, DANCE.dance, t);
      n++;
      if (Math.abs(Math.atan2(Math.sin(f.heading - Math.PI), Math.cos(f.heading - Math.PI))) > 0.3) off++;
    }
    expect(off / n).toBeLessThan(1 / 16);
    const pc = ctxOf(DANCE.practice, TRACKS[0]);
    const barre = danceAt(pc, DANCE.practice, 20);
    expect(Math.abs(Math.atan2(Math.sin(barre.heading - Math.PI / 2), Math.cos(barre.heading - Math.PI / 2)))).toBeLessThan(0.05);
  });

  it("times the moves for the server from the fallback tempo the timing table carries", () => {
    expect(move(DANCE.dance).enter).toBe(DANCE_ENTER);
    expect(move(DANCE.practice).enter).toBe(PRACTICE_ENTER);
    expect(move(DANCE.dance).loop).toBeCloseTo((DANCE.phrase * 60) / DANCE.fallback, 3);
    expect(DANCE_LOOP).toBe(move(DANCE.practice).loop);
    expect(trackById(TRACKS[0])?.bpm).toBeGreaterThan(0);
  });
});
