import * as THREE from "three";
import { bookKind, lookOf } from "../../items/books";
import { G, mat } from "../../items/kit";
import { buildProp } from "../../fx/props";
import { fade } from "../../fx/glow";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import "../../fx/props/books";
import "../../fx/props/plaj";
import { copiesOf } from "../../anim/spots";
import type { FxState, Spot } from "../../anim/kits/types";
import { bookSlot, READ_TRIP, SHELF_BOOK } from "../../anim/kits/plaj/lounge";
import { FOLDED, shelfTowel, TOWEL_PANEL, TOWEL_TRIP, panelsAt } from "../../anim/kits/plaj/towel";
import { CASTLE, CASTLE_TRIP, PIECES, builtAt, pit, rackPail, rackSpade, shownAt, spadeIn } from "../../anim/kits/plaj/castle";
import { SKIP, STONE, STONE_SLOTS, stoneSlot } from "../../anim/kits/plaj/skip";
import { HANDOVER } from "../../anim/kits/plaj/trip";
import { inHand, paceScale, route, sourceOf, type TripTimes } from "../../anim/kits/plaj/trip";
import { PLAJ_CASTLE, PLAJ_CLOCK, PLAJ_STATES, plajNow } from "../../anim/kits/plaj/states";
import { PLAJ_CONTACT as C } from "./contact";
import { PLAJ_PROP_TONES } from "../../fx/props/plaj";
import type { Venue } from "../layout";
import type { PlajPart } from "./part";
import { NO_GHOST, isHideable } from "../ghostwalls";

// The beach's movable stock: the book on the buffet shelf's take board, the folded towels of the towel shelf's take
// stack, the take set's pail and spade on the toy rack, and the sandcastle on its place. The shelf's, the shelf's and
// the rack's models leave these places empty; this layer draws the copies there and stops drawing one at the exact
// frame a play's hand takes it (the move draws the held copy from that frame on, at the same transform), and draws
// it again from the frame the hand lets it go. Both sides read one timeline (anim/kits/plaj/trip.ts inHand), so the
// hand-over is one crossfade by construction. The castle is drawn as the build's own time builds it, and after the
// build from the server's castle (PLAJ_CASTLE: how long it was built for); once its time is up it goes the next time
// its place is out of view, never on camera. Everything here is a pure function of the plays' states and the clock.

type Copy = { o: THREE.Object3D };

// A prop baked into one mesh: every visible part's geometry in the prop's own frame, coloured per vertex by its
// part's colour, under one matte material of its own (so it can fade on its own). One draw a copy.
function bake(root: THREE.Object3D, name: string): THREE.Mesh {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const geos: THREE.BufferGeometry[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let q: THREE.Object3D | null = m; q && q !== root; q = q.parent) if (!q.visible) return;
    const raw = m.geometry.clone().applyMatrix4(inv.clone().multiply(m.matrixWorld));
    const g = raw.index ? raw.toNonIndexed() : raw;
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    const c = ((Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial).color ?? new THREE.Color(1, 1, 1);
    const n = g.getAttribute("position").count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geos.push(g);
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos, false)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }));
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

// A prop placed at a world point and turn, baked to one mesh.
function placed(kind: string, at: number[], yaw: number, turn = 0, name = kind): Copy {
  const o = buildProp(kind);
  if (o.userData.states) o.children.forEach((c, i) => (c.visible = i === 0));
  const mesh = bake(o, name);
  mesh.position.set(at[0], at[1], at[2]);
  mesh.quaternion.setFromEuler(new THREE.Euler(turn, yaw, 0, "YXZ"));
  return { o: mesh };
}

// Several placed props baked together into one mesh (a static stack, or what one hand takes together), placed at
// the first one's place.
function together(parts: Copy[], name: string): Copy {
  const g = new THREE.Group();
  const at = parts[0].o.position.clone();
  for (const p of parts) {
    p.o.position.sub(at);
    g.add(p.o);
  }
  const mesh = bake(g, name);
  mesh.position.copy(at);
  return { o: mesh };
}

