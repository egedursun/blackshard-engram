import { describe, expect, it } from "vitest";

import { AudioEngine, type AudioHost } from "../../src/audio/engine";
import { defaultMix, falloff, hear, hearingDistance, readMix, writeMix } from "../../src/audio/mix";
import { roomOf } from "../../src/audio/rooms";
import { CATEGORIES, FOCUS, HEARING, MIX, MIX_KEY, OCCLUSION, REACH, VOICE } from "../../src/audio/rules";
import { FakeContext, MemoryStore, fakeHost, type FakeGain } from "./fake";

const near = { x: 5, z: 16, width: HEARING.nearWidth, room: "salon" };

function engineWith() {
  const fake = fakeHost();
  const engine = new AudioEngine(fake.host as unknown as AudioHost);
  engine.useRooms(roomOf);
  engine.watch();
  return { engine, ...fake };
}

describe("distance attenuation", () => {
  it("keeps full level within the reference distance and falls off smoothly beyond it", () => {
    expect(falloff(0)).toBe(1);
    expect(falloff(HEARING.ref)).toBe(1);
    const steps = [6, 10, 20, 40].map(falloff);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeLessThan(steps[i - 1]);
    expect(falloff(HEARING.ref * 2)).toBeCloseTo(HEARING.ref / (HEARING.ref + HEARING.rolloff * HEARING.ref), 6);
  });

  it("hears a source quieter when the camera zooms out above it, even with no horizontal distance", () => {
    const close = hear(near, { x: 5, z: 16, room: "salon" }, { floor: 0, cutoff: OCCLUSION.cutoff });
    const far = hear({ ...near, width: 60 }, { x: 5, z: 16, room: "salon" }, { floor: 0, cutoff: OCCLUSION.cutoff });
    expect(close.gain).toBe(1);
    expect(far.gain).toBeLessThan(0.5);
  });

  it("pans a source to the side of the screen it is on", () => {
    const right = hear(near, { x: 9, z: 12, room: "salon" }, { floor: 0, cutoff: OCCLUSION.cutoff });
    const left = hear(near, { x: 1, z: 20, room: "salon" }, { floor: 0, cutoff: OCCLUSION.cutoff });
    expect(right.pan).toBeGreaterThan(0);
    expect(left.pan).toBeLessThan(0);
    expect(Math.abs(right.pan)).toBeLessThanOrEqual(HEARING.panMax);
  });
});

describe("ranged ambient loops", () => {
  const ranged = (reach: number) => ({ floor: 0, cutoff: OCCLUSION.cutoff, reach, walled: true });

  it("plays a looped bed at no level beyond its reach and fades it out smoothly on the way there", () => {
    const reach = 7;
    const at = (d: number) => hear(near, { x: near.x + d, z: near.z, room: "salon" }, ranged(reach)).gain;
    expect(at(0)).toBe(1);
    const fading = [reach * REACH.fadeFrom, reach * 0.7, reach * 0.9, reach].map(at);
    for (let i = 1; i < fading.length; i++) expect(fading[i]).toBeLessThan(fading[i - 1]);
    for (const d of [reach, reach + 0.01, 20, 60]) expect(at(d), `${d} m`).toBe(0);
    expect(hear({ ...near, width: 80 }, { x: near.x, z: near.z, room: "salon" }, ranged(reach)).gain).toBe(0);
  });

  it("muffles a looped bed from any other place, the corridor included, while a corridor bed is open in the corridor", () => {
    const inSalon = hear(near, { x: 7, z: 16, room: null }, ranged(10));
    expect(inSalon.occluded).toBe(true);
    expect(inSalon.cutoff).toBe(OCCLUSION.cutoff);
    const open = hear({ ...near, room: null }, { x: 7, z: 16, room: null }, ranged(10));
    expect(open.occluded).toBe(false);
    expect(inSalon.gain).toBeCloseTo(open.gain * OCCLUSION.walled, 6);
  });

  it("keeps the distance it fades by the same one the engine hears with", () => {
    expect(hearingDistance(near, { x: near.x + 3, z: near.z })).toBeCloseTo(3, 6);
  });
});

