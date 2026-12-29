#!/usr/bin/env node
// Builds layout/istasyon.json, the station around the house, from layout/station-plan.json and layout/ev-yerlesimi.json.
// Same frame as the house: metres, origin at the library's inner top-left corner, x right, y down (north is -y).
// Run `node scripts/station.mjs` after changing the plan, the house outline or a venue recipe; `--check` fails when the JSON is stale.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RECIPES } from "./venues/index.mjs";

const WORLD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EPS = 1e-6;
export const r3 = (v) => Math.round(v * 1000) / 1000 + 0;
const r2 = (v) => Math.round(v * 100) / 100 + 0;
export const box = (x0, y0, x1, y1) => [r3(Math.min(x0, x1)), r3(Math.min(y0, y1)), r3(Math.max(x0, x1)), r3(Math.max(y0, y1))];
const overlap = (p, q) => p[0] < q[2] - EPS && p[2] > q[0] + EPS && p[1] < q[3] - EPS && p[3] > q[1] + EPS;
const inside = (x, y, b) => x >= b[0] - EPS && x <= b[2] + EPS && y >= b[1] - EPS && y <= b[3] + EPS;

export function houseBounds(layout) {
  let b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const w of layout.walls) b = [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])];
  return b;
}

export function siteOf(layout, fraction) {
  const b = houseBounds(layout);
  const mx = (b[2] - b[0]) * fraction;
  const my = (b[3] - b[1]) * fraction;
  return [b[0] - mx, b[1] - my, b[2] + mx, b[3] + my];
}

