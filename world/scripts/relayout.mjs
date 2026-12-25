#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WORLD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const out = { layout: path.join(WORLD, "layout/ev-yerlesimi.json"), plan: path.join(WORLD, "layout/plan.json"), write: false, report: null, svg: null, code: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--write") out.write = true;
    else if (a === "--no-code") out.code = false;
    else if (a === "--layout") out.layout = argv[++i];
    else if (a === "--plan") out.plan = argv[++i];
    else if (a === "--out") out.out = argv[++i];
    else if (a === "--report") out.report = argv[++i];
    else if (a === "--svg") out.svg = argv[++i];
    else if (a === "--root") out.root = argv[++i];
    else throw new Error(`unknown argument ${a}`);
  }
  out.root ??= WORLD;
  return out;
}

const r3 = (v) => Math.round((v + 0) * 1000) / 1000 + 0;
const r2 = (v) => Math.round((v + 0) * 100) / 100 + 0;
const EPS = 1e-6;
const center = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
const overlaps = (a, b, m = 0) => a[0] < b[2] + m - EPS && a[2] > b[0] - m + EPS && a[1] < b[3] + m - EPS && a[3] > b[1] - m + EPS;
const contains = (b, p, m = 0) => p[0] >= b[0] - m && p[0] <= b[2] + m && p[1] >= b[1] - m && p[1] <= b[3] + m;
const grow = (b, m) => [b[0] - m, b[1] - m, b[2] + m, b[3] + m];
const union = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const shiftBox = (b, dx, dy) => [r3(b[0] + dx), r3(b[1] + dy), r3(b[2] + dx), r3(b[3] + dy)];
const shiftPt = (p, dx, dy) => [r3(p[0] + dx), r3(p[1] + dy)];
const boxOf = (c) => [c.x, c.y, r2(c.x + c.w), r2(c.y + c.h)];
const SIDE_TR = { top: "üst", bottom: "alt", left: "sol", right: "sağ" };
const TR_SIDE = { üst: "top", alt: "bottom", sol: "left", sağ: "right" };

function layPlan(plan) {
  const C = plan.corridor;
  const fixedWidth = (row) => {
    const f = row.cells.filter((c) => c.w);
    return f.reduce((s, c) => s + c.w, 0) + C * (f.length - 1);
  };
  const W = r2(Math.max(...plan.rows.map(fixedWidth)));
  const cells = [];
  const rows = [];
  let y = 0;
  plan.rows.forEach((row, k) => {
    const fixed = row.cells.reduce((s, c) => s + (c.w ?? 0), 0);
    const flex = row.cells.filter((c) => !c.w).length;
    const fw = flex ? (W - fixed - C * (row.cells.length - 1)) / flex : 0;
    let x = 0;
    const list = [];
    row.cells.forEach((c, i) => {
      const w = c.w ?? fw;
      const kind = c.room ? "room" : c.court ? "court" : "slot";
      const id = c.room ?? c.court ?? c.slot;
      const x0 = r2(x);
      const x1 = i === row.cells.length - 1 ? W : r2(x + w);
      const cell = { id, kind, row: k, col: i, box: [x0, r2(y), x1, r2(y + row.depth)] };
      cells.push(cell);
      list.push(cell);
      x += w + C;
    });
    rows.push({ k, y0: r2(y), y1: r2(y + row.depth), cells: list });
    y += row.depth + C;
  });
  return { W, D: r2(y - C), cells, rows, byId: Object.fromEntries(cells.map((c) => [c.id, c])) };
}

function oldGeometry(house, plan) {
  const T = plan.wall;
  const C = plan.corridor;
  const rooms = Object.entries(house.rooms).map(([id, r]) => ({ id, kind: "room", box: boxOf(r) }));
  const ys = [...new Set(rooms.map((r) => r.box[1]))].sort((a, b) => a - b);
  const rows = ys.map((y0, k) => {
    const list = rooms.filter((r) => r.box[1] === y0).sort((a, b) => a.box[0] - b.box[0]);
    return { k, y0, y1: Math.max(...list.map((r) => r.box[3])), cells: list };
  });
  const courtId = plan.rows.flatMap((r) => r.cells).find((c) => c.court)?.court;
  const courts = [];
  const next = layPlan(plan);
  const settled = rooms.every((r) => next.byId[r.id] && next.byId[r.id].box.every((v, i) => Math.abs(v - r.box[i]) < EPS));
  for (const row of rows) {
    const first = row.cells[0];
    if (first.box[0] > C + 2 * T + 1) {
      const x1 = settled ? next.byId[courtId].box[2] : r2(first.box[0] - C - 2 * T);
      const court = { id: courtId, kind: "court", box: [0, row.y0, x1, row.y1] };
      courts.push(court);
      row.cells.unshift(court);
    }
  }
  if (courts.length > 1) throw new Error("more than one court in the old layout");
  const walls = house.walls.map((w) => w.box);
  const W = Math.max(...walls.map((b) => b[2])) - T;
  const D = Math.max(...walls.map((b) => b[3])) - T;
  return { rooms, rows, cells: [...rooms, ...courts], W: r2(W), D: r2(D) };
}

function moveItem(it, dx, dy) {
  it.box = shiftBox(it.box, dx, dy);
  for (const k of ["stand", "look", "pose", "pose_look"]) if (it[k]) it[k] = shiftPt(it[k], dx, dy);
  if (it.alt) for (const k of Object.keys(it.alt)) it.alt[k] = shiftPt(it.alt[k], dx, dy);
}

function footprint(o, radius) {
  let b = o.box;
  if (o.stand) for (const k of ["stand", "pose"]) b = union(b, grow([o[k][0], o[k][1], o[k][0], o[k][1]], radius));
  return b;
}

