import * as THREE from "three";
import { BOWL_TONES, BRAND } from "../../scene/theme";
import { FLUSH, G, M, brandMark, mat, put } from "../kit";
import type { Size } from "../spec";
import { ALLEY, ALLEY_TONES } from "./dims";
import { P, buildPin } from "./lane";

const A = ALLEY;
const T = ALLEY_TONES;

export function seatXs(w: number): number[] {
  const n = Math.max(1, Math.round(w / (A.seat.w + 0.18)));
  const pitch = w / n;
  return Array.from({ length: n }, (_, k) => -w / 2 + pitch * (k + 0.5));
}

export function bucketSeats(s: Size): THREE.Group {
  const g = new THREE.Group();
  const S = A.seat;
  const frame = P.frame();
  const shell = M.shell();
  put(g, G.bev(s.w, S.plinth, S.plinthD), frame, [0, S.plinth / 2, S.plinthZ], { name: "seat.plinth" });
  put(g, G.box(s.w - 0.06, 0.012, 0.006), P.glow(BRAND.pink, 1.1), [0, S.plinth * 0.5, S.plinthZ + S.plinthD / 2 + 0.003 + FLUSH], { name: "glow.seat" });
  const panTop = S.height - S.cushion;
  seatXs(s.w).forEach((x, k) => {
    const tone = mat(T.cushion[k % T.cushion.length], { rough: 0.75 });
    put(g, G.bev(0.14, panTop - S.pan - S.plinth, 0.14), frame, [x, S.plinth + (panTop - S.pan - S.plinth) / 2, S.panZ], { name: "seat.stem" });
    put(g, G.bev(S.w, S.pan, S.depth), shell, [x, panTop - S.pan / 2, S.panZ], { name: "seat.pan" });
    put(g, G.bev(S.w - 0.06, S.cushion, S.depth - 0.06), tone, [x, panTop + S.cushion / 2, S.panZ + 0.01], { name: "seat.cushion" });
    const backZ = S.panZ - S.depth / 2 - S.backT / 2 + 0.02;
    put(g, G.bev(S.w, S.back, S.backT), shell, [x, panTop + S.back / 2 - 0.02, backZ], { name: "seat.back" });
    put(g, G.bev(S.w - 0.1, S.back - 0.16, 0.04), tone, [x, panTop + S.back / 2 + 0.03, backZ + S.backT / 2 + 0.02], { name: "seat.backpad" });
    for (const sx of [-1, 1]) put(g, G.bev(S.wing, 0.22, S.depth - 0.08), shell, [x + sx * (S.w / 2 - S.wing / 2), panTop + 0.11, S.panZ - 0.03], { name: "seat.wing" });
  });
  return g;
}

export function seatPoints(s: Pick<Size, "w">): { x: number; z: number }[] {
  return seatXs(s.w).map((x) => ({ x, z: A.seat.sitZ }));
}

export function sideTable(s: Size): THREE.Group {
  const g = new THREE.Group();
  const Tb = A.table;
  put(g, G.bev(s.w * 0.6, 0.03, s.d * 0.6), P.frame(), [0, 0.015, 0], { name: "table.foot" });
  put(g, G.bev(Tb.stem * 2, Tb.h - Tb.top - 0.03, Tb.stem * 2), M.chrome(), [0, 0.03 + (Tb.h - Tb.top - 0.03) / 2, 0], { name: "table.stem" });
  put(g, G.bev(s.w, Tb.top, s.d), mat(T.counter, { rough: 0.5 }), [0, Tb.h - Tb.top / 2, 0], { name: "table.top" });
  put(g, G.box(s.w - 0.04, 0.008, 0.006), P.glow(BRAND.cyan, 1.1), [0, Tb.h - Tb.top - 0.006, s.d / 2 - 0.003 - FLUSH * 0], { name: "glow.table" });
  const cupMats = [mat(BRAND.pink, { rough: 0.3 }), mat(BRAND.cyan, { rough: 0.3 })];
  cupMats.forEach((m, k) => put(g, G.facet(0.04, 0.032, 0.12, 8), m, [-0.12 + k * 0.22, Tb.h + 0.06, 0.04 - k * 0.09], { name: "table.cup" }));
  put(g, G.bev(0.2, 0.006, 0.13), mat(BOWL_TONES.pin, { rough: 0.9 }), [0.05, Tb.h + 0.003, -0.08], { name: "table.card" });
  return g;
}

