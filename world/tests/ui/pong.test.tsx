import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent } from "@testing-library/react";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import type { GameApi } from "../../src/panel/games/api";
import "../../src/panel/games/pane";
import type { GamePane, GameView, PongCup, PongThrowView, PongView } from "../../src/protocol";
import { lookFor } from "../../src/character/outfit";
import { PONG, flightAt, launchLocal, rackLocal, releaseLocal, rimY } from "../../src/items/pong/dims";
import { ballAt } from "../../src/items/pong/path";
import { partyCup } from "../../src/items/pong/models";
import { afterOf, arcOf, bandOf, drinkingAt, guessOf, meterAt, playOf, postOf, pongRoutine, shoutOf } from "../../src/panel/games/aim/pong-pane";
import { createPongScene, makePongRig, type PongFrame } from "../../src/panel/games/aim/pong-scene";
import { FULL, SMALL, lobTo, racksAt, saidOf, smallAt, sweetOf, talliesAt, turnAt } from "../../src/panel/games/aim/pong-state";
import engine from "../../src/protocol/pong.json";
import { AIM_BUDGET, PONG_SCENE } from "../../src/panel/games/aim/rules";
import { PONG_WORDS } from "../../src/panel/games/pong-words";
import type { SkillHost } from "../../src/panel/games/skill3d/host";
import { LAZY, present } from "./present";
import { named, rig, settle, snapshot } from "./rig";

const ROOT = join(__dirname, "../..");

const cupsOf = (list: PongCup[], drop: number[] = []) => list.filter((c) => !drop.includes(c.n));

function shot(by: "owner" | "engram", over: Partial<PongThrowView> = {}): PongThrowView {
  return { by, at: 1, aim_x: 0, aim_y: 140, power: 0.5, pitch: 0.95, yaw: 0, speed: 4.6, flight: 0.9, x: 0, y: 140, landing: "table", cup: null, rim: null, hop: null, drunk: 0, rebuttal: false, overtime: 0, rerack: false, then: "again", left: FULL(), ...over };
}

const c5 = FULL().find((c) => c.n === 5)!;

function pongView(throws: PongThrowView[], over: Partial<PongView> = {}): PongView {
  const racks = racksAt({ throws }, throws.length);
  return { owner: racks.owner, engram: racks.engram, reracked: [false, false], throws, thrown: 0, hits: 0, rebuttal: false, overtime: 0, lost: [0, 0], throws_by: [0, 0], ...over };
}

function pongGame(view: PongView, over: Partial<GameView> = {}): GameView {
  return {
    game_id: 11,
    kind: "beer_pong",
    status: "playing",
    owner_color: "white",
    started_by: "owner",
    turn: "owner",
    thinking: false,
    stalled: false,
    draw: null,
    declined: null,
    can_offer_draw: false,
    level: null,
    level_from: null,
    pause: null,
    outcome: null,
    options: {},
    score: { owner: 1, engram: 2, draws: 0 },
    chess: null,
    dama: null,
    tavla: null,
    go: null,
    darts: null,
    archery: null,
    bowling: null,
    pool: null,
    never: null,
    pong: view,
    created_at: 1,
    ...over,
  };
}

function fakeApi(first: GamePane) {
  let now = first;
  return {
    pane: vi.fn(async () => now),
    start: vi.fn(async () => now),
    move: vi.fn(async () => now),
    act: vi.fn(async () => now),
    answer: vi.fn(async () => now),
    discard: vi.fn(async () => ({ game: null, offer: null }) as GamePane),
    set(p: GamePane) {
      now = p;
    },
  };
}

async function open(lang: "tr" | "en", pane: GamePane) {
  const games = fakeApi(pane);
  const r = await rig({ deps: { games: games as unknown as GameApi, lang } });
  r.push(snapshot(named("Deniz")));
  await settle();
  if (pane.game) await vi.waitFor(() => present(document.querySelector("[data-game-pane]"), "the pane"), LAZY);
  return { r, games };
}

// A game where each rule path has happened once: a cup, a miss, balls back, the re-rack, the rebuttal and overtime.
function story(): PongThrowView[] {
  const out: PongThrowView[] = [];
  const e = FULL();
  out.push(shot("owner", { landing: "cup", cup: c5, left: cupsOf(e, [5]) }));
  out.push(shot("owner", { landing: "long", y: -60, then: "next", left: cupsOf(e, [5]) }));
  out.push(shot("engram", { landing: "rim", cup: FULL()[0], left: cupsOf(FULL(), [1]) }));
  out.push(shot("engram", { landing: "out", rim: FULL()[1], hop: [40, 250], left: cupsOf(FULL(), [1]), then: "next" }));
  out.push(shot("owner", { landing: "cup", cup: e[0], left: cupsOf(e, [5, 1]) }));
  out.push(shot("owner", { landing: "next", cup: e[1], rim: e[2], left: cupsOf(e, [5, 1, 2]), then: "back" }));
  return out;
}