function subtract(span, cuts) {
  const sorted = cuts.filter((c) => c[1] > span[0] + EPS && c[0] < span[1] - EPS).sort((p, q) => p[0] - q[0]);
  const out = [];
  let cursor = span[0];
  for (const [a, b] of sorted) {
    if (a > cursor + EPS) out.push([cursor, Math.min(a, span[1])]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < span[1] - EPS) out.push([cursor, span[1]]);
  return out;
}

export function buildStation(layout, plan, recipes = RECIPES) {
  const P = plan;
  const pathW = r2(P.path_corridors * P.corridor);
  const site = siteOf(layout, P.site_fraction);
  const [xW, yN, E, S] = site.map(r3);
  const cw = r3((E - xW - pathW) / 2);
  const hn = cw;
  const ww = r3(hn + (S - yN) - (E - xW));
  const wh = r3((S - yN - pathW) / 2);
  const yB = r3(yN - pathW);
  const N = r3(yB - hn);
  const xB = r3(xW - pathW);
  const W = r3(xB - ww);
  const hull = box(W, N, E, S);

  const venues = [];
  const add = (v, b) => venues.push({ id: v.id, kind: v.kind, box: b });
  add(P.north[0], box(xW, N, xW + cw, yB));
  add(P.north[1], box(xW + cw + pathW, N, E, yB));
  add(P.corner, box(W, N, xB, yB));
  add(P.west[0], box(W, yN, xB, yN + wh));
  add(P.west[1], box(W, yN + wh + pathW, xB, S));

  const bands = [
    { id: "kuzey", axis: "x", box: box(W, yB, E, yN) },
    { id: "bati", axis: "y", box: box(xB, N, xW, S) },
    { id: "kuzey-1", axis: "y", box: box(xW + cw, N, xW + cw + pathW, yB) },
    { id: "bati-1", axis: "x", box: box(W, yN + wh, xB, yN + wh + pathW) },
  ];
  const along = (b) => (b.axis === "x" ? [b.box[0], b.box[2]] : [b.box[1], b.box[3]]);
  const across = (b) => (b.axis === "x" ? [b.box[1], b.box[3]] : [b.box[0], b.box[2]]);
  const mid = (b) => (across(b)[0] + across(b)[1]) / 2;
  const half = P.paving / 2;
  const strip = (b, a0, a1, c0, c1) => (b.axis === "x" ? box(a0, c0, a1, c1) : box(c0, a0, c1, a1));

  // Airlock: a glazed bridge over the house deck from the corridor's north end to the north road.
  const rooms = layout.rooms;
  const left = rooms[P.bridge.between[0]];
  const right = rooms[P.bridge.between[1]];
  const bx = r3((left.x + left.w + right.x) / 2);
  const wallTop = houseBounds(layout)[1];
  const door = box(bx - P.bridge.door / 2, wallTop, bx + P.bridge.door / 2, 0);
  const bridge = box(bx - P.bridge.width / 2, yN, bx + P.bridge.width / 2, wallTop);

  // Gates: one per venue, centred on its road face; the café's sits straight across from the airlock.
  const gates = [];
  for (const v of venues) {
    const side = P.gates[v.id];
    const b = v.box;
    const centre = v.id === P.north[0].id ? bx : side === "south" || side === "north" ? (b[0] + b[2]) / 2 : (b[1] + b[3]) / 2;
    const g = P.gate / 2;
    const e = P.venue_edge;
    const gb = side === "south" ? box(centre - g, b[3] - e, centre + g, b[3]) : side === "north" ? box(centre - g, b[1], centre + g, b[1] + e) : side === "east" ? box(b[2] - e, centre - g, b[2], centre + g) : box(b[0], centre - g, b[0] + e, centre + g);
    gates.push({ venue: v.id, side, box: gb, centre: r3(centre) });
  }

  const paving = [];
  const plazas = [];
  const details = [];
  const obstacles = [];
  const features = [];
  const lights = [];
  const walls = [];
  const put = (name, b, face, extra = {}) => obstacles.push({ name, box: b, face, ...extra });

  for (const b of bands) paving.push(strip(b, ...along(b), mid(b) - half, mid(b) + half));

  // Junctions. Both roads run through a crossing; a road that ends on another one only opens its paving there.
  const cutsOf = new Map(bands.map((b) => [b.id, { lo: [], hi: [] }]));
  // Where a verge run stops at a junction, and what kind of corner it is: the landscape marks each one.
  const edgesOf = new Map(bands.map((b) => [b.id, { lo: [], hi: [] }]));
  const edge = (id, side, at, kind, corner) => edgesOf.get(id)[side].push({ at: r3(at), kind, corner });
  const crossing = [];
  for (const a of bands.filter((b) => b.axis === "x"))
    for (const c of bands.filter((b) => b.axis === "y")) {
      const sq = box(c.box[0], a.box[1], c.box[2], a.box[3]);
      const meets = a.box[0] <= c.box[2] + EPS && a.box[2] >= c.box[0] - EPS && c.box[1] <= a.box[3] + EPS && c.box[3] >= a.box[1] - EPS;
      if (!meets) continue;
      const aRuns = a.box[0] < sq[0] - EPS && a.box[2] > sq[2] + EPS;
      const cRuns = c.box[1] < sq[1] - EPS && c.box[3] > sq[3] + EPS;
      if (!aRuns && !cRuns) continue;
      if (aRuns && cRuns) {
        plazas.push(sq);
        crossing.push({ id: `${a.id}+${c.id}`, box: sq });
        for (const k of ["lo", "hi"]) {
          cutsOf.get(a.id)[k].push([sq[0], sq[2]]);
          cutsOf.get(c.id)[k].push([sq[1], sq[3]]);
          const ns = k === "lo" ? "N" : "S";
          const we = k === "lo" ? "W" : "E";
          edge(a.id, k, sq[0], "crossing", `${ns}W`);
          edge(a.id, k, sq[2], "crossing", `${ns}E`);
          edge(c.id, k, sq[1], "crossing", `N${we}`);
          edge(c.id, k, sq[3], "crossing", `S${we}`);
        }
        continue;
      }
      // Tee: the ending road (`end`) meets the through road (`run`) on one side.
      const [run, end] = aRuns ? [a, c] : [c, a];
      const ec = mid(end);
      const fromLo = end.axis === "y" ? end.box[1] < sq[1] - EPS : end.box[0] < sq[0] - EPS;
      cutsOf.get(run.id)[fromLo ? "lo" : "hi"].push([ec - half, ec + half]);
      edge(run.id, fromLo ? "lo" : "hi", ec - half, "tee-run");
      edge(run.id, fromLo ? "lo" : "hi", ec + half, "tee-run");
      const meet = fromLo ? (end.axis === "y" ? end.box[3] : end.box[2]) : end.axis === "y" ? end.box[1] : end.box[0];
      for (const k of ["lo", "hi"]) edge(end.id, k, meet, "tee-end");
      const rc = mid(run);
      const near = fromLo ? [across(run)[0], rc - half] : [rc + half, across(run)[1]];
      paving.push(run.axis === "x" ? box(ec - half, near[0], ec + half, near[1]) : box(near[0], ec - half, near[1], ec + half));
      // Terminating vista on the far verge, straight down the ending road.
      const far = fromLo ? [rc + half, across(run)[1] - P.parapet] : [across(run)[0], rc - half];
      const key = end.axis === "y" ? "tee-north" : "tee-west";
      const f = P.features[key];
      const fb = run.axis === "x" ? box(ec - f.size, far[0], ec + f.size, far[1]) : box(far[0], ec - f.size, far[1], ec + f.size);
      cutsOf.get(run.id)[fromLo ? "hi" : "lo"].push(run.axis === "x" ? [fb[0], fb[2]] : [fb[1], fb[3]]);
      put(f.name, fb, run.axis === "x" ? (fromLo ? "north" : "south") : fromLo ? "west" : "east", { junction: `${run.id}+${end.id}` });
      lights.push({ at: [r3((fb[0] + fb[2]) / 2), r3((fb[1] + fb[3]) / 2)], height: 1.2, kind: "feature" });
    }
  for (const c of crossing) {
    const f = P.features.cross;
    const cx = (c.box[0] + c.box[2]) / 2;
    const cy = (c.box[1] + c.box[3]) / 2;
    put(f.name, box(cx - f.size / 2, cy - f.size / 2, cx + f.size / 2, cy + f.size / 2), "south", { junction: c.id });
    details.push({ name: P.inlay.name, box: box(c.box[0] + P.inlay.ring, c.box[1] + P.inlay.ring, c.box[2] - P.inlay.ring, c.box[3] - P.inlay.ring) });
    lights.push({ at: [r3(cx), r3(cy)], height: 0.6, kind: "feature" });
  }

  // Which side of a band's edge a verge run looks onto: a venue, the house deck or nothing.
  const beyond = (b, side, a) => {
    const [c0, c1] = across(b);
    const off = side === "lo" ? c0 - 0.05 : c1 + 0.05;
    const [x, y] = b.axis === "x" ? [a, off] : [off, a];
    const v = venues.find((q) => inside(x, y, q.box));
    if (v) return { kind: "venue", venue: v.id };
    if (inside(x, y, site)) return { kind: "house" };
    return { kind: "none" };
  };
  const faceOf = (b, side) => (b.axis === "x" ? (side === "lo" ? "north" : "south") : side === "lo" ? "west" : "east");
  const flip = { north: "south", south: "north", east: "west", west: "east" };

  // The airlock landing and the gates open the verges; each opening is flanked with intent.
  const openings = new Map(bands.map((b) => [b.id, { lo: [], hi: [] }]));
  const kz = bands[0];
  // The landing opens a little wider than the bridge, so the airlock's outer door frame stands on paving, clear of the beds.
  const landing = [bridge[0] - P.bridge.clear, bridge[2] + P.bridge.clear];
  openings.get(kz.id).hi.push({ span: landing, kind: "landing" });
  paving.push(box(landing[0], mid(kz) + half, landing[1], yN));
  details.push({ name: P.welcome.name, box: box(bridge[0], mid(kz) - half, bridge[2], mid(kz) + half) });
  for (const g of gates) {
    const v = venues.find((q) => q.id === g.venue);
    const b = v.box;
    const band = bands.find((q) => {
      if (g.side === "south") return q.axis === "x" && Math.abs(q.box[1] - b[3]) < EPS && q.box[0] <= g.box[0] + EPS && q.box[2] >= g.box[2] - EPS;
      if (g.side === "north") return q.axis === "x" && Math.abs(q.box[3] - b[1]) < EPS && q.box[0] <= g.box[0] + EPS && q.box[2] >= g.box[2] - EPS;
      if (g.side === "east") return q.axis === "y" && Math.abs(q.box[0] - b[2]) < EPS && q.box[1] <= g.box[1] + EPS && q.box[3] >= g.box[3] - EPS;
      return q.axis === "y" && Math.abs(q.box[2] - b[0]) < EPS && q.box[1] <= g.box[1] + EPS && q.box[3] >= g.box[3] - EPS;
    });
    if (!band) throw new Error(`gate of ${g.venue} (${g.side} ${g.box}) does not face a road`);
    const side = g.side === "south" || g.side === "east" ? "lo" : "hi";
    const span = band.axis === "x" ? [g.box[0], g.box[2]] : [g.box[1], g.box[3]];
    openings.get(band.id)[side].push({ span, kind: "gate", venue: g.venue });
    const rc = mid(band);
    const [c0, c1] = across(band);
    const reach = side === "lo" ? [c0, rc - half] : [rc + half, c1];
    // The threshold across the verge: paved between two clipped hedge blocks that frame the gate.
    const t = P.threshold;
    const inner = [span[0] + t.len, span[1] - t.len];
    paving.push(band.axis === "x" ? box(inner[0], reach[0], inner[1], reach[1]) : box(reach[0], inner[0], reach[1], inner[1]));
    for (const [a0, a1] of [
      [span[0], inner[0]],
      [inner[1], span[1]],
    ])
      put(t.name, band.axis === "x" ? box(a0, reach[0], a1, reach[1]) : box(reach[0], a0, reach[1], a1), side === "lo" ? (band.axis === "x" ? "south" : "east") : band.axis === "x" ? "north" : "west", { venue: g.venue });
    g.band = band.id;
  }

  // Verges: the streetscape. Lamps on one 7.2 m rhythm shared by both sides; each opening flanked with intent; each run
  // end marked by its corner (crossing, tee mouth, road end); every gap between them takes the next bay of its street.
  const LS = P.landscape;
  const promenade = (() => {
    const pb = bands.find((q) => q.id === LS.promenade.band);
    const i0 = pb.axis === "x" ? 0 : 1;
    const [ra, rc] = LS.promenade.between.map((id) => bands.find((q) => q.id === id)).map((q) => [q.box[i0], q.box[i0 + 2]]);
    return { band: pb.id, span: ra[1] < rc[0] ? [ra[1], rc[0]] : [rc[1], ra[0]] };
  })();
  const streetOf = (b, what, a) => {
    const promo = b.id === promenade.band && a > promenade.span[0] - EPS && a < promenade.span[1] + EPS;
    if (what.kind === "house") return promo ? "avenue" : "garden";
    return promo ? "promenade" : "meadow";
  };
  const counters = new Map();
  const tick = (key, start = 0) => {
    const k = counters.get(key) ?? start;
    counters.set(key, k + 1);
    return k;
  };
  const schemeFor = (street, what, key) => {
    if (street === "meadow" && what.venue) {
      const list = LS.venue_schemes[what.venue];
      return list[tick(`scheme:${key}`) % list.length];
    }
    return LS.schemes[tick(`scheme:${street}`) % LS.schemes.length];
  };
  const legacy = new Set([LS.gate.sign.name, LS.gate.rack.name, LS.landing.sign.name]);
  const specimen = (species, len = LS.end.len) => ({ name: `istasyon ornek agaci:${species}`, len });
  // One bay: the street's next recipe whose flexible beds still get a useful length; a single bed when none fits.
  const bay = (gap, street, key, scheme) => {
    const len = gap[1] - gap[0];
    const recipes = LS.streets[street];
    const k = tick(`bay:${key}`, recipes.length > 1 ? (key.length * 7) % recipes.length : 0);
    const lay = (list) => {
      const fixed = list.reduce((s, q) => s + q.len, 0);
      const flex = list.filter((q) => q.len === 0).length;
      const share = flex ? (len - fixed) / flex : 0;
      if (flex ? share < LS.flex : Math.abs(len - fixed) > EPS) return null;
      let at = gap[0];
      return list.map((q) => {
        const l = q.len || share;
        const out = { name: q.name.replace("{scheme}", scheme()), from: at, to: at + l };
        at += l;
        return out;
      });
    };
    for (let t = 0; t < recipes.length; t++) {
      const got = lay(recipes[(k + t) % recipes.length]);
      if (got) return got;
    }
    const flexName = recipes[0].find((q) => q.len === 0).name;
    return [{ name: flexName.replace("{scheme}", scheme()), from: gap[0], to: gap[1] }];
  };
  const fill = (gap, street, key, scheme) => {
    const len = gap[1] - gap[0];
    if (len < EPS) return [];
    const parts = len > LS.split ? Math.ceil(len / (LS.step - LS.lamp.len)) : 1;
    const out = [];
    for (let k = 0; k < parts; k++) out.push(...bay([gap[0] + (len * k) / parts, gap[0] + (len * (k + 1)) / parts], street, key, scheme));
    return out;
  };
  for (const b of bands) {
    const [s0, s1] = along(b);
    const [c0, c1] = across(b);
    const rc = mid(b);
    const hullAt = (a) => Math.abs(a - (b.axis === "x" ? W : N)) < EPS || Math.abs(a - (b.axis === "x" ? E : S)) < EPS;
    const lo0 = hullAt(s0) ? s0 + P.hull : s0;
    const hi0 = hullAt(s1) ? s1 - P.hull : s1;
    for (const side of ["lo", "hi"]) {
      const face = faceOf(b, side);
      const runs = subtract([lo0, hi0], cutsOf.get(b.id)[side]);
      for (const run of runs) {
        const centre = (run[0] + run[1]) / 2;
        const what = beyond(b, side, centre);
        const street = streetOf(b, what, centre);
        const key = `${street}:${b.id}:${side}:${what.venue ?? what.kind}`;
        const scheme = () => schemeFor(street, what, key);
        const depth = side === "lo" ? [c0, rc - half] : [rc + half, c1 - (what.kind === "house" ? P.parapet : 0)];
        // Planting faces the road (low at the front, tall at the back); signs and racks keep the side they always had.
        const towardRoad = flip[face];
        const piece = (name, a0, a1, extra = {}) => put(name, b.axis === "x" ? box(a0, depth[0], a1, depth[1]) : box(depth[0], a0, depth[1], a1), legacy.has(name.split(":")[0]) ? (what.kind === "house" ? flip[face] : face) : towardRoad, extra);
        const fixed = [];
        const at = (name, from, to, extra = {}) => fixed.push({ name, from, to, extra });
        // A stone end curb where the planted verge meets paving: the beds themselves only curb their long sides.
        const cap = (a, dir) => {
          const [a0, a1] = dir > 0 ? [a, a + LS.cap] : [a - LS.cap, a];
          at(null, a0, a1);
          walls.push({ box: b.axis === "x" ? box(a0, depth[0], a1, depth[1]) : box(depth[0], a0, depth[1], a1), kind: "verge", side: towardRoad });
        };
        for (const o of openings.get(b.id)[side]) {
          if (o.span[1] <= run[0] + EPS || o.span[0] >= run[1] - EPS) continue;
          at(null, o.span[0], o.span[1]);
          if (o.kind === "landing") {
            const { sign, water } = LS.landing;
            const l0 = o.span[0] - LS.cap;
            const l1 = o.span[1] + LS.cap;
            cap(o.span[0], -1);
            cap(o.span[1], 1);
            at(water.name, l0 - water.len, l0);
            at(LS.lamp.name, l0 - water.len - LS.lamp.len, l0 - water.len);
            at(sign.name, l0 - water.len - LS.lamp.len - sign.len, l0 - water.len - LS.lamp.len);
            at(water.name, l1, l1 + water.len);
            at(LS.lamp.name, l1 + water.len, l1 + water.len + LS.lamp.len);
            continue;
          }
          const { sign, rack } = LS.gate;
          const [t0, t1] = LS.gate.trees[o.venue] ?? [null, null];
          at(`${sign.name}:${o.venue}`, o.span[0] - sign.len, o.span[0], { venue: o.venue });
          at(rack.name, o.span[1], o.span[1] + rack.len);
          if (t0) at(specimen(t0).name, o.span[0] - sign.len - LS.gate.tree, o.span[0] - sign.len);
          if (t1) at(specimen(t1).name, o.span[1] + rack.len, o.span[1] + rack.len + LS.gate.tree);
        }
        // Run ends: the crossing's corners, a side road's mouth, the road's end at the hull.
        const ends = [
          [run[0], 1],
          [run[1], -1],
        ];
        for (const [a, dir] of ends) {
          if (fixed.some((f) => f.from < a + EPS && f.to > a - EPS)) continue;
          let p = null;
          let from = a;
          const e = edgesOf.get(b.id)[side].find((q) => Math.abs(q.at - a) < 1e-3);
          if (e) {
            cap(a, dir);
            from = a + dir * LS.cap;
          }
          if (e?.kind === "crossing") p = LS.crossing[e.corner][b.id];
          else if (e?.kind === "tee-run") p = LS.tee.run;
          else if (e?.kind === "tee-end") p = LS.tee.end;
          else if (hullAt(a - dir * P.hull)) {
            const species = (LS.ends[`${b.id}:${dir > 0 ? "start" : "end"}`] ?? [null, null])[side === "lo" ? 0 : 1];
            p = species ? specimen(species) : LS.end.other;
          }
          if (!p || run[1] - run[0] < p.len * 2 + LS.flex) continue;
          const name = p.name.replace("{scheme}", scheme());
          if (dir > 0) at(name, from, from + p.len);
          else at(name, from - p.len, from);
        }
        const taken = (a0, a1) => fixed.some((f) => f.from < a1 - EPS && f.to > a0 + EPS);
        for (let k = 0; ; k++) {
          const c = s0 + LS.step / 2 + k * LS.step;
          if (c > run[1]) break;
          const a0 = c - LS.lamp.len / 2;
          const a1 = c + LS.lamp.len / 2;
          if (a0 < run[0] + LS.min || a1 > run[1] - LS.min || taken(a0 - LS.min, a1 + LS.min)) continue;
          at(LS.lamp.name, a0, a1);
        }
        fixed.sort((p, q) => p.from - q.from);
        let cursor = run[0];
        const list = [];
        for (const f of fixed) {
          const from = Math.max(f.from, run[0]);
          const to = Math.min(f.to, run[1]);
          if (from > cursor + EPS) list.push(...fill([cursor, from], street, key, scheme));
          if (f.name && to > from + EPS) list.push({ name: f.name, from, to, extra: f.extra });
          cursor = Math.max(cursor, to);
        }
        if (run[1] > cursor + EPS) list.push(...fill([cursor, run[1]], street, key, scheme));
        const merged = [];
        for (const p of list) {
          const prev = merged[merged.length - 1];
          if (p.to - p.from < LS.min && prev && prev.name !== LS.lamp.name && !legacy.has(prev.name.split(":")[0])) prev.to = p.to;
          else merged.push({ ...p });
        }
        for (const p of merged) {
          piece(p.name, p.from, p.to, p.extra ?? {});
          const lc = (p.from + p.to) / 2;
          const dc = (depth[0] + depth[1]) / 2;
          const spot = b.axis === "x" ? [r3(lc), r3(dc)] : [r3(dc), r3(lc)];
          const glow = LS.lights[p.name.split(":")[0]];
          if (glow) lights.push({ at: spot, height: glow.height, kind: glow.kind });
        }
      }
    }
    // Dead ends at the hull: a bench that looks out through the glass, between two tall planters.
    for (const end of [s0, s1]) {
      if (!hullAt(end)) continue;
      const inward = end === s0 ? 1 : -1;
      const wallFace = end + inward * P.hull;
      const a0 = Math.min(wallFace, wallFace + inward * P.viewpoint.depth);
      const a1 = Math.max(wallFace, wallFace + inward * P.viewpoint.depth);
      const face = b.axis === "x" ? (inward > 0 ? "west" : "east") : inward > 0 ? "north" : "south";
      put(P.viewpoint.name, strip(b, a0, a1, rc - half, rc + half), face, { view: true });
      lights.push({ at: b.axis === "x" ? [r3((a0 + a1) / 2), r3(rc)] : [r3(rc), r3((a0 + a1) / 2)], height: 0.5, kind: "feature" });
    }
  }

  // Hull, parapets, the bridge and the venue kerbs.
  const t = P.hull;
  walls.push({ box: box(W, N, E, N + t), kind: "far", side: "top" });
  walls.push({ box: box(W, N + t, W + t, S), kind: "far", side: "left" });
  walls.push({ box: box(E - t, N + t, E, yN), kind: "near", side: "right" });
  walls.push({ box: box(W + t, S - t, xW, S), kind: "near", side: "bottom" });
  walls.push({ box: box(xW - P.parapet, yN, xW, S - t), kind: "parapet", side: "right" });
  walls.push({ box: box(xW, yN - P.parapet, bridge[0] - P.bridge.rail, yN), kind: "parapet", side: "bottom" });
  walls.push({ box: box(bridge[2] + P.bridge.rail, yN - P.parapet, E - t, yN), kind: "parapet", side: "bottom" });
  walls.push({ box: box(bridge[0] - P.bridge.rail, yN - P.parapet, bridge[0], wallTop), kind: "bridge", side: "left" });
  walls.push({ box: box(bridge[2], yN - P.parapet, bridge[2] + P.bridge.rail, wallTop), kind: "bridge", side: "right" });
  const onHull = (side, b) => (side === "north" && Math.abs(b[1] - N) < EPS) || (side === "west" && Math.abs(b[0] - W) < EPS) || (side === "east" && Math.abs(b[2] - E) < EPS) || (side === "south" && Math.abs(b[3] - S) < EPS);
  const e = P.venue_edge;
  for (const v of venues) {
    const b = v.box;
    // Kerbs stop at the hull wall instead of running into it.
    const k0 = onHull("west", b) ? b[0] + t : b[0];
    const k1 = onHull("east", b) ? b[2] - t : b[2];
    const sides = [
      ["north", box(k0, b[1], k1, b[1] + e), "x"],
      ["south", box(k0, b[3] - e, k1, b[3]), "x"],
      ["west", box(b[0], b[1] + e, b[0] + e, b[3] - e), "y"],
      ["east", box(b[2] - e, b[1] + e, b[2], b[3] - e), "y"],
    ];
    for (const [side, sb, axis] of sides) {
      if (onHull(side, b)) continue;
      const mine = gates.filter((q) => q.venue === v.id && q.side === side).map((q) => (axis === "x" ? [q.box[0], q.box[2]] : [q.box[1], q.box[3]]));
      for (const [a0, a1] of subtract(axis === "x" ? [sb[0], sb[2]] : [sb[1], sb[3]], mine)) walls.push({ box: axis === "x" ? box(a0, sb[1], a1, sb[3]) : box(sb[0], a0, sb[2], a1), kind: "venue", side, venue: v.id });
    }
  }

  // Venue recipes, and the "coming soon" shell for what no recipe fills yet.
  const items = [];
  const service = [];
  const out = [];
  for (const v of venues) {
    const b = v.box;
    const gateList = gates.filter((g) => g.venue === v.id).map((g) => ({ side: g.side, box: g.box }));
    const at = (lb) => box(b[0] + lb[0], b[1] + lb[1], b[0] + lb[2], b[1] + lb[3]);
    const recipe = recipes[v.id];
    const got = recipe ? recipe({ id: v.id, kind: v.kind, box: b, size: [r3(b[2] - b[0]), r3(b[3] - b[1])], gates: gateList }, at) : null;
    const sections = got?.sections?.map((s) => ({ id: s.id, box: s.box.map(r3), pending: !!s.pending })) ?? [];
    for (const w of got?.walls ?? []) walls.push({ ...w, box: w.box.map(r3), venue: v.id });
    for (const o of got?.obstacles ?? []) obstacles.push({ ...o, box: o.box.map(r3), venue: v.id });
    for (const i of got?.items ?? []) items.push({ ...i, room: i.room ?? v.id });
    for (const d of got?.details ?? []) details.push({ ...d, box: d.box.map(r3), venue: v.id });
    for (const f of got?.features ?? []) features.push({ ...f, box: f.box.map(r3), venue: v.id });
    for (const l of got?.lights ?? []) lights.push({ ...l, venue: v.id });
    for (const s of got?.service ?? []) service.push({ ...s, venue: v.id });
    const soon = got ? sections.filter((s) => s.pending).map((s) => s.box) : [box(b[0] + (onHull("west", b) ? t : e), b[1] + (onHull("north", b) ? t : e), b[2] - (onHull("east", b) ? t : e), b[3] - (onHull("south", b) ? t : e))];
    for (const sb of soon) {
      const cx = (sb[0] + sb[2]) / 2;
      const cy = (sb[1] + sb[3]) / 2;
      const I = P.soon.island;
      const isl = Math.min(I.size, (sb[2] - sb[0]) * 0.4, (sb[3] - sb[1]) * 0.4);
      const face = { south: "south", north: "north", east: "east", west: "west" }[P.gates[v.id]];
      put(`${I.name}:${v.id}`, box(cx - isl / 2, cy - isl / 2, cx + isl / 2, cy + isl / 2), face, { venue: v.id, soon: true });
      lights.push({ at: [r3(cx), r3(cy)], height: 2.6, kind: "soon", venue: v.id });
      // A garden room around the island: four two-sided beds with open corners, each with a lamp at its middle and
      // stone end curbs, in the venue's colours.
      const F = P.soon.frame;
      const gap = Math.max(F.min_gap, Math.min(F.gap, ((Math.min(sb[2] - sb[0], sb[3] - sb[1]) * F.reach - isl) / 2 - F.depth)));
      const near = isl / 2 + gap;
      const far = near + F.depth;
      const schemes = P.landscape.venue_schemes[v.id] ?? P.landscape.schemes;
      const lamp = P.landscape.lamp;
      [
        ["x", cy - far, cy - near, "south"],
        ["x", cy + near, cy + far, "north"],
        ["y", cx - far, cx - near, "east"],
        ["y", cx + near, cx + far, "west"],
      ].forEach(([axis, c0, c1, side], k) => {
        const [a0, a1] = axis === "x" ? [cx - near, cx + near] : [cy - near, cy + near];
        const at = (p0, p1) => (axis === "x" ? box(p0, c0, p1, c1) : box(c0, p0, c1, p1));
        const m = (a0 + a1) / 2;
        const cap = P.landscape.cap;
        walls.push({ box: at(a0, a0 + cap), kind: "verge", side, venue: v.id });
        walls.push({ box: at(a1 - cap, a1), kind: "verge", side, venue: v.id });
        const scheme = schemes[k % schemes.length];
        put(F.bed.replace("{scheme}", scheme), at(a0 + cap, m - lamp.len / 2), side, { venue: v.id, soon: true });
        put(lamp.name, at(m - lamp.len / 2, m + lamp.len / 2), side, { venue: v.id, soon: true });
        put(F.bed.replace("{scheme}", schemes[(k + 1) % schemes.length]), at(m + lamp.len / 2, a1 - cap), side, { venue: v.id, soon: true });
        const lc = (c0 + c1) / 2;
        lights.push({ at: axis === "x" ? [r3(m), r3(lc)] : [r3(lc), r3(m)], height: 3.4, kind: "lamp", venue: v.id });
      });
    }
    out.push({ id: v.id, kind: v.kind, box: b, gates: gateList, sections, pending: !got, soon });
  }

  const ids = new Set(layout.items.map((i) => i.id));
  for (const i of items) {
    if (ids.has(i.id)) throw new Error(`station item id ${i.id} is already used`);
    ids.add(i.id);
  }
  for (const o of [...obstacles, ...walls, ...items]) if (!(o.box[0] >= hull[0] - EPS && o.box[2] <= hull[2] + EPS && o.box[1] >= hull[1] - EPS && o.box[3] <= hull[3] + EPS)) throw new Error(`${o.name ?? o.kind ?? o.id} ${o.box} leaves the station`);

  return {
    unit: "metre",
    note: "Generated by scripts/station.mjs from station-plan.json and ev-yerlesimi.json; do not edit by hand. Same frame as the house: x right, y down. hull: the whole station; house_block: the house with its outer deck, never cut. deck: the station floor. bands: the roads. paving: walkable stone. plazas: paved crossings. walls.kind: far (tall glazed hull), near (low hull edge), parapet (glass rail over the house deck), bridge (airlock tube side), venue (planted kerb). obstacles.face: the side a piece looks onto. lights: where night light falls.",
    path_w: pathW,
    paving_w: P.paving,
    site: site.map(r3),
    hull,
    house_block: site.map(r3),
    deck: [box(W, N, E, yN), box(W, yN, xW, S)],
    airlock: { door, bridge, outer: box(bridge[0], yN - P.parapet, bridge[2], yN), x: bx },
    venues: out,
    bands,
    paving,
    plazas,
    details,
    walls,
    obstacles,
    items,
    features,
    lights,
    service,
  };
}

export function stationText(world = WORLD) {
  const layout = JSON.parse(fs.readFileSync(path.join(world, "layout/ev-yerlesimi.json"), "utf8"));
  const plan = JSON.parse(fs.readFileSync(path.join(world, "layout/station-plan.json"), "utf8"));
  return JSON.stringify(buildStation(layout, plan), null, 1) + "\n";
}

function main() {
  const text = stationText();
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
  const out = JSON.parse(text);
  console.log(`station ${r3(out.hull[2] - out.hull[0])} x ${r3(out.hull[3] - out.hull[1])}, road ${out.path_w}, ${out.obstacles.length} pieces, ${out.walls.length} walls, ${out.lights.length} lights`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
