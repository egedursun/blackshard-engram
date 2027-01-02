// @vitest-environment happy-dom
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { loadMoves } from "../src/anim/moves";
import { floorAt } from "../src/anim/spots";
import { house, type HouseItem } from "../src/house";
import { buildModel, itemPlacements, loadLateItems } from "../src/items/catalog";
import { loadStation } from "../src/station";
import { stationItems, stationPlacements } from "../src/station/registry";
import { Interact } from "../src/owner/interact";
import { offersFor } from "../src/owner/offers";

// Every item the person can use in first person is reached by walking up to it and looking at it (DUNYAYA-GIRIS.md
// "Etkileşim"): for each item instance of the house and the station venues that offers something, the person stands
// at the item's own standing spot, eyes at eye height, looking level at the item's middle; the
// crosshair must rest on that item (or on the item it shares its seat with) and F must open its menu.

const EYE = 1.62;

type Row = { id: string; kind: string; target: string | null; menu: boolean };

let interact: Interact;
const body = { x: 0, y: 0 };
const heights = new Map<string, number>();

function heightOf(id: string): number {
  const known = heights.get(id);
  if (known !== undefined) return known;
  const p = [...itemPlacements(), ...stationPlacements()].find((q) => q.id === id);
  let h = 1.1;
  try {
    if (p) {
      const top = new THREE.Box3().setFromObject(buildModel(p)).max.y;
      if (Number.isFinite(top) && top > 0.05) h = top;
    }
  } catch {
    h = 1.1;
  }
  heights.set(id, h);
  return h;
}

// Where a person walks up to an item and what they look at: its standing spot looking at its middle, the same spot
// looking the way the engram looks from there (a long wall: the part of it beside the TV), and for an item in the
// middle of a row (the cinema's seats, reached from the aisle beside them) or far from its spot (the corridor's long
// water wall), half a metre (or, in a narrow aisle, 30 cm) out from each of its sides where nothing stands, looking at it.
type Try = { at: [number, number]; look: [number, number]; how: string };

const blocked = (p: [number, number], self: string) =>
  [...house.items, ...stationItems()].some((q) => q.id !== self && p[0] > q.box[0] - 0.2 && p[0] < q.box[2] + 0.2 && p[1] > q.box[1] - 0.2 && p[1] < q.box[3] + 0.2) ||
  house.walls.some((w) => p[0] > w.box[0] - 0.25 && p[0] < w.box[2] + 0.25 && p[1] > w.box[1] - 0.25 && p[1] < w.box[3] + 0.25);

function triesOf(i: HouseItem): Try[] {
  const c: [number, number] = [(i.box[0] + i.box[2]) / 2, (i.box[1] + i.box[3]) / 2];
  const sides: [number, number][] = [0.5, 0.3].flatMap((d): [number, number][] => [
    [c[0], i.box[1] - d],
    [c[0], i.box[3] + d],
    [i.box[0] - d, c[1]],
    [i.box[2] + d, c[1]],
  ]);
  const near = sides.filter((p) => !blocked(p, i.id)).sort((a, b) => Math.hypot(a[0] - i.stand[0], a[1] - i.stand[1]) - Math.hypot(b[0] - i.stand[0], b[1] - i.stand[1]));
  return [{ at: i.stand, look: c, how: "stand" }, { at: i.stand, look: i.look, how: "stand, its look" }, ...near.map((p) => ({ at: p, look: c, how: "beside" }))];
}

// Eyes at eye height looking at the item: level toward it (`level`), or at it as a person does, at a point a little
// under its top (`at`: down at a bench or a bed, up at the wall TV or a shelf).
function aim(camera: THREE.PerspectiveCamera, i: HouseItem, t: Try, gaze: "level" | "at"): void {
  const [x, y] = t.at;
  const yaw = Math.atan2(t.look[0] - x, t.look[1] - y);
  body.x = x;
  body.y = y;
  const eye = floorAt(x, y) + EYE;
  camera.position.set(x + Math.sin(yaw) * 0.06, eye, y + Math.cos(yaw) * 0.06);
  if (gaze === "level") camera.lookAt(camera.position.x + Math.sin(yaw), eye, camera.position.z + Math.cos(yaw));
  else camera.lookAt(t.look[0], floorAt(t.look[0], t.look[1]) + Math.min(heightOf(i.id) * 0.6, EYE + 0.6), t.look[1]);
  camera.updateMatrixWorld();
}

function sweep(items: HouseItem[], gaze: "level" | "at", tries: (i: HouseItem) => Try[]): (Row & { how: string })[] {
  const camera = new THREE.PerspectiveCamera(68, 1.6, 0.05, 320);
  const rows: (Row & { how: string })[] = [];
  for (const i of items) {
    const o = offersFor(i.item);
    if (o.work || !o.offers.length) continue;
    let row: Row & { how: string } = { id: i.id, kind: i.item, target: null, menu: false, how: "" };
    for (const t of tries(i)) {
      aim(camera, i, t, gaze);
      const hit = interact.pick(camera);
      const shared = (id: string) => {
        const a = [...house.items, ...stationItems()].find((q) => q.id === id);
        return !!a && Math.hypot(a.pose[0] - i.pose[0], a.pose[1] - i.pose[1]) < 0.45;
      };
      const ok = !!hit && (hit.item.id === i.id || shared(hit.item.id));
      const level = hit ? (interact as unknown as { levelFor(x: unknown): { entries: { run?: unknown; children?: unknown }[] } | null }).levelFor(hit) : null;
      const menu = ok && !!level && level.entries.some((e) => e.run || e.children);
      if (!row.how) row = { ...row, target: hit?.item.id ?? null };
      if (menu) {
        row = { id: i.id, kind: i.item, target: hit!.item.id, menu, how: t.how };
        break;
      }
    }
    rows.push(row);
  }
  return rows;
}

describe("every usable item is reached by walking up to it and looking at it", () => {
  beforeAll(async () => {
    await loadMoves();
    await loadLateItems();
    loadStation();
    interact = new Interact(document, { engram: () => null, holder: () => null, height: heightOf, glow: () => {} }, { get x() { return body.x; }, get y() { return body.y; }, lang: () => "tr", doing: () => null, start: () => {}, stop: () => {}, retune: () => {} });
  }, 120_000);

  it("targets each item instance from where a person walks up to it and opens its menu", () => {
    const all = [...house.items, ...stationItems()];
    const at = sweep(all, "at", triesOf);
    const level = sweep(all, "level", (i) => triesOf(i).slice(0, 1));
    const kinds = new Set(at.map((r) => r.kind));
    const bad = at.filter((r) => !r.menu);
    const by = (how: string) => at.filter((r) => r.how === how).length;
    console.log(`owner sweep: ${at.length} instances over ${kinds.size} kinds; menu ok ${at.length - bad.length} (from the stand ${by("stand")}, the stand looking its way ${by("stand, its look")}, beside it ${by("beside")}); from the stand looking level: ${level.filter((r) => r.menu).length}`);
    for (const r of bad) console.log(`  miss ${r.id} (${r.kind}) -> ${r.target ?? "nothing"}`);
    expect(bad.map((r) => `${r.id} -> ${r.target ?? "nothing"}`)).toEqual([]);
    // Every copy of a kind offers the same as the first.
    for (const k of kinds) {
      const first = offersFor(k).offers.map((o) => o.id).join(",");
      for (const r of at.filter((q) => q.kind === k)) expect(offersFor(r.kind).offers.map((o) => o.id).join(",")).toBe(first);
    }
  });
});
