import { afterEach, describe, expect, it, vi } from "vitest";

import { Actor, type ItemFx } from "../../src/anim/actor";
import { animation, animations } from "../../src/anim/animations";
import { EXTRA_IDS } from "../../src/anim/ekb";
import { copiesOf, spot } from "../../src/anim/spots";
import type { AudioEngine } from "../../src/audio/engine";
import { house } from "../../src/house";
import { GAME_CUE_SOUNDS } from "../../src/panel/games/cues";
import { AIM_CUES } from "../../src/panel/games/aim/sounds";
import SKILL_SOUNDS from "../../src/panel/games/skill3d/sounds.json";
import { playCue, useCatalogue, useCueClock } from "../../src/panel/games/skill3d/sound";
import { sounds as panelSounds } from "../../src/panel/sound";
import { aheadHits, dressingHits } from "../../src/sfx/ahead";
import * as catalogue from "../../src/sfx/catalogue";
import { CHORE_EDGES, CHORE_FLOWS } from "../../src/sfx/chores";
import { cueSounds, cuesFor, type Seen } from "../../src/sfx/director";
import { hitsFor, type Hit } from "../../src/sfx/games";
import { FLOWS, SFX, type Cue, type When } from "../../src/sfx/rules";
import { seenOf } from "../../src/sfx/start";
import { bytesOf, fakeBank, sfxRig } from "./fake";
import { useStation } from "../station-setup";

// The station registered as the screen has it, so a station move (the camp's guitar) is heard at its own item.
useStation();

const DELAY = 0.2;
const STEP = 1 / 60;
const AT = { x: 5, y: 16 };
const TOLERANCE = DELAY + 3 * STEP;

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

function coldRig(delay = DELAY, budget?: number) {
  return sfxRig("noon", () => 0.5, (later) => fakeBank((url) => new Promise((ok) => later(() => ok(bytesOf(url)), delay * 1000)), budget));
}

type Rig = ReturnType<typeof coldRig>;

function recorder(r: Rig) {
  const heard: { t: number; id: string }[] = [];
  let seen = 0;
  return {
    heard,
    take(t: number) {
      const now = r.ctx.sources.filter((s) => s.started);
      for (const s of now.slice(seen)) heard.push({ t, id: s.buffer!.id });
      seen = now.length;
    },
  };
}

async function run(r: Rig, until: number, frame: (t: number) => Seen[]) {
  const rec = recorder(r);
  for (let t = 0; t <= until; t += STEP) {
    r.director.frame(frame(t), [], t);
    r.advance(STEP * 1000);
    await flush();
    rec.take(t);
  }
  return rec.heard;
}

const itemOf = (move: string): string | null => {
  const kind = animations.find((m) => m.id === move)?.item ?? EXTRA_IDS.find((l) => l.id === move)?.item ?? null;
  // The camp's guitar by the fire plays the music room's instrument hits at a camp chair: heard at the first chair.
  const station = move.startsWith("kamp_guitar") && kind ? (copiesOf(kind)[0]?.id ?? null) : null;
  return kind ? (house.items.find((i) => i.item === kind)?.id ?? station) : null;
};

const firstAt = (c: Cue): { phase: When; at: number; sounds: string[] } => {
  if (c.kind === "once") return { phase: c.when, at: c.at, sounds: c.sounds };
  if (c.kind === "every") return { phase: "loop", at: c.first, sounds: c.sounds };
  if (c.kind === "beats") return { phase: "loop", at: c.times.find((x) => x > STEP) ?? c.len, sounds: c.sounds };
  return { phase: c.when[0], at: c.start, sounds: [c.sound] };
};

function timedHits(move: string, phase: When): Hit[] {
  const item = itemOf(move);
  const games = phase === "loop" && item ? hitsFor(spot(item), move, 0) : [];
  const dressing = move === "wardrobe" && phase === "loop" ? dressingHits({ dress: null }, 0) : [];
  return [...(aheadHits(move, phase) ?? []), ...games, ...dressing];
}

type Row = { move: string; phase: When; at: number; sounds: string[]; via: string };