export function ballRack(s: Size): THREE.Group {
  const g = new THREE.Group();
  const R = A.rack;
  const frame = P.frame();
  const chrome = P.chrome();
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(g, G.bev(R.post, R.h, R.post), frame, [sx * (s.w / 2 - R.post / 2), R.h / 2, sz * (s.d / 2 - R.post / 2)], { name: "rack.post" });
  put(g, G.bev(s.w - 2 * R.post - 2 * FLUSH, 0.05, s.d - 2 * R.post - 2 * FLUSH), frame, [0, 0.025, 0], { name: "rack.base" });
  const per = Math.max(1, Math.floor((s.w - 2 * R.post) / (2 * A.ball.r + 0.03)));
  const pitch = (s.w - 2 * R.post) / per;
  R.tiers.forEach((y, tier) => {
    for (const sz of [-1, 1]) put(g, G.bev(s.w - 2 * R.post - 2 * FLUSH, R.rail, R.rail), chrome, [0, y - R.rail / 2, sz * R.gauge], { name: "rack.rail" });
    for (const sz of [-1, 1]) put(g, G.bev(s.w - 2 * R.post - 2 * FLUSH, 0.02, 0.02), frame, [0, y - R.rail - 0.01, sz * (s.d / 2 - R.post / 2)], { name: "rack.tie" });
    const rest = y + Math.sqrt(A.ball.r ** 2 - (R.gauge - R.rail / 2) ** 2) + A.ball.gap;
    for (let k = 0; k < per; k++) {
      const c = T.balls[(k * 2 + tier * 3) % T.balls.length];
      put(g, G.sphere(A.ball.r), P.ball(c), [-s.w / 2 + R.post + pitch * (k + 0.5), rest, 0], { name: "rack.ball" });
    }
  });
  put(g, G.box(s.w - 0.1, 0.012, 0.006), P.glow(BRAND.violet, 1.2), [0, R.h - 0.03, s.d / 2 + 0.003 + FLUSH], { name: "glow.rack" });
  put(g, G.bev(s.w + 0.02, 0.04, s.d + 0.02), P.frameLight(), [0, R.h + 0.02, 0], { name: "rack.cap" });
  return g;
}

export function shoeCubby(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = A.cubby;
  const shell = M.shell();
  const inner = P.machine();
  put(g, G.bev(s.w, C.h, C.back), inner, [0, C.h / 2, -s.d / 2 + C.back / 2], { name: "cubby.back" });
  const cw = (s.w - C.board) / C.cols;
  const ch = (C.h - C.board) / C.rows;
  for (let i = 0; i <= C.cols; i++) put(g, G.bev(C.board, C.h, s.d - C.back - FLUSH), shell, [-s.w / 2 + C.board / 2 + i * cw, C.h / 2, (C.back + FLUSH) / 2], { name: "cubby.side" });
  for (let j = 0; j <= C.rows; j++) put(g, G.bev(s.w - 2 * C.board - 2 * FLUSH, C.board, s.d - C.back - FLUSH), shell, [0, C.board / 2 + j * ch, (C.back + FLUSH) / 2], { name: "cubby.shelf" });
  const tones = T.shoe.map((c) => mat(c, { rough: 0.6 }));
  const sole = mat(BOWL_TONES.ink, { rough: 0.8 });
  for (let i = 0; i < C.cols; i++)
    for (let j = 0; j < C.rows; j++) {
      if ((i * 3 + j * 5) % 7 === 3) continue;
      const x = -s.w / 2 + C.board + cw * (i + 0.5) - C.board / 2;
      const y = C.board + j * ch;
      const m = tones[(i + j) % tones.length];
      for (const sx of [-1, 1]) {
        put(g, G.bev(0.075, 0.018, 0.24), sole, [x + sx * 0.05, y + 0.009, 0.02], { name: "cubby.sole" });
        put(g, G.bev(0.07, 0.07, 0.16), m, [x + sx * 0.05, y + 0.018 + 0.035, -0.02], { name: "cubby.shoe" });
        put(g, G.bev(0.07, 0.035, 0.08), m, [x + sx * 0.05, y + 0.018 + 0.0175, 0.1], { name: "cubby.toe" });
      }
    }
  put(g, G.bev(s.w + 0.02, 0.05, s.d + 0.01), P.frameLight(), [0, C.h + 0.025, 0], { name: "cubby.cap" });
  put(g, G.box(s.w - 0.08, 0.014, 0.006), P.glow(BRAND.cyan, 1.2), [0, C.h + 0.025, s.d / 2 + 0.005 + 0.003 + FLUSH], { name: "glow.cubby" });
  return g;
}

