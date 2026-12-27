import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ItemFx } from "../anim/actor";
import { WATCH, WATCH_IDS } from "../anim/kits/cinema/seat";
import { house } from "../house";
import { itemPlacements, decorPlacements } from "../items/catalog";
import { projectorLens, screenSurface } from "../items/cinema";
import { CINEMA, CINEMA_TONES, rowOfTier } from "../items/cinema/dims";
import { toWorld } from "../items/place";
import type { Placement } from "../items/spec";
import type { TvView } from "../protocol/TvView";
import { ScreenLayer, type ScreenSpot, type ScreenView } from "../fx/screen";
import type { Seen } from "../scene/motion";
import type { Painter, Show } from "../tv/show";

export const SHOW = {
  channel: "cinema",
  demo: "nature",
  veil: 0.42,
  beam: 0.075,
  dust: 70,
  mote: 0.014,
  moteGlow: 0.55,
  drift: 0.035,
  fadeOut: 0.9,
  lights: 0.95,
  height: 3.2,
  order: { veil: -1, screen: 3, beam: 4, lights: 5 },
};

const WATCHING = new Set<string>(WATCH_IDS);

export function cinemaSpot(): ScreenSpot {
  const S = screenSurface();
  return {
    name: "fx.cinema",
    kind: "cinema_screen",
    at: [0, S.y, S.z],
    w: S.w,
    h: S.h,
    cols: CINEMA.screen.cols,
    rows: CINEMA.screen.rows,
    order: SHOW.order.screen,
    material: () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, depthWrite: true }),
  };
}

export function cinemaPainter(): Promise<Painter> {
  return import("./paint").then((m) => m.paintCinema);
}

export function lightsDown(item: Pick<ItemFx, "phase" | "t" | "cut">): number {
  const sit = WATCH.enter - WATCH.sit;
  if (item.phase === "loop") return 1;
  if (item.phase === "enter") return Math.min(1, Math.max(0, (item.t - sit) / WATCH.sit)) ** 2;
  if (item.phase === "exit") return Math.max(0, 1 - item.t / SHOW.fadeOut);
  return 0;
}

function playedFor(item: ItemFx): number | null {
  const sit = WATCH.enter - WATCH.sit;
  if (item.phase === "enter") return item.t - sit;
  if (item.phase === "loop") return WATCH.sit + item.cycle * WATCH.loop + item.t;
  return null;
}

export class CinemaDirector {
  private key = "";
  private since = 0;
  level = 0;

  show(items: readonly ItemFx[] | null, time: number, lang: "tr" | "en", fallback: TvView | null): Show | null {
    const item = items?.find((i) => !!i.move && WATCHING.has(i.move) && i.phase !== "idle") ?? null;
    const view = item ? (item.tv?.channel === SHOW.channel ? item.tv : fallback) : null;
    this.level = item ? lightsDown(item) : 0;
    if (!item || !view || this.level <= 0.02) {
      this.key = "";
      return null;
    }
    const key = `${view.channel}/${view.program}`;
    const ran = playedFor(item);
    if (ran !== null) this.since = time - ran;
    else if (key !== this.key) this.since = time;
    this.key = key;
    return { channel: view.channel, program: view.program, since: this.since, lines: [], lang };
  }
}

function placementOf(kind: string, list: Placement[]): Placement | null {
  return list.find((p) => p.kind === kind) ?? null;
}

function world(p: Placement, x: number, y: number, z: number): THREE.Vector3 {
  const [wx, wz] = toWorld(p, x, z);
  return new THREE.Vector3(wx, y, wz);
}