function rows(): Row[] {
  const ids = [...new Set([...animations.map((a) => a.id), ...EXTRA_IDS.map((l) => l.id)])];
  const seenCues = new Set<Cue[]>();
  const out: Row[] = [];
  for (const move of ids) {
    const cues = cuesFor(move);
    if (cues.length && !seenCues.has(cues)) {
      seenCues.add(cues);
      for (const c of cues) out.push({ move, ...firstAt(c), via: c.kind });
    }
    for (const phase of ["enter", "loop", "exit"] as When[]) {
      const hits = timedHits(move, phase).filter((h) => h.t > STEP);
      if (!hits.length) continue;
      const h = hits.reduce((a, b) => (b.t < a.t ? b : a));
      out.push({ move, phase, at: h.t, sounds: h.sounds, via: "timed" });
    }
  }
  return out;
}

const ROWS = rows();

const near = (heard: { t: number; id: string }[], row: { at: number; sounds: string[] }) => heard.some((h) => row.sounds.includes(h.id) && h.t >= row.at - STEP && h.t <= row.at + TOLERANCE);

afterEach(() => {
  useCatalogue(null);
  useCueClock(() => performance.now() / 1000);
  panelSounds.enabled = true;
  vi.unstubAllGlobals();
});

describe("the first time every sound is needed, from an empty cache with a slow load", () => {
  it("keeps the whole bank decoded, so nothing the world can play is ever evicted", async () => {
    const total = catalogue.SFX_CATALOGUE.sounds.reduce((n, s) => n + s.seconds, 0);
    expect(total).toBeLessThanOrEqual(SFX.decodedSeconds);
    const bank = fakeBank();
    const queue: (() => void)[] = [];
    bank.warm(catalogue.SFX_CATALOGUE.sounds.map((s) => s.id), (run) => void queue.push(run));
    while (queue.length) {
      queue.shift()!();
      await flush();
    }
    expect(bank.held().sort()).toEqual(catalogue.SFX_CATALOGUE.sounds.map((s) => s.id).sort());
  });

  it("plays every sound in the bank through the player, one-shots and loops, within the load delay", async () => {
    const r = coldRig();
    const ids = catalogue.SFX_CATALOGUE.sounds.map((s) => s.id);
    expect(new Set(cueSounds()).size).toBeGreaterThan(0);
    for (const id of cueSounds()) expect(ids, id).toContain(id);
    const rec = recorder(r);
    for (const [i, id] of ids.entries()) {
      const at = i * STEP * 2;
      r.player.tick(at);
      if (catalogue.soundById(id)!.loop) r.player.loop(id, { x: AT.x, z: AT.y }, 0.3, 0.1);
      else expect(r.player.once(id, { x: AT.x, z: AT.y }, 0.3), id).toBe(true);
    }
    for (let t = 0; t <= ids.length * STEP * 2 + TOLERANCE; t += STEP) {
      r.player.tick(t);
      r.advance(STEP * 1000);
      await flush();
      rec.take(t);
    }
    for (const [i, id] of ids.entries()) {
      const at = i * STEP * 2;
      expect(rec.heard.some((h) => h.id === id && h.t <= at + TOLERANCE), id).toBe(true);
    }
  });

  it("plays the first occurrence of every cue and timed hit through the director at its moment", async () => {
    expect(ROWS.length).toBeGreaterThan(100);
    const groups = new Map<string, Row[]>();
    for (const row of ROWS) groups.set(`${row.move}|${row.phase}`, [...(groups.get(`${row.move}|${row.phase}`) ?? []), row]);
    const missed: string[] = [];
    for (const [key, list] of groups) {
      const [move, phase] = key.split("|") as [string, When];
      const r = coldRig();
      const item = itemOf(move);
      const heard = await run(r, Math.max(...list.map((x) => x.at)) + TOLERANCE + STEP, (t) => {
        const fx = { id: item ?? "", move, phase, t, cycle: 0, k: 0, cut: false, stopped: null, after: 0, lit: 0, flash: 0, lock: 0, actor: null, time: t, robot: false } as unknown as ItemFx;
        return [{ name: "agent", x: AT.x, y: AT.y, move, phase, robot: false, opacity: 1, feet: {}, play: item ? { item, phase, t, cycle: 0, fx } : null }];
      });
      for (const row of list) if (!near(heard, row)) missed.push(`${row.move} ${row.phase} ${row.via} ${row.sounds.join("/")} at ${row.at.toFixed(2)} s`);
    }
    expect(missed).toEqual([]);
  });

  for (const move of [...new Set([...Object.keys(CHORE_EDGES), ...Object.keys(CHORE_FLOWS), ...Object.keys(FLOWS)])]) {
    it(`plays ${move}'s state-driven sounds as a real actor does it`, async () => {
      const r = coldRig();
      const a = animation(move);
      const kind = a.item ?? animations.find((m) => m.id === move)!.item;
      const item = house.items.find((i) => i.item === kind)!;
      const actor = new Actor({ start: { x: item.stand[0], y: item.stand[1], heading: 0 } });
      actor.push({ type: "animation_start", start: 0, animation: move, item: item.id });
      const heard = await run(r, a.enter! + a.loop! + 1, (t) => [seenOf("agent", actor.at(t))]);
      const want = new Set([...(CHORE_EDGES[move] ?? []).flatMap((e) => e.sounds), ...(CHORE_FLOWS[move] ? [CHORE_FLOWS[move].sound] : []), ...(FLOWS[move] ? [FLOWS[move].sound] : [])]);
      for (const id of want) expect(heard.some((h) => h.id === id), `${move}: ${id}`).toBe(true);
    });
  }

  it("still plays a sound that was evicted, once it has loaded again", async () => {
    const r = sfxRig("noon", () => 0.5, (later) => fakeBank((url) => new Promise((ok) => later(() => ok(bytesOf(url)), DELAY * 1000)), 3));
    const at = { x: AT.x, z: AT.y };
    const step = async (t: number) => {
      r.player.tick(t);
      r.advance(STEP * 1000);
      await flush();
    };
    r.player.once("cup-set", at, 0.3);
    for (let t = 0; t < TOLERANCE; t += STEP) await step(t);
    expect(r.played()).toContain("cup-set");
    r.player.once("espresso", at, 0.3);
    for (let t = TOLERANCE; t < 2 * TOLERANCE; t += STEP) await step(t);
    expect(r.bank.held()).not.toContain("cup-set");
    const before = r.played().filter((id) => id === "cup-set").length;
    r.player.once("cup-set", at, 0.3);
    for (let t = 2 * TOLERANCE; t < 3 * TOLERANCE; t += STEP) await step(t);
    expect(r.played().filter((id) => id === "cup-set").length).toBe(before + 1);
  });

  it("drops a one-shot whose load takes longer than the wait, instead of playing it late", async () => {
    const r = coldRig(SFX.lateSeconds + 0.3);
    r.player.once("cup-set", { x: AT.x, z: AT.y }, 0.3);
    for (let t = 0; t < SFX.lateSeconds + 0.6; t += STEP) {
      r.player.tick(t);
      r.advance(STEP * 1000);
      await flush();
    }
    expect(r.played()).not.toContain("cup-set");
  });

  it("plays every game-pane cue the first time, after its slow load", async () => {
    const started: string[] = [];
    const node = () => ({ connect: (n: unknown) => n, disconnect() {} });
    const ctx = {
      decodeAudioData: async (b: ArrayBuffer) => ({ duration: 0.4, id: new TextDecoder().decode(b) }) as unknown as AudioBuffer,
      createBufferSource: () => {
        const n = { ...node(), buffer: null as unknown as { id: string } | null, loop: false, playbackRate: { value: 1 }, onended: null, start: () => started.push(n.buffer!.id), stop() {} };
        return n;
      },
    };
    const engine = { context: () => ctx, resume() {}, source: () => ({ input: () => node(), setScale() {}, dispose() {} }) } as unknown as AudioEngine;
    let now = 0;
    const pending: { at: number; run: () => void }[] = [];
    vi.stubGlobal("fetch", (url: string) => new Promise((ok) => pending.push({ at: now + DELAY, run: () => ok({ ok: true, arrayBuffer: async () => new TextEncoder().encode(url.split("/").pop()!.replace(".opus", "")).buffer }) })));
    useCatalogue(catalogue, () => engine);
    useCueClock(() => now);
    const ids = [...new Set([...Object.values(GAME_CUE_SOUNDS), ...Object.values(AIM_CUES).map((c) => c.id), ...(SKILL_SOUNDS as { id: string }[]).map((s) => s.id)])];
    for (const id of ids) expect(playCue(id), id).toBe(true);
    for (; now <= DELAY + STEP; now += STEP) {
      for (const p of pending.filter((x) => x.at <= now)) {
        pending.splice(pending.indexOf(p), 1);
        p.run();
      }
      await flush();
    }
    for (const id of ids) expect(started, id).toContain(id);
  });
});
