import * as THREE from "three";
import { DISCO, LIGHTS, STAGE } from "../../../items/karaoke/dims";
import { BEAMS, beamMesh } from "../../../items/karaoke/models";
import { karaokeNow } from "../../../karaoke/now";
import { LYRIC, drawLyrics, shownAt } from "../../../karaoke/lyrics";
import { smooth } from "../../sequence";
import { clamp01 } from "../kit";
import { own, show } from "../salon/common";
import type { FxState, Live } from "../types";
import { SING, singHeld } from "./moves";

type Glowing = THREE.Mesh & { material: THREE.MeshStandardMaterial };

function meshes(o: THREE.Object3D | null): Glowing[] {
  const out: Glowing[] = [];
  o?.traverse((c) => {
    const m = c as Glowing;
    if (m.isMesh) out.push(m);
  });
  return out;
}

export function singLevel(st: Pick<FxState, "move" | "phase" | "t" | "cut">): number {
  if (st.move !== "karaoke" || st.phase === "idle") return 0;
  if (st.phase === "loop") return 1;
  if (st.phase === "enter") return smooth(clamp01((st.t - SING.grab[0]) / (SING.grab[1] - SING.grab[0])));
  return st.cut ? 1 - smooth(clamp01(st.t / SING.fade)) : 1 - smooth(clamp01((st.t - SING.bow) / SING.put));
}

const SPIN = (2 * Math.PI * DISCO.turns) / SING.loop;
const RISE = SING.enter - SING.grab[0];

function risen(t: number): { a: number; v: number } {
  const u = clamp01((t - SING.grab[0]) / RISE) * RISE;
  return { a: (SPIN * u * u) / (2 * RISE), v: (SPIN * u) / RISE };
}

export function discoAngle(st: Pick<FxState, "move" | "phase" | "t" | "cut" | "stopped">): number {
  if (st.move !== "karaoke" || st.phase === "idle") return 0;
  const top = risen(SING.enter).a;
  if (st.phase === "enter") return risen(st.t).a;
  if (st.phase === "loop") return top + SPIN * st.t;
  const from = st.stopped?.phase === "enter" ? risen(st.stopped.t) : { a: top + SPIN * (st.stopped?.t ?? 0), v: SPIN };
  const span = st.cut ? SING.fade : SING.bow + SING.put;
  const lead = from.v * span;
  const rest = 2 * Math.PI * Math.ceil((from.a + lead / 2) / (2 * Math.PI) - 1e-9);
  const s = clamp01(st.t / span);
  return from.a + (rest - from.a) * s * s * (3 - 2 * s) + lead * s * (1 - s) * (1 - s);
}

export function songMs(st: Pick<FxState, "time" | "started">, leadMs: number): number {
  return (st.time - (st.started ?? st.time)) * 1000 - leadMs;
}

function lyricScreen(face: THREE.Mesh | null): ((st: FxState, on: boolean) => void) | null {
  if (!face || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = LYRIC.px;
  const g = canvas.getContext("2d");
  if (!g) return null;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  face.material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  let key = "";
  return (st, on) => {
    const view = karaokeNow();
    const shown = shownAt(on ? view : null, on && view ? songMs(st, view.lead_ms) : 0);
    if (shown.key === key) return;
    key = shown.key;
    drawLyrics(g, shown);
    tex.needsUpdate = true;
  };
}

export function stageFx(live: Live) {
  const rest = live.part("karaoke.mic.rest");
  const lenses = STAGE.cans.map((_, k) => live.part(`karaoke.lens.${k}`) as Glowing | null);
  const beams = STAGE.cans.map((_, k) => {
    const can = live.part(`karaoke.can.${k}`);
    if (!can) return null;
    const m = beamMesh(k) as Glowing;
    can.add(m);
    return m;
  });
  const yokes = STAGE.heads.map((_, k) => live.part(`karaoke.yoke.${k}`));
  const glows = live.parts("glow.karaoke.stage.nosing").concat(live.parts("glow.karaoke.stage.step"), live.parts("glow.karaoke.cue.line"));
  const disco = live.extras.map((e) => e.getObjectByName("karaoke.disco.ball")).find((o): o is THREE.Object3D => !!o) ?? null;
  const spots = live.extras.map((e) => e.getObjectByName("karaoke.disco.spots")).find((o): o is THREE.Object3D => !!o) ?? null;
  const spotMeshes = meshes(spots);
  const tinted = [...lenses.filter((m): m is Glowing => !!m), ...glows.flatMap((g) => meshes(g)), ...spotMeshes];
  own([...tinted, ...(rest ? [rest] : [])]);
  const screen = lyricScreen(live.part("karaoke.screen.face") as THREE.Mesh | null);
  const colors = BEAMS.map((c) => new THREE.Color(c));
  return (st: FxState) => {
    const level = singLevel(st);
    const on = level > 0.001;
    const held = singHeld(st.phase, st.t, st.cut, st.stopped);
    if (rest) show(rest, true, st.move === "karaoke" ? 1 - held : 1);
    const time = st.time;
    const step = Math.floor(time / LIGHTS.cycle);
    lenses.forEach((m, k) => {
      if (!m) return;
      const c = colors[(k + step) % colors.length];
      m.material.emissive.copy(c);
      m.material.emissiveIntensity = LIGHTS.idle + level * (1.4 + 0.6 * Math.max(0, Math.sin(time * 2.2 + k)));
    });
    beams.forEach((m, k) => {
      if (!m) return;
      m.visible = on;
      if (!on) return;
      const c = colors[(k + step) % colors.length];
      m.material.color.copy(c);
      m.material.emissive.copy(c);
      m.material.opacity = 0.05 + 0.12 * level * (0.6 + 0.4 * Math.sin(time * 1.7 + k * 1.3));
    });
    yokes.forEach((y, k) => {
      if (!y) return;
      y.rotation.x = on ? 0.35 * Math.sin(time * 0.8 + k * Math.PI) * level : 0;
      y.rotation.z = on ? 0.3 * Math.sin(time * 0.6 + k) * level : 0;
    });
    for (const g of glows) for (const m of meshes(g)) m.material.emissiveIntensity = 0.7 + level * (0.9 + 0.5 * Math.max(0, Math.sin(time * 4)));
    const turn = discoAngle(st);
    if (disco) disco.rotation.y = turn;
    if (spots) {
      spots.rotation.y = turn;
      for (const m of spotMeshes) {
        m.visible = on;
        if (on) m.material.opacity = 0.18 + 0.22 * level;
      }
    }
    screen?.(st, on || st.move === "karaoke");
  };
}

export function jukeboxFx(live: Live) {
  const glows = [...live.parts("glow.jukebox.tube"), ...live.parts("glow.jukebox.crown")];
  const list = glows.flatMap((g) => meshes(g));
  own(list);
  return (st: FxState) => {
    const on = st.move === "listen_music.jukebox" && st.phase !== "idle";
    for (const [k, m] of list.entries()) m.material.emissiveIntensity = on ? 1.0 + 0.8 * Math.max(0, Math.sin(st.time * 3.1 + k)) : 0.9;
  };
}
