import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { Actor } from "../../src/anim/actor";
import { animation, animations } from "../../src/anim/animations";
import { binShown } from "../../src/anim/kits/chores/kitchen";
import { laundryShown } from "../../src/anim/kits/chores/linen/laundry";
import { MAKE_BED, MAKE_MARKS } from "../../src/anim/kits/chores/linen/bed";
import { CLEAN_MARKS, SCRUB } from "../../src/anim/kits/chores/linen/bath";
import { house } from "../../src/house";
import { soundById } from "../../src/sfx/catalogue";
import { CHORE_CUES, CHORE_EDGES, CHORE_FLOWS, edgeHit } from "../../src/sfx/chores";
import { cuesFor, timedMove } from "../../src/sfx/director";
import { AHEAD } from "../../src/sfx/rules";
import { seenOf } from "../../src/sfx/start";
import { sfxRig, warm } from "./fake";

const PLAN: Record<string, string[]> = {
  dishes: ["dish-clink", "sponge-scrub", "tap-loop"],
  wipe_table: ["cloth-wipe"],
  make_bed: ["sheets", "pillow"],
  laundry: ["button", "washer-loop"],
  fold: ["cloth"],
  iron: ["iron-glide", "iron-steam"],
  trash: ["trash-bag", "bin-lid"],
  sweep: ["broom"],
  dust: ["cloth-wipe"],
  mop: ["mop", "bucket"],
  clean_bathroom: ["spray-bottle", "scrub-brush"],
  windows: ["squeegee"],
};

const RULES = readFileSync(join(__dirname, "../../server/src/rules/chores.rs"), "utf8");
const MIN_SLICE = Number(RULES.match(/MIN_SLICE_MS: u64 = (\d+) \* 1000;/)![1]);

const soundsOf = (move: string) =>
  new Set([
    ...(CHORE_CUES[move] ?? []).flatMap((c) => (c.kind === "bed" ? [c.sound] : c.sounds)),
    ...(CHORE_EDGES[move] ?? []).flatMap((e) => e.sounds),
    ...(CHORE_FLOWS[move] ? [CHORE_FLOWS[move].sound] : []),
  ]);

