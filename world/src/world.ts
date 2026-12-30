import * as THREE from "three";
import type { Actor, ActorFrame, ItemFx } from "./anim/actor";
import type { Live } from "./anim/kits/types";
import { applyPose } from "./character/pose";
import { buildOf, lookFor, outfitOf, type BodyType } from "./character/outfit";
import type { Look as Dressed } from "./protocol";
import { buildRig, type Rig } from "./character/rig";
import { buildRobotRig, type RobotRig } from "./character/robot";
import { capsuleLayer, type Flight } from "./fx/capsule";
import { heldLayer, type HeldLayer } from "./fx/held";
import { compactLive } from "./fx/compact";
import { buildLive, emptyFx } from "./fx/live";
import { markLayer, type MarkLayer, type MarkView } from "./fx/marks";
import { titleLayer, type TitleLayer } from "./fx/title";
import { setFxView } from "./fx/view";
import { itemPlacements, placementsVersion } from "./items/catalog";
import { stationPlacements } from "./station/registry";
import type { Placement } from "./items/spec";
import { bodyBounds, type Watched } from "./scene/motion";
import { nonSolid } from "./scene/occlusion";
import { GEM } from "./scene/theme";
import { geoBox } from "./scene/geometry";

export const LIVE_REACH = { pad: 1, top: 3.2 };

export const LIVE_LINGER = 1.5;
export const ROBOT_POOL = { keep: 30, warm: 2, under: -4 };
export const VEIL = { color: GEM.night, flat: 0.85 };

export function veil(rig: Rig | RobotRig, k: number): void {
  const v = new THREE.Color(VEIL.color);
  for (const m of rig.materials) {
    const u = m.userData as { veilColor?: THREE.Color; veilEmissive?: THREE.Color; veilGlow?: number; veil?: number };
    if (!u.veilColor) {
      u.veilColor = m.color.clone();
      u.veilEmissive = m.emissive.clone();
      u.veilGlow = m.emissiveIntensity;
    }
    if (u.veil === k) continue;
    u.veil = k;
    m.color.copy(u.veilColor).lerp(v, k).multiplyScalar(1 - VEIL.flat * k);
    m.emissive.copy(u.veilEmissive!).lerp(v, k);
    m.emissiveIntensity = u.veilGlow! + (1 - u.veilGlow!) * k;
  }
}

type Body = { name: string; actor: Actor; rig: Rig | RobotRig; held: HeldLayer; marks: MarkLayer; title: TitleLayer; last: ActorFrame | null; look: BodyType | null; worn: Dressed | null; drawn: string; near: Float64Array };

type Solids = { meshes: THREE.Mesh[]; local: Float64Array };

function solidsOf(live: Live): Solids {
  live.root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  const boxes: number[] = [];
  live.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || nonSolid(mesh.name) || (mesh as THREE.InstancedMesh).isInstancedMesh) return;
    const m = mesh.material as THREE.Material & { isShaderMaterial?: boolean };
    if (Array.isArray(mesh.material) || m.isShaderMaterial || (m.transparent && m.opacity < 0.05)) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const b = geoBox(mesh.geometry);
    meshes.push(mesh);
    boxes.push((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2, (b.max.x - b.min.x) / 2, (b.max.y - b.min.y) / 2, (b.max.z - b.min.z) / 2);
  });
  return { meshes, local: Float64Array.from(boxes) };
}

