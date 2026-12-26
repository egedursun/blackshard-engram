import * as THREE from "three";
import { describe, expect, it } from "vitest";
import catalog from "../../assets/books.json";
import type { ActorFrame } from "../../src/anim/actor";
import { move } from "../../src/anim/kits";
import { BOOK, scaleOf } from "../../src/anim/kits/salon/book";
import { READ, armRest } from "../../src/anim/kits/salon/multistop";
import { BED_READ } from "../../src/anim/kits/salon/reading";
import { cutSeconds } from "../../src/anim/play";
import { copiesOf } from "../../src/anim/spots";
import { applyPose } from "../../src/character/pose";
import { buildRig } from "../../src/character/rig";
import { lookFor, type BodyType } from "../../src/character/outfit";
import { heldMatrix, palmWorld } from "../../src/fx/held";
import { buildProp, hasProp } from "../../src/fx/props";
import { BOOK_BASES, BOOK_LOOKS, BOOK_SIZES, GENRES, bookKind, lookOf, pageOf } from "../../src/items/books";
import { intersects, partsOf, type OBB } from "../obb";
import { shrink } from "../models";
import { HELD_REACH } from "./beat";
import { areaOf, bodiesFor, runFor, staticSolids, type Solid } from "./harness";

const pick = process.env.MOVES ? new Set(process.env.MOVES.split(",")) : null;
const MOVES = ["read", "read.bed"].filter((id) => !pick || pick.has(id));
const SIZED = ["roman", "klasikler", "siir", "cizgi_roman", "manga", "yemek_kitabi", "sanat"];
const STEP = 1 / 15;
const GRIP = 0.03;
const SOLID = 0.5;
const EYES = { near: 0.25, far: 0.75, cone: (50 * Math.PI) / 180, page: (40 * Math.PI) / 180 };
const HOLDERS = /^(hand|forearm)\.[LR]$/;
const item = (id: string) => copiesOf(move(id).item!)[0].id;
const view = (genre: string) => ({ title: genre, genre });

type Rig = ReturnType<typeof buildRig>;

const rigs = new Map<BodyType, Rig>();
function rigOf(body: BodyType): Rig {
  let r = rigs.get(body);
  if (!r) {
    r = buildRig(lookFor(body));
    rigs.set(body, r);
  }
  return r;
}

function pose(r: Rig, af: ActorFrame): void {
  r.root.position.set(af.x, af.rootY, af.y);
  r.root.rotation.y = af.heading;
  applyPose(r, af.pose);
  r.root.updateMatrixWorld(true);
}

function eyesOf(r: Rig): { at: THREE.Vector3; forward: THREE.Vector3 } {
  const eyes: THREE.Vector3[] = [];
  r.root.traverse((o) => {
    if (o.name === "body.eye") eyes.push(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld));
  });
  const at = eyes.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / eyes.length);
  return { at, forward: new THREE.Vector3(0, 0, 1).transformDirection(r.joints.head.matrixWorld) };
}

function bookBoxes(af: ActorFrame, kind: string, least = SOLID): { box: THREE.Box3; m: THREE.Matrix4; held: ActorFrame["held"][number] }[] {
  return af.held
    .filter((h) => h.kind === kind && h.opacity > least)
    .map((h) => {
      const m = heldMatrix(af, h);
      const o = buildProp(h.kind);
      o.applyMatrix4(m);
      o.updateMatrixWorld(true);
      return { box: new THREE.Box3().setFromObject(o), m, held: h };
    });
}

function heldSolids(af: ActorFrame): OBB[] {
  const out: OBB[] = [];
  for (const h of af.held.filter((x) => x.opacity > SOLID)) {
    const o = buildProp(h.kind);
    o.applyMatrix4(heldMatrix(af, h));
    o.updateMatrixWorld(true);
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (mesh.isMesh && /prop\.(board|pages)/.test(mesh.name)) out.push(...partsOf(mesh).map((p) => shrink(p, 0.003)));
    });
  }
  return out;
}