// How much of the take copy a destination's play leaves in its place: 1 there, 0 in hand.
function left(trip: TripTimes, move: string, st: FxState | undefined, s: Spot): number {
  if (!st || st.move !== move) return 1;
  return 1 - inHand(trip, sourceOf(trip, s), s, st.phase, st.t, st.stopped, st.walk);
}

// The castle's pieces in its place's frame (x across, z towards the kneeling builder): the four towers and the two
// storeys of the keep (turned out of the pail: the pail's inside, a hair smaller), the walls between the towers, and
// the square merlons on the towers' tops.
const K = C.castle;
const BLOCK = C.pail.top - 2 * C.pail.wall - 0.004;

function towerBoxes(i: number): { at: [number, number, number]; size: [number, number, number] }[] {
  const p = PIECES[i];
  const h = C.pail.h - C.pail.wall - 0.004;
  const y0 = K.patch + p.base;
  const out = [{ at: [p.x, y0 + h / 2, p.z] as [number, number, number], size: [BLOCK, h, BLOCK] as [number, number, number] }];
  // Merlons on a corner tower's top and the keep's top: four small square blocks at the corners.
  if (i < 4 || i === 5) {
    const m = 0.045;
    for (const [dx, dz] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ])
      out.push({ at: [p.x + dx * (BLOCK / 2 - m / 2), y0 + h + m / 2, p.z + dz * (BLOCK / 2 - m / 2)], size: [m, m, m] });
  }
  return out;
}

function wallBoxes(n: number, rise: number): { at: [number, number, number]; size: [number, number, number] }[] {
  const a = K.tower.at;
  const len = 2 * a - BLOCK;
  const h = K.wall.h * rise;
  const walls: { at: [number, number, number]; size: [number, number, number] }[] = [
    { at: [0, K.patch + h / 2, a], size: [len, h, K.wall.t] },
    { at: [a, K.patch + h / 2, 0], size: [K.wall.t, h, len] },
    { at: [0, K.patch + h / 2, -a], size: [len, h, K.wall.t] },
    { at: [-a, K.patch + h / 2, 0], size: [K.wall.t, h, len] },
  ];
  return walls.slice(0, n);
}