describe("wall occlusion", () => {
  it("muffles and lowers a source in another room than the camera, not one in the same room or a corridor", () => {
    expect(roomOf({ x: 5, z: 16 })).toBe("salon");
    expect(roomOf({ x: 20, z: 16 })).toBe("robot");
    expect(roomOf({ x: 11.5, z: 16 })).toBeNull();
    const shape = { floor: 0, cutoff: OCCLUSION.cutoff };
    const same = hear(near, { x: 7, z: 16, room: "salon" }, shape);
    const other = hear(near, { x: 7, z: 16, room: "robot" }, shape);
    const corridor = hear(near, { x: 7, z: 16, room: null }, shape);
    expect(same.occluded).toBe(false);
    expect(same.cutoff).toBe(OCCLUSION.open);
    expect(other.occluded).toBe(true);
    expect(other.cutoff).toBe(OCCLUSION.cutoff);
    expect(other.gain).toBeCloseTo(same.gain * OCCLUSION.gain, 6);
    expect(corridor.occluded).toBe(false);
  });

  it("follows the camera across rooms through the engine's room hook", () => {
    const { engine } = engineWith();
    engine.place("agent", 20, 16);
    const voice = engine.source("voice", { anchor: "agent", floor: VOICE.floor, cutoff: VOICE.cutoff });
    engine.listen(20, 16, HEARING.nearWidth);
    expect(voice.heard().occluded).toBe(false);
    engine.listen(5, 16, HEARING.nearWidth);
    expect(voice.heard().occluded).toBe(true);
    expect(voice.heard().cutoff).toBe(VOICE.cutoff);
    engine.place("agent", 6, 16);
    expect(voice.heard().occluded).toBe(false);
  });
});

describe("the voice floor", () => {
  it("never lets the engram's voice drop below the floor, however far or walled off the camera is", () => {
    const shape = { floor: VOICE.floor, cutoff: VOICE.cutoff };
    const worst = hear({ x: 0, z: 0, width: 200, room: "kutuphane" }, { x: 45, z: 30, room: "lab" }, shape);
    expect(worst.gain).toBe(VOICE.floor);
    expect(VOICE.cutoff).toBeGreaterThan(OCCLUSION.cutoff);
    const plain = hear({ x: 0, z: 0, width: 200, room: "kutuphane" }, { x: 45, z: 30, room: "lab" }, { floor: 0, cutoff: OCCLUSION.cutoff });
    expect(plain.gain).toBeLessThan(VOICE.floor);
  });

  it("keeps the floor on the source's gain node in the graph", () => {
    const { engine } = engineWith();
    engine.place("agent", 45, 30);
    engine.listen(0, 0, 200);
    const voice = engine.source("voice", { anchor: "agent", floor: VOICE.floor, cutoff: VOICE.cutoff });
    const input = voice.input();
    expect(input).not.toBeNull();
    const ctx = FakeContext.made[FakeContext.made.length - 1];
    const gains = ctx.gains as FakeGain[];
    const own = gains[gains.length - 1];
    expect(own.gain.value).toBe(VOICE.floor);
  });
});