describe("books: a cover for every genre, in the blocky style", () => {
  it("styles all 23 genres of assets/books.json and builds their closed book, half and page", () => {
    expect(GENRES).toHaveLength(23);
    expect(Object.keys(BOOK_LOOKS).sort()).toEqual([...catalog.genres.map((g) => g.id)].sort());
    for (const g of GENRES) for (const base of BOOK_BASES) expect(hasProp(bookKind(base, g)), `${base}.${g}`).toBe(true);
    for (const base of BOOK_BASES) expect(hasProp(bookKind(base, null)), base).toBe(true);
    expect(bookKind("book", "opera")).toBe("book");
    expect(new Set(GENRES.map((g) => JSON.stringify([BOOK_LOOKS[g].cover, BOOK_LOOKS[g].pattern, BOOK_LOOKS[g].accent]))).size).toBe(23);
  });

  it("makes manga and comics thin, poetry thin, the cookbook big and square and the art book big", () => {
    const S = BOOK_SIZES.standard;
    const size = (g: string) => lookOf(g).size;
    for (const g of ["manga", "cizgi_roman", "siir"]) expect(size(g).t, g).toBeLessThan(S.t);
    expect(size("manga").h).toBeLessThan(S.h);
    expect(size("yemek_kitabi").w).toBeCloseTo(size("yemek_kitabi").h, 5);
    expect(size("yemek_kitabi").w).toBeGreaterThan(S.w * 1.4);
    expect(size("sanat").w * size("sanat").h).toBeGreaterThan(S.w * S.h * 2);
    const box = (kind: string) => new THREE.Box3().setFromObject(buildProp(kind)).getSize(new THREE.Vector3());
    expect(box("book.sanat").y).toBeGreaterThan(box("book.roman").y);
    expect(box("book.manga").x).toBeLessThan(box("book.roman").x);
  });
});

describe("reading a book: hands on the book, eyes on the page, nothing through anything", () => {
  for (const id of MOVES)
    for (const genre of SIZED)
      it(`${id} with a ${genre} book keeps both hands on it, looks into it and never cuts through a body or the furniture`, () => {
        const m = move(id);
        const problems: string[] = [];
        const half = bookKind("book_half", genre);
        const page = pageOf(lookOf(genre).size);
        for (const body of bodiesFor(m)) {
          const rig = rigOf(body);
          const run = runFor(m, item(id), { loops: 1, body, book: view(genre) });
          const statics: Solid[] = staticSolids(areaOf(m, run), new Set([item(id)]));
          const flip = id === "read" ? READ.flip : BED_READ.flip;
          for (let t = 0; t <= run.end; t += STEP) {
            const af = run.actor.at(t);
            pose(rig, af);
            const books = heldSolids(af);
            if (books.length) {
              const limbs: { name: string; parts: OBB[] }[] = [];
              rig.root.traverse((o) => {
                const mesh = o as THREE.Mesh;
                const name = mesh.parent?.name ?? "";
                if (mesh.isMesh && !HOLDERS.test(name)) limbs.push({ name, parts: partsOf(mesh).map((p) => shrink(p, 0.008)) });
              });
              for (const b of books) {
                const limb = limbs.find((l) => l.parts.some((p) => intersects(p, b)));
                if (limb) problems.push(`${body} ${t.toFixed(2)}: book through ${limb.name}`);
                const hit = statics.find((s) => intersects(s.obb, b));
                if (hit) problems.push(`${body} ${t.toFixed(2)}: book through ${hit.name}`);
              }
            }
            const lt = t - m.enter;
            if (lt < 0 || lt > m.loop) continue;
            const halves = bookBoxes(af, half);
            if (halves.length !== 2) {
              problems.push(`${body} ${t.toFixed(2)}: ${halves.length} open halves`);
              continue;
            }
            const turning = lt > flip[0] - 0.05 && lt < flip[1] + 0.05;
            for (const side of turning ? (["L"] as const) : (["L", "R"] as const)) {
              const palm = palmWorld(af, side);
              const d = Math.min(...halves.map((h) => h.box.distanceToPoint(palm)));
              if (d > GRIP) problems.push(`${body} ${t.toFixed(2)}: ${side} palm ${d.toFixed(3)} m off the book`);
            }
            const center = halves[0].box.clone().union(halves[1].box).getCenter(new THREE.Vector3());
            const eyes = eyesOf(rig);
            const to = center.clone().sub(eyes.at);
            const dist = to.length();
            if (dist < EYES.near || dist > EYES.far) problems.push(`${body} ${t.toFixed(2)}: book ${dist.toFixed(2)} m from the eyes`);
            if (eyes.forward.angleTo(to) > EYES.cone) problems.push(`${body} ${t.toFixed(2)}: eyes ${((eyes.forward.angleTo(to) * 180) / Math.PI).toFixed(0)}° off the book`);
            for (const h of halves) {
              const normal = new THREE.Vector3(0, 1, 0).transformDirection(h.m);
              const back = eyes.at.clone().sub(h.box.getCenter(new THREE.Vector3()));
              const off = normal.angleTo(back);
              if (off > EYES.page) problems.push(`${body} ${t.toFixed(2)}: a page is ${((off * 180) / Math.PI).toFixed(0)}° off the eyes`);
              if (normal.x * back.x + normal.z * back.z <= 0) problems.push(`${body} ${t.toFixed(2)}: a page leans away from the reader`);
            }
            const spread = halves[0].box.clone().union(halves[1].box).getSize(new THREE.Vector3());
            if (Math.max(spread.x, spread.z) < page.w * 1.5) problems.push(`${body} ${t.toFixed(2)}: the book is not open`);
          }
        }
        expect([...new Set(problems)].slice(0, 12)).toEqual([]);
      });
});