export function relayout(input, plan, opts = {}) {
  const house = structuredClone(input);
  const T = plan.wall;
  const A = plan.anchor;
  const next = layPlan(plan);
  const old = oldGeometry(house, plan);
  const notes = { moved: {}, leftovers: [], stripped: [], restored: [], added: [], dropped: [], windows: [] };
  const delta = {};
  for (const c of old.cells) {
    const n = next.byId[c.id];
    if (!n) throw new Error(`room ${c.id} is not in the plan`);
    if (c.kind === "court") {
      const [ox, oy] = center(c.box);
      const [nx, ny] = center(n.box);
      delta[c.id] = [r2(nx - ox), r2(ny - oy)];
    } else delta[c.id] = [r2(n.box[0] - c.box[0]), r2(n.box[1] - c.box[1])];
    const ow = c.box[2] - c.box[0];
    const nw = n.box[2] - n.box[0];
    if (c.kind === "room" && nw < ow - EPS) throw new Error(`room ${c.id} would shrink`);
    if (c.kind === "room" && (n.box[3] - n.box[1]) < (c.box[3] - c.box[1]) - EPS) throw new Error(`room ${c.id} would shrink`);
  }

  const ownerOf = (b) => {
    const p = center(b);
    for (const c of old.cells) if (contains(c.box, p)) return c.id;
    for (const c of old.cells) if (c.kind === "room" && contains(c.box, p, T)) return c.id;
    return null;
  };

  const generatedDecor = new Set(Object.values(plan.decor.pieces).map((p) => p.name));
  const courtKinds = new Set(plan.court.kinds);
  const slots = next.cells.filter((c) => c.kind === "slot");
  const inSlot = (b) => slots.find((s) => contains(s.box, center(b)));
  house.obstacles = house.obstacles.filter((o) => {
    if (generatedDecor.has(o.name) && !ownerOf(o.box)) {
      notes.stripped.push(o.name);
      return false;
    }
    if (courtKinds.has(o.name) && inSlot(o.box) && !ownerOf(o.box)) {
      notes.stripped.push(o.name);
      return false;
    }
    return true;
  });
  house.items = house.items.filter((i) => {
    if (i.item === plan.court.bench.item && inSlot(i.box) && !ownerOf(i.box)) {
      notes.stripped.push(i.id);
      return false;
    }
    return true;
  });

  const things = [
    ...house.items.map((o) => ({ ref: o, kind: "item", id: o.id, box: o.box })),
    ...house.obstacles.map((o, k) => ({ ref: o, kind: "obstacle", id: `${o.name}#${k}`, box: o.box })),
  ];
  const loose = [];
  for (const t of things) {
    t.owner = ownerOf(t.box);
    if (!t.owner) loose.push(t);
  }

  const groups = [];
  for (const t of loose) {
    t.fp = footprint(t.ref, A.radius);
    t.wallHit = input.walls.some((w) => overlaps(w.box, t.box));
    const near = groups.filter((g) => g.members.some((m) => overlaps(grow(m.box, A.group / 2), grow(t.box, A.group / 2))));
    if (!near.length) groups.push({ members: [t] });
    else {
      const g = near[0];
      g.members.push(t);
      for (const o of near.slice(1)) {
        g.members.push(...o.members);
        groups.splice(groups.indexOf(o), 1);
      }
    }
  }
  for (const g of groups) {
    g.box = g.members.map((m) => m.box).reduce(union);
    g.fp = g.members.map((m) => m.fp).reduce(union);
    const a = anchorOf(g, old, next, delta, plan);
    g.anchor = a;
    for (const m of g.members) m.anchor = a;
  }

  for (const d of house.doors) {
    const [dx, dy] = delta[d.room] ?? [0, 0];
    const side = TR_SIDE[d.side];
    const by = side === "top" || side === "bottom" ? dx : dy;
    d.a = r3(d.a + by);
    d.b = r3(d.b + by);
  }

  const rooms = {};
  for (const c of next.cells.filter((c) => c.kind === "room")) rooms[c.id] = { x: c.box[0], y: c.box[1], w: r2(c.box[2] - c.box[0]), h: r2(c.box[3] - c.box[1]) };
  for (const c of next.cells.filter((c) => c.kind === "room" && !house.rooms[c.id])) {
    const mid = r2(c.box[0] + (c.box[2] - c.box[0]) / 2);
    const h = plan.shell.door / 2;
    house.doors.push({ room: c.id, side: SIDE_TR.top, a: r2(mid - h), b: r2(mid + h) });
    notes.added.push(`${c.id} (boş kabuk)`);
  }
  house.rooms = rooms;

  house.walls = buildWalls(house, next, plan);

  const moveThing = (t, dx, dy) => {
    if (t.kind === "item") moveItem(t.ref, dx, dy);
    else t.ref.box = shiftBox(t.ref.box, dx, dy);
  };
  for (const t of things.filter((t) => t.owner)) {
    moveThing(t, ...delta[t.owner]);
    notes.moved[t.owner] = (notes.moved[t.owner] ?? 0) + 1;
  }
  placeGroups(groups, house, plan, notes);
  for (const t of things.filter((t) => !t.owner)) {
    moveThing(t, ...t.anchor.delta);
    const key = `koridor:${t.anchor.how}`;
    notes.moved[key] = (notes.moved[key] ?? 0) + 1;
    t.how = t.anchor.how;
  }

  for (const [room, rule] of Object.entries(plan.restore ?? {})) {
    const o = old.cells.find((c) => c.id === room);
    if (!o || Math.abs(o.box[2] - o.box[0] - rule.w) > EPS) continue;
    const n = next.byId[room].box;
    for (const it of house.items) {
      const by = rule.items[it.id];
      if (by) {
        moveItem(it, by[0], by[1]);
        notes.restored.push(it.id);
      }
    }
    for (const s of rule.obstacles ?? []) {
      const at = [n[0] + s.at[0], n[1] + s.at[1]];
      const ob = house.obstacles.find((x) => x.name === s.name && Math.abs(x.box[0] - at[0]) < 0.02 && Math.abs(x.box[1] - at[1]) < 0.02);
      if (ob) {
        ob.box = shiftBox(ob.box, s.by[0], s.by[1]);
        notes.restored.push(s.name);
      }
    }
    for (const s of rule.add ?? []) {
      const box = shiftBox(s.box, n[0], n[1]);
      if (!house.obstacles.some((x) => x.name === s.name && overlaps(x.box, box))) {
        house.obstacles.push({ name: s.name, box });
        notes.restored.push(`${s.name} (yeniden)`);
      }
    }
    notes.restoreRugs = { room, rugs: rule.rugs ?? [] };
  }

  house.windows = mapWindows(input.windows, old, next, delta, plan, notes);

  const decorNotes = dressCorridors(house, next, plan);
  notes.decor = decorNotes;
  notes.slots = dressSlots(house, next, plan);

  notes.settled = [];
  notes.leftovers.push(...settleStands(input, house, plan, notes.settled));
  notes.leftovers.push(...checkPlacement(input, house, things, next, plan));
  return { house, notes, next, old, things };
}

function boxGap(a, b) {
  const dx = Math.max(a[0] - b[2], b[0] - a[2], 0);
  const dy = Math.max(a[1] - b[3], b[1] - a[3], 0);
  return Math.hypot(dx, dy);
}

function standBox(o, dx, dy) {
  if (!o.stand) return null;
  const pts = [o.stand, ...(o.alt ? [o.alt.stand] : [])];
  return pts.map((p) => [p[0] + dx, p[1] + dy, p[0] + dx, p[1] + dy]).reduce(union);
}

function latticeSteps(d, step) {
  const lo = Math.floor(d / step + EPS) * step;
  const hi = Math.ceil(d / step - EPS) * step;
  return [...new Set([r2(Math.round(d / step) * step), r2(lo), r2(hi)])].sort((a, b) => Math.abs(a - d) - Math.abs(b - d));
}

