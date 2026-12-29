import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BOOK_SIZES, DEFAULT_BOOK, bookKind, lookOf } from "../../items/books";
import { buildProp } from "../../fx/props";
import { cloneMaterials, fade } from "../../fx/glow";
import "../../fx/props/books";
import "../../fx/props/park-calm";
import { spot, copiesOf } from "../../anim/spots";
import type { FxState, Spot } from "../../anim/kits/types";
import { bookSlot, inHand, out, pickOf, pencilOn, rackSlot, SHELF_BOOKS, sketchStack, tripOf, type Stock } from "../../anim/kits/park/calm-geo";
import { PARK_STATES, parkTime } from "../../anim/kits/park/states";
import { PARK_DIMS as D } from "./dims";
import type { Venue } from "../layout";
import type { VenueLayer } from "../venues";

// The calm moves' stock: the book exchange's takeable books and sketchbooks (with the pencil on the top pad) and the
// mat rack's rolled mats. The shelf's and rack's models leave these places empty (PARK_DIMS); this layer draws the
// copies there and stops drawing one at the exact frame a play's hand takes it (the move draws the held copy from that
// frame on, at the same transform), and draws it again from the frame the hand lets it go. Both sides read the trip's
// one timeline (calm-geo TRIPS), so the hand-over is one frame by construction.

type Copy = { o: THREE.Object3D; kind: string; key: string };

// Copies at rest are drawn together: one merged, vertex-coloured matte mesh, rebuilt only when a copy leaves or comes
// back to rest; a copy in its hand-over crossfade is drawn on its own with its own materials. So the shelf's and rack's
// dozens of small parts cost one draw, not one per part (tests/station-budget.test.ts). They cast no shadow: they sit
// inside the shelf's cubbies and on the rack's shelves, in the shade of the boards above them.
type Surface = { key: string; material: THREE.MeshStandardMaterial; mesh: THREE.Mesh };

function surfaceOf(_m: THREE.MeshStandardMaterial): string {
  return "matte";
}

function painted(g: THREE.BufferGeometry, matrix: THREE.Matrix4, color: THREE.Color): THREE.BufferGeometry {
  const out = (g.index ? g.toNonIndexed() : g.clone()) as THREE.BufferGeometry;
  for (const name of Object.keys(out.attributes)) if (name !== "position" && name !== "normal") out.deleteAttribute(name);
  if (!out.attributes.normal) out.computeVertexNormals();
  out.applyMatrix4(matrix);
  const n = out.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return out;
}

function place(o: THREE.Object3D, s: Stock, turn = 0, tilt: THREE.Euler | null = null): void {
  o.position.set(s.at[0], s.at[1], s.at[2]);
  o.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw + turn);
  if (tilt) o.quaternion.multiply(new THREE.Quaternion().setFromEuler(tilt));
}

// How much of a play's stock copy is still drawn in its place: 1 on the shelf or rack, 0 in hand (the crossfade of
// the hand-over in between, the held copy's complement).
export function stockShown(st: FxState): number {
  const trip = tripOf(st.move);
  if (!trip) return 1;
  return 1 - inHand(trip, st.phase, st.t, st.stopped, st.cut, st.walk);
}

export function stockOut(st: FxState): boolean {
  const trip = tripOf(st.move);
  return !!trip && out(trip, st.phase, st.t, st.stopped, st.cut, st.walk, st.t);
}