function fakeHost(): SkillHost {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1.3, 0.02, 60);
  return {
    scene,
    camera,
    tokens: { mine: "#22d3ee", theirs: "#f472b6", backdrop: "#101019", text: "#fff", muted: "#aaa", warning: "#fb0" },
    reduced: false,
    stats: { calls: 0, triangles: 0, frames: 0, budget: AIM_BUDGET.pong },
    request() {},
    animate: () => () => {},
    resize() {},
    track: <T,>(r: T) => r,
    onReduced: () => () => {},
    dispose() {},
  };
}

function draws(scene: THREE.Scene, camera: THREE.Camera): number {
  scene.updateMatrixWorld(true);
  camera.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices((camera as THREE.PerspectiveCamera).projectionMatrix, camera.matrixWorldInverse));
  let n = 0;
  const seen = (o: THREE.Object3D) => {
    for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !seen(o)) return;
    if (m.frustumCulled && m.geometry && !frustum.intersectsObject(m)) return;
    n += Array.isArray(m.material) ? m.material.length : 1;
  });
  return n;
}

describe("beer pong's pane state", () => {
  it("replays both racks, the tallies and the turn from the throws, as the engine left them", () => {
    const throws = story();
    const r = racksAt({ throws }, throws.length);
    expect(r.engram.map((c) => c.n).sort((a, b) => a - b)).toEqual([3, 4, 6, 7, 8, 9, 10]);
    expect(r.owner).toHaveLength(9);
    expect(racksAt({ throws }, 1).engram).toHaveLength(9);
    const t = talliesAt({ throws }, throws.length);
    expect(t.owner).toEqual({ throws: 4, hits: 3, left: 9 });
    expect(t.engram).toEqual({ throws: 2, hits: 1, left: 7 });
    expect(turnAt({ throws }, 0, "owner")).toMatchObject({ by: "owner", thrown: 0 });
    expect(turnAt({ throws }, 1, "owner")).toMatchObject({ by: "owner", thrown: 1 });
    expect(turnAt({ throws }, 2, "owner")).toMatchObject({ by: "engram", thrown: 0 });
    expect(turnAt({ throws }, 6, "owner")).toMatchObject({ by: "owner", thrown: 0, back: true });
    const rerack = [shot("owner", { landing: "cup", cup: c5, rerack: true, left: SMALL() })];
    expect(smallAt({ throws: rerack }, 1, "engram")).toBe(true);
    expect(smallAt({ throws: rerack }, 1, "owner")).toBe(false);
    const rebuttal = [shot("owner", { landing: "cup", cup: c5, left: [], then: "rebuttal" })];
    expect(turnAt({ throws: rebuttal }, 1, "owner")).toMatchObject({ by: "engram", rebuttal: true });
    const ot = [...rebuttal, shot("engram", { landing: "cup", cup: FULL()[0], left: SMALL(), rebuttal: true, then: "overtime" })];
    expect(turnAt({ throws: ot }, 2, "owner")).toMatchObject({ by: "owner", overtime: 1, rebuttal: false });
    expect(racksAt({ throws: ot }, 2)).toEqual({ owner: SMALL(), engram: SMALL() });
    expect(saidOf({ landing: "table", y: 700 })).toBe("short");
    expect(saidOf({ landing: "table", y: 180 })).toBe("table");
  });

  it("solves the aimed lob as the engine does and draws only its first part as the hint", () => {
    for (const [x, y] of [
      [0, 140],
      [-92, 60],
      [138, 300],
    ]) {
      const l = lobTo(x, y, PONG.speed.natural);
      const end = flightAt(releaseLocal("owner"), launchLocal("owner", l.pitch, l.yaw, PONG.speed.natural), l.flight);
      const [lx, lz] = rackLocal("engram", x, y);
      expect(Math.abs(end[0] - lx)).toBeLessThan(0.002);
      expect(Math.abs(end[2] - lz)).toBeLessThan(0.002);
      expect(Math.abs(end[1] - rimY())).toBeLessThan(0.002);
      expect(l.pitch).toBeGreaterThan(0.75);
    }
    // The hint's profile: the lob at the depth's natural speed from the hand, up over the table and down onto the rim
    // plane at the aimed depth; the hint draws only the launch and the rise to just past the top, well short of the cups.
    const arc = arcOf(0, 140);
    expect(arc.pts[0]).toEqual([0, PONG.release.height]);
    const end = arc.pts[arc.pts.length - 1];
    expect(Math.abs(end[1] - rimY())).toBeLessThan(0.002);
    expect(Math.abs(end[0] - (PONG.table.length + PONG.release.back - 0.14))).toBeLessThan(0.002);
    expect(arc.apex).toBeGreaterThan(PONG.release.height + 0.3);
    expect(arcOf(0, 60).land).toBeGreaterThan(arcOf(0, 300).land);
    const last = arc.pts[arc.shown - 1];
    expect(arc.shown).toBeLessThan(arc.pts.length * 0.75);
    expect(last[1]).toBeGreaterThan(rimY() + 0.4);
    expect(last[0]).toBeLessThan(PONG.table.length * 0.75);
    const topAt = arc.pts.reduce((k, p, i) => (p[1] > arc.pts[k][1] ? i : k), 0);
    expect(arc.shown - 1).toBeGreaterThan(topAt);
  });

  it("marks the engine's sweet band for each cup, higher and narrower at the back, and a release in it lands on the aim", () => {
    for (const [n, lo, mid, hi] of engine.sweet as [number, number, number, number][]) {
      const c = FULL().find((k) => k.n === n)!;
      const b = sweetOf(c.x, c.y);
      expect(Math.abs(b.lo - lo) + Math.abs(b.mid - mid) + Math.abs(b.hi - hi)).toBeLessThan(1e-5);
      expect(bandOf([c.x, c.y])).toEqual([b.lo, b.hi]);
      // The pane's own flight at the band's middle comes down on the cup, as the engine's does with a still hand.
      const g = guessOf(c.x, c.y, b.mid);
      const end = flightAt(g.from, g.v, g.flight);
      const [lx, lz] = rackLocal("engram", c.x, c.y);
      expect(Math.hypot(end[0] - lx, end[2] - lz)).toBeLessThan(0.002);
      const off = flightAt(guessOf(c.x, c.y, b.hi + 0.03).from, guessOf(c.x, c.y, b.hi + 0.03).v, g.flight);
      expect(Math.abs(off[2] - lz)).toBeGreaterThan(0.02);
    }
    const front = sweetOf(0, 299);
    const back = sweetOf(0, 60);
    expect(back.mid).toBeGreaterThan(front.mid + 0.03);
    expect(back.hi - back.lo).toBeLessThan(front.hi - front.lo);
  });

  it("times each play: the engram's routine, the landing, then the drink, the cup going, the re-rack or overtime", () => {
    const cycle = PONG.meter.cycle;
    expect(meterAt(0)).toBe(0);
    expect(meterAt(cycle)).toBeCloseTo(1);
    expect(meterAt(cycle * 1.5)).toBeCloseTo(0.5);
    expect(meterAt(cycle * 2)).toBeCloseTo(0);
    // Eased: quickest through the middle, where the sweet bands are.
    expect(meterAt(cycle * 0.55) - meterAt(cycle * 0.45)).toBeGreaterThan(meterAt(cycle * 0.1) - meterAt(0) + 0.1);
    const drink = postOf(shot("owner", { landing: "cup", cup: c5 }));
    const gone = postOf(shot("engram", { landing: "cup", cup: c5 }));
    expect(drink).toBeGreaterThan(gone);
    expect(postOf(shot("owner", { landing: "cup", cup: c5, rerack: true }))).toBeGreaterThan(drink);
    expect(postOf(shot("owner"))).toBe(0);
    const view = pongView([shot("engram", { landing: "cup", cup: c5, left: cupsOf(FULL(), [5]) })]);
    const p = playOf(view, 0, 0, null, false, 11);
    expect(p.release).toBeGreaterThan(1);
    expect(p.release).toBeCloseTo(pongRoutine(p.routine ? 0 : 1).release, 0);
    expect(p.land).toBeGreaterThan(p.release + 0.8);
    expect(p.end).toBeGreaterThan(p.land + gone);
  });

  it("knows when the engram is drinking a cup the owner sank, so the pane says so over whoever's turn it is", () => {
    const view = pongView([shot("owner", { landing: "cup", cup: c5, left: cupsOf(FULL(), [5]) }), shot("engram", { landing: "cup", cup: c5 })]);
    const p = playOf(view, 0, 0, null, false, 12);
    const over = Array.from({ length: Math.ceil(p.end * 20) + 20 }, (_, k) => k / 20).map((tau) => drinkingAt(p, tau));
    expect(drinkingAt(p, p.land - 0.01)).toBeNull();
    expect(over.filter((n) => n === 5).length / 20).toBeGreaterThan(1);
    expect(over.every((n) => n === null || n === 5)).toBe(true);
    expect(drinkingAt(p, p.end + 0.01)).toBeNull();
    // The engram's own hit on the owner's cup is taken off the table, never drunk.
    expect(drinkingAt(playOf(view, 1, 0, null, false, 12), 30)).toBeNull();
    expect(Array.from({ length: 400 }, (_, k) => drinkingAt(playOf(view, 1, 0, null, false, 12), k / 20)).every((n) => n === null)).toBe(true);
  });

  it("says each landing and what follows in both languages", () => {
    for (const lang of ["tr", "en"] as const) {
      const w = PONG_WORDS[lang];
      const hit = shoutOf(shot("owner", { landing: "cup", cup: c5 }), w, "Deniz", 1);
      expect(hit.text).toBe(lang === "en" ? "Cup 5!" : "5 numara!");
      expect(hit.sub).toBe(lang === "en" ? "Deniz drinks cup 5" : "Deniz 5 numarayı içiyor");
      expect(shoutOf(shot("engram", { landing: "rim", cup: c5 }), w, "Deniz", 2).sub).toBe(lang === "en" ? "You lose cup 5" : "5 numara gitti");
      expect(shoutOf(shot("owner", { landing: "out", rim: c5 }), w, "Deniz", 3).text).toBe(w.said.out);
      expect(shoutOf(shot("owner", { landing: "table", y: 800 }), w, "Deniz", 4).text).toBe(w.said.short);
      expect(afterOf(shot("owner", { then: "back" }), w, "Deniz", 5)!.text).toBe(w.ballsBackShout);
      expect(afterOf(shot("owner", { then: "rebuttal" }), w, "Deniz", 6)!.sub).toContain("Deniz");
      expect(afterOf(shot("engram", { then: "overtime" }), w, "Deniz", 7)!.text).toBe(lang === "en" ? "Overtime 1" : "Uzatma 1");
      expect(afterOf(shot("owner", { rerack: true }), w, "Deniz", 8)!.text).toBe(w.reracked);
      expect(afterOf(shot("owner"), w, "Deniz", 9)).toBeNull();
      expect(JSON.stringify(w)).not.toMatch(/\{(?!name|n|rim|who|said|left)\w+\}/);
    }
  });
});