function placeGroups(groups, house, plan, notes) {
  const A = plan.anchor;
  const step = plan.grid.step;
  const walls = house.walls.map((w) => w.box);
  const placed = [];
  const order = [...groups].sort((a, b) => a.anchor.gap - b.anchor.gap || a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  for (const g of order) {
    const tries = [];
    for (const oy of g.anchor.dys) for (const ox of g.anchor.options) for (const dx of latticeSteps(ox, step)) for (const dy of latticeSteps(oy, step)) tries.push([dx, dy]);
    const ok = ([dx, dy]) => {
      const fp = shiftBox(g.fp, dx, dy);
      for (const m of g.members) {
        const b = shiftBox(m.box, dx, dy);
        const wasIn = m.wallHit;
        if (!wasIn && walls.some((w) => overlaps(w, b))) return false;
      }
      for (const p of placed)
        for (const m of g.members)
          for (const q of p.members) {
            const mb = shiftBox(m.box, dx, dy);
            const qb = shiftBox(q.box, ...p.d);
            if (boxGap(mb, qb) < Math.min(boxGap(m.box, q.box), A.stand) - 1e-6) return false;
            for (const [s, b, s0, b0] of [[standBox(m.ref, dx, dy), qb, standBox(m.ref, 0, 0), q.box], [standBox(q.ref, ...p.d), mb, standBox(q.ref, 0, 0), m.box]]) {
              if (!s) continue;
              if (boxGap(s, b) < Math.min(boxGap(s0, b0), A.stand) - 1e-6) return false;
            }
          }
      return true;
    };
    const hit = tries.find(ok);
    if (!hit) notes.leftovers.push({ id: g.members.map((m) => m.id).join("+"), room: "koridor", why: "yer bulunamadı", at: shiftBox(g.box, ...tries[0]) });
    const d = hit ?? tries[0];
    g.anchor.delta = d;
    if (hit && (Math.abs(d[0] - g.anchor.options[0]) > step || Math.abs(d[1] - g.anchor.dys[0]) > step)) g.anchor.how += " (kaydırıldı)";
    placed.push({ members: g.members, d });
  }
}

function anchorOf(g, old, next, delta, plan) {
  const A = plan.anchor;
  const T = plan.wall;
  const fp = g.fp;
  const [cx, cy] = center(g.box);
  const rowOf = (y) => old.rows.find((r) => y >= r.y0 - T && y <= r.y1 + T);
  const inRow = rowOf(cy);
  const newRowOf = (row) => next.byId[row.cells.find((c) => c.kind === "room")?.id ?? row.cells[0].id].row;
  const nextRow = (row) => next.rows[newRowOf(row)];
  if (inRow) {
    const left = [...inRow.cells].reverse().find((c) => c.box[2] <= cx);
    const right = inRow.cells.find((c) => c.box[0] >= cx);
    const gl = left ? fp[0] - (left.box[2] + (left.kind === "room" ? T : 0)) : fp[0];
    const gr = right ? right.box[0] - (right.kind === "room" ? T : 0) - fp[2] : old.W - fp[2];
    const dyRow = nextRow(inRow).y0 - inRow.y0;
    const dl = left ? delta[left.id][0] : 0;
    const dr = right ? delta[right.id][0] : r2(next.W - old.W);
    if (gl <= gr) return { how: left ? `dikey:${left.id}` : "dikey:batı", options: [dl, dr], dys: [r2(dyRow)], gap: gl };
    return { how: right ? `dikey:${right.id}` : "dikey:doğu", options: [dr, dl], dys: [r2(dyRow)], gap: gr };
  }
  const above = [...old.rows].reverse().find((r) => r.y1 <= cy);
  const below = old.rows.find((r) => r.y0 >= cy);
  if (!above || !below) return { how: "dış", delta: [0, 0], gap: 0, odd: true };
  const ga = fp[1] - (above.y1 + T);
  const gb = below.y0 - T - fp[3];
  const na = nextRow(above);
  const nb = nextRow(below);
  let dy;
  let row;
  let how;
  const mid = (na.y1 + nb.y0) / 2 - (above.y1 + below.y0) / 2;
  const dyA = na.y0 - above.y0;
  const dyB = nb.y0 - below.y0;
  if (Math.min(ga, gb) > A.hug && Math.abs(ga - gb) < A.hug) {
    dy = (na.y1 + nb.y0) / 2 - (above.y1 + below.y0) / 2;
    row = ga <= gb ? above : below;
    how = "orta";
  } else if (ga <= gb) {
    dy = na.y0 - above.y0;
    row = above;
    how = "üst";
  } else {
    dy = nb.y0 - below.y0;
    row = below;
    how = "alt";
  }
  const span = [g.box[0], g.box[2]];
  const pick = (r) => {
    let best = null;
    let bestOverlap = 0;
    for (const c of r.cells) {
      const o = Math.min(span[1], c.box[2] + T) - Math.max(span[0], c.box[0] - T);
      if (o > bestOverlap) {
        bestOverlap = o;
        best = c;
      }
    }
    if (best) return { dx: delta[best.id][0], id: best.id };
    const dist = (c) => Math.max(c.box[0] - span[1], span[0] - c.box[2], 0);
    const nearest = [...r.cells].sort((a, b) => dist(a) - dist(b))[0];
    if (span[0] < dist(nearest)) return { dx: 0, id: "batı" };
    if (old.W - span[1] < dist(nearest)) return { dx: r2(next.W - old.W), id: "doğu" };
    return { dx: delta[nearest.id][0], id: nearest.id };
  };
  const mine = pick(row);
  const other = pick(row === above ? below : above);
  return { how: `yatay-${how}:${mine.id}`, options: [mine.dx, other.dx], dys: [...new Set([dy, mid, row === above ? dyB : dyA].map(r2))], gap: Math.min(ga, gb) };
}

function mapWindows(windows, old, next, delta, plan, notes) {
  const T = plan.wall;
  const out = [];
  const lastOld = old.rows.length - 1;
  const lastNew = next.rows.length - 1;
  const edgeCell = (row, side) => (side === "left" ? row.cells[0] : row.cells[row.cells.length - 1]);
  const corridorBand = (rows, k) => [rows[k].y1, rows[k + 1].y0];
  for (const w of windows) {
    let mapped = null;
    if (w.side === "top" || w.side === "bottom") {
      const orow = old.rows[w.side === "top" ? 0 : lastOld];
      const nrow = next.rows[w.side === "top" ? 0 : lastNew];
      const host = orow.cells.find((c) => w.a >= c.box[0] - T - EPS && w.b <= c.box[2] + T + EPS);
      if (host) {
        const n = next.byId[host.id];
        if (n.row === nrow.k) mapped = { side: w.side, a: r3(w.a + delta[host.id][0]), b: r3(w.b + delta[host.id][0]) };
      } else {
        const li = orow.cells.findIndex((c, i) => c.box[2] <= w.a + T + EPS && orow.cells[i + 1] && orow.cells[i + 1].box[0] >= w.b - T - EPS);
        if (li >= 0) {
          const L = next.byId[orow.cells[li].id];
          const R = next.byId[orow.cells[li + 1].id];
          if (L.row === nrow.k && R.row === nrow.k && R.col === L.col + 1) mapped = { side: w.side, a: r3(L.box[2] + T), b: r3(R.box[0] - T), corridor: true };
        }
      }
    } else {
      const orow = old.rows.find((r) => w.a >= r.y0 - T - EPS && w.b <= r.y1 + T + EPS);
      if (orow) {
        const host = edgeCell(orow, w.side);
        const n = next.byId[host.id];
        const nrow = next.rows[n.row];
        if (edgeCell(nrow, w.side).id === host.id) mapped = { side: w.side, a: r3(w.a + delta[host.id][1]), b: r3(w.b + delta[host.id][1]) };
      } else {
        const k = old.rows.findIndex((r, i) => old.rows[i + 1] && r.y1 <= w.a + T + EPS && old.rows[i + 1].y0 >= w.b - T - EPS);
        if (k >= 0) {
          const na = next.byId[old.rows[k].cells.find((c) => c.kind === "room").id].row;
          const nb = next.byId[old.rows[k + 1].cells.find((c) => c.kind === "room").id].row;
          if (nb === na + 1) {
            const [y0, y1] = corridorBand(next.rows, na);
            mapped = { side: w.side, a: r3(y0 + T), b: r3(y1 - T), corridor: true };
          }
        }
      }
    }
    if (mapped) {
      delete mapped.corridor;
      if (!out.some((o) => o.side === mapped.side && Math.abs(o.a - mapped.a) < EPS)) out.push(mapped);
    } else notes.dropped.push(`pencere ${w.side} ${w.a}–${w.b}`);
  }
  const has = (side, a, b) => out.some((o) => o.side === side && o.b > a + EPS && o.a < b - EPS);
  const add = (side, a, b, why) => {
    if (has(side, a, b)) return;
    out.push({ side, a: r2(a), b: r2(b) });
    notes.windows.push(`${why}: ${side} ${r2(a)}–${r2(b)}`);
  };
  const sidesOf = (c) => {
    const s = [];
    if (c.row === 0) s.push("top");
    if (c.row === lastNew) s.push("bottom");
    const row = next.rows[c.row];
    if (row.cells[0].id === c.id) s.push("left");
    if (row.cells[row.cells.length - 1].id === c.id) s.push("right");
    return s;
  };
  for (const c of next.cells) {
    const fresh = c.kind !== "room" || !old.cells.some((o) => o.id === c.id);
    if (!fresh) continue;
    const inset = c.kind === "slot" ? plan.windows.slot : c.kind === "court" ? plan.windows.court : plan.shell.window;
    for (const side of sidesOf(c)) {
      const along = side === "top" || side === "bottom" ? [c.box[0], c.box[2]] : [c.box[1], c.box[3]];
      add(side, along[0] + inset, along[1] - inset, c.id);
    }
  }
  for (let k = 0; k < next.rows.length - 1; k++) {
    const y0 = next.rows[k].y1 + T;
    const y1 = next.rows[k + 1].y0 - T;
    add("left", y0, y1, `koridor ${k + 1} batı ucu`);
    add("right", y0, y1, `koridor ${k + 1} doğu ucu`);
  }
  for (const k of [0, lastNew]) {
    const row = next.rows[k];
    for (let i = 0; i < row.cells.length - 1; i++) {
      const a = row.cells[i].box[2] + T;
      const b = row.cells[i + 1].box[0] - T;
      add(k === 0 ? "top" : "bottom", a, b, `dikey koridor ${row.cells[i].id}|${row.cells[i + 1].id} ucu`);
    }
  }
  return out.sort((p, q) => (p.side === q.side ? p.a - q.a : ["top", "left", "right", "bottom"].indexOf(p.side) - ["top", "left", "right", "bottom"].indexOf(q.side)));
}

function buildWalls(house, next, plan) {
  const T = plan.wall;
  const W = next.W;
  const D = next.D;
  const walls = [];
  const heightOf = (outer) => (outer === "top" || outer === "left" ? "full" : "cut");
  const push = (box, outer) => walls.push({ box: box.map(r2), outer, height: heightOf(outer) });
  const cover = { top: [], bottom: [], left: [], right: [] };
  for (const c of next.cells.filter((c) => c.kind === "room")) {
    const [x0, y0, x1, y1] = c.box;
    const outerOf = { top: y0 <= EPS ? "top" : null, bottom: y1 >= D - EPS ? "bottom" : null, left: x0 <= EPS ? "left" : null, right: x1 >= W - EPS ? "right" : null };
    const doors = house.doors.filter((d) => d.room === c.id);
    const sides = {
      top: { box: [x0 - T, y0 - T, x1 + T, y0], along: 0 },
      bottom: { box: [x0 - T, y1, x1 + T, y1 + T], along: 0 },
      left: { box: [x0 - T, y0 - T, x0, y1 + T], along: 1 },
      right: { box: [x1, y0 - T, x1 + T, y1 + T], along: 1 },
    };
    for (const [side, s] of Object.entries(sides)) {
      const gaps = doors.filter((d) => TR_SIDE[d.side] === side).map((d) => [d.a, d.b]).sort((p, q) => p[0] - q[0]);
      const lo = s.along === 0 ? s.box[0] : s.box[1];
      const hi = s.along === 0 ? s.box[2] : s.box[3];
      let cur = lo;
      const piece = (a, b) => {
        if (b - a < EPS) return;
        push(s.along === 0 ? [a, s.box[1], b, s.box[3]] : [s.box[0], a, s.box[2], b], outerOf[side]);
      };
      for (const [a, b] of gaps) {
        piece(cur, a);
        cur = b;
      }
      piece(cur, hi);
      if (outerOf[side]) cover[side].push([lo, hi]);
    }
  }
  const fill = (side, lo, hi, make) => {
    const spans = cover[side].sort((p, q) => p[0] - q[0]);
    let cur = lo;
    for (const [a, b] of spans) {
      if (a > cur + EPS) push(make(cur, a), side);
      cur = Math.max(cur, b);
    }
    if (hi > cur + EPS) push(make(cur, hi), side);
  };
  fill("top", -T, W + T, (a, b) => [a, -T, b, 0]);
  fill("bottom", -T, W + T, (a, b) => [a, D, b, D + T]);
  fill("left", -T, D + T, (a, b) => [-T, a, 0, b]);
  fill("right", -T, D + T, (a, b) => [W, a, W + T, b]);
  return walls;
}

function blockersOf(house, skip) {
  const out = [];
  for (const w of house.walls) out.push(w.box);
  for (const i of house.items) if (i !== skip) out.push(i.box);
  for (const o of house.obstacles) if (o !== skip) out.push(o.box);
  return out;
}

function standsOf(house) {
  const pts = [];
  for (const i of house.items) {
    pts.push(i.stand);
    if (i.alt) pts.push(i.alt.stand);
    if (!contains(i.box, i.pose)) pts.push(i.pose);
  }
  return pts;
}

function doorZones(house, plan, depth) {
  const T = plan.wall;
  return house.doors.map((d) => {
    const r = house.rooms[d.room];
    const side = TR_SIDE[d.side];
    if (side === "top") return [d.a, r.y - T - depth, d.b, r.y + depth];
    if (side === "bottom") return [d.a, r.y + r.h - depth, d.b, r.y + r.h + T + depth];
    if (side === "left") return [r.x - T - depth, d.a, r.x + depth, d.b];
    return [r.x + r.w - depth, d.a, r.x + r.w + T + depth, d.b];
  });
}

function faces(next, plan) {
  const T = plan.wall;
  const out = [];
  for (let k = 0; k < next.rows.length - 1; k++) {
    for (const c of next.rows[k].cells.filter((c) => c.kind === "room")) out.push({ room: c.id, wall: "bottom", line: c.box[3] + T, dir: 1, axis: 0, lo: c.box[0], hi: c.box[2], role: "decor", corridor: `koridor ${k + 1}` });
    for (const c of next.rows[k + 1].cells.filter((c) => c.kind === "room")) out.push({ room: c.id, wall: "top", line: c.box[1] - T, dir: -1, axis: 0, lo: c.box[0], hi: c.box[2], role: "pot", corridor: `koridor ${k + 1}` });
  }
  for (const row of next.rows)
    for (let i = 0; i < row.cells.length - 1; i++) {
      const L = row.cells[i];
      const R = row.cells[i + 1];
      const name = `dikey ${L.id}|${R.id}`;
      if (L.kind === "room") out.push({ room: L.id, wall: "right", line: L.box[2] + T, dir: 1, axis: 1, lo: L.box[1], hi: L.box[3], role: "decor", corridor: name });
      if (R.kind === "room") out.push({ room: R.id, wall: "left", line: R.box[0] - T, dir: -1, axis: 1, lo: R.box[1], hi: R.box[3], role: L.kind === "room" ? "pot" : "decor", corridor: name });
    }
  return out;
}

function pieceBox(f, a, b, offset, depth) {
  const n0 = f.line + f.dir * offset;
  const n1 = f.line + f.dir * (offset + depth);
  const [u0, u1] = [Math.min(n0, n1), Math.max(n0, n1)];
  return f.axis === 0 ? [r2(a), r2(u0), r2(b), r2(u1)] : [r2(u0), r2(a), r2(u1), r2(b)];
}

function dressCorridors(house, next, plan) {
  const P = plan.decor;
  const R = plan.anchor.radius;
  const zones = doorZones(house, plan, P.reach);
  const inside = (p) => next.cells.some((c) => c.kind === "room" && contains(c.box, p));
  const all = () => [...house.items, ...house.obstacles].map((o) => o.box).filter((b) => !inside(center(b)));
  const stands = standsOf(house)
    .filter((p) => !inside(p))
    .map((p) => grow([p[0], p[1], p[0], p[1]], 2 * R + P.clear));
  const passage = (f, box) => {
    const out = f.axis === 0 ? (f.dir > 0 ? [box[0], box[3], box[2], box[3] + P.reach] : [box[0], box[1] - P.reach, box[2], box[1]]) : f.dir > 0 ? [box[2], box[1], box[2] + P.reach, box[3]] : [box[0] - P.reach, box[1], box[0], box[3]];
    return grow(out, -EPS);
  };
  const free = (box, f) => {
    const others = all();
    const lane = passage(f, box);
    return !others.some((b) => overlaps(b, box, P.clear) || overlaps(b, lane)) && !stands.some((s) => overlaps(s, box)) && !zones.some((z) => overlaps(z, box)) && !(P.keep ?? []).some((k) => overlaps(k.box, box));
  };
  const report = [];
  let seq = 0;
  const list = faces(next, plan);
  for (const f of list) {
    const doors = house.doors
      .filter((d) => d.room === f.room && TR_SIDE[d.side] === f.wall)
      .map((d) => [d.a - P.door, d.b + P.door])
      .sort((p, q) => p[0] - q[0]);
    let stretches = [[f.lo, f.hi]];
    for (const [a, b] of doors) stretches = stretches.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [[s, a], [b, e]].filter(([x, y]) => y - x > 0.5)));
    let placed = 0;
    for (const [s, e] of stretches) {
      if (f.role === "pot") {
        const pot = P.pot;
        const n = Math.floor((e - s - 2 * P.margin) / pot.pitch);
        if (n < 0) continue;
        const used = n * pot.pitch;
        const start = s + (e - s - used) / 2;
        for (let k = 0; k <= n; k++) {
          const a = start + k * pot.pitch - pot.size / 2;
          const box = pieceBox(f, a, a + pot.size, pot.inset, pot.size);
          const same = house.obstacles.findIndex((o) => o.name === pot.name && o.box.every((v, i) => Math.abs(v - box[i]) < 1e-6));
          if (same >= 0) house.obstacles.splice(same, 1);
          if (!free(box, f)) continue;
          house.obstacles.push({ name: pot.name, box });
          placed++;
        }
        continue;
      }
      let cur = s + P.margin;
      let tries = 0;
      while (cur < e - P.margin && tries < 400) {
        tries++;
        const kind = P.sequence[seq % P.sequence.length];
        const piece = P.pieces[kind];
        const len = piece.len;
        if (cur + len > e - P.margin) {
          const alt = P.sequence.map((k) => P.pieces[k]).find((p) => cur + p.len <= e - P.margin);
          if (!alt) break;
          seq++;
          continue;
        }
        const box = pieceBox(f, cur, cur + len, P.line, piece.depth);
        if (!free(box, f)) {
          cur += 0.1;
          continue;
        }
        house.obstacles.push({ name: piece.name, box });
        placed++;
        seq++;
        const nextKind = P.sequence[seq % P.sequence.length];
        cur += len + (kind === nextKind && piece.gap !== undefined ? piece.gap : P.gap);
      }
    }
    report.push({ corridor: f.corridor, room: f.room, wall: f.wall, role: f.role, length: r2(f.hi - f.lo), placed });
  }
  return report;
}

