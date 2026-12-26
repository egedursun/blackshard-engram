import * as THREE from "three";
import { stationPlacements } from "../items/catalog";
import { listMade, madeFileUrl } from "../panel/library-api";
import { canvasFace } from "./galeri";
import { GALERI } from "./rules";
import { STATION_TONES as T } from "./theme";

export type Works = { group: THREE.Group; show(urls: string[]): void; update(time: number): boolean; pending(): boolean };

export async function drawingUrls(): Promise<string[]> {
  const page = await listMade("drawings", 0, GALERI.works.limit);
  return page.items.map((d) => madeFileUrl(d.id, "png"));
}

export function buildWorks(): Works {
  const W = GALERI.works;
  const panels = stationPlacements().filter((p) => p.kind === "galeri panosu");
  const cols = Math.max(1, Math.ceil(Math.sqrt(panels.length)));
  let canvas: HTMLCanvasElement | null = null;
  let paint: CanvasRenderingContext2D | null = null;
  let texture: THREE.CanvasTexture | null = null;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  panels.forEach((p, k) => {
    const c = canvasFace({ w: p.w, d: p.d, glass: false, variant: p.variant });
    m.makeRotationY(p.yaw).setPosition(p.x, 0, p.z);
    const u0 = (k % cols) / cols;
    const v0 = 1 - (Math.floor(k / cols) + 1) / cols;
    const base = positions.length / 3;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      v.set((sx * c.w) / 2, c.y + (sy * c.h) / 2, c.z + 0.004).applyMatrix4(m);
      positions.push(v.x, v.y, v.z);
      uvs.push(u0 + ((sx + 1) / 2) * (1 / cols), v0 + ((sy + 1) / 2) * (1 / cols));
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "station.works";
  const group = new THREE.Group();
  group.name = "station.works";
  group.add(mesh);
  group.visible = false;
  let images: HTMLImageElement[] = [];
  let shown = -1;
  let dirty = false;

  const surface = () => {
    if (canvas) return;
    canvas = document.createElement("canvas");
    canvas.width = canvas.height = cols * W.cell;
    paint = canvas.getContext("2d");
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    material.map = texture;
    material.needsUpdate = true;
  };

  const draw = (offset: number) => {
    surface();
    const ctx = paint;
    if (!ctx || !canvas || !texture) return;
    ctx.fillStyle = T.galeri.canvas;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    panels.forEach((p, k) => {
      const x0 = (k % cols) * W.cell;
      const y0 = Math.floor(k / cols) * W.cell;
      ctx.fillStyle = GALERI.primed[p.index % GALERI.primed.length];
      ctx.fillRect(x0, y0, W.cell, W.cell);
      const img = images.length ? images[(offset + k) % images.length] : null;
      if (!img || !img.naturalWidth || (images.length < panels.length && k >= images.length)) return;
      const c = canvasFace({ w: p.w, d: p.d, glass: false, variant: p.variant });
      const cw = W.cell;
      const ch = W.cell;
      const frameAspect = c.w / c.h;
      const imgAspect = img.naturalWidth / img.naturalHeight;
      const fw = imgAspect > frameAspect ? cw : (ch * imgAspect) / frameAspect;
      const fh = imgAspect > frameAspect ? (cw * frameAspect) / imgAspect : ch;
      ctx.drawImage(img, x0 + (cw - fw) / 2, y0 + (ch - fh) / 2, fw, fh);
    });
    texture.needsUpdate = true;
    dirty = true;
  };

  return {
    group,
    show(urls) {
      const list = urls.map((url) => {
        const img = new Image();
        img.decoding = "async";
        img.onload = () => {
          shown = -1;
        };
        img.src = url;
        return img;
      });
      images = list;
      shown = -1;
    },
    update(time) {
      group.visible = images.some((i) => i.naturalWidth > 0);
      if (!images.length) return false;
      const step = images.length > panels.length ? Math.floor(time / W.rotate) % images.length : 0;
      if (step !== shown) {
        shown = step;
        draw(step);
      }
      const was = dirty;
      dirty = false;
      return was;
    },
    pending: () => shown === -1 && images.some((i) => i.naturalWidth > 0),
  };
}