function nearbyOf(b: Body, s: Solids, n: number): number {
  for (let i = 0; i < s.meshes.length; i++) {
    const mesh = s.meshes[i];
    if (!mesh.visible) continue;
    if ((n + 1) * 15 > b.near.length) {
      const grown = new Float64Array(b.near.length * 2);
      grown.set(b.near);
      b.near = grown;
    }
    const e = mesh.matrixWorld.elements;
    const l = s.local;
    const q = i * 6;
    const o = n * 15;
    const near = b.near;
    near[o] = e[0] * l[q] + e[4] * l[q + 1] + e[8] * l[q + 2] + e[12];
    near[o + 1] = e[1] * l[q] + e[5] * l[q + 1] + e[9] * l[q + 2] + e[13];
    near[o + 2] = e[2] * l[q] + e[6] * l[q + 1] + e[10] * l[q + 2] + e[14];
    for (let a = 0; a < 3; a++) {
      const x = e[a * 4];
      const y = e[a * 4 + 1];
      const z = e[a * 4 + 2];
      const len = Math.hypot(x, y, z) || 1;
      near[o + 3 + a * 3] = x / len;
      near[o + 4 + a * 3] = y / len;
      near[o + 5 + a * 3] = z / len;
      near[o + 12 + a] = l[q + 3 + a] * len;
    }
    n++;
  }
  return n;
}

function dressedLook(body: BodyType, worn: Dressed | null) {
  return worn ? lookFor(body, outfitOf(worn, body), buildOf(worn)) : lookFor(body);
}

function drawnKey(body: BodyType, worn: Dressed | null): string {
  return JSON.stringify([body, dressedLook(body, worn)]);
}

export type Cues = { items: Map<string, { lit: boolean; lock: boolean }>; queue: Map<string, number>; titles: Map<string, string> };

export type Hider = { setHidden(owner: string, hidden: boolean): void };

export type World = {
  group: THREE.Group;
  bodies: Map<string, Body>;
  lives: Map<string, Live>;
  add(name: string, actor: Actor): Body;
  remove(name: string): void;
  sync(cast: readonly { name: string; actor: Actor }[]): void;
  flights: Flight[];
  update(t: number, cues?: Cues): Map<string, ActorFrame>;
  setBody(body: BodyType): void;
  frameMarks(view: MarkView): void;
  warm(at: { x: number; y: number }): () => void;
  watched(): Watched[];
  due(t: number): number;
};

export function driving(i: ItemFx): number {
  return i.actor ? 2 : i.move ? 1 : 0;
}

function cued(base: ItemFx, other: ItemFx): ItemFx {
  return { ...base, flash: Math.max(base.flash, other.flash), lock: Math.max(base.lock, other.lock), lit: Math.max(base.lit, other.lit) };
}