function dressSlots(house, next, plan) {
  const K = plan.court;
  const report = [];
  let n = Math.max(0, ...house.items.filter((i) => i.item === K.bench.item).map((i) => Number(i.id.split("_").pop())));
  for (const s of next.cells.filter((c) => c.kind === "slot")) {
    const [x0, y0, x1, y1] = s.box;
    const w = x1 - x0;
    const h = y1 - y0;
    const deep = h >= K.lawn.deep;
    const cx = x0 + w / 2;
    const cy = y0 + h / 2 + (deep ? 0 : K.fountain.shift);
    const ob = (name, box) => house.obstacles.push({ name, box: box.map(r2) });
    const sq = (x, y, size) => [x - size / 2, y - size / 2, x + size / 2, y + size / 2];
    ob("cim yatagi", [x0 + K.lawn.inset, y0 + K.lawn.inset, x1 - K.lawn.inset, y0 + K.lawn.inset + K.lawn.depth]);
    if (deep) ob("cim yatagi", [x0 + K.lawn.inset, y1 - K.lawn.inset - K.lawn.depth, x1 - K.lawn.inset, y1 - K.lawn.inset]);
    ob("bahce havuzu", sq(cx, cy, K.fountain.size));
    ob("alcak cit", [x1 - K.hedge.inset - K.hedge.depth, cy + K.hedge.from, x1 - K.hedge.inset, cy + K.hedge.to]);
    for (const [u, v] of K.pots.at) ob("cicek saksisi", sq(cx + u, cy + v, K.pots.size));
    for (const [u, v] of K.lights.at) ob("yol lambasi", sq(cx + u, cy + v, K.lights.size));
    for (const b of K.benches) {
      n++;
      const at = (p) => [r2(cx + p[0]), r2(cy + p[1])];
      house.items.push({
        item: K.bench.item,
        room: "koridor",
        box: [r2(cx + b.box[0]), r2(cy + b.box[1]), r2(cx + b.box[2]), r2(cy + b.box[3])],
        stand: at(b.stand),
        look: at(b.pose),
        name: K.bench.name,
        pose: at(b.pose),
        pose_look: at(b.pose_look),
        id: `${K.bench.item}_${n}`,
      });
    }
    report.push({ slot: s.id, box: s.box.map(r2), deep });
  }
  return report;
}

