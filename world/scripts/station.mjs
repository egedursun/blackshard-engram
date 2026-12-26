#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { kafe } from "./venues/kafe.mjs";
import { park } from "./venues/park.mjs";
import { plaj } from "./venues/plaj.mjs";
import { kamp } from "./venues/kamp.mjs";
import { galeri } from "./venues/galeri.mjs";

const RECIPES = { kafe, park, plaj, kamp, galeri };
const WORLD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
const box = (x0, y0, x1, y1) => [r3(Math.min(x0, x1)), r3(Math.min(y0, y1)), r3(Math.max(x0, x1)), r3(Math.max(y0, y1))];

export function houseBounds(layout) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const w of layout.walls) b = [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])];
  return b;
}

function subtract(span, cuts) {
  const sorted = cuts.filter((c) => c[1] > span[0] && c[0] < span[1]).sort((p, q) => p[0] - q[0]);
  const out = [];
  let cursor = span[0];
  for (const [a, b] of sorted) {
    if (a > cursor) out.push([cursor, Math.min(a, span[1])]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < span[1]) out.push([cursor, span[1]]);
  return out.filter(([a, b]) => b - a > 1e-6);
}

function pieces(run, verge) {
  const out = [];
  let k = 0;
  let at = run[0];
  while (run[1] - at > 1e-6) {
    const step = verge.pattern[k % verge.pattern.length];
    const left = run[1] - at;
    if (left < step.len + verge.min) {
      if (left < verge.min && out.length) out[out.length - 1].to = run[1];
      else out.push({ name: verge.fill, from: at, to: run[1] });
      break;
    }
    out.push({ name: step.name, from: at, to: at + step.len });
    at += step.len;
    k++;
  }
  return out;
}

export function buildStation(layout, plan, station) {
  const corridor = plan.corridor;
  const pathW = r3(station.path_corridors * corridor);
  const hb = houseBounds(layout);
  const mx = (hb[2] - hb[0]) * station.site_fraction;
  const my = (hb[3] - hb[1]) * station.site_fraction;
  const site = [hb[0] - mx, hb[1] - my, hb[2] + mx, hb[3] + my];
  const H = station.house_block === "deck" ? site : [hb[0] + plan.wall, hb[1] + plan.wall, hb[2] - plan.wall, hb[3] - plan.wall];
  const ww = station.west_w;
  const hn = station.north_h ?? ww + (H[2] - H[0]) - (H[3] - H[1]);
  const yN = H[1];
  const xW = H[0];
  const yB = yN - pathW;
  const xB = xW - pathW;
  const nN = station.north.length;
  const cw = (H[2] - H[0] - pathW * (nN - 1)) / nN;
  const nW = station.west.length;
  const wh = (H[3] - H[1] - pathW * (nW - 1)) / nW;
  const venues = [];
  station.north.forEach((v, i) => venues.push({ id: v.id, kind: v.kind, box: box(xW + i * (cw + pathW), yB - hn, xW + i * (cw + pathW) + cw, yB), row: "north" }));
  const c = station.corner;
  venues.push({ id: c.id, kind: c.kind, box: box(xB - ww, yB - hn, xB, yB), row: "corner" });
  station.west.forEach((v, i) => venues.push({ id: v.id, kind: v.kind, box: box(xB - ww, yN + i * (wh + pathW), xB, yN + i * (wh + pathW) + wh), row: "west" }));
  const north = venues.filter((v) => v.row === "north");
  const west = venues.filter((v) => v.row === "west");
  const N = yB - hn;
  const W = xB - ww;
  const E = H[2];
  const S = H[3];
  const X0 = W;
  const Y0 = N;
  const X1 = E;
  const Y1 = S;

  const half = station.paving / 2;
  const bands = [];
  bands.push({ id: "kuzey", axis: "x", box: box(X0, yB, X1, yN) });
  bands.push({ id: "bati", axis: "y", box: box(xB, Y0, xW, Y1) });
  for (let i = 0; i + 1 < north.length; i++) bands.push({ id: `kuzey-${i + 1}`, axis: "y", box: box(north[i].box[2], Y0, north[i + 1].box[0], yB) });
  for (let i = 0; i + 1 < west.length; i++) bands.push({ id: `bati-${i + 1}`, axis: "x", box: box(X0, west[i].box[3], xB, west[i + 1].box[1]) });

  const br = station.bridge;
  const rooms = layout.rooms;
  const left = rooms[br.between[0]];
  const right = rooms[br.between[1]];
  const bx = r3((left.x + left.w + right.x) / 2);
  const wallT = plan.wall;
  const doorBox = box(bx - br.door / 2, -wallT, bx + br.door / 2, 0);
  const bridgeBox = box(bx - br.width / 2, yN, bx + br.width / 2, -wallT);

  const center = (b, axis) => (axis === "x" ? (b[1] + b[3]) / 2 : (b[0] + b[2]) / 2);
  const along = (b, axis) => (axis === "x" ? [b[0], b[2]] : [b[1], b[3]]);
  const across = (b, axis) => (axis === "x" ? [b[1], b[3]] : [b[0], b[2]]);
  const paving = [];
  const plazas = [];
  for (const b of bands) {
    const cc = center(b.box, b.axis);
    const [a0, a1] = along(b.box, b.axis);
    paving.push(b.axis === "x" ? box(a0, cc - half, a1, cc + half) : box(cc - half, a0, cc + half, a1));
  }
  const overlap = (p, q) => p[0] < q[2] - 1e-6 && p[2] > q[0] + 1e-6 && p[1] < q[3] - 1e-6 && p[3] > q[1] + 1e-6;
  const touch = (p, q) => p[0] <= q[2] + 1e-6 && p[2] >= q[0] - 1e-6 && p[1] <= q[3] + 1e-6 && p[3] >= q[1] - 1e-6;
  const cuts = new Map(bands.map((b) => [b.id, { lo: [], hi: [], signs: { lo: [], hi: [] } }]));
  for (const b of bands) {
    for (const o of bands) {
      if (o === b) continue;
      if (o.axis === b.axis) continue;
      if (!touch(b.box, o.box)) continue;
      const span = b.axis === "x" ? [o.box[0], o.box[2]] : [o.box[1], o.box[3]];
      const oc = center(o.box, o.axis);
      const crossing = overlap(b.box, o.box);
      const [c0, c1] = across(b.box, b.axis);
      const [p0, p1] = along(o.box, o.axis);
      const lo = p0 < c0 + 1e-6;
      const hi = p1 > c1 - 1e-6;
      const k = cuts.get(b.id);
      if (crossing) {
        plazas.push(box(Math.max(b.box[0], o.box[0]), Math.max(b.box[1], o.box[1]), Math.min(b.box[2], o.box[2]), Math.min(b.box[3], o.box[3])));
        k.lo.push(span);
        k.hi.push(span);
        k.signs.lo.push(span);
        k.signs.hi.push(span);
      } else {
        const pav = [oc - half, oc + half];
        if (lo && !hi) {
          k.lo.push(pav);
          k.signs.lo.push(pav);
        }
        if (hi && !lo) {
          k.hi.push(pav);
          k.signs.hi.push(pav);
        }
        const cc = center(b.box, b.axis);
        if (o.axis === "y") paving.push(box(oc - half, Math.min(cc, lo ? c0 : c1), oc + half, Math.max(cc, lo ? c0 : c1)));
        else paving.push(box(Math.min(cc, lo ? c0 : c1), oc - half, Math.max(cc, lo ? c0 : c1), oc + half));
      }
    }
  }
  const nb = bands[0];
  cuts.get(nb.id).hi.push([bridgeBox[0], bridgeBox[2]]);
  paving.push(box(bridgeBox[0], center(nb.box, "x"), bridgeBox[2], yN));

  const gates = [];
  const g = station.gate;
  const addGate = (v, side, mid) => {
    const b = v.box;
    const gb =
      side === "south" ? box(mid - g / 2, b[3] - station.venue_edge, mid + g / 2, b[3]) : side === "north" ? box(mid - g / 2, b[1], mid + g / 2, b[1] + station.venue_edge) : side === "east" ? box(b[2] - station.venue_edge, mid - g / 2, b[2], mid + g / 2) : box(b[0], mid - g / 2, b[0] + station.venue_edge, mid + g / 2);
    gates.push({ venue: v.id, side, box: gb });
  };
  for (const v of venues) {
    const b = v.box;
    for (const band of bands) {
      if (!touch(b, band.box) || overlap(b, band.box)) continue;
      const k = cuts.get(band.id);
      if (band.axis === "x") {
        const lo = Math.max(b[0], band.box[0]);
        const hi = Math.min(b[2], band.box[2]);
        if (hi - lo < g + 1) continue;
        const want = band === nb && bridgeBox[0] >= lo && bridgeBox[2] <= hi && Math.abs(b[3] - band.box[1]) < 1e-6 ? bx : (lo + hi) / 2;
        const side = Math.abs(b[3] - band.box[1]) < 1e-6 ? "south" : "north";
        addGate(v, side, want);
        const cutSide = side === "south" ? "lo" : "hi";
        k[cutSide].push([want - g / 2, want + g / 2]);
        paving.push(box(want - g / 2, side === "south" ? b[3] : center(band.box, "x"), want + g / 2, side === "south" ? center(band.box, "x") : b[1]));
      } else {
        const lo = Math.max(b[1], band.box[1]);
        const hi = Math.min(b[3], band.box[3]);
        if (hi - lo < g + 1) continue;
        const want = (lo + hi) / 2;
        const side = Math.abs(b[2] - band.box[0]) < 1e-6 ? "east" : "west";
        addGate(v, side, want);
        const cutSide = side === "east" ? "lo" : "hi";
        k[cutSide].push([want - g / 2, want + g / 2]);
        paving.push(box(side === "east" ? b[2] : center(band.box, "y"), want - g / 2, side === "east" ? center(band.box, "y") : b[0], want + g / 2));
      }
    }
  }

  const obstacles = [];
  const vergeD = (pathW - station.paving) / 2;
  for (const b of bands) {
    const k = cuts.get(b.id);
    const span = along(b.box, b.axis);
    const [c0, c1] = across(b.box, b.axis);
    for (const sideKey of ["lo", "hi"]) {
      const d0 = sideKey === "lo" ? c0 : c1 - vergeD;
      const d1 = d0 + vergeD;
      const face = b.axis === "x" ? (sideKey === "lo" ? "south" : "north") : sideKey === "lo" ? "east" : "west";
      const runs = subtract(span, k[sideKey]);
      for (const run of runs) {
        const signed = k.signs[sideKey].some((s) => Math.abs(s[0] - run[1]) < 1e-6 || Math.abs(s[1] - run[0]) < 1e-6);
        let list = pieces(run, station.verge);
        if (signed && run[1] - run[0] > station.sign.size + station.verge.min) {
          const atEnd = k.signs[sideKey].some((s) => Math.abs(s[0] - run[1]) < 1e-6);
          const inner = atEnd ? [run[0], run[1] - station.sign.size] : [run[0] + station.sign.size, run[1]];
          list = pieces(inner, station.verge);
          const sign = atEnd ? { name: station.sign.name, from: run[1] - station.sign.size, to: run[1] } : { name: station.sign.name, from: run[0], to: run[0] + station.sign.size };
          list = atEnd ? [...list, sign] : [sign, ...list];
        }
        for (const p of list) obstacles.push({ name: p.name, box: b.axis === "x" ? box(p.from, d0, p.to, d1) : box(d0, p.from, d1, p.to), face });
      }
    }
  }

  const t = station.hull.wall;
  const inlays = plazas.map((p) => box(p[0] + station.inlay.inset, p[1] + station.inlay.inset, p[2] - station.inlay.inset, p[3] - station.inlay.inset));

  const walls = [];
  walls.push({ box: box(W, N, E, N + t), kind: "far", side: "top" });
  walls.push({ box: box(W, N + t, W + t, S), kind: "far", side: "left" });
  walls.push({ box: box(E - t, N + t, E, yN), kind: "near", side: "right" });
  walls.push({ box: box(W + t, S - t, xW, S), kind: "near", side: "bottom" });
  walls.push({ box: box(xW - t, yN, xW, S - t), kind: "near", side: "right" });
  walls.push({ box: box(xW, yN - t, bridgeBox[0], yN), kind: "near", side: "bottom" });
  walls.push({ box: box(bridgeBox[2], yN - t, E - t, yN), kind: "near", side: "bottom" });
  walls.push({ box: box(bridgeBox[0] - br.rail, yN, bridgeBox[0], -wallT), kind: "bridge", side: "left" });
  walls.push({ box: box(bridgeBox[2], yN, bridgeBox[2] + br.rail, -wallT), kind: "bridge", side: "right" });
  const hullLine = (side, b) => (side === "north" && Math.abs(b[1] - N) < 1e-6) || (side === "west" && Math.abs(b[0] - W) < 1e-6) || (side === "east" && Math.abs(b[2] - E) < 1e-6) || (side === "south" && Math.abs(b[3] - S) < 1e-6);
  const e = station.venue_edge;
  for (const v of venues) {
    const b = v.box;
    const sides = [
      ["north", box(b[0], b[1], b[2], b[1] + e), "x"],
      ["south", box(b[0], b[3] - e, b[2], b[3]), "x"],
      ["west", box(b[0], b[1] + e, b[0] + e, b[3] - e), "y"],
      ["east", box(b[2] - e, b[1] + e, b[2], b[3] - e), "y"],
    ];
    for (const [side, sb, axis] of sides) {
      if (hullLine(side, b)) continue;
      const mine = gates.filter((q) => q.venue === v.id && q.side === side).map((q) => (axis === "x" ? [q.box[0], q.box[2]] : [q.box[1], q.box[3]]));
      for (const [a0, a1] of subtract(axis === "x" ? [sb[0], sb[2]] : [sb[1], sb[3]], mine)) walls.push({ box: axis === "x" ? box(a0, sb[1], a1, sb[3]) : box(sb[0], a0, sb[2], a1), kind: "venue", side, venue: v.id });
    }
  }

  const items = [];
  const features = [];
  const service = [];
  const details = inlays.map((b) => ({ name: station.inlay.name, box: b }));
  for (const v of venues) {
    const recipe = RECIPES[v.id];
    if (!recipe) continue;
    const at = (b) => box(v.box[0] + b[0], v.box[1] + b[1], v.box[0] + b[2], v.box[1] + b[3]);
    const got = recipe(v, at, gates.filter((q) => q.venue === v.id));
    walls.push(...got.walls);
    obstacles.push(...got.obstacles);
    items.push(...got.items);
    details.push(...got.details);
    features.push(...got.features);
    service.push(...(got.service ?? []));
  }

  const L = station.lounge;
  const solids = [...obstacles.map((o) => o.box), ...items.map((i) => i.box), ...walls.map((w) => w.box)];
  const clearance = (p, own) => Math.min(...solids.filter((b) => b !== own).map((b) => Math.hypot(Math.max(b[0] - p[0], 0, p[0] - b[2]), Math.max(b[1] - p[1], 0, p[1] - b[3]))));
  for (const it of items) {
    if (!L.kinds.includes(it.item)) continue;
    const c = [(it.box[0] + it.box[2]) / 2, (it.box[1] + it.box[3]) / 2];
    const d = [it.stand[0] - c[0], it.stand[1] - c[1]];
    const n = Math.hypot(d[0], d[1]);
    const u = [d[0] / n, d[1] / n];
    const v = [-u[1], u[0]];
    const half = Math.abs(v[0]) * (it.box[2] - it.box[0]) / 2 + Math.abs(v[1]) * (it.box[3] - it.box[1]) / 2;
    const hip = [c[0] - u[0] * L.hip, c[1] - u[1] * L.hip];
    const sides = [1, -1].map((k) => [hip[0] + v[0] * k * (half + L.gap), hip[1] + v[1] * k * (half + L.gap)]);
    const score = sides.map((p) => clearance(p, it.box));
    const cam = sides.map((p) => (p[0] - hip[0]) * L.camera[0] + (p[1] - hip[1]) * L.camera[1]);
    const fits = score.map((v) => v >= L.clear);
    const pick = fits[0] !== fits[1] ? (fits[0] ? 0 : 1) : Math.abs(score[0] - score[1]) > 0.1 && !fits[0] ? (score[0] > score[1] ? 0 : 1) : cam[0] >= cam[1] ? 0 : 1;
    const s = sides[pick].map(r3);
    it.alt = { stand: s, pose: s, look: hip.map(r3) };
  }

  return {
    unit: "metre",
    note: "Generated by scripts/station.mjs from station-plan.json, plan.json and ev-yerlesimi.json. Same frame as the house: x right, y down. deck: station floor. bands: the wide paths. paving: walkable stone. plazas: paved crossings. walls.kind: far (tall glazed hull), near (cut parapet), bridge (glazed tube side), venue (low edge). obstacles.face: the side that looks onto the path.",
    path_w: pathW,
    site: site.map(r3),
    hull: box(W, N, E, S),
    house_block: H.map(r3),
    deck: [box(W, N, E, yN), box(W, yN, xW, S)],
    airlock: { door: doorBox, bridge: bridgeBox, x: bx },
    venues: venues.map(({ id, kind, box: b }) => ({ id, kind, box: b, gates: gates.filter((q) => q.venue === id).map((q) => ({ side: q.side, box: q.box })) })),
    bands: bands.map(({ id, axis, box: b }) => ({ id, axis, box: b })),
    paving,
    plazas,
    details,
    features,
    service,
    walls,
    obstacles,
    items,
  };
}

function main() {
  const layoutPath = path.join(WORLD, "layout/ev-yerlesimi.json");
  const layout = JSON.parse(fs.readFileSync(layoutPath, "utf8"));
  const plan = JSON.parse(fs.readFileSync(path.join(WORLD, "layout/plan.json"), "utf8"));
  const station = JSON.parse(fs.readFileSync(path.join(WORLD, "layout/station-plan.json"), "utf8"));
  const out = buildStation(layout, plan, station);
  const text = JSON.stringify(out, null, 1) + "\n";
  const target = path.join(WORLD, "layout/istasyon.json");
  if (process.argv.includes("--check")) {
    const now = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : "";
    if (now !== text) {
      console.error("istasyon.json is stale: run node scripts/station.mjs");
      process.exit(1);
    }
    return;
  }
  fs.writeFileSync(target, text);
  console.log(`station ${r3(out.hull[2] - out.hull[0])} x ${r3(Math.max(out.hull[3], out.site[3]) - out.hull[1])}, path ${out.path_w}, ${out.obstacles.length} obstacles, ${out.walls.length} walls`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