describe("the chores' sounds", () => {
  it("gives every chore #349's planned sounds, all shipped, and no chore is still waiting in AHEAD", () => {
    for (const [move, plan] of Object.entries(PLAN)) {
      const a = animations.find((m) => m.id === move);
      expect(a, move).toBeDefined();
      expect([...soundsOf(move)].sort(), move).toEqual([...plan].sort());
      for (const s of plan) expect(soundById(s), s).not.toBeNull();
      expect(AHEAD[move], move).toBeUndefined();
      expect(cuesFor(move).length > 0 || timedMove(move), move).toBe(true);
    }
  });

  it("times every cue on its chore's own loop and inside its phase", () => {
    for (const [move, cues] of Object.entries(CHORE_CUES)) {
      const a = animation(move);
      const loop = a.turn ?? a.loop ?? 0;
      for (const c of cues) {
        if (c.kind === "beats") {
          expect(c.len, `${move} ${c.sounds}`).toBeCloseTo(loop, 6);
          for (const x of c.times) expect(x, `${move} ${c.sounds}`).toBeLessThan(c.len);
          if (c.span > 0) expect(soundById(c.sounds[0])!.loop).toBe(true);
        }
        if (c.kind === "once") expect(c.at, `${move} ${c.sounds}`).toBeLessThan(c.when === "enter" ? a.enter! : a.exit!);
      }
    }
  });

  it("plumps the pillow in the exit's plumping and sprays inside the spraying, from the kits' marks", () => {
    const pillows = CHORE_CUES.make_bed.filter((c) => c.kind === "once" && c.sounds[0] === "pillow") as { at: number; when: string }[];
    expect(pillows).toHaveLength(MAKE_BED.pillow.pulses);
    for (const p of pillows) {
      expect(p.when).toBe("exit");
      expect(p.at).toBeGreaterThan(MAKE_MARKS.exit[4]);
      expect(p.at).toBeLessThan(MAKE_MARKS.exit[5]);
    }
    const sprays = CHORE_CUES.clean_bathroom.filter((c) => c.kind === "once") as { at: number }[];
    expect(sprays).toHaveLength(SCRUB.squirts);
    for (const s of sprays) expect(s.at >= CLEAN_MARKS.enter[8] && s.at < CLEAN_MARKS.enter[9]).toBe(true);
  });

  it("plays every loop cue in a resumed chore's shortest slice and only the exit's sounds after it", async () => {
    expect(MIN_SLICE).toBeGreaterThan(0);
    for (const move of Object.keys(PLAN)) {
      const r = sfxRig();
      await warm(r.bank, soundsOf(move));
      const a = animation(move);
      const item = house.items.find((i) => i.item === a.item)!;
      const actor = new Actor({ start: { x: item.stand[0], y: item.stand[1], heading: 0 } });
      const stop = a.enter! + MIN_SLICE;
      actor.push({ type: "animation_start", start: 0, animation: move, item: item.id });
      actor.push({ type: "animation_stop", at: stop, animation: move });
      let before = 0;
      for (let t = 0; t <= stop + a.exit! + 1; t += 1 / 30) {
        r.director.frame([seenOf("agent", actor.at(t))], [], t);
        if (t < stop) before = r.played().length;
      }
      const inSlice = r.played().slice(0, before);
      const cues = CHORE_CUES[move] ?? [];
      for (const c of cues) if (c.kind === "beats") expect(c.sounds.some((x) => inSlice.includes(x)), `${move} ${c.sounds}`).toBe(true);
      const exitSounds = new Set([
        ...cues.flatMap((c) => (c.kind === "once" && c.when === "exit" ? c.sounds : [])),
        ...(CHORE_EDGES[move] ?? []).flatMap((e) => e.sounds),
        ...(CHORE_FLOWS[move] ? [CHORE_FLOWS[move].sound] : []),
      ]);
      for (const x of r.played().slice(before)) expect(exitSounds.has(x), `${move} played ${x} after its loop`).toBe(true);
      if (move === "make_bed") expect(r.played().filter((x) => x === "pillow")).toHaveLength(MAKE_BED.pillow.pulses);
    }
  });

  it("plays every chore's sounds for a robot of the house doing it, as for the engram", async () => {
    for (const move of Object.keys(PLAN)) {
      const r = sfxRig();
      await warm(r.bank, PLAN[move]);
      const a = animation(move);
      const copy = house.items.find((i) => i.item === a.item)!;
      const robot = new Actor({ robot: true, start: { x: copy.stand[0], y: copy.stand[1], heading: 0 } });
      robot.push({ type: "animation_start", start: 0, animation: move, item: copy.id });
      robot.push({ type: "animation_stop", at: a.enter! + (a.turn ?? a.loop ?? 0) * 2, animation: move });
      const heard = new Set<string>();
      for (let t = 0; t <= a.enter! + (a.turn ?? a.loop ?? 0) * 2 + a.exit! + 1; t += 1 / 30) {
        r.director.frame([seenOf("robot:chore-1", robot.at(t))], [], t);
        for (const s of [...r.played(), ...r.director.view().beds]) heard.add(s);
      }
      expect(PLAN[move].filter((s) => heard.has(s)), move).not.toEqual([]);
    }
  });

  it("fires an edge only when the kit's state crosses it", () => {
    const e = { read: () => 0, to: "off" as const, sounds: ["bin-lid"], gain: 1 };
    expect(edgeHit(e, undefined, 0)).toBe(false);
    expect(edgeHit(e, 0.4, 0)).toBe(true);
    expect(edgeHit(e, 0, 0)).toBe(false);
    expect(edgeHit({ ...e, to: "on" }, 0, 1)).toBe(true);
  });

  it("takes the bag out, drops it down the chute and shuts the lids as the bin and chute move", async () => {
    const r = sfxRig();
    await warm(r.bank, ["trash-bag", "bin-lid"]);
    const bin = house.items.find((i) => i.item === "trash_bin")!;
    const a = animation("trash");
    const actor = new Actor({ start: { x: bin.stand[0], y: bin.stand[1], heading: 0 } });
    actor.push({ type: "animation_start", start: 0, animation: "trash", item: bin.id });
    actor.push({ type: "animation_stop", at: a.enter! + a.loop! * 0.5, animation: "trash" });
    const want = { lids: 0, bags: 0 };
    let prev: ReturnType<typeof binShown> | null = null;
    for (let t = 0; t <= a.enter! + a.loop! + a.exit! + 1; t += 1 / 60) {
      const f = actor.at(t);
      r.director.frame([seenOf("agent", f)], [], t);
      const fx = f.items.find((i) => i.move === "trash");
      const now = fx ? binShown(fx) : null;
      if (prev && now) {
        if (prev.lid > 0 && now.lid <= 0) want.lids++;
        if (prev.flap > 0 && now.flap <= 0) want.lids++;
        if (prev.bag !== now.bag) want.bags++;
      }
      prev = now;
    }
    expect(want.lids).toBeGreaterThan(0);
    expect(want.bags).toBeGreaterThan(0);
    expect(r.played().filter((s) => s === "bin-lid")).toHaveLength(want.lids);
    expect(r.played().filter((s) => s === "trash-bag").length).toBeGreaterThanOrEqual(want.bags);
  });

  it("presses the washer's button as the drum starts and runs the washer exactly while it spins", async () => {
    const r = sfxRig();
    await warm(r.bank, ["button", "washer-loop"]);
    const washer = house.items.find((i) => i.item === "washing_machine")!;
    const a = animation("laundry");
    const actor = new Actor({ start: { x: washer.stand[0], y: washer.stand[1], heading: 0 } });
    actor.push({ type: "animation_start", start: 0, animation: "laundry", item: washer.id });
    actor.push({ type: "animation_stop", at: a.enter! + a.loop! * 2, animation: "laundry" });
    let mismatch = 0;
    let spins = 0;
    let was = 0;
    for (let t = 0; t <= a.enter! + a.loop! * 2 + a.exit! + 1; t += 1 / 30) {
      const f = actor.at(t);
      r.director.frame([seenOf("agent", f)], [], t);
      const fx = f.items.find((i) => i.move === "laundry");
      const spin = fx ? laundryShown(fx).spin : 0;
      if (was <= 0 && spin > 0) spins++;
      was = spin;
      if (spin > 0 !== r.director.view().beds.includes("washer-loop")) mismatch++;
    }
    expect(spins).toBeGreaterThan(0);
    expect(mismatch).toBe(0);
    expect(r.played().filter((s) => s === "button")).toHaveLength(spins);
  });
});
