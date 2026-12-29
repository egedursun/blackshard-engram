import * as THREE from "three";
import { spot } from "../../spots";
import { smooth } from "../../sequence";
import { PLAJ_CONTACT as C } from "../../../station/plaj/contact";
import { SKIP, touches } from "./skip";
import { notePlaj } from "./states";
import type { FxState, FxUpdate, Live } from "../types";

// The rings a skipping stone leaves where it touches the lagoon: a square of four thin bars on the water at each
// touch, born at the touch's own loop time, growing and fading over SKIP.ring.life. A pure function of the play's
// time: a screen that comes back to the front draws the rings where they are, never the ones it missed.
const RINGS = SKIP.hops.length;
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export function skipFx(live: Live): FxUpdate {
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xe6fbff, transparent: true, opacity: 0.32, depthWrite: false }), RINGS * 4);
  bars.name = "fx.plaj.ring";
  bars.frustumCulled = false;
  bars.castShadow = false;
  bars.renderOrder = 3;
  live.overlay.add(bars);
  const s = spot(live.id);
  const hits = touches(s);
  // The overlay hangs off the item's root: the rings are placed in its local frame.
  const inverse = new THREE.Matrix4();
  return (st: FxState) => {
    notePlaj(live.id, st);
    live.root.updateMatrixWorld();
    inverse.copy(live.root.matrixWorld).invert();
    // The throw's loop time: in the loop its own time, in the exit the stopped loop time run on.
    const lt = st.move === "plaj_skip" ? (st.phase === "loop" ? st.t : st.phase === "exit" && st.stopped?.phase === "loop" ? st.stopped.t + st.t : -1) : -1;
    let any = false;
    hits.forEach((h, r) => {
      const u = lt < 0 ? 2 : (lt - h.t) / SKIP.ring.life;
      const on = u >= 0 && u <= 1;
      const half = SKIP.ring.start + SKIP.ring.grow * Math.max(0, u);
      const fade = on ? (1 - u) * smooth(Math.min(1, u * 6)) : 0;
      for (let e = 0; e < 4; e++) {
        const i = r * 4 + e;
        if (fade <= 0.002) {
          m4.makeScale(0, 0, 0);
          bars.setMatrixAt(i, m4);
          continue;
        }
        any = true;
        const a = (e * Math.PI) / 2;
        pos.set(h.at[0] + Math.sin(a) * half, C.lagoon.water + 0.002, h.at[2] + Math.cos(a) * half).applyMatrix4(inverse);
        q.setFromAxisAngle(UP, a);
        m4.compose(pos, q, scl.set(half * 2 * fade + 0.02, 0.002, 0.012));
        bars.setMatrixAt(i, m4);
      }
    });
    bars.instanceMatrix.needsUpdate = true;
    bars.visible = any;
  };
}
