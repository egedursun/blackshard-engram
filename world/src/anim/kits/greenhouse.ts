import * as THREE from "three";
import { fade } from "../../fx/glow";
import { heldMatrix } from "../../fx/held";
import { GH_PROPS } from "../../fx/props/greenhouse";
import { plantAt } from "../../garden/catalog";
import { TOOLS, stationGeo } from "../../items/greenhouse";
import { TONES } from "../../scene/theme";
import { GARDEN_MOVES, GH_LOOPS, pruneSnips, repotScoop, sowSeeding, toolsOut, waterTilt } from "./greenhouse/moves";
import type { FxState, Kit, Live } from "./types";

const T = TONES.greenhouse;

export const GARDEN_FX = { drops: 16, bits: 10, fall: 0.8, stream: 2.4, pourFrom: 0.4 };

function pool(live: Live, n: number, geo: THREE.BufferGeometry, color: string, name: string, opacity = 1): THREE.Mesh[] {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.3, transparent: opacity < 1, opacity });
  return Array.from({ length: n }, () => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.name = name;
    mesh.castShadow = false;
    mesh.visible = false;
    live.overlay.add(mesh);
    return mesh;
  });
}

function gardenFx(live: Live) {
  const parts = new Map(TOOLS.map((t) => [t, live.parts(`gh_tool.${t}`).filter((o) => o.name === `gh_tool.${t}` && o.parent?.name !== `gh_tool.${t}`)]));
  const drops = pool(live, GARDEN_FX.drops, new THREE.BoxGeometry(0.011, 0.016, 0.011), T.water, "fx.water", 0.85);
  for (const d of drops) d.scale.set(1, 2.6, 1);
  const bits = pool(live, GARDEN_FX.bits, new THREE.BoxGeometry(0.014, 0.003, 0.01), T.leaf, "fx.clip");
  const soilY = stationGeo(plantAt(live.id)?.id ?? "", live.place.w, live.place.d).soil.y;
  const spout = new THREE.Vector3();
  const v = new THREE.Vector3();
  return (st: FxState) => {
    const out = toolsOut(st);
    for (const [tool, list] of parts) for (const o of list) fade(o, 1 - (out.get(tool) ?? 0));
    for (const m of [...drops, ...bits]) m.visible = false;
    if (st.phase !== "loop" || !st.actor) return;
    live.root.updateMatrixWorld(true);
    const heldOf = (kind: string) => st.actor!.held.find((h) => h.kind === kind);
    if (st.move === "water_plants") {
      const can = heldOf("gh_can");
      if (!can || waterTilt(st.t) < GARDEN_FX.pourFrom * GH_LOOPS.water.tilt) return;
      spout.set(...GH_PROPS.can.spout).applyMatrix4(heldMatrix(st.actor, can));
      const fall = Math.max(0.05, spout.y - soilY);
      drops.forEach((d, i) => {
        const ph = (((st.t * GARDEN_FX.stream + i / drops.length) % 1) + 1) % 1;
        v.set(spout.x + 0.012 * Math.sin(i * 2.3), spout.y - ph * fall, spout.z + 0.012 * Math.cos(i * 1.7));
        d.position.copy(live.overlay.worldToLocal(v.clone()));
        d.visible = true;
      });
      return;
    }
    const emit = (times: number[], from: THREE.Vector3, color: string) => {
      let k = 0;
      for (const at of times) {
        const age = st.t - at;
        if (age < 0 || age > GARDEN_FX.fall) continue;
        for (let j = 0; j < 3 && k < bits.length; j++, k++) {
          const b = bits[k];
          (b.material as THREE.MeshStandardMaterial).color.set(color);
          const q = age / GARDEN_FX.fall;
          v.set(from.x + 0.03 * Math.sin(j * 2.1 + at), from.y - q * Math.max(0.05, from.y - soilY), from.z + 0.03 * Math.cos(j * 1.3 + at));
          b.position.copy(live.overlay.worldToLocal(v.clone()));
          b.rotation.set(age * 6 + j, age * 4, 0);
          b.visible = true;
        }
      }
    };
    if (st.move === "prune" || st.move === "pick_flowers") {
      const sh = heldOf("gh_shears");
      if (!sh) return;
      v.set(0, 0, 0.11).applyMatrix4(heldMatrix(st.actor, sh));
      const from = v.clone();
      const times = st.move === "prune" ? pruneSnips(st.t) : [1, 2, 3].map((i) => (i - 1) * GH_LOOPS.flowers.seg + GH_LOOPS.flowers.snip).filter((x) => x <= st.t);
      emit(times.slice(-3), from, T.leaf);
      return;
    }
    if (st.move === "sow" && sowSeeding(st.t)) {
      const pack = heldOf("gh_seeds");
      if (!pack) return;
      v.set(0, -0.06, 0.03).applyMatrix4(heldMatrix(st.actor, pack));
      const base = Math.floor(st.t / 0.25) * 0.25;
      emit([base - 0.5, base - 0.25, base], v.clone(), T.seed);
      return;
    }
    if (st.move === "repot" && repotScoop(st.t)) {
      const tr = heldOf("gh_trowel");
      if (!tr) return;
      v.set(...GH_PROPS.trowel.tip).applyMatrix4(heldMatrix(st.actor, tr));
      emit([st.t - 0.1, st.t - 0.3], v.clone(), T.soil);
    }
  };
}

export const GREENHOUSE_KITS: Kit[] = [{ kind: "plant_bed", face: 2, open: 1, upright: 1, moves: GARDEN_MOVES, fx: gardenFx }];

export const KITS: Kit[] = GREENHOUSE_KITS;
