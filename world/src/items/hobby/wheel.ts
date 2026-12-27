import * as THREE from "three";
import { FLUSH, G, group, put } from "../kit";
import { SEAT_HEIGHT } from "../furniture";
import type { Size } from "../spec";
import { HOBBY_DIMS as D, HOBBY_TONES as T } from "./rules";
import { H, oct } from "./parts";
import { HOBBY_THEME as HT } from "../../scene/theme-hobby";

export const WHEEL = {
  head: D.wheel.headY,
  clayAt: D.wheel.headY + 0.016,
  center: (d: number): number => d / 2 - D.wheel.reach,
  seat: (d: number): number => d / 2 - D.wheel.reach - D.wheel.seatGap,
};

function potteryWheel(s: Size): THREE.Group {
  const g = new THREE.Group();
  g.name = "pottery_wheel";
  const W = D.wheel;
  const w = group(g, [0, 0, WHEEL.center(s.d)], 0, "wheel.unit");
  put(w, G.bev(W.base, W.baseH - 0.03, W.base, 0.02), H.wheel(), [0, 0.03 + (W.baseH - 0.03) / 2, 0], { name: "wheel.body" });
  put(w, G.bev(0.34, 0.03, 0.34, 0.008), H.iron(), [0, 0.015, 0], { name: "wheel.foot" });
  put(w, G.facetRing(W.pan, 0.03, W.panH, 8), H.wheel(), [0, W.baseH + W.panH / 2, 0], { name: "wheel.pan", rot: [Math.PI / 2, 0, Math.PI / 8] });
  put(w, G.facetDisc(W.pan - 0.015, 8), H.slip(), [0, W.baseH + 0.004, 0], { name: "wheel.pan.floor", rot: [-Math.PI / 2, 0, Math.PI / 8] });
  oct(w, 0.03, W.headY - W.baseH, H.iron(), [0, W.baseH + (W.headY - W.baseH) / 2, 0], "wheel.shaft");
  const head = group(w, [0, W.headY, 0], 0, "wheel.head");
  oct(head, W.head, 0.024, H.steel(), [0, 0, 0], "wheel.head.plate");
  put(head, G.bev(W.head * 1.2, 0.004, 0.012), H.iron(), [0, 0.0135, 0], { name: "wheel.head.mark" });
  const clay = group(w, [0, WHEEL.clayAt, 0], 0, "wheel.clay");
  for (let k = 0; k < W.clay; k++) oct(clay, 0.07, W.clayH, H.clay(), [0, W.clayH / 2 + k * W.clayH, 0], `wheel.clay.${k}`, 0.07);
  clay.visible = false;
  const tray = group(w, [-0.24, 0, 0.18], 0, "wheel.tray");
  oct(tray, 0.07, 0.12, H.wheel(), [0, 0.06, 0], "tray.bucket", 0.08);
  oct(tray, 0.07, 0.004, H.slip(), [0, 0.122 + FLUSH, 0], "tray.water", 0.072);
  put(w, G.bev(0.05, 0.022, 0.04, 0.008), H.tone(HT.detail.sponge, 0.95), [-0.12, W.baseH + 0.015, 0.1], { name: "wheel.sponge" });
  const pedal = group(w, [0.24, 0, 0.14], 0, "wheel.pedal");
  put(pedal, G.bev(0.12, 0.03, 0.2, 0.006), H.iron(), [0, 0.015, 0], { name: "pedal.base" });
  put(pedal, G.bev(0.1, 0.018, 0.16, 0.004), H.tone(HT.detail.pedal, 0.5), [0, 0.042, 0.01], { name: "pedal.plate", rot: [-0.18, 0, 0] });
  const st = group(g, [0, 0, WHEEL.seat(s.d)], 0, "wheel.stool");
  put(st, G.facet(W.stool, W.stool, 0.04, 8), H.walnut(), [0, SEAT_HEIGHT - 0.02, 0], { name: "stool.seat" });
  put(st, G.facet(W.stool - 0.012, W.stool - 0.012, 0.012, 8), H.tone(T.indigo, 0.85), [0, SEAT_HEIGHT + 0.006, 0], { name: "stool.cushion" });
  put(st, G.bev(0.05, SEAT_HEIGHT - 0.06, 0.05, 0.006), H.iron(), [0, 0.02 + (SEAT_HEIGHT - 0.06) / 2, 0], { name: "stool.column" });
  put(st, G.facet(0.11, 0.12, 0.02, 8), H.iron(), [0, 0.01, 0], { name: "stool.base" });
  return g;
}

export const WHEEL_STATIONS = { pottery_wheel: { build: potteryWheel } };
