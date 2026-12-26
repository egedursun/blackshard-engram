import * as THREE from "three";
import { worldJoint, type Solved } from "../anim/frame";
import { SCREEN_UP } from "../scene/camera";
import { BRAND } from "../scene/theme";
import { TITLE_PLATE } from "./mark-rules";
import { chamferedRect, faceHexes, facetHex } from "./marks";

export const TITLE = { lift: 0.62, height: 0.16, chars: 32, px: 48, pad: 18, font: "600 32px system-ui, -apple-system, 'Segoe UI', sans-serif" };

export function shortTitle(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > TITLE.chars ? `${clean.slice(0, TITLE.chars - 1).trimEnd()}…` : clean;
}

export type TitleLayer = { group: THREE.Group; text: string | null; set(text: string | null): void; update(s: Solved | null): void; clear(top: THREE.Vector3 | null): void };

export function titleOutline(w: number, h: number, inset = 0): [number, number][] {
  const P = TITLE_PLATE;
  return chamferedRect(w / 2 - inset, h / 2 - inset, Math.max(0, P.chamfer - inset * (2 - Math.SQRT2))).map(([x, y]) => [x + w / 2, h / 2 - y]);
}

function poly(g: CanvasRenderingContext2D, pts: [number, number][]): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

function ring(g: CanvasRenderingContext2D, outer: [number, number][], inner: [number, number][], color: (i: number) => string): void {
  outer.forEach((_, i) => {
    const j = (i + 1) % outer.length;
    g.fillStyle = color(i);
    poly(g, [outer[i], outer[j], inner[j], inner[i]]);
    g.fill();
  });
}

function plate(g: CanvasRenderingContext2D, w: number, h: number): void {
  const P = TITLE_PLATE;
  const edge = titleOutline(w, h, P.keyline);
  const inner = titleOutline(w, h, P.keyline + P.rim);
  const core = titleOutline(w, h, P.keyline + P.rim + P.inset);
  const face = faceHexes(BRAND.cyan);
  g.globalAlpha = P.faceAlpha;
  g.fillStyle = BRAND.background;
  poly(g, titleOutline(w, h));
  g.fill();
  g.globalAlpha = 1;
  ring(g, edge, inner, (i) => facetHex(BRAND.cyan, i));
  g.globalAlpha = P.faceAlpha;
  ring(g, inner, core, (i) => face.inset[i]);
  const fill = g.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, face.top);
  fill.addColorStop(1, face.bottom);
  g.fillStyle = fill;
  poly(g, core);
  g.fill();
  g.globalAlpha = 1;
}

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
  plate(g, w, TITLE.px);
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
  const base = new THREE.Vector3();
  let above: THREE.Vector3 | null = null;
  const place = () => {
    if (!sprite) return;
    sprite.position.copy(base);
    if (!above) return;
    const need = above.dot(SCREEN_UP) + TITLE_PLATE.gap + TITLE.height / 2 - base.dot(SCREEN_UP);
    if (need > 0) sprite.position.y += need / SCREEN_UP.y;
  };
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
      place();
    },
    update(s) {
      group.visible = !!s && !!sprite && s.opacity > 0.05;
      if (!s || !sprite) return;
      const head = worldJoint(s, "head", [0, 0.25, 0]);
      base.set(head.x, head.y + TITLE.lift, head.z);
      place();
      sprite.material.opacity = s.opacity;
    },
    clear(top) {
      above = top ? top.clone() : null;
      place();
    },
  };
  return layer;
}