function reach(house, next, plan) {
  const step = 0.1;
  const R = plan.anchor.radius;
  const T = plan.wall;
  const x0 = -T;
  const y0 = -T;
  const nx = Math.ceil((next.W + 2 * T) / step);
  const ny = Math.ceil((next.D + 2 * T) / step);
  const blocked = new Uint8Array(nx * ny);
  const walk = new Set(["robot_bay", "jump_rope"]);
  const boxes = [...house.walls.map((w) => w.box), ...house.items.filter((i) => !walk.has(i.item)).map((i) => i.box), ...house.obstacles.map((o) => o.box)];
  for (const b of boxes) {
    const i0 = Math.max(0, Math.floor((b[0] - R - x0) / step));
    const i1 = Math.min(nx - 1, Math.ceil((b[2] + R - x0) / step));
    const j0 = Math.max(0, Math.floor((b[1] - R - y0) / step));
    const j1 = Math.min(ny - 1, Math.ceil((b[3] + R - y0) / step));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const px = x0 + (i + 0.5) * step;
        const py = y0 + (j + 0.5) * step;
        const dx = Math.max(b[0] - px, 0, px - b[2]);
        const dy = Math.max(b[1] - py, 0, py - b[3]);
        if (dx * dx + dy * dy < R * R - 1e-9) blocked[j * nx + i] = 1;
      }
  }
  const cellOf = (p) => [Math.floor((p[0] - x0) / step), Math.floor((p[1] - y0) / step)];
  const seen = new Uint8Array(nx * ny);
  const seeds = doorZones(house, plan, 0.5).map((z) => center(z));
  const queue = [];
  const startAt = seeds.map(cellOf).find(([i, j]) => !blocked[j * nx + i]);
  if (startAt) {
    queue.push(startAt[1] * nx + startAt[0]);
    seen[queue[0]] = 1;
  }
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q];
    const i = c % nx;
    const j = (c - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const k = b * nx + a;
      if (seen[k] || blocked[k]) continue;
      seen[k] = 1;
      queue.push(k);
    }
  }
  return (p) => {
    const [i, j] = cellOf(p);
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const a = i + di;
        const b = j + dj;
        if (a >= 0 && b >= 0 && a < nx && b < ny && seen[b * nx + a]) return true;
      }
    return false;
  };
}