export function buildWorld(hider: Hider | null, options: { reducedMotion?: boolean } = {}): World {
  const group = new THREE.Group();
  group.name = "world.live";
  const bodies = new Map<string, Body>();
  const lives = new Map<string, Live>();
  const solids = new WeakMap<Live, Solids>();
  const lastUsed = new Map<string, number>();
  let placements: Map<string, Placement> | null = null;
  const capsules = capsuleLayer();
  group.add(capsules.group);
  const flights: Flight[] = [];
  const spare: RobotRig[] = [];
  const robotRig = (): RobotRig => {
    const rig = spare.pop() ?? buildRobotRig({ merged: true });
    rig.root.visible = true;
    rig.setOpacity(1);
    rig.setEyes(0);
    veil(rig, 0);
    return rig;
  };

  let placedAt = -1;
  const placementMap = (): Map<string, Placement> => {
    const version = placementsVersion() + stationPlacements().length * 1e6;
    if (!placements || placedAt !== version) {
      placements = new Map([...itemPlacements(), ...stationPlacements()].map((p) => [p.id, p]));
      placedAt = version;
    }
    return placements;
  };
  const placed = (id: string): boolean => placementMap().has(id);

  const liveOf = (id: string): Live => {
    let l = lives.get(id);
    if (!l) {
      const p = placementMap().get(id);
      if (!p) throw new Error(`no placement ${id}`);
      l = buildLive(p);
      solids.set(l, solidsOf(l));
      compactLive(l);
      lives.set(id, l);
      group.add(l.root);
      for (const o of l.owners) hider?.setHidden(o, true);
    }
    return l;
  };

  let look: BodyType | null = null;
  const redraw = (b: Body, always: boolean) => {
    const body = (b.worn?.body as BodyType | null | undefined) ?? b.look ?? b.actor.body;
    const key = drawnKey(body, b.worn);
    if (!always && key === b.drawn) return;
    b.drawn = key;
    group.remove(b.rig.root);
    const worn = dressedLook(body, b.worn);
    b.actor.fitTo(worn.body, worn.build);
    b.rig = buildRig(worn, { merged: true });
    b.marks.setHead(b.rig.headTop);
    group.add(b.rig.root);
  };
  const world: World = {
    group,
    bodies,
    lives,
    flights,
    add(name, actor) {
      world.remove(name);
      const worn = lookFor(look ?? actor.body);
      if (!actor.robot) actor.fitTo(worn.body, worn.build);
      const rig = actor.robot ? robotRig() : buildRig(worn, { merged: true });
      const held = heldLayer();
      const marks = markLayer({ reducedMotion: options.reducedMotion });
      marks.setHead(rig.headTop);
      const title = titleLayer();
      group.add(rig.root, held.group, marks.group, title.group);
      const b: Body = { name, actor, rig, held, marks, title, last: null, look, worn: null, drawn: actor.robot ? "" : drawnKey(look ?? actor.body, null), near: new Float64Array(15 * 32) };
      bodies.set(name, b);
      return b;
    },
    warm(at) {
      const rigs = Array.from({ length: ROBOT_POOL.warm }, () => robotRig());
      rigs.forEach((r, i) => {
        r.root.position.set(at.x + i, ROBOT_POOL.under, at.y);
        r.setOpacity(i === 0 ? 1 : 0.5);
        r.setEyes(1);
        group.add(r.root);
      });
      const people = [1, 0.5].map((o, i) => {
        const r = buildRig(lookFor(look ?? "male"), { merged: true });
        r.root.position.set(at.x - 1 - i, ROBOT_POOL.under, at.y);
        r.setOpacity(o);
        group.add(r.root);
        return r;
      });
      return () => {
        for (const r of people) group.remove(r.root);
        for (const r of rigs) {
          group.remove(r.root);
          if (spare.length < ROBOT_POOL.keep) spare.push(r);
        }
      };
    },
    due(t) {
      let soon = Infinity;
      for (const b of bodies.values()) {
        const n = b.actor.nextAfter(t);
        if (n !== null && n < soon) soon = n;
      }
      return soon - t;
    },
    watched() {
      const out: Watched[] = [];
      for (const b of bodies.values()) out.push({ key: b, root: [b.rig.root, b.held.group, b.marks.group, b.title.group], bounds: () => bodyBounds(b.last) });
      for (const l of lives.values()) {
        const [x0, z0, x1, z1] = l.place.box;
        out.push({ key: l, root: [l.root], bounds: () => new THREE.Box3(new THREE.Vector3(x0 - LIVE_REACH.pad, 0, z0 - LIVE_REACH.pad), new THREE.Vector3(x1 + LIVE_REACH.pad, LIVE_REACH.top, z1 + LIVE_REACH.pad)) });
      }
      out.push({ key: capsules, root: [capsules.group], bounds: () => new THREE.Sphere(new THREE.Vector3(), flights.length ? Infinity : 0) });
      return out;
    },
    frameMarks(view) {
      setFxView(view);
      for (const b of bodies.values()) {
        b.marks.frame(view);
        b.title.clear(b.marks.top());
      }
      capsules.frame(view);
    },
    remove(name) {
      const b = bodies.get(name);
      if (!b) return;
      group.remove(b.rig.root, b.held.group, b.marks.group, b.title.group);
      b.title.set(null);
      bodies.delete(name);
      if ("setEyes" in b.rig && spare.length < ROBOT_POOL.keep) spare.push(b.rig);
    },
    sync(cast) {
      const wanted = new Map(cast.map((c) => [c.name, c.actor]));
      for (const [name, b] of [...bodies]) {
        if (wanted.get(name) === b.actor) continue;
        const moved = [...wanted].find(([n, a]) => a === b.actor && !bodies.has(n));
        if (moved) {
          bodies.delete(name);
          b.name = moved[0];
          bodies.set(moved[0], b);
        } else world.remove(name);
      }
      for (const [name, actor] of wanted) if (!bodies.has(name)) world.add(name, actor);
    },
    setBody(body) {
      look = body;
      for (const b of bodies.values()) {
        if (b.actor.robot) continue;
        b.look = body;
        b.worn = null;
        redraw(b, true);
      }
    },
    update(t, cues) {
      const out = new Map<string, ActorFrame>();
      const fx = new Map<string, ItemFx>();
      const users = new Map<string, Body>();
      for (const b of bodies.values()) {
        let af = b.actor.at(t);
        if (!b.actor.robot && af.worn && af.worn !== b.worn) {
          b.worn = af.worn;
          redraw(b, false);
        }
        const n = cues?.queue.get(b.name);
        if (n !== undefined && af.marks.some((m) => m.kind === "queue")) af = { ...af, marks: af.marks.map((m) => (m.kind === "queue" ? { ...m, n } : m)) };
        b.last = af;
        out.set(b.name, af);
        b.rig.root.position.set(af.x, af.rootY, af.y);
        b.rig.root.rotation.y = af.heading;
        applyPose(b.rig, af.pose);
        if ("setNearby" in b.rig && b.rig.setNearby) {
          let n = 0;
          for (let k = 0; k < af.items.length; k++) {
            const l = lives.get(af.items[k].id);
            const s = l ? solids.get(l) : undefined;
            if (s) n = nearbyOf(b, s, n);
          }
          b.rig.setNearby(b.near, n);
        }
        b.rig.setOpacity(af.opacity);
        if ("setEyes" in b.rig) b.rig.setEyes(af.eyes);
        b.rig.setLids?.(af.lids);
        b.held.update(af);
        b.marks.update(af, t);
        b.title.set(b.actor.robot ? (cues?.titles.get(b.name) ?? null) : null);
        b.title.update(af);
        b.title.clear(b.marks.top());
        for (const i of af.items) {
          const prev = fx.get(i.id);
          if (!prev || driving(i) > driving(prev)) {
            fx.set(i.id, prev ? cued(i, prev) : i);
            if (i.actor) users.set(i.id, b);
          } else fx.set(i.id, cued(prev, i));
        }
      }
      if (cues)
        for (const [id, c] of cues.items) {
          if ((!c.lit && !c.lock) || !placed(id)) continue;
          const prev = fx.get(id);
          if (prev) fx.set(id, { ...prev, lock: Math.max(prev.lock, c.lock ? 1 : 0) });
          else fx.set(id, { id, ...emptyFx(t), lit: c.lit ? 1 : 0, lock: c.lock ? 1 : 0 });
        }
      const veiled = new Map<Body, number>();
      for (const [id, s] of fx) {
        const l = liveOf(id);
        l.update(s);
        lastUsed.set(id, t);
        const u = users.get(id);
        if (u && l.veil) veiled.set(u, Math.max(veiled.get(u) ?? 0, l.veil));
      }
      for (const b of bodies.values()) veil(b.rig, veiled.get(b) ?? 0);
      for (const [id, l] of lives) {
        if (fx.has(id)) continue;
        l.update(emptyFx(t));
        const since = t - (lastUsed.get(id) ?? t);
        if (since > LIVE_LINGER || since < 0) {
          group.remove(l.root);
          for (const o of l.owners) hider?.setHidden(o, false);
          lives.delete(id);
          lastUsed.delete(id);
        }
      }
      capsules.update(flights, out, t);
      return out;
    },
  };
  return world;
}