export function buildPlajStock(v: Venue): PlajPart {
  void v;
  const group = new THREE.Group();
  group.name = "plaj.stock";
  // ---- the shelf's book
  const shelves = copiesOf("plaj_book_shelf");
  const loungers = copiesOf("plaj_lounger");
  const books = new Map<string, { copy: Copy; kind: string }>();
  const bookOf = (shelf: Spot, genre: string | null) => {
    const kind = bookKind("book", genre);
    const hit = books.get(shelf.id);
    if (hit && hit.kind === kind) return hit.copy;
    if (hit) group.remove(hit.copy.o);
    const look = lookOf(genre);
    const at = bookSlot(shelf, { h: look.size.h, w: look.size.w });
    const copy = placed(kind, at.at, at.yaw, 0, `stock.${shelf.id}.book`);
    group.add(copy.o);
    books.set(shelf.id, { copy, kind });
    return copy;
  };
  for (const sh of shelves) bookOf(sh, null);
  // ---- the towel shelf's take stack: its towels from the bottom; the top one is the one taken
  const towels: { shelf: Spot; top: Copy }[] = [];
  for (const sh of copiesOf("plaj_towel_shelf")) {
    const top = shelfTowel(sh);
    const per = C.towelShelf.per;
    const layers: Copy[][] = [];
    for (let n = 0; n < per; n++) {
      const below = (per - 1 - n) * C.towelShelf.folded.t;
      const layer: Copy[] = [];
      for (const p of panelsAt(FOLDED)) {
        const c = Math.cos(top.yaw);
        const sn = Math.sin(top.yaw);
        const at = [top.origin[0] + p.at[0] * c + p.at[2] * sn, top.origin[1] - below + p.at[1], top.origin[2] - p.at[0] * sn + p.at[2] * c];
        layer.push(placed(TOWEL_PANEL, at, top.yaw, p.turn));
      }
      layers.push(layer);
    }
    // The towels under the top one never leave: one mesh. The top towel, the one a hand takes: one mesh of its own.
    const under = together(layers.slice(0, per - 1).flat(), `stock.${sh.id}.towels`);
    const take = together(layers[per - 1], `stock.${sh.id}.towel.${per - 1}`);
    group.add(under.o, take.o);
    towels.push({ shelf: sh, top: take });
  }
  // ---- the toy rack's take set
  const racks: { rack: Spot; set: Copy }[] = [];
  for (const r of copiesOf("plaj_toy_rack")) {
    const pail = placed("plaj.pail", rackPail(r), r.place.yaw);
    const sp = rackSpade(r);
    const h = spadeIn(sp.hand, sp.tip, false, 0, r.place.yaw);
    const spade = placed("plaj.spade", h.at!, h.rot![1], h.rot![0]);
    // The pail and its spade are taken together, so they are one mesh, placed at the pail.
    const set = together([pail, spade], `stock.${r.id}.pail`);
    group.add(set.o);
    racks.push({ rack: r, set });
  }
  // ---- the jetty's crate of flat stones: the layer under, and the top layer one a throw (STONE_SLOTS); the stone
  // the hand is taking or putting back is its own mesh, the rest one instanced mesh
  const crates = copiesOf("plaj_skip");
  const stoneGeo = (() => {
    const o = buildProp(STONE);
    const m = bake(o, "stone");
    return m.geometry;
  })();
  const stoneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 });
  const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, Math.max(1, crates.length) * STONE_SLOTS.length * 2);
  stones.name = "plaj.stones";
  stones.castShadow = false;
  // The crate's stones at rest are drawn in the merged rest mesh with the shelves' copies; this mesh stays empty.
  stones.visible = false;
  stones.receiveShadow = true;
  group.add(stones);
  // ---- every copy at rest, drawn together: one merged, vertex-coloured matte mesh, rebuilt only when a copy leaves or
  // comes back to rest (as the park's stock does). A copy on its way into or out of a hand is drawn on its own, faded to
  // its share. So the shelves' and the rack's copies cost one draw at rest, not one each (tests/station-budget.test.ts).
  const restMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  const rest = new THREE.Mesh(new THREE.BufferGeometry(), restMat);
  rest.name = "plaj.stock.rest";
  rest.castShadow = false;
  rest.receiveShadow = true;
  rest.visible = false;
  group.add(rest);
  const fixed: THREE.Object3D[] = [];
  for (const t of towels) {
    const under = group.getObjectByName(`stock.${t.shelf.id}.towels`);
    if (under) fixed.push(under);
  }
  let restKey = "";
  let restMerged = false;
  // Draws `atRest` and the copies that never leave in the merged mesh, and every other copy on its own at its share.
  // `lying`: the crate's stones at rest, each a matrix for the stone's geometry, and a key that names that set.
  let lying: { key: string; at: THREE.Matrix4[] } = { key: "", at: [] };
  const settle = (shares: [THREE.Object3D, number][]) => {
    const resting = [...fixed, ...shares.filter(([, k]) => k >= 1).map(([o]) => o)];
    const key = resting.map((o) => o.uuid).join("|") + "#" + lying.key;
    if (key !== restKey) {
      restKey = key;
      const geos = resting.map((o) => {
        const m = o as THREE.Mesh;
        m.updateMatrix();
        return m.geometry.clone().applyMatrix4(m.matrix);
      });
      for (const at of lying.at) geos.push(stoneGeo.clone().applyMatrix4(at));
      // The wall ghosting (ghostwalls.ts) puts piece ids on some copies' geometry (the towel shelves' stacks) and not
      // on the stones', and mergeGeometries merges nothing unless every part has the same attributes, so they are left
      // out. The merged rest is no ghost piece of its own; a hideable material gets zero ids (no piece) for it.
      // If the parts still cannot merge, nothing is merged: every copy keeps drawing as its own mesh.
      for (const g of geos) g.deleteAttribute("pieceId");
      const merged = geos.length ? mergeGeometries(geos, false) : null;
      rest.geometry.dispose();
      rest.geometry = merged ?? new THREE.BufferGeometry();
      if (merged && isHideable(rest.material)) merged.setAttribute("pieceId", new THREE.BufferAttribute(new Float32Array(merged.attributes.position.count), 1));
      rest.visible = !!merged;
      restMerged = !!merged;
    }
    for (const o of fixed) o.visible = !restMerged;
    // `atRest`: the copy is drawn as part of the merged mesh (its own mesh hidden), for the tests and the probe.
    for (const [o, k] of shares) {
      o.userData.atRest = k >= 1 && restMerged;
      if (k >= 1 && restMerged) o.visible = false;
      else {
        o.visible = true;
        fade(o, k);
      }
    }
  };
  settle([...[...books.values()].map((b) => [b.copy.o, 1] as [THREE.Object3D, number]), ...towels.map((t) => [t.top.o, 1] as [THREE.Object3D, number]), ...racks.map((r) => [r.set.o, 1] as [THREE.Object3D, number])]);
  const current = new THREE.Mesh(stoneGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 }));
  current.name = "plaj.stones.current";
  current.visible = false;
  group.add(current);
  // How many of each crate's top stones are gone, thrown in the last play; they are back once the crate has been
  // out of view.
  const spent = new Map<string, number>();
  let seenCrate = true;
  let crateSeenOn = -1;
  // ---- the sandcastle: one instanced mesh of sand blocks, and the pit
  const places = copiesOf("plaj_sandcastle");
  const towelPlaces = copiesOf("plaj_towel");
  const sand = new THREE.InstancedMesh(G.box(1, 1, 1), mat("#ffffff", { rough: 1 }), 64);
  sand.name = "plaj.castle";
  sand.count = 0;
  sand.visible = false;
  sand.castShadow = true;
  sand.receiveShadow = true;
  // The castle grows and goes, so it is no wall piece: the station's wall ghosting (ghostwalls.ts) leaves it alone.
  // Registered there while empty at load, it got a piece-id buffer for no instances, and every draw of the built castle
  // then failed while its shadow (which reads no piece id) still drew: the owner saw only shadow blobs on the patch.
  sand.userData[NO_GHOST] = true;
  group.add(sand);
  // The pit is one more instance of the same mesh, in its darker damp colour.
  const SAND = new THREE.Color(PLAJ_PROP_TONES.sandWet);
  const PIT = new THREE.Color("#b99b66");
  const m4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const pos = new THREE.Vector3();
  // The last build this layer saw end: what it built, until the server's castle arrives with the same.
  let last: { loop: number; at: number } | null = null;
  // Whether the castle's place was in the camera's view, and on which update that was measured: an expired castle is
  // only dropped on an update that follows a measurement of it out of view (moving() runs between two updates, and may
  // be skipped when something else of the station already moves).
  let seenCastle = true;
  let seenOn = -1;
  let tick = 0;
  let gone = false;
  const castleSphere = (s: Spot) => new THREE.Sphere(new THREE.Vector3(...s.model(0, 0.2, 0)), 0.8);

  const drawCastle = (s: Spot, towersN: number, wallsN: number, wallRise: number, flatten: number, pitScoops: number) => {
    let n = 0;
    const add = (b: { at: [number, number, number]; size: [number, number, number] }) => {
      const w = s.model(b.at[0], 0, b.at[2]);
      const h = b.size[1] * (1 - flatten);
      if (h < 0.002) return;
      pos.set(w[0], K.patch + (b.at[1] - K.patch) * (1 - flatten), w[2]);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
      m4.compose(pos, quat, scale.set(b.size[0], h, b.size[2]));
      sand.setColorAt(n, SAND);
      sand.setMatrixAt(n++, m4);
    };
    for (let i = 0; i < towersN; i++) for (const b of towerBoxes(i)) add(b);
    for (const b of wallBoxes(wallsN, wallRise)) add(b);
    // The pit the sand came from: a damp square that grows with every spadeful, a hair over the patch.
    if (pitScoops > 0) {
      const k = Math.min(1, pitScoops / 12);
      const p = pit(s, 0);
      pos.set(p[0], K.patch + 0.0015, p[2]);
      quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.place.yaw);
      m4.compose(pos, quat, scale.set(K.pit.w * (0.4 + 0.6 * k), 0.002, K.pit.d * (0.4 + 0.6 * k)));
      sand.setColorAt(n, PIT);
      sand.setMatrixAt(n++, m4);
    }
    sand.count = n;
    sand.visible = n > 0;
    sand.instanceMatrix.needsUpdate = true;
    if (sand.instanceColor) sand.instanceColor.needsUpdate = true;
    sand.computeBoundingSphere();
  };

  return {
    group,
    update(time) {
      tick++;
      const now = PLAJ_CLOCK.frame === PLAJ_CLOCK.now ? PLAJ_CLOCK.time : time;
      void now;
      const shares: [THREE.Object3D, number][] = [];
      // The book: hidden while a lounger's reading play has it in hand, in the look of the book that play reads.
      for (const sh of shelves) {
        let k = 1;
        for (const l of loungers) {
          const st = PLAJ_STATES.get(l.id);
          if (st?.move === "read.plaj_lounger" && sourceOf(READ_TRIP, l).id === sh.id) k = Math.min(k, left(READ_TRIP, "read.plaj_lounger", st, l));
        }
        shares.push([bookOf(sh, SHELF_BOOK.genre).o, k]);
      }
      // The towel: the top towel of the take stack leaves with the hand.
      for (const t of towels) {
        let k = 1;
        for (const p of towelPlaces) k = Math.min(k, left(TOWEL_TRIP, "plaj_towel", PLAJ_STATES.get(p.id), p));
        shares.push([t.top.o, k]);
      }
      // The pail and spade.
      for (const r of racks) {
        let k = 1;
        for (const p of places) k = Math.min(k, left(CASTLE_TRIP, "plaj_sandcastle", PLAJ_STATES.get(p.id), p));
        shares.push([r.set.o, k]);
      }
      // The stones.
      let n = 0;
      const stoneAt: THREE.Matrix4[] = [];
      const stoneKey: string[] = [];
      current.visible = false;
      for (const c of crates) {
        const st = PLAJ_STATES.get(c.id);
        const playing = st?.move === "plaj_skip" && st.phase !== "idle";
        let gone = spent.get(c.id) ?? 0;
        let inHand = -1;
        let left = 1;
        if (playing && st) {
          const lt = st.phase === "loop" ? st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t : -1;
          const cycle = st.cycle;
          if (lt >= 0) {
            // Thrown in earlier loops; this loop's stone is in the hand from the grip, gone once thrown.
            const thrown = lt >= SKIP.release;
            gone = Math.min(STONE_SLOTS.length, cycle + (thrown ? 1 : 0));
            if (!thrown && lt >= SKIP.grip) {
              inHand = cycle % STONE_SLOTS.length;
              left = 1 - Math.min(1, (lt - SKIP.grip) / HANDOVER);
              // Stopped with it in hand: it is set back in the crate as the exit's hand lets it go.
              if (st.phase === "exit") left = Math.min(1, Math.max(0, (st.t / SKIP.exit - 0.5) * SKIP.exit / HANDOVER));
            }
          }
          spent.set(c.id, gone);
        } else if (gone > 0 && !seenCrate && crateSeenOn === tick - 1) {
          gone = 0;
          spent.set(c.id, 0);
        }
        const yaw = c.place.yaw;
        for (let k = 0; k < STONE_SLOTS.length; k++) {
          for (const layer of [1, 0]) {
            const top = layer === 0;
            if (top && (k < gone || k === inHand)) continue;
            const p = stoneSlot(c, k);
            pos.set(p[0], p[1] - (top ? 0 : C.stones.stone.t), p[2]);
            // The top layer lies square to the crate's stand, as the hand that takes a stone holds it; the layer
            // under it lies every which way.
            quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), top ? c.look : yaw + 0.4 + k * 0.7);
            m4.compose(pos, quat, scale.set(1, 1, 1));
            stoneAt.push(m4.clone());
            n++;
          }
        }
        stoneKey.push(`${c.id}:${gone}:${inHand}`);
        if (inHand >= 0 && left > 0.001) {
          const p = stoneSlot(c, inHand);
          current.position.set(p[0], p[1], p[2]);
          current.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), c.look);
          fade(current, left);
          current.visible = true;
        }
      }
      void n;
      lying = { key: stoneKey.join(","), at: stoneAt };
      settle(shares);
      stones.computeBoundingSphere();
      // The castle.
      const s = places[0];
      if (!s) return;
      const st = PLAJ_STATES.get(s.id);
      const view = PLAJ_CASTLE.view;
      const building = st?.move === "plaj_sandcastle" && st.phase !== "idle";
      if (building && st) {
        gone = false;
        const enter = st.phase === "enter";
        const loopNow = st.phase === "loop" ? st.cycle * CASTLE.loop + st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.cycle * CASTLE.loop + st.stopped.t + st.t : -1;
        if (enter) {
          // Before its first piece an old castle is levelled as the place is smoothed (the move's arrival).
          const old = view && view.until > plajNow() ? builtAt(view.loop_ms / 1000) : last ? builtAt(last.loop) : null;
          // The smoothing is the arrival's spare time, after the walk from the rack: the castle goes down over it.
          const src = sourceOf(CASTLE_TRIP, s);
          const arrive = CASTLE_TRIP.core + CASTLE_TRIP.pivot + route(src.stand, s.stand).seconds / paceScale(st.walk);
          const flatten = Math.min(1, Math.max(0, (st.t - arrive - 1.2) / 6));
          if (old) drawCastle(s, old.pieces >= PIECES.length ? PIECES.length - 1 : old.pieces, old.walls, 1, flatten, 0);
          else drawCastle(s, 0, 0, 1, 0, 0);
          return;
        }
        const stopLoop = st.phase === "exit" && st.stopped?.phase === "loop" ? st.cycle * CASTLE.loop + st.stopped.t : loopNow;
        const shown = shownAt(loopNow, st.phase === "exit" ? stopLoop : loopNow + CASTLE.loop);
        const scoops = Math.floor(loopNow / CASTLE.loop) * 3 + Math.min(3, Math.floor((loopNow % CASTLE.loop) / 1.9));
        drawCastle(s, shown.towers, shown.walls, 1, 0, scoops);
        last = { loop: Math.max(0, stopLoop), at: time };
        return;
      }
      // After the build: the server's castle (or the last build seen, until the server's arrives).
      const loop = view ? view.loop_ms / 1000 : last ? last.loop : null;
      const expired = view ? view.until <= plajNow() : !last;
      if (loop === null || gone) {
        drawCastle(s, 0, 0, 1, 0, 0);
        return;
      }
      if (expired && !seenCastle && seenOn === tick - 1) {
        gone = true;
        last = null;
        drawCastle(s, 0, 0, 1, 0, 0);
        return;
      }
      const b = builtAt(loop);
      drawCastle(s, b.pieces >= PIECES.length ? PIECES.length - 1 : b.pieces, b.walls, 1, 0, b.pieces * 3);
    },
    moving(seen) {
      const s = places[0];
      seenCastle = s ? seen(castleSphere(s)) : false;
      seenOn = tick;
      const c = crates[0];
      seenCrate = c ? seen(new THREE.Sphere(new THREE.Vector3(...c.model(0, 0.1, 0)), 0.6)) : false;
      crateSeenOn = tick;
      return false;
    },
    listen() {},
    roots: () => [],
  };
}