describe("beer pong's pane scene", () => {
  it("draws the table, the twenty cups instanced, the engram and the reticle within its budget", () => {
    const host = fakeHost();
    const s = createPongScene(host, lookFor("female"), { mine: "#22d3ee", theirs: "#f472b6" });
    const cups = [...FULL().map((c) => ({ side: "owner" as const, x: c.x, y: c.y })), ...FULL().map((c) => ({ side: "engram" as const, x: c.x, y: c.y }))];
    const f: PongFrame = { cups, active: null, ball: null, reticle: { x: 0, y: 140, scale: 1 }, splash: null, rig: { do: "idle", holding: false }, hand: { pose: "aim", k: 0, holding: true }, look: "owner", dt: null };
    s.draw(f);
    expect(draws(host.scene, host.camera)).toBeLessThanOrEqual(AIM_BUDGET.pong);
    expect(host.scene.getObjectByName("fx.reticle")!.visible).toBe(true);
    // The twenty cups are one instanced mesh per material of the shared party cup (items/pong/models.ts).
    const proto = new THREE.Group();
    partyCup(proto, 1, "proto");
    const mats = new Set<THREE.Material>();
    proto.traverse((o) => (o as THREE.Mesh).isMesh && mats.add((o as THREE.Mesh).material as THREE.Material));
    expect(host.scene.children.filter((o) => (o as THREE.InstancedMesh).isInstancedMesh && o.name.startsWith("pong.cup"))).toHaveLength(mats.size);
    // The pointer over a cup on the screen aims at that cup on the rim plane, in rack millimetres.
    const [lx, lz] = rackLocal("engram", c5.x, c5.y);
    const seen = new THREE.Vector3(lx, rimY(), lz).project(host.camera);
    expect(Math.abs(seen.x)).toBeLessThan(0.5);
    expect(Math.abs(seen.y)).toBeLessThan(0.9);
    const at = s.aimAt(new THREE.Vector2(seen.x, seen.y))!;
    expect(Math.abs(at[0] - c5.x)).toBeLessThan(2);
    expect(Math.abs(at[1] - c5.y)).toBeLessThan(2);
    s.draw({ ...f, reticle: null, rig: { do: "drink", u: 0.6, cup: [c5.x, c5.y] }, active: { side: "engram", x: c5.x, y: c5.y, level: 0.5, lift: 0, tip: 0, fade: 1 }, look: "watch", dt: 0.016 });
    expect(draws(host.scene, host.camera)).toBeLessThanOrEqual(AIM_BUDGET.pong);
    s.dispose();
  });

  it("keeps its geometries, materials, textures and objects flat over many throws of every kind (no per-frame or per-throw allocation)", () => {
    const host = fakeHost();
    const s = createPongScene(host, lookFor("male"), { mine: "#22d3ee", theirs: "#f472b6" });
    const count = () => {
      const geo = new Set<string>();
      const mats = new Set<string>();
      const tex = new Set<string>();
      let objects = 0;
      host.scene.traverse((o) => {
        objects++;
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        geo.add(m.geometry.uuid);
        for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
          mats.add(x.uuid);
          for (const v of Object.values(x)) if (v instanceof THREE.Texture) tex.add(v.uuid);
        }
      });
      return { geometries: geo.size, materials: mats.size, textures: tex.size, objects };
    };
    const landings = ["cup", "rim", "out", "table", "long", "next"] as const;
    const cupsAll = [...FULL().map((c) => ({ side: "owner" as const, x: c.x, y: c.y })), ...FULL().map((c) => ({ side: "engram" as const, x: c.x, y: c.y }))];
    const play = (k: number) => {
      const by = k % 2 ? "engram" : "owner";
      const target = FULL()[k % 10];
      const landing = landings[k % landings.length];
      const l = lobTo(target.x, target.y, PONG.speed.natural);
      const t = shot(by, { pitch: l.pitch, yaw: l.yaw, speed: PONG.speed.natural, flight: l.flight, x: target.x, y: target.y, landing, cup: landing === "cup" || landing === "rim" ? target : landing === "next" ? FULL()[(k + 1) % 10] : null, rim: landing === "out" || landing === "next" ? target : null, hop: landing === "out" || landing === "next" ? [target.x + 80, target.y - 90] : null });
      const p = playOf(pongView([t]), 0, 0, null, false, 11);
      for (let tau = 0; tau < p.end; tau += 1 / 30) {
        const u = Math.min(1, tau / p.end);
        s.draw({
          cups: cupsAll,
          active: { side: "engram", x: target.x, y: target.y, level: 1 - u, lift: u * 0.2, tip: u, fade: 1 - u },
          ball: tau >= p.release ? ballAt(p.path, tau - p.release) : null,
          reticle: by === "owner" ? { x: target.x, y: target.y, scale: 1 } : null,
          splash: p.path.splash !== null && tau - p.release >= p.path.splash ? { at: ballAt(p.path, p.path.splash), t: tau - p.release - p.path.splash } : null,
          rig: k % 3 === 0 ? { do: "drink", u, cup: [target.x, target.y] } : k % 3 === 1 ? { do: "throw", step: "push", k: u } : { do: "idle", holding: false, t: tau, look: [0, 1, 0], react: { kind: (["cheer", "shrug", "wince"] as const)[k % 3], k: Math.sin(Math.PI * u) } },
          hand: by === "owner" ? { pose: u < 0.5 ? "cocked" : "pushed", k: u, holding: u < 0.5 } : null,
          look: (["owner", "react", "watch"] as const)[k % 3],
          dt: 1 / 30,
        });
      }
    };
    for (let k = 0; k < 6; k++) play(k);
    const first = count();
    for (let k = 6; k < 60; k++) play(k);
    expect(count()).toEqual(first);
    s.dispose();
  });

  it("puts the engram's palm on the ball at the engine's release and on the cup it drinks, then at its mouth", () => {
    const r = makePongRig(lookFor("male"));
    r.set({ do: "throw", step: "push", k: 1 });
    const release = new THREE.Vector3(0, PONG.release.height, PONG.table.length / 2 + PONG.release.back);
    expect(r.palm().distanceTo(release)).toBeLessThan(0.025);
    const D = PONG_SCENE.rig.drink;
    r.set({ do: "drink", u: D.marks[0], cup: [c5.x, c5.y] });
    const [cx, cz] = rackLocal("engram", c5.x, c5.y);
    // The palm takes the cup by its outer wall, the side toward the right hand.
    expect(r.palm().distanceTo(new THREE.Vector3(cx + D.wall, PONG.table.height + D.grip, cz))).toBeLessThan(0.03);
    r.set({ do: "drink", u: (D.marks[1] + D.marks[2]) / 2, cup: [c5.x, c5.y] });
    const held = r.drinking()!;
    expect(held.at.y).toBeGreaterThan(1.3);
    expect(held.tip).toBeGreaterThan(1);
    // Tipped, the cup's rim is on the lips: its grip plus the cup's axis turned toward the face.
    const lips = r.rig.joints.head.localToWorld(new THREE.Vector3(...D.lips));
    const rim = held.at.clone().add(new THREE.Vector3(0, Math.cos(held.tip), Math.sin(held.tip)).multiplyScalar(PONG.cup.h - D.grip));
    expect(rim.distanceTo(lips)).toBeLessThan(0.03);
  });
});