function beamGeometry(apex: THREE.Vector3, corners: THREE.Vector3[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let k = 0; k < 4; k++) {
    const a = corners[k];
    const b = corners[(k + 1) % 4];
    pos.push(apex.x, apex.y, apex.z, a.x, a.y, a.z, b.x, b.y, b.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function additive(color: string): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export type CinemaStage = {
  group: THREE.Group;
  screen: ScreenLayer;
  director: CinemaDirector;
  bounds: THREE.Box3;
  set(items: readonly ItemFx[] | null, time: number, lang: "tr" | "en", fallback: TvView | null, still: Show | null): void;
  step(time: number, view: ScreenView): void;
  moving(seen: Seen): boolean;
  stats: { level: number; beam: boolean; veil: number };
};

export function mountCinema(): CinemaStage | null {
  const items = itemPlacements();
  const decor = decorPlacements();
  const screenP = placementOf("cinema_screen", items);
  const platform = placementOf("sinema platformu", decor);
  const room = house.rooms[CINEMA.room];
  if (!screenP || !platform || !room) return null;
  const group = new THREE.Group();
  group.name = "fx.cinema.stage";
  const screen = new ScreenLayer(cinemaPainter, cinemaSpot());
  group.add(screen.group);
  const director = new CinemaDirector();
  const S = screenSurface();
  const lensLocal = projectorLens();
  const apex = world(platform, lensLocal[0], lensLocal[1], lensLocal[2]);
  const corners = [
    world(screenP, -S.w / 2, S.y - S.h / 2, S.z + 0.004),
    world(screenP, S.w / 2, S.y - S.h / 2, S.z + 0.004),
    world(screenP, S.w / 2, S.y + S.h / 2, S.z + 0.004),
    world(screenP, -S.w / 2, S.y + S.h / 2, S.z + 0.004),
  ];
  const beamMat = additive(CINEMA_TONES.beam);
  const beam = new THREE.Mesh(beamGeometry(apex, corners), beamMat);
  beam.name = "fx.cinema.beam";
  beam.renderOrder = SHOW.order.beam;
  beam.visible = false;
  group.add(beam);
  const motes = new THREE.InstancedMesh(new THREE.BoxGeometry(SHOW.mote, SHOW.mote, SHOW.mote), additive(CINEMA_TONES.beam), SHOW.dust);
  motes.name = "fx.cinema.dust";
  motes.renderOrder = SHOW.order.beam;
  motes.visible = false;
  motes.frustumCulled = false;
  group.add(motes);
  const veilMat = new THREE.MeshBasicMaterial({ color: CINEMA_TONES.veil, transparent: true, opacity: 0, depthWrite: false });
  const veil = new THREE.Mesh(new THREE.BoxGeometry(room.w, SHOW.height, room.h), veilMat);
  veil.name = "fx.cinema.veil";
  veil.position.set(room.x + room.w / 2, SHOW.height / 2, room.y + room.h / 2);
  veil.renderOrder = SHOW.order.veil;
  veil.visible = false;
  group.add(veil);
  const lightMat = additive(CINEMA_TONES.step);
  const lights = new THREE.Group();
  lights.name = "fx.cinema.lights";
  lights.visible = false;
  const T = CINEMA.tier;
  const strips: THREE.BufferGeometry[] = [];
  for (const p of decor.filter((d) => d.kind === "sinema basamagi")) {
    const row = rowOfTier(p.w);
    const strip = (x: number, y: number, z: number, w: number, d: number) => {
      const at = world(p, x, y, z);
      strips.push(new THREE.BoxGeometry(w, T.nose * 1.4, d).rotateY(p.yaw).translate(at.x, at.y, at.z));
    };
    strip(0, row.lift - 0.03, p.d / 2 + 0.006, T.core - 0.1, 0.006);
    const laneZ = p.d / 2 - T.lane / 2;
    for (const sx of [-1, 1])
      for (let i = 0; i < row.steps; i++) strip(sx * (T.core / 2 + T.run * (i + 1) + 0.006), row.lift - i * T.rise - 0.03, laneZ, 0.006, T.lane - 0.08);
  }
  if (strips.length) {
    const m = new THREE.Mesh(mergeGeometries(strips, false)!, lightMat);
    m.name = "fx.cinema.lights.strips";
    m.renderOrder = SHOW.order.lights;
    lights.add(m);
  }
  group.add(lights);
  const bounds = new THREE.Box3(new THREE.Vector3(room.x, 0, room.y), new THREE.Vector3(room.x + room.w, SHOW.height, room.y + room.h));
  const dust = Array.from({ length: SHOW.dust }, (_, k) => ({ u: hash(k), v: hash(k + 101) - 0.5, w: hash(k + 211) - 0.5, s: 0.6 + hash(k + 307) }));
  const m4 = new THREE.Matrix4();
  const at = new THREE.Vector3();
  const stats = { level: 0, beam: false, veil: 0 };
  let shown = -1;
  let lastTime = 0;
  const apply = (k: number, time: number) => {
    const on = k > 0.005;
    veil.visible = on;
    veilMat.opacity = SHOW.veil * k;
    beam.visible = on;
    motes.visible = on;
    lights.visible = on;
    lightMat.opacity = SHOW.lights * k;
    const flicker = 0.92 + 0.08 * Math.sin(time * 23) * Math.sin(time * 7.3);
    beamMat.opacity = SHOW.beam * k * flicker;
    (motes.material as THREE.MeshBasicMaterial).opacity = SHOW.moteGlow * k;
    if (on) {
      const mid = corners[0].clone().add(corners[2]).multiplyScalar(0.5);
      const halfW = corners[1].clone().sub(corners[0]).multiplyScalar(0.5);
      const halfH = corners[3].clone().sub(corners[0]).multiplyScalar(0.5);
      dust.forEach((d, i) => {
        const u = (d.u + time * SHOW.drift * d.s) % 1;
        const q = 0.12 + u * 0.83;
        at.copy(apex).lerp(mid, q);
        at.addScaledVector(halfW, d.v * q * 1.6 + 0.04 * Math.sin(time * 0.7 + i));
        at.addScaledVector(halfH, d.w * q * 1.6 + 0.04 * Math.cos(time * 0.5 + i));
        m4.makeTranslation(at.x, at.y, at.z);
        motes.setMatrixAt(i, m4);
      });
      motes.instanceMatrix.needsUpdate = true;
    }
    stats.level = k;
    stats.beam = on;
    stats.veil = veilMat.opacity;
  };
  apply(0, 0);
  return {
    group,
    screen,
    director,
    bounds,
    stats,
    set(list, time, lang, fallback, still) {
      const s = director.show(list, time, lang, fallback);
      screen.set(s ?? still);
      lastTime = time;
    },
    step(time, view) {
      screen.step(time, view);
      const k = director.level;
      if (k !== shown || k > 0) apply(k, time);
      shown = k;
      lastTime = time;
    },
    moving(seen) {
      return (director.level > 0 || shown > 0) && seen(bounds) && lastTime >= 0;
    },
  };
}