export function frontDesk(s: Size): THREE.Group {
  const g = new THREE.Group();
  const C = A.counter;
  put(g, G.bev(s.w, C.h - C.top, s.d - C.over), M.shell(), [0, (C.h - C.top) / 2, -C.over / 2], { name: "desk.body" });
  put(g, G.bev(s.w, C.top, s.d), mat(T.counter, { rough: 0.45 }), [0, C.h - C.top / 2, 0], { name: "desk.top" });
  const fz = s.d / 2 - C.over;
  put(g, G.box(s.w - 0.2, C.h - C.top - 0.3, 0.008), P.face(), [0, (C.h - C.top) / 2 + 0.04, fz + 0.004 + FLUSH], { name: "desk.panel" });
  put(g, G.box(s.w - 0.24, 0.016, 0.006), P.glow(BRAND.pink, 1.3), [0, 0.12, fz + 0.008 + 0.003 + FLUSH * 2], { name: "glow.desk" });
  brandMark(g, 0.34, [-s.w * 0.28, (C.h - C.top) / 2 + 0.06, fz + 0.008 + FLUSH * 3], { glow: 0.6, name: "glow.desk.mark" });
  const pin = buildPin("desk.pin");
  pin.scale.setScalar(1.15);
  pin.position.set(s.w * 0.12, C.h, -0.05);
  g.add(pin);
  put(g, G.sphere(A.ball.r), P.ball(BRAND.warning), [s.w * 0.22, C.h + A.ball.r, 0.02], { name: "desk.ball" });
  put(g, G.bev(0.42, 0.28, 0.03), P.frame(), [s.w * 0.36, C.h + 0.16, -0.12], { name: "desk.monitor", rot: [0, Math.PI, 0] });
  put(g, G.bev(0.06, 0.02, 0.06), P.frame(), [s.w * 0.36, C.h + 0.01, -0.12], { name: "desk.stand" });
  put(g, G.bev(0.24, 0.02, 0.34), mat(T.shoe[1], { rough: 0.6 }), [-s.w * 0.05, C.h + 0.01, 0.02], { name: "desk.shoebox" });
  return g;
}

export function pinStatue(s: Size): THREE.Group {
  const g = new THREE.Group();
  const St = A.statue;
  put(g, G.bev(s.w, St.plinth, s.d), P.frame(), [0, St.plinth / 2, 0], { name: "statue.plinth" });
  put(g, G.bev(s.w + 0.02, 0.03, s.d + 0.02), P.frameLight(), [0, St.plinth + 0.015, 0], { name: "statue.cap" });
  for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const n = new THREE.Vector3(Math.sin(r), 0, Math.cos(r));
    put(g, G.box(s.w - 0.1, 0.016, 0.006), P.glow(BRAND.pink, 1.3), [n.x * (s.w / 2 + 0.003 + FLUSH), St.plinth * 0.5, n.z * (s.d / 2 + 0.003 + FLUSH)], { name: "glow.statue", rot: [0, r, 0] });
  }
  const pin = buildPin("statue.pin");
  pin.scale.setScalar(St.scale);
  pin.position.set(0, St.plinth + 0.03, 0);
  g.add(pin);
  return g;
}
