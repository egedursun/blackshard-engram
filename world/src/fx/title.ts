import * as THREE from "three";
import { worldJoint, type Solved } from "../anim/frame";
import { BRAND } from "../scene/theme";

export const TITLE = { lift: 0.62, height: 0.16, chars: 32, px: 48, pad: 18, font: "600 32px system-ui, -apple-system, 'Segoe UI', sans-serif" };

export function shortTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > TITLE.chars ? `${clean.slice(0, TITLE.chars - 1).trimEnd()}…` : clean;
}

export type TitleLayer = { group: THREE.Group; text: string | null; set(text: string | null): void; update(s: Solved | null): void };

function canvasFor(text: string): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  const g = c.getContext("2d");
  if (!g) return null;
  g.font = TITLE.font;
  const w = Math.ceil(g.measureText(text).width) + TITLE.pad * 2;
  c.width = w;
  c.height = TITLE.px;
  g.font = TITLE.font;
  g.fillStyle = `${BRAND.card}d9`;
  const r = TITLE.px / 2;
  g.beginPath();
  g.roundRect(0, 0, w, TITLE.px, r);
  g.fill();
  g.strokeStyle = `${BRAND.cyan}88`;
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = BRAND.foreground;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, TITLE.px / 2 + 1);
  return c;
}

export function titleLayer(): TitleLayer {
  const group = new THREE.Group();
  group.name = "fx.title";
  let sprite: THREE.Sprite | null = null;
  const layer: TitleLayer = {
    group,
    text: null,
    set(text) {
      const next = text ? shortTitle(text) : null;
      if (next === layer.text) return;
      layer.text = next;
      if (sprite) {
        group.remove(sprite);
        (sprite.material as THREE.SpriteMaterial).map?.dispose();
        sprite.material.dispose();
        sprite = null;
      }
      if (!next) return;
      const canvas = canvasFor(next);
      const map = canvas ? new THREE.CanvasTexture(canvas) : null;
      if (map) map.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: false });
      sprite = new THREE.Sprite(mat);
      sprite.name = `fx.title.${next}`;
      sprite.renderOrder = 10;
      const aspect = canvas ? canvas.width / canvas.height : Math.max(2, next.length * 0.5);
      sprite.scale.set(TITLE.height * aspect, TITLE.height, 1);
      group.add(sprite);
    },
    update(s) {
      group.visible = !!s && !!sprite && s.opacity > 0.05;
      if (!s || !sprite) return;
      const head = worldJoint(s, "head", [0, 0.25, 0]);
      sprite.position.set(head.x, head.y + TITLE.lift, head.z);
      sprite.material.opacity = s.opacity;
    },
  };
  return layer;
}