function toRect(p, r) {
  const dx = Math.max(r[0] - p[0], 0, p[0] - r[2]);
  const dy = Math.max(r[1] - p[1], 0, p[1] - r[3]);
  return Math.hypot(dx, dy);
}

export function pathGrid(house, plan) {
  const G = plan.grid;
  const boxes = [...house.walls.map((w) => w.box), ...house.items.map((i) => i.box), ...house.obstacles.map((o) => o.box)];
  const lo = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1]))];
  const hi = [Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  const step = G.step;
  const x0 = Math.floor((lo[0] - G.margin) / step) * step;
  const y0 = Math.floor((lo[1] - G.margin) / step) * step;
  const cols = Math.ceil((hi[0] + G.margin - x0) / step) + 1;
  const rows = Math.ceil((hi[1] + G.margin - y0) / step) + 1;
  const B = G.bucket;
  const bcols = Math.ceil((cols * step) / B) + 1;
  const brows = Math.ceil((rows * step) / B) + 1;
  const buckets = Array.from({ length: bcols * brows }, () => []);
  const bucketOf = (p) => [Math.min(bcols - 1, Math.max(0, Math.floor((p[0] - x0) / B))), Math.min(brows - 1, Math.max(0, Math.floor((p[1] - y0) / B)))];
  const reachB = G.radius + step * 2;
  boxes.forEach((r, n) => {
    const [i0, j0] = bucketOf([r[0] - reachB, r[1] - reachB]);
    const [i1, j1] = bucketOf([r[2] + reachB, r[3] + reachB]);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) buckets[j * bcols + i].push(n);
  });
  const clearance = (p) => {
    const [i, j] = bucketOf(p);
    let best = Infinity;
    for (const n of buckets[j * bcols + i]) best = Math.min(best, toRect(p, boxes[n]));
    return best;
  };
  const center = (c) => [x0 + (c % cols) * step, y0 + Math.floor(c / cols) * step];
  const segClear = (a, b) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / 0.02));
    for (let k = 0; k <= n; k++) if (clearance([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]) < G.radius - 1e-9) return false;
    return true;
  };
  const blocked = new Uint8Array(cols * rows);
  for (let c = 0; c < cols * rows; c++) blocked[c] = clearance(center(c)) < G.radius - 1e-9 ? 1 : 0;
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const comp = new Int32Array(cols * rows).fill(-1);
  const sizes = [];
  for (let s = 0; s < cols * rows; s++) {
    if (blocked[s] || comp[s] >= 0) continue;
    const id = sizes.length;
    comp[s] = id;
    const q = [s];
    for (let h = 0; h < q.length; h++) {
      const c = q[h];
      const i = c % cols;
      const j = (c - i) / cols;
      for (const [di, dj] of DIRS) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
        const n = b * cols + a;
        if (blocked[n] || comp[n] >= 0) continue;
        if (di && dj && (blocked[j * cols + a] || blocked[b * cols + i])) continue;
        comp[n] = id;
        q.push(n);
      }
    }
    sizes.push(q.length);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  const walkable = (c) => !blocked[c] && comp[c] === main;
  const snap = (p) => {
    const i = Math.round((p[0] - x0) / step);
    const j = Math.round((p[1] - y0) / step);
    const near = [];
    for (let dj = -G.snap; dj <= G.snap; dj++)
      for (let di = -G.snap; di <= G.snap; di++) {
        const a = i + di;
        const b = j + dj;
        if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
        const c = b * cols + a;
        if (walkable(c)) near.push([Math.hypot(p[0] - center(c)[0], p[1] - center(c)[1]), c]);
      }
    near.sort((u, v) => u[0] - v[0]);
    const open = clearance(p) >= G.radius - 1e-9;
    const hit = near.find(([, c]) => !open || segClear(p, center(c))) ?? near[0];
    return hit ? { gap: hit[0], at: center(hit[1]) } : null;
  };
  return { snap, step };
}

function standPoints(house) {
  const out = [];
  for (const it of house.items) {
    out.push({ it, key: "stand", walkIn: contains(it.box, it.stand) });
    if (it.alt) out.push({ it, key: "alt", walkIn: false });
  }
  return out;
}

function farStands(house, plan) {
  const g = pathGrid(house, plan);
  const far = [];
  for (const s of standPoints(house)) {
    if (s.walkIn) continue;
    const p = s.key === "alt" ? s.it.alt.stand : s.it.stand;
    const hit = g.snap(p);
    if (!hit || hit.gap > g.step * Math.SQRT2 + 1e-9) far.push({ ...s, p, hit });
  }
  return far;
}

function settleStands(input, house, plan, notes) {
  const before = new Set(farStands(input, plan).map((s) => `${s.it.id}/${s.key}`));
  for (let round = 0; round < 3; round++) {
    const far = farStands(house, plan).filter((s) => !before.has(`${s.it.id}/${s.key}`));
    if (!far.length) return [];
    for (const s of far) {
      if (!s.hit || s.hit.gap > plan.grid.nudge) continue;
      const to = s.hit.at.map(r3);
      if (s.key === "alt") {
        if (s.it.alt.pose && s.it.alt.pose.every((v, i) => Math.abs(v - s.it.alt.stand[i]) < EPS)) s.it.alt.pose = to;
        s.it.alt.stand = to;
      } else {
        if (s.it.pose.every((v, i) => Math.abs(v - s.it.stand[i]) < EPS)) s.it.pose = to;
        s.it.stand = to;
      }
      notes.push(`${s.it.id}/${s.key} ${s.p.join(",")} → ${to.join(",")} (${s.hit.gap.toFixed(2)} m)`);
    }
  }
  return farStands(house, plan)
    .filter((s) => !before.has(`${s.it.id}/${s.key}`))
    .map((s) => ({ id: s.it.id, room: s.it.room, why: `${s.key} serbest hücreden uzak`, at: s.p }));
}

