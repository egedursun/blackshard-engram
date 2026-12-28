import * as THREE from "three";
import { beforeEach, describe, expect, it } from "vitest";
import { AudioEngine, type AudioHost } from "../src/audio/engine";
import { roomOf } from "../src/audio/rooms";
import { songsOf } from "../src/dance/clock";
import { DANCE } from "../src/dance/rules";
import { house } from "../src/house";
import { MIRROR } from "../src/items/dans/dims";
import { musicUrl, playerTracks, trackById } from "../src/music/catalogue";
import { MusicPlayer, danceCue, playerSpot, studioSpot } from "../src/music/player";
import type { ActivityView } from "../src/protocol";
import { MIRROR_RULES, buildMirror, mirrorPlan, reflectAcross, reflectedMaterial } from "../src/scene/mirror";
import { fit, folded, measure, onsets, roughBpm, TEMPO } from "../scripts/tempo.mjs";
import { FakeContext, fakeHost } from "./audio/fake";
import { FakeClock, FakeMedia, makeMedia } from "./music/fakes";

describe("the dance studio's mirror", () => {
  it("spans the full-height north wall of the studio between its corner columns and reflects across its glass", () => {
    const plan = mirrorPlan()!;
    const r = house.rooms.dans;
    expect(plan.room).toEqual([r.x, r.y, r.x + r.w, r.y + r.h]);
    expect(plan.glass[0]).toBeCloseTo(r.x + MIRROR.edge, 6);
    expect(plan.glass[2]).toBeCloseTo(r.x + r.w - MIRROR.edge, 6);
    expect(plan.top - plan.bottom).toBeGreaterThan(2.7);
    const R = reflectAcross(plan.plane);
    const p = new THREE.Vector3(62.6, 1.4, 1.3).applyMatrix4(R);
    expect(p.x).toBeCloseTo(62.6, 9);
    expect(p.y).toBeCloseTo(1.4, 9);
    expect(p.z).toBeCloseTo(2 * plan.plane - 1.3, 9);
    expect(R.determinant()).toBeCloseTo(-1, 9);
  });

  it("draws reflections only through the glass, with a stencil of its own that the space windows do not use", () => {
    expect(MIRROR_RULES.stencil).not.toBe(1);
    const m = buildMirror()!;
    const mask = m.group.children.find((c) => c.name === "mirror.mask") as THREE.Mesh;
    const reset = m.group.children.find((c) => c.name === "mirror.reset") as THREE.Mesh;
    const glass = mask.material as THREE.Material;
    expect(glass.stencilFunc).toBe(THREE.AlwaysStencilFunc);
    expect(glass.stencilZPass).toBe(THREE.ReplaceStencilOp);
    expect(mask.renderOrder).toBeLessThan(reset.renderOrder);
    expect((reset.material as THREE.Material).depthFunc).toBe(THREE.AlwaysDepth);
    expect((reset.material as THREE.Material).colorWrite).toBe(false);
    const room = m.group.children.find((c) => c.name === "mirror.room")!;
    expect(room.children.length).toBeGreaterThan(0);
    for (const c of room.children) {
      const mat = (c as THREE.Mesh).material as THREE.Material;
      expect(mat.stencilFunc, c.name).toBe(THREE.EqualStencilFunc);
      expect(mat.stencilRef, c.name).toBe(MIRROR_RULES.stencil);
      expect((c as THREE.Mesh).renderOrder).toBeGreaterThan(reset.renderOrder);
    }
    const src = new THREE.MeshStandardMaterial({ color: "#ff0000", opacity: 0.5, transparent: true });
    const copy = reflectedMaterial(src);
    expect(copy).not.toBe(src);
    expect(copy.stencilFunc).toBe(THREE.EqualStencilFunc);
    expect(copy.opacity).toBe(0.5);
    src.opacity = 0.2;
    expect(reflectedMaterial(src)).toBe(copy);
    expect(copy.opacity).toBe(0.2);
  });

  it("mirrors an actor standing in the studio, posed as it is, and nothing of an actor outside it", () => {
    const m = buildMirror()!;
    const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
    camera.position.set(64 + 30, 30, 4 + 30);
    camera.lookAt(64, 0, 4);
    camera.updateMatrixWorld();
    const inside = new THREE.Group();
    inside.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 0.2), new THREE.MeshStandardMaterial()));
    inside.position.set(62.6, 0.8, 1.3);
    const outside = new THREE.Group();
    outside.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 0.2), new THREE.MeshStandardMaterial()));
    outside.position.set(20, 0.8, 20);
    m.update([inside, outside], camera);
    const shown = m.group.children.filter((c) => c.name.startsWith("mirror.actor") && c.visible) as THREE.Mesh[];
    expect(shown).toHaveLength(1);
    const at = new THREE.Vector3().setFromMatrixPosition(shown[0].matrixWorld);
    expect(at.x).toBeCloseTo(62.6, 6);
    expect(at.z).toBeCloseTo(2 * m.plan.plane - 1.3, 6);
    inside.position.x = 63.1;
    m.update([inside, outside], camera);
    expect(new THREE.Vector3().setFromMatrixPosition(shown[0].matrixWorld).x).toBeCloseTo(63.1, 6);
  });
});