describe("focus fade", () => {
  it("fades to silence when the window is hidden or loses focus, and back when it returns", () => {
    const { engine, fire, hide } = engineWith();
    engine.context();
    const ctx = FakeContext.made[FakeContext.made.length - 1];
    const fade = ctx.gains[0] as FakeGain;
    expect(fade.gain.value).toBe(1);
    hide(true);
    expect(engine.audible()).toBe(false);
    expect(fade.gain.last()).toEqual({ kind: "ramp", value: FOCUS.floor, at: ctx.currentTime + FOCUS.out });
    hide(false);
    expect(engine.audible()).toBe(true);
    expect(fade.gain.last()).toEqual({ kind: "ramp", value: 1, at: ctx.currentTime + FOCUS.in });
    fire("blur");
    expect(fade.gain.last()?.value).toBe(FOCUS.floor);
    fire("focus");
    expect(fade.gain.last()?.value).toBe(1);
    fire("engram-window", { visible: false });
    expect(engine.audible()).toBe(false);
    fire("engram-window", { visible: true });
    expect(engine.audible()).toBe(true);
  });

  it("silences a plain media element at once when there is no WebAudio", () => {
    const fake = fakeHost();
    const engine = new AudioEngine({ ...fake.host, AudioContext: undefined } as unknown as AudioHost);
    engine.watch();
    const media = { volume: 1 } as HTMLMediaElement;
    const s = engine.source("voice", { floor: VOICE.floor });
    s.attach(media);
    expect(media.volume).toBeCloseTo(MIX.master * MIX.category, 6);
    fake.fire("blur");
    expect(media.volume).toBe(0);
    fake.fire("focus");
    expect(media.volume).toBeCloseTo(MIX.master * MIX.category, 6);
  });

  it("resumes a suspended context on the first gesture", () => {
    const { engine, fire } = engineWith();
    engine.context();
    const ctx = FakeContext.made[FakeContext.made.length - 1];
    expect(ctx.state).toBe("suspended");
    fire("pointerdown");
    expect(ctx.resumed).toBe(1);
  });
});

describe("mix settings", () => {
  it("starts on at a medium level for every category, ambient music low as the music spec asks", () => {
    const mix = defaultMix();
    expect(mix.master).toBe(MIX.master);
    expect(mix.master).toBeGreaterThan(0.3);
    expect(mix.master).toBeLessThan(0.9);
    expect(Object.keys(mix.levels).sort()).toEqual([...CATEGORIES].sort());
    for (const c of CATEGORIES) expect(mix.levels[c]).toBe(c === "ambient_music" ? MIX.start.ambient_music : MIX.category);
    expect(mix.levels.ambient_music).toBeLessThan(MIX.category);
  });

  it("persists per viewer and reads back, ignoring broken or out of range values", () => {
    const store = new MemoryStore();
    const mix = defaultMix();
    writeMix(store, { master: 0.3, levels: { ...mix.levels, voice: 1, water: 0 } });
    const back = readMix(store);
    expect(back.master).toBe(0.3);
    expect(back.levels.voice).toBe(1);
    expect(back.levels.water).toBe(0);
    store.setItem(MIX_KEY, JSON.stringify({ master: 7, levels: { robots: "loud" } }));
    expect(readMix(store).master).toBe(1);
    expect(readMix(store).levels.robots).toBe(MIX.category);
    store.setItem(MIX_KEY, "{");
    expect(readMix(store)).toEqual(defaultMix());
  });

  it("an engine saves changes and a fresh engine in the same browser starts from them", () => {
    const fake = fakeHost();
    const one = new AudioEngine(fake.host as unknown as AudioHost);
    const seen: number[] = [];
    one.subscribe((m) => seen.push(m.levels.footsteps));
    one.setLevel("footsteps", 0.25);
    one.setMaster(0.9);
    expect(seen).toEqual([0.25, 0.25]);
    const two = new AudioEngine(fake.host as unknown as AudioHost);
    expect(two.mix().levels.footsteps).toBe(0.25);
    expect(two.mix().master).toBe(0.9);
    two.reset();
    expect(new AudioEngine(fake.host as unknown as AudioHost).mix()).toEqual(defaultMix());
  });

  it("drives the master and category buses in the graph", () => {
    const { engine } = engineWith();
    engine.context();
    const ctx = FakeContext.made[FakeContext.made.length - 1];
    const [, master, ...buses] = ctx.gains as FakeGain[];
    engine.setMaster(0.4);
    engine.setLevel("robots", 0.1);
    expect(master.gain.value).toBe(0.4);
    expect(buses[CATEGORIES.indexOf("robots")].gain.value).toBe(0.1);
  });
});