function checkPlacement(input, house, things, next, plan) {
  const out = [];
  const oldNext = { W: Math.max(...input.walls.map((w) => w.box[2])) - plan.wall, D: Math.max(...input.walls.map((w) => w.box[3])) - plan.wall };
  const before = reach(input, oldNext, plan);
  const after = reach(house, next, plan);
  const inputItems = Object.fromEntries(input.items.map((i) => [i.id, i]));
  for (const it of house.items) {
    const was = inputItems[it.id];
    if (!was) continue;
    for (const k of ["stand", "pose"]) {
      if (k === "pose" && contains(it.box, it.pose)) continue;
      if (before(was[k]) && !after(it[k])) out.push({ id: it.id, room: it.room, why: `${k} yürünemez`, at: it[k] });
    }
    if (it.alt && before(was.alt.stand) && !after(it.alt.stand)) out.push({ id: it.id, room: it.room, why: "alt stand yürünemez", at: it.alt.stand });
  }
  const wallsOf = (h) => h.walls.map((w) => w.box);
  for (const t of things) {
    const nowBox = t.ref.box;
    const oldBox = t.box;
    const oldHit = input.walls.some((w) => overlaps(w.box, oldBox));
    const newHit = wallsOf(house).some((b) => overlaps(b, nowBox));
    if (newHit && !oldHit) out.push({ id: t.id, room: t.owner ?? "koridor", why: "duvara giriyor", at: nowBox, how: t.how });
  }
  const loose = things.filter((t) => !t.owner);
  for (let i = 0; i < loose.length; i++)
    for (let j = i + 1; j < loose.length; j++) {
      const a = loose[i];
      const b = loose[j];
      if (overlaps(a.ref.box, b.ref.box) && !overlaps(a.box, b.box)) out.push({ id: a.id, room: "koridor", why: `${b.id} ile çakışıyor`, at: a.ref.box, how: a.how });
    }
  const zones = doorZones(house, plan, 0.6);
  const oldZones = doorZones(input, plan, 0.6);
  for (const t of things) {
    const hitNow = zones.some((z) => overlaps(z, t.ref.box));
    const hitOld = oldZones.some((z) => overlaps(z, t.box));
    if (hitNow && !hitOld) out.push({ id: t.id, room: t.owner ?? "koridor", why: "kapı önünü kapatıyor", at: t.ref.box, how: t.how });
  }
  for (const t of things.filter((t) => !t.owner)) {
    const inCell = next.cells.find((c) => overlaps(c.box, t.ref.box, -0.05));
    if (inCell) out.push({ id: t.id, room: "koridor", why: `${inCell.id} içine düşüyor`, at: t.ref.box, how: t.how });
  }
  return out;
}

const RUG_LINE = /^(\s*)\{ box: \[([-\d.]+), ([-\d.]+), ([-\d.]+), ([-\d.]+)\],(.*kind: "(rug|platform|runner)" \},?)$/;

export function relayoutRugs(source, result, plan) {
  const { old, next } = result;
  const T = plan.wall;
  const lines = source.split("\n");
  const start = lines.findIndex((l) => /^export const RUGS: Rug\[\] = \[/.test(l));
  if (start < 0) return { source, notes: ["RUGS bulunamadı"] };
  let end = start + 1;
  while (!/^\];/.test(lines[end])) end++;
  const body = lines.slice(start + 1, end);
  const notes = [];
  const kept = [];
  let template = null;
  for (const l of body) {
    const m = l.match(RUG_LINE);
    if (!m) {
      kept.push(l);
      continue;
    }
    const box = m.slice(2, 6).map(Number);
    const kind = m[7];
    if (kind === "runner") {
      template ??= m;
      continue;
    }
    const p = center(box);
    const owner = old.cells.find((c) => contains(c.box, p));
    if (!owner) {
      notes.push(`halı ${box.join(",")} sahipsiz`);
      kept.push(l);
      continue;
    }
    const n = next.byId[owner.id];
    let dx = owner.kind === "court" ? center(n.box)[0] - center(owner.box)[0] : n.box[0] - owner.box[0];
    let dy = owner.kind === "court" ? center(n.box)[1] - center(owner.box)[1] : n.box[1] - owner.box[1];
    const restore = result.notes.restoreRugs;
    if (restore && restore.room === owner.id) for (const r of restore.rugs) if (r.kind === kind) {
      dx += r.by[0];
      dy += r.by[1];
    }
    const nb = shiftBox(box, dx, dy).map(r2);
    kept.push(`${m[1]}{ box: [${nb.join(", ")}],${m[6]}`);
  }
  if (template) {
    const R = plan.runner;
    for (let k = 0; k < next.rows.length - 1; k++) {
      const yc = (next.rows[k].y1 + next.rows[k + 1].y0) / 2;
      const box = [R.inset, yc - R.width / 2, next.W - R.inset, yc + R.width / 2].map(r2);
      kept.push(`${template[1]}{ box: [${box.join(", ")}],${template[6]}`);
    }
  } else notes.push("koridor halısı şablonu yok");
  const out = [...lines.slice(0, start + 1), ...kept, ...lines.slice(end)].join("\n");
  return { source: out, notes };
}