export function buildCalmStock(_v: Venue): VenueLayer {
  const group = new THREE.Group();
  group.name = "park.calm.stock";
  const copies = new Map<string, Copy>();
  const kindOf = new Map<string, string>();
  const surfaces = new Map<string, Surface>();
  let resting = new Set<string>();
  let dirty = true;
  const add = (key: string, kind: string, at: Stock, turn = 0, tilt: THREE.Euler | null = null) => {
    const o = buildProp(kind);
    cloneMaterials(o);
    o.name = `stock.${key}`;
    // A prop with states (the sketchbook) rests shut on the shelf: its first state.
    if (o.userData.states) o.children.forEach((c, i) => (c.visible = i === 0));
    place(o, at, turn, tilt);
    o.visible = false;
    group.add(o);
    copies.set(key, { o, kind, key });
    // Every surface the copies use gets its merged mesh now, at build time, so the station's see-through pass and
    // shader warm-up see every material the layer will ever draw.
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const k = surfaceOf(mat);
      if (surfaces.has(k)) return;
      void mat;
      const material = new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.7, metalness: 0 });
      const merged = new THREE.Mesh(new THREE.BufferGeometry(), material);
      merged.name = `stock.rest.${surfaces.size}`;
      merged.castShadow = false;
      merged.receiveShadow = true;
      merged.visible = false;
      group.add(merged);
      surfaces.set(k, { key: k, material, mesh: merged });
    });
    dirty = true;
  };
  const shelves = copiesOf("park_book_shelf");
  for (const sh of shelves) {
    D.bookShelf.slots.forEach((_, k) => add(`${sh.id}.book.${k}`, bookKind("book", null), bookSlot(sh, k, { h: DEFAULT_BOOK.size.h, w: DEFAULT_BOOK.size.w })));
    for (let n = 0; n < D.bookShelf.sketchbook.count; n++) add(`${sh.id}.sketch.${n}`, "sketchbook", sketchStack(sh, n));
    add(`${sh.id}.pencil`, "sketch_pencil", pencilOn(sketchStack(sh, D.bookShelf.sketchbook.count - 1)), Math.PI / 2);
  }
  for (const r of copiesOf("park_mat_rack")) D.matRack.slots.forEach((_, k) => add(`${r.id}.roll.${k}`, "mat_roll", rackSlot(r, k), 0, new THREE.Euler(0, 0, -Math.PI / 2)));
  // A shelf slot keeps the look of the last book put back in it.
  const setBook = (sh: Spot, k: number, genre: string | null) => {
    const key = `${sh.id}.book.${k}`;
    const kind = bookKind("book", genre);
    if (kindOf.get(key) === kind) return;
    kindOf.set(key, kind);
    const c = copies.get(key);
    if (!c) return;
    group.remove(c.o);
    const look = lookOf(genre);
    add(key, kind, bookSlot(sh, k, { h: look.size.h, w: look.size.w }));
  };
  void BOOK_SIZES;
  // The merged rest meshes: every copy at rest, part by part, coloured as its own material and placed where it stands.
  const rebuild = () => {
    const parts = new Map<string, THREE.BufferGeometry[]>();
    for (const key of resting) {
      const c = copies.get(key)!;
      const was = c.o.visible;
      c.o.visible = true;
      c.o.updateMatrixWorld(true);
      const base = new THREE.Matrix4().copy(group.matrixWorld).invert();
      c.o.traverseVisible((m) => {
        const mesh = m as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const list = parts.get(surfaceOf(mat)) ?? [];
        list.push(painted(mesh.geometry, new THREE.Matrix4().multiplyMatrices(base, mesh.matrixWorld), mat.color));
        parts.set(surfaceOf(mat), list);
      });
      c.o.visible = was;
    }
    for (const sf of surfaces.values()) {
      const list = parts.get(sf.key) ?? [];
      sf.mesh.geometry.dispose();
      sf.mesh.geometry = list.length ? mergeGeometries(list, false)! : new THREE.BufferGeometry();
      sf.mesh.geometry.computeBoundingSphere();
      sf.mesh.visible = list.length > 0;
    }
    dirty = false;
  };
  resting = new Set(copies.keys());
  rebuild();
  return {
    group,
    update: (time) => {
      parkTime(time);
      const shown = new Map<string, number>();
      for (const [id, st] of PARK_STATES) {
        if (!st.move || st.phase === "idle") continue;
        let dest: Spot;
        try {
          dest = spot(id);
        } catch {
          continue;
        }
        const pick = pickOf(st.move, dest);
        if (!pick) continue;
        const src = pick.source;
        if (pick.what === "book") setBook(src, pick.slot, SHELF_BOOKS.get(`${id}|${st.started}`) ?? null);
        const o = stockShown(st);
        if (o >= 1) continue;
        const keys = pick.what === "book" ? [`${src.id}.book.${pick.slot}`] : pick.what === "sketch" ? [`${src.id}.sketch.${D.bookShelf.sketchbook.count - 1}`, `${src.id}.pencil`] : [`${src.id}.roll.${pick.slot}`];
        for (const k of keys) shown.set(k, Math.min(shown.get(k) ?? 1, o));
      }
      const rest = new Set<string>();
      for (const [key, c] of copies) {
        const o = shown.get(key) ?? 1;
        if (o >= 1) {
          rest.add(key);
          c.o.visible = false;
          continue;
        }
        // In hand-over or in hand: drawn on its own, faded to its share (nothing once it is in hand).
        fade(c.o, o);
        c.o.visible = o > 0.01;
      }
      if (dirty || rest.size !== resting.size || [...rest].some((k) => !resting.has(k))) {
        resting = rest;
        rebuild();
      }
    },
  };
}
