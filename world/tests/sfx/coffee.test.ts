import { describe, expect, it } from "vitest";

import { Actor } from "../../src/anim/actor";
import { animation } from "../../src/anim/animations";
import { house } from "../../src/house";
import { aheadHits } from "../../src/sfx/ahead";
import { seenOf } from "../../src/sfx/start";
import { MOVE_CUES } from "../../src/sfx/rules";
import { sfxRig } from "./fake";

const flush = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

async function brew(move: string, kind: string) {
  const r = sfxRig();
  const item = house.items.find((i) => i.item === kind)!;
  const a = animation(move);
  const actor = new Actor({ start: { x: item.stand[0], y: item.stand[1], heading: 0 } });
  actor.push({ type: "animation_start", start: 0, animation: move, item: item.id });
  const heard: { t: number; id: string }[] = [];
  let seen = 0;
  for (let t = 0; t <= a.enter! + 2; t += 1 / 60) {
    r.director.frame([seenOf("agent", actor.at(t))], [], t);
    await flush();
    const now = r.ctx.sources.filter((s) => s.started);
    for (const s of now.slice(seen)) heard.push({ t, id: s.buffer!.id });
    seen = now.length;
  }
  return { heard, enter: a.enter! };
}

const near = (heard: { t: number; id: string }[], id: string, at: number) => heard.some((h) => h.id === id && Math.abs(h.t - at) <= 0.1);

describe("making coffee and tea, the first time the sounds are needed", () => {
  for (const move of ["coffee.espresso", "coffee.latte", "coffee.cappuccino"]) {
    it(`plays every sound of ${move}'s preparation at its beat, the machine included`, async () => {
      const { heard } = await brew(move, "coffee_machine");
      const want = aheadHits(move, "enter")!;
      expect(want.some((h) => h.sounds[0] === "espresso"), move).toBe(true);
      for (const h of want) expect(near(heard, h.sounds[0], h.t), `${move}: ${h.sounds[0]} at ${h.t.toFixed(2)} s`).toBe(true);
    });
  }

  it("plays the machine and the cup for the plain coffee the world picks itself", async () => {
    const { heard } = await brew("coffee", "coffee_machine");
    for (const c of MOVE_CUES.coffee) if (c.kind === "once" && c.when === "enter") expect(near(heard, c.sounds[0], c.at), `${c.sounds[0]} at ${c.at} s`).toBe(true);
  });

  for (const [move, kind] of [
    ["tea", "samovar"],
    ["turkish_coffee", "sand_stove"],
  ]) {
    it(`simmers and pours for ${move}`, async () => {
      const { heard } = await brew(move, kind);
      for (const c of MOVE_CUES[move]) {
        if (c.kind === "once" && c.when === "enter") expect(near(heard, c.sounds[0], c.at), `${c.sounds[0]} at ${c.at} s`).toBe(true);
        if (c.kind === "bed" && c.when[0] === "enter") expect(heard.some((h) => h.id === c.sound && h.t <= 0.2), c.sound).toBe(true);
      }
    });
  }
});