describe("beer pong's pane", () => {
  it("pins the scoreboard over the scroller: both racks as cups left, the side throwing lit with its throw", async () => {
    const throws = story().slice(0, 1);
    const { r } = await open("en", { game: pongGame(pongView(throws, { thrown: 1, hits: 1 })), offer: null });
    const board = await vi.waitFor(() => present(r.$("[data-pong-scores]"), "the scoreboard"), LAZY);
    expect(board.closest("[data-game-scroll]")).toBeNull();
    expect(board.parentElement).toBe(r.$("[data-game-pane]"));
    const owner = board.querySelector('[data-side="owner"]')!;
    const engram = board.querySelector('[data-side="engram"]')!;
    expect(owner.getAttribute("data-lit")).toBe("true");
    expect(engram.getAttribute("data-lit")).toBeNull();
    expect(owner.querySelector("[data-turn-chip]")!.textContent).toBe("Your turn2/2");
    expect(engram.querySelector("[data-cups]")!.textContent).toBe("9cups");
    expect(engram.querySelectorAll('[data-left="yes"]')).toHaveLength(9);
    expect(engram.querySelector('[data-cup="5"]')!.getAttribute("data-left")).toBe("no");
    expect(engram.querySelector("[data-drank]")!.textContent).toBe("drank 1 cup");
    expect(owner.querySelectorAll('[data-left="yes"]')).toHaveLength(10);
    expect(r.$('[data-skill="pong"]')).not.toBeNull();
    // The turn is on the scoreboard; the status line is read out only (shown for a pause or a stalled engram).
    expect(r.$("[data-game-status]")!.parentElement!.className).toContain("sr-only");
    fireEvent.click([...document.querySelectorAll("[data-game-pane] button")].find((b) => b.textContent === "Rules")!);
    await settle();
    expect(r.$('[data-rules="beer_pong"]')!.textContent).toContain("Deniz drinks its own cups");
  });

  it("shows balls back, the re-rack, the rebuttal and overtime on the scoreboard", async () => {
    const back = story();
    const { r } = await open("en", { game: pongGame(pongView(back)), offer: null });
    await vi.waitFor(() => present(r.$('[data-badge="back"]'), "balls back"), LAZY);
    const rerack = [shot("owner", { landing: "cup", cup: c5, rerack: true, left: SMALL() }), shot("owner", { then: "next", left: SMALL() })];
    act(() => r.mounted.games.apply({ event: { type: "game", game: pongGame(pongView(rerack), { turn: "engram" }), offer: null } } as never));
    await settle();
    await vi.waitFor(() => present(r.$('[data-side="engram"] [data-badge="reracked"]'), "re-racked"), LAZY);
    expect(r.$('[data-side="engram"] [data-rack]')!.getAttribute("data-rack")).toBe("small");
    const rebuttal = [shot("owner", { landing: "cup", cup: c5, left: [], then: "rebuttal" }), shot("engram", { landing: "cup", cup: FULL()[0], left: SMALL(), rebuttal: true, then: "overtime" })];
    act(() => r.mounted.games.apply({ event: { type: "game", game: pongGame(pongView(rebuttal, { overtime: 1 })), offer: null } } as never));
    await settle();
    await vi.waitFor(() => present(r.$("[data-overtime]"), "overtime"), LAZY);
    expect(r.$("[data-overtime]")!.textContent).toBe("Overtime 1");
  });

  it("shows the aimed lob in profile and throws from the keyboard with the aim in rack millimetres, and Esc lets it go", async () => {
    const { r, games } = await open("en", { game: pongGame(pongView([])), offer: null });
    const canvas = await vi.waitFor(() => present(r.$('[data-skill-canvas="pong"]') as HTMLCanvasElement | null, "the canvas"), LAZY);
    expect(canvas.getAttribute("aria-label")).toContain("Move the mouse over the cups");
    expect(r.$('[data-hint-card][data-kind="pong"]')).not.toBeNull();
    const arc = present(r.$("[data-pong-arc]"), "the trajectory hint");
    const rows = arc.querySelectorAll("rect");
    expect(rows).toHaveLength(4);
    // The hint shows the launch and the rise, never a landing point.
    expect(arc.querySelectorAll("circle")).toHaveLength(1);
    const pathBefore = arc.querySelector("[data-pong-arc-path]")!.getAttribute("points");
    fireEvent.keyDown(canvas, { key: " " });
    fireEvent.keyDown(canvas, { key: "Escape" });
    fireEvent.keyUp(canvas, { key: " " });
    await settle();
    expect(games.move).not.toHaveBeenCalled();
    fireEvent.keyDown(canvas, { key: "ArrowRight" });
    fireEvent.keyDown(canvas, { key: "ArrowUp", shiftKey: true });
    expect(r.$("[data-pong-arc] [data-pong-arc-path]")!.getAttribute("points")).toBe(pathBefore);
    fireEvent.keyDown(canvas, { key: " " });
    await new Promise((res) => setTimeout(res, 400));
    fireEvent.keyUp(canvas, { key: " " });
    await settle();
    expect(games.move).toHaveBeenCalledTimes(1);
    const aim = (games.move.mock.calls[0] as unknown as [{ aim: { x: number; y: number; power: number } }])[0].aim;
    expect(Math.abs(aim.x - 18)).toBeLessThan(110);
    expect(Math.abs(aim.y - 136)).toBeLessThan(110);
    expect(aim.power).toBeGreaterThan(0.15);
    expect(aim.power).toBeLessThan(0.45);
    expect(r.$('[data-timing="off"]')!.textContent).toBe("Early: it falls short");
  });

  it("says where a new throw went and, after, what followed; an engram cup that goes is drunk", async () => {
    const { r } = await open("en", { game: pongGame(pongView([])), offer: null });
    await vi.waitFor(() => present(r.$('[data-skill="pong"]'), "the pane"), LAZY);
    const throws = [shot("owner", { landing: "cup", cup: c5, left: cupsOf(FULL(), [5]) }), shot("owner", { landing: "rim", cup: FULL()[0], left: cupsOf(FULL(), [5, 1]), then: "back" })];
    act(() => r.mounted.games.apply({ event: { type: "game", game: pongGame(pongView(throws)), offer: null } } as never));
    await settle();
    const shout = await vi.waitFor(() => present(r.$("[data-shout]"), "the callout"), LAZY);
    expect(shout.textContent).toContain("Off the rim… in!");
    expect(shout.textContent).toContain("Deniz drinks cup 1");
    await vi.waitFor(() => expect(r.$("[data-shout]")!.textContent).toContain("Balls back!"), { timeout: 4000 });
    expect(r.$('[data-side="engram"] [data-drank]')!.textContent).toBe("drank 2 cups");
  });

  it("never calls a rebuttal over the game's end: a later throw revealed first drops the earlier throw's late words", async () => {
    const clear = shot("owner", { landing: "cup", cup: c5, left: [], then: "rebuttal" });
    const miss = shot("engram", { landing: "long", rebuttal: true, then: "over", left: FULL() });
    const { r } = await open("en", { game: pongGame(pongView([])), offer: null });
    await vi.waitFor(() => present(r.$('[data-skill="pong"]'), "the pane"), LAZY);
    act(() => r.push({ type: "game", game: pongGame(pongView([clear])), offer: null }));
    await settle();
    act(() => r.push({ type: "game", game: pongGame(pongView([clear, miss]), { status: "over", turn: null, outcome: { winner: "owner", end: "cups", points: 1 } }), offer: null }));
    await new Promise((ok) => setTimeout(ok, 2200));
    const words = [...document.querySelectorAll("[data-shout]")].map((e) => e.textContent ?? "").join(" | ");
    expect(words).not.toContain(PONG_WORDS.en.rebuttalThem);
  });

  it("sums the game up with the winner, the last cup in overtime, each side's cups, throws and hit rate, and Rematch", async () => {
    const throws = [shot("owner", { landing: "cup", cup: c5, left: [], then: "rebuttal" }), shot("engram", { landing: "long", rebuttal: true, then: "over", left: FULL() })];
    const view = pongView(throws, { overtime: 1 });
    const over = pongGame(view, { status: "over", turn: null, outcome: { winner: "owner", end: "cups", points: 1 } });
    const { r, games } = await open("en", { game: pongGame(pongView(throws.slice(0, 1))), offer: null });
    act(() => r.push({ type: "game", game: over, offer: null }));
    const result = await vi.waitFor(() => present(r.$("[data-pong-result]"), "the summary"), LAZY);
    expect(r.$("[data-pong-scores]")).toBeNull();
    expect(result.querySelector("h3")!.textContent).toBe("You won");
    expect(result.querySelector("[data-result-end]")!.textContent).toBe("The last cup · in overtime");
    const stat = (k: string) => [...result.querySelectorAll(`[data-stat="${k}"] td`)].map((e) => e.textContent);
    expect(stat("cups")).toEqual(["10", "0"]);
    expect(result.querySelector('[data-final-cups="owner"]')!.textContent).toBe("10cups");
    expect(result.querySelector('[data-final-cups="engram"]')!.textContent).toBe("0cups");
    expect(stat("throws")).toEqual(["1", "1"]);
    expect(stat("rate")).toEqual(["100%", "0%"]);
    expect(result.querySelector("[data-drank-total]")!.textContent).toBe("Deniz drank: 1 · Overtime: 1");
    fireEvent.click(result.querySelector('[data-action="new-game"]')!);
    const last = await vi.waitFor(() => present(r.$("[data-last-game]"), "the last game"), LAZY);
    expect(last.textContent).toContain("Last game · Beer pong");
    expect(last.textContent).toContain("You won · The last cup · in overtime · 10 cups");
    fireEvent.click(last.querySelector('[data-action="review-last"]')!);
    const again = await vi.waitFor(() => present(r.$("[data-pong-result]"), "the summary again"), LAZY);
    fireEvent.click(again.querySelector('[data-action="rematch"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "beer_pong" }));
  });

  it("speaks Turkish on the scoreboard and the summary", async () => {
    const throws = story().slice(0, 1);
    const { r } = await open("tr", { game: pongGame(pongView(throws, { thrown: 1 })), offer: null });
    const board = await vi.waitFor(() => present(r.$("[data-pong-scores]"), "the scoreboard"), LAZY);
    expect(board.querySelector('[data-side="owner"] [data-turn-chip]')!.textContent).toBe("Sıra sende2/2");
    expect(board.querySelector('[data-side="engram"] [data-cups]')!.textContent).toBe("9bardak");
    expect(board.querySelector("[data-drank]")!.textContent).toBe("1 bardak içti");
  });

  it("lists beer pong with Never have I ever under the bar games and starts it with who throws first", async () => {
    const { r, games } = await open("en", { game: null, offer: null });
    act(() => r.mounted.games.setOpen(true));
    await vi.waitFor(() => present(document.querySelector("[data-game-picker]"), "the picker"), LAZY);
    const card = r.$('[data-kind="beer_pong"]')!;
    const never = r.$('[data-kind="never_have_i_ever"]')!;
    expect(card.parentElement).toBe(never.parentElement);
    expect(card.parentElement!.previousElementSibling!.textContent).toBe("Bar games");
    expect(card.className).not.toContain("col-span-2");
    expect(never.className).not.toContain("col-span-2");
    fireEvent.click(card);
    await settle();
    expect(r.$("[data-picker-bar]")!.getAttribute("data-picker-bar")).toBe("beer_pong");
    expect(r.$("[data-picker-options]")!.textContent).toContain("First shot");
    fireEvent.click(r.$('[data-action="start-game"]')!);
    await settle();
    expect(games.start).toHaveBeenCalledWith(expect.objectContaining({ kind: "beer_pong" }));
  });

  it("keeps every animation of the pane still under reduced motion and its canvas at least the darts pane's height, filling the panel below the pinned scoreboard", () => {
    for (const f of ["src/panel/games/aim/pong-pane.tsx", "src/panel/games/aim/pong-board.tsx"]) {
      const src = readFileSync(join(ROOT, f), "utf8");
      for (const m of src.matchAll(/className=(?:"[^"]*"|\{cn\([^)]*\)\})/g)) if (/\banimate-/.test(m[0])) expect(m[0], f).toMatch(/motion-reduce:animate-none/);
    }
    const pane = readFileSync(join(ROOT, "src/panel/games/aim/pong-pane.tsx"), "utf8");
    expect(pane).toContain("block h-[clamp(360px,60vh,620px)] w-full");
    expect(pane).toMatch(/instant = !host \|\| host\.reduced/);
  });
});