function setup() {
  const fake = fakeHost();
  const engine = new AudioEngine(fake.host as unknown as AudioHost);
  engine.useRooms(roomOf);
  engine.watch();
  engine.context();
  const clock = new FakeClock();
  const player = new MusicPlayer(engine, makeMedia, playerSpot(), clock);
  return { engine, clock, player, ctx: FakeContext.made[FakeContext.made.length - 1] };
}

function dancing(id: number, status: ActivityView["status"], variant: string, started = 0, at = 0, kind = DANCE.dance): ActivityView {
  return { activity_id: id, activity: kind, variant, leisure: true, animation: kind, status, item: "dance_mark_1", stops: [], forced: false, engine: false, source: "chat", started_at: started, ends_at: null, gained: null, at };
}

beforeEach(() => {
  FakeMedia.made = [];
});

describe("the dance studio's sound system", () => {
  it("starts the chosen song from the studio speakers once the dancer is on the mark, and follows it with the next of its genre", () => {
    const { player, engine, clock } = setup();
    const funk = playerTracks("funk");
    player.activity(dancing(1, "running", funk[0].id));
    expect(player.view().playing).toBe(funk[0].id);
    const media = FakeMedia.made[0];
    expect(media.src).toBe(musicUrl(funk[0]));
    expect(media.paused).toBe(true);
    clock.advance(DANCE.song * 1000);
    expect(media.paused).toBe(false);
    expect(engine.playing("music")).toBe(true);
    expect(roomOf(studioSpot()!)).toBe(DANCE.room);
    media.finish();
    expect(player.view().playing).toBe(funk[1].id);
    expect(FakeMedia.made[1].paused).toBe(false);
  });

  it("joins the song chain where it is after a reconnect and goes quiet when the dance is cut or ends", () => {
    const first = playerTracks("jazz")[0];
    const songs = songsOf(first.id);
    const at = (songs[1].start + 20) * 1000;
    const cue = danceCue({ variant: first.id, started_at: 1_000, at: 1_000 + at })!;
    expect(cue.track).toBe(songs[1].id);
    expect(cue.from).toBeCloseTo(20, 6);
    expect(cue.wait).toBe(0);
    const { player, clock } = setup();
    player.snapshot(dancing(2, "running", first.id, 1_000, 1_000 + at));
    expect(player.view().playing).toBe(songs[1].id);
    player.activity(dancing(2, "cut", first.id));
    expect(player.view().playing).toBeNull();
    clock.advance(4000);
    player.activity(dancing(3, "running", first.id, 0, 0, DANCE.practice));
    expect(player.view().playing).toBe(first.id);
    player.activity(dancing(3, "done", first.id, 0, 0, DANCE.practice));
    expect(player.view().playing).toBeNull();
    expect(trackById(songs[1].id)?.bpm).toBeGreaterThan(0);
  });
});

function clicks(bpm: number, beat: number, seconds: number, rate = TEMPO.rate): Float32Array {
  const out = new Float32Array(Math.round(seconds * rate));
  const period = 60 / bpm;
  for (let t = beat; t < seconds; t += period) {
    const i0 = Math.round(t * rate);
    for (let k = 0; k < 400 && i0 + k < out.length; k++) out[i0 + k] += Math.sin(k * 0.9) * Math.exp(-k / 60) * 0.8;
  }
  return out;
}

describe("the tempo measurement behind music.json", () => {
  it("finds the tempo and first beat of a click track to a fraction of a beat over its whole length", () => {
    const m = measure(clicks(117, 0.31, 60));
    expect(m.bpm).toBeCloseTo(117, 1);
    expect(Math.abs(m.beat - 0.31)).toBeLessThan(0.02);
    expect(m.hit).toBeGreaterThan(0.9);
    expect(folded(234)).toBe(117);
  });

  it("folds a fast click track into the dance range and keeps its phase", () => {
    const samples = clicks(150, 0.12, 40);
    const { env, fps, lag } = onsets(samples);
    const rough = roughBpm(env, fps);
    const best = fit(env, fps, lag, folded(rough));
    expect(best.bpm).toBeCloseTo(75, 0);
    expect(Math.abs(best.beat - 0.12) < 0.03 || Math.abs(best.beat - 0.12 - 0.4) < 0.03).toBe(true);
  });
});