describe("a cut reading closes the book and puts it down", () => {
  for (const id of MOVES)
    it(`${id} folds the halves shut, lays the book on its rest and lets go within the cut`, () => {
      const m = move(id);
      const stop = m.enter + m.loop * 0.4;
      const span = cutSeconds(m);
      const run = runFor(m, item(id), { stop, cut: true, book: view("romantik") });
      const kind = bookKind("book_half", "romantik");
      const open = run.actor.at(stop).held.filter((h) => h.kind === kind);
      expect(open.map((h) => h.rot![2])).toEqual([BOOK.open, BOOK.open]);
      const down = run.actor.at(stop + span * (BOOK.cut.drop + 0.02));
      const shut = down.held.filter((h) => h.kind === kind);
      expect(shut).toHaveLength(2);
      for (const h of shut) {
        expect(h.rot![2]).toBeCloseTo(Math.PI / 2, 2);
        expect(h.hand).toBeNull();
      }
      const at = shut[0].at!;
      if (id === "read") {
        const seat = run.actor.at(stop);
        const arm = armRest(seat);
        expect(Math.hypot(at[0] - arm[0], at[2] - arm[2])).toBeLessThan(0.02);
        expect(at[1]).toBeGreaterThan(READ.arm.top);
      } else {
        expect(at[1]).toBeGreaterThan(0.5);
        expect(at[1]).toBeLessThan(0.6);
      }
      const placing = run.actor.at(stop + span * (BOOK.cut.drop - BOOK.cut.ease - 0.02));
      const palm = palmWorld(placing, "R");
      expect(Math.min(...bookBoxes(placing, kind, 0).map((b) => b.box.distanceToPoint(palm)))).toBeLessThan(HELD_REACH);
      const gone = run.actor.at(stop + span + 0.05);
      expect(gone.held.filter((h) => h.opacity > 0.001)).toEqual([]);
      expect(scaleOf(lookOf("romantik"))).toBeCloseTo(1, 5);
    });
});
