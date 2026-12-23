import * as THREE from "three";
import { DESK_HEIGHT } from "../../items/furniture";
import { HACKER } from "../../items/command/komuta";
import { fxMat } from "../../fx/glow";
import type { Frame } from "../frame";
import { hunch } from "../stance";
import { body, bump, hand, lerp3, spotOf } from "./kit";
import { spot } from "../spots";
import { chairNow, chairPlan, deskFrame, placeChair, DESK_SIT } from "./seat";
import type { Ctx, FxState, Info, Kit, Live, MoveDef, Phase } from "./types";

export const HACK = {
  enter: DESK_SIT.enter,
  exit: DESK_SIT.exit,
  keyY: DESK_HEIGHT + 0.045,
  keyZ: 0.17,
  keyHalf: 0.05,
  shellRun: 3.0,
  crack: 0.8,
  strokes: 14,
  lightRows: 9,
  lightCols: 4,
  lean: 0.75,
  hover: 0.06,
  tap: 0.025,
};

function keyPoint(ctx: Ctx, x: number, z = HACK.keyZ, lift = 0): [number, number, number] {
  return spotOf(ctx).model(HACKER.userX + x, HACK.keyY + lift, z);
}

function typing(ctx: Ctx, f: Frame, t: number, from: number, to: number): Frame {
  const span = to - from;
  const n = HACK.strokes;
  const k = Math.min(Math.max((t - from) / span, 0), 0.9999);
  const i = Math.floor(k * n);
  const local = k * n - i;
  const left = i % 2 === 0;
  const tap = Math.sin(Math.PI * local);
  f.body = hunch(f.body, HACK.lean);
  const jitter = (s: number) => ((Math.sin(s * 12.9898) * 43758.5453) % 1 + 1) % 1;
  const xl = -HACK.keyHalf - 0.03 + jitter(i + 1) * 0.08;
  const xr = HACK.keyHalf + 0.03 - jitter(i + 7) * 0.08;
  const zl = HACK.keyZ - 0.03 + jitter(i + 3) * 0.05;
  const zr = HACK.keyZ - 0.03 + jitter(i + 9) * 0.05;
  f.hands.L = hand(keyPoint(ctx, xl, zl, HACK.hover - (left ? HACK.tap * tap : 0)), 1, { elbow: [0.7, -1, -0.2], wrist: [0.15, 0, 0] });
  f.hands.R = hand(keyPoint(ctx, xr, zr, HACK.hover - (!left ? HACK.tap * tap : 0)), 1, { elbow: [-0.7, -1, -0.2], wrist: [0.15, 0, 0] });
  f.look = { p: spotOf(ctx).model(HACKER.userX, HACKER.lowerY, HACKER.screenZ), w: 0.8 };
  return f;
}

function shellRunLoop(ctx: Ctx, f: Frame, t: number): Frame {
  const crack = bump(t, 0, HACK.crack, 0.25);
  typing(ctx, f, t, HACK.crack * 0.85, HACK.shellRun);
  if (crack > 0) {
    const push = Math.sin(Math.min(1, t / HACK.crack) * Math.PI * 2) * 0.04;
    const mid = body(f, [0, 0.98, 0.27 + push]);
    const l = lerp3(f.hands.L!.p, [mid[0], mid[1], mid[2]], crack);
    const r = lerp3(f.hands.R!.p, [mid[0], mid[1], mid[2]], crack);
    const side = body(f, [0.035, 0, 0]);
    const dx = side[0] - f.x;
    const dz = side[2] - f.y;
    f.hands.L = hand([l[0] + dx * crack, l[1], l[2] + dz * crack], 1, { elbow: [1, -0.6, -0.2], wrist: [0, 0, -0.6 * crack] });
    f.hands.R = hand([r[0] - dx * crack, r[1], r[2] - dz * crack], 1, { elbow: [-1, -0.6, -0.2], wrist: [0, 0, 0.6 * crack] });
  }
  return f;
}

function hackerMove(id: string, loop: number, work: (ctx: Ctx, f: Frame, t: number) => Frame): MoveDef {
  return {
    id,
    group: "tool",
    item: "hacker_station",
    held: null,
    enter: HACK.enter,
    loop,
    exit: HACK.exit,
    exitBlend: DESK_SIT.blend,
    facing: "pose",
    allow: [{ body: /^(hips|thigh)/, part: /^chair\.(cushion|seat)$/ }],
    frame(ctx: Ctx, phase: Phase, t: number, info: Info) {
      const s = spotOf(ctx);
      const plan = chairPlan(s);
      return deskFrame(s, plan, phase, t, HACK.enter, HACK.exit, info, (f, lt) => work(ctx, f, lt));
    },
  };
}

const shellRun = hackerMove("shell_run", HACK.shellRun, (ctx, f, t) => shellRunLoop(ctx, f, t));

function hackerFx(live: Live) {
  const s = { w: live.place.w, d: live.place.d };
  const tx = s.w / 2 - HACKER.towerW / 2;
  const lights: THREE.Mesh[] = [];
  const geo = new THREE.BoxGeometry(0.032, 0.014, 0.004);
  for (let r = 0; r < HACK.lightRows; r++)
    for (let c = 0; c < HACK.lightCols; c++) {
      const m = new THREE.Mesh(geo, fxMat("#59d6e8", 0));
      m.position.set(tx - 0.08 + c * 0.05, 0.26 + r * 0.075, s.d / 2 - 0.002);
      m.name = "fx.server.wave";
      live.overlay.add(m);
      lights.push(m);
    }
  const plan = { s: null as ReturnType<typeof chairPlan> | null };
  return (st: FxState) => {
    const id = st.move;
    const active = id && id.startsWith("shell_run");
    lights.forEach((m, i) => {
      const r = Math.floor(i / HACK.lightCols);
      const wave = active && st.phase === "loop" ? Math.max(0, Math.sin(st.t * 6 - r * 0.7)) : 0;
      (m.material as THREE.MeshStandardMaterial).emissiveIntensity = 2.2 * wave;
      m.visible = wave > 0.02;
    });
    if (!plan.s) plan.s = chairPlanFor(live);
    placeChair(live, 0, chairNow(plan.s, st, HACK.enter, HACK.exit));
  };
}

function chairPlanFor(live: Live) {
  return chairPlan(spot(live.id));
}

export const KITS: Kit[] = [{ kind: "hacker_station", moves: [shellRun], fx: hackerFx }];