const EXTERIOR_LINE = /^(\s*)(bed|hatch|solar)\((left|right|topBand|bottom), ([-\d.]+)((?:, [-\d.]+)*)\);$/;
const EXTERIOR_LOOP = /^(\s*)for \(const x of \[([-\d., ]+)\]\) solar\((left|right|topBand|bottom), x(.*)$/;

export function relayoutExterior(source, result) {
  const { old, next } = result;
  const length = { left: [old.D, next.D], right: [old.D, next.D], topBand: [old.W, next.W], bottom: [old.W, next.W] };
  const lines = source.split("\n");
  const calls = lines.map((l, k) => ({ k, m: l.match(EXTERIOR_LINE) })).filter((c) => c.m);
  if (!calls.length) return { source, notes: ["dış süs çağrısı yok"] };
  let seed = Math.max(0, ...calls.filter((c) => c.m[2] === "bed").map((c) => Number(c.m[5].split(", ").pop())));
  const added = [];
  for (const c of calls) {
    const [, ind, fn, side, at, rest] = c.m;
    const [was, now] = length[side];
    const a = Number(at);
    if (now - was < EPS || a >= now - was) continue;
    let tail = rest;
    if (fn === "bed") tail = rest.replace(/, ([-\d.]+)$/, () => `, ${++seed}`);
    added.push(`${ind}${fn}(${side}, ${r2(a + was)}${tail});`);
  }
  const out = lines.map((l) => {
    const m = l.match(EXTERIOR_LOOP);
    if (!m) return l;
    const [was, now] = length[m[3]];
    const xs = m[2].split(",").map((v) => Number(v.trim()));
    const more = xs.filter((x) => now - was > EPS && x < now - was).map((x) => r2(x + was));
    return more.length ? `${m[1]}for (const x of [${[...xs, ...more].map((v) => (Number.isInteger(v) ? v.toFixed(1) : String(v))).join(", ")}]) solar(${m[3]}, x${m[4]}` : l;
  });
  const last = calls[calls.length - 1].k;
  out.splice(last + 1, 0, ...added);
  return { source: out.join("\n"), notes: added.map((l) => l.trim()) };
}

const CODE_POINT = /\{ x: ([-\d.]+), y: ([-\d.]+)/g;

export function relayoutPoints(source, result) {
  const { old, next } = result;
  const moved = [];
  const out = source.replace(CODE_POINT, (all, x, y) => {
    const p = [Number(x), Number(y)];
    const owner = old.cells.find((c) => contains(c.box, p));
    if (!owner) return all;
    const n = next.byId[owner.id];
    const dx = owner.kind === "court" ? center(n.box)[0] - center(owner.box)[0] : n.box[0] - owner.box[0];
    const dy = owner.kind === "court" ? center(n.box)[1] - center(owner.box)[1] : n.box[1] - owner.box[1];
    if (Math.abs(dx) < EPS && Math.abs(dy) < EPS) return all;
    moved.push(`${owner.id} ${x},${y}`);
    return `{ x: ${r3(p[0] + dx)}, y: ${r3(p[1] + dy)}`;
  });
  return { source: out, notes: moved };
}

function svg(house, title, extra = {}) {
  const s = 14;
  const pad = 30;
  const walls = house.walls.map((w) => w.box);
  const W = Math.max(...walls.map((b) => b[2]));
  const D = Math.max(...walls.map((b) => b[3]));
  const X = (v) => pad + (v + 0.2) * s;
  const Y = (v) => pad + 30 + (v + 0.2) * s;
  const rect = (b, attrs) => `<rect x="${X(b[0]).toFixed(1)}" y="${Y(b[1]).toFixed(1)}" width="${((b[2] - b[0]) * s).toFixed(1)}" height="${((b[3] - b[1]) * s).toFixed(1)}" ${attrs}/>`;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${(W + 0.4) * s + 2 * pad}" height="${(D + 0.4) * s + 2 * pad + 40}" font-family="Helvetica">`, `<rect width="100%" height="100%" fill="#fff"/>`, `<text x="${pad}" y="${pad}" font-size="18" font-weight="bold">${title}</text>`];
  out.push(rect([0, 0, W - 0.16, D - 0.16], `fill="#e6e9ef"`));
  for (const c of extra.cells ?? []) if (c.kind !== "room") out.push(rect(c.box, `fill="#f6f1d8" stroke="#a88" stroke-dasharray="6,4"`));
  for (const [id, r] of Object.entries(house.rooms)) {
    out.push(rect([r.x, r.y, r.x + r.w, r.y + r.h], `fill="#fdfdfb"`));
    out.push(`<text x="${X(r.x + r.w / 2)}" y="${Y(r.y + r.h / 2)}" font-size="14" fill="#999" text-anchor="middle">${id}</text>`);
  }
  for (const c of extra.cells ?? []) if (c.kind !== "room") out.push(`<text x="${X((c.box[0] + c.box[2]) / 2)}" y="${Y(c.box[3] - 0.6)}" font-size="12" fill="#a88" text-anchor="middle">${c.id}</text>`);
  const deco = new Set(["koridor banki", "koridor konsolu", "koridor saksiligi", "koridor vitrini", "koridor tablosu"]);
  const court = new Set(["cim yatagi", "alcak cit", "bahce havuzu", "cicek saksisi", "yol lambasi"]);
  for (const o of house.obstacles) out.push(rect(o.box, `fill="${deco.has(o.name) ? "#7cbf7c" : court.has(o.name) ? "#9fd39f" : o.name === "saksi" ? "#5a9" : "#c9c4ba"}" stroke="#776" stroke-width="0.5"`));
  for (const i of house.items) out.push(rect(i.box, `fill="${i.room === "koridor" ? "#e0a050" : "#8fa8d8"}" stroke="#345" stroke-width="0.6"`));
  for (const w of walls) out.push(rect(w, `fill="#222"`));
  for (const w of house.windows) {
    const b = w.side === "top" ? [w.a, -0.16, w.b, 0] : w.side === "bottom" ? [w.a, D - 0.16, w.b, D] : w.side === "left" ? [-0.16, w.a, 0, w.b] : [W - 0.16, w.a, W, w.b];
    out.push(rect(grow(b, 0.06), `fill="#3aa0ff"`));
  }
  for (const l of extra.leftovers ?? []) if (Array.isArray(l.at) && l.at.length === 4) out.push(rect(grow(l.at, 0.15), `fill="none" stroke="#e00" stroke-width="2.5"`));
  else if (Array.isArray(l.at)) out.push(`<circle cx="${X(l.at[0])}" cy="${Y(l.at[1])}" r="7" fill="none" stroke="#e00" stroke-width="2.5"/>`);
  out.push("</svg>");
  return out.join("\n");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const input = JSON.parse(fs.readFileSync(args.layout, "utf8"));
  const plan = JSON.parse(fs.readFileSync(args.plan, "utf8"));
  const result = relayout(input, plan);
  const text = JSON.stringify(result.house, null, 1) + "\n";
  const code = {};
  if (args.code) {
    const building = path.join(args.root, "src/scene/building.ts");
    const exterior = path.join(args.root, "src/scene/exterior.ts");
    if (fs.existsSync(building)) code.building = relayoutRugs(fs.readFileSync(building, "utf8"), result, plan);
    if (fs.existsSync(exterior)) code.exterior = relayoutExterior(fs.readFileSync(exterior, "utf8"), result);
    for (const file of plan.code?.points ?? []) {
      const full = path.join(args.root, file);
      if (fs.existsSync(full)) code[file] = { ...relayoutPoints(fs.readFileSync(full, "utf8"), result), file: full };
    }
    if (code.building) code.building.file = building;
    if (code.exterior) code.exterior.file = exterior;
    if (args.write) for (const c of Object.values(code)) fs.writeFileSync(c.file, c.source);
  }
  if (args.write) fs.writeFileSync(args.out ?? args.layout, text);
  else if (args.out) fs.writeFileSync(args.out, text);
  if (args.report) fs.writeFileSync(args.report, JSON.stringify({ size: [result.next.W, result.next.D], cells: result.next.cells, notes: result.notes, code: Object.fromEntries(Object.entries(code).map(([k, v]) => [k, v.notes])) }, null, 1));
  if (args.svg) {
    fs.writeFileSync(`${args.svg}-before.svg`, svg(input, `Önce: ${result.old.W} × ${result.old.D} m`));
    fs.writeFileSync(`${args.svg}-after.svg`, svg(result.house, `Sonra: ${result.next.W} × ${result.next.D} m (kırmızı: elle bakılacak)`, { cells: result.next.cells, leftovers: result.notes.leftovers }));
  }
  const n = result.notes;
  console.log(`plan ${result.next.W} x ${result.next.D}; leftovers ${n.leftovers.length}; stripped ${n.stripped.length}; dropped windows ${n.dropped.length}; new windows ${n.windows.length}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
