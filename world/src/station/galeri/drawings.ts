import * as THREE from "three";
import { listMade, madeFileUrl, type MadeDrawing } from "../../panel/library-api";
import { pickLang, type Lang } from "../../life/words";
import { NO_GHOST } from "../ghostwalls";
import { cube, merged, type Paint, type Parts } from "../kafe/scene";
import { HANG } from "./models";
import { GALERI_TONES as T } from "./theme";
import { setGeometry } from "../../scene/geometry";

// The engram's own drawings on the west room's north wall (owner's decision, 29 Dec 2026). They are BlackShard's
// AI-made images, which World only reads (GET /api/made?kind=drawings, the server's read-only proxy of BlackShard's
// GET /v1/state/drawings): the newest five hang framed in the wall's five slots, in BlackShard's own order, the same
// list the server reads to know which slots are hung (server/src/galeri.rs). When new drawings appear they are hung
// on the next look; with none, or with BlackShard out of reach, the wall shows one quiet card instead of empty frames.
//
// Cost: nothing is fetched before the station's first frame (the station itself loads after the house); the images
// are decoded once, drawn down into one size-capped atlas (GALLERY_ATLAS: six cells of 384 px, 3.5 MB of texture)
// and dropped; the frames, mats and labels are one merged mesh in the house's matte class and every picture plane
// plus the card is one textured mesh, so the whole wall is two draws.

export const GALLERY_ATLAS = { cols: 3, rows: 2, cell: 384, poll: 120, slots: 5 };
export const GALLERY_HANG = { mat: 0.07, bar: 0.045, depth: 0.04, min: 0.7, face: HANG.panel.t };

export type Hung = { id: string; title: string; width: number | null; height: number | null };
export type DrawingsState = "idle" | "asking" | "hung" | "none";
export type DrawingsOptions = {
  // Where the list comes from and how an image is decoded: the screen's own API by default, a stand-in in tests.
  list?: () => Promise<Hung[]>;
  image?: (id: string) => Promise<CanvasImageSource & { width: number; height: number }>;
  lang?: Lang;
  canvas?: () => HTMLCanvasElement | OffscreenCanvas | null;
};

type Slot = { at: number; box: [number, number, number, number]; w: number; h: number; label: [number, number] };
type Feature = { kind: string; box: [number, number, number, number]; at?: number; w?: number; h?: number; label?: [number, number] };

export type Drawings = {
  group: THREE.Group;
  state(): DrawingsState;
  hung(): Hung[];
  // Asks for the list now (the first look at the gallery does this itself).
  wake(): Promise<void>;
  // Every drawn frame, with the frame's step in seconds.
  update(dt: number): void;
  // Called with no argument whenever the wall is laid out anew, so the screen draws a frame for it.
  redraw(ask: () => void): void;
  moving(seen?: (s: THREE.Sphere) => boolean): boolean;
  // The frames as they stand, for the gates: each hung drawing's outer frame on the wall, [x0, y0, x1, y1] in metres.
  frames(): { id: string; slot: number; x0: number; x1: number; y0: number; y1: number }[];
};

const WORDS: Record<Lang, { title: string; line: string }> = {
  tr: { title: "Henüz eser yok", line: "Engramın çizimleri burada asılacak." },
  en: { title: "No works yet", line: "The engram's drawings will hang here." },
};

async function defaultList(): Promise<Hung[]> {
  const page = await listMade("drawings", 0, GALLERY_ATLAS.slots);
  return page.items.map((d: MadeDrawing) => ({ id: d.id, title: d.title, width: d.width, height: d.height }));
}

async function defaultImage(id: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = "async";
  img.src = madeFileUrl(id, "png");
  await img.decode();
  return img;
}

function defaultCanvas(): HTMLCanvasElement | null {
  return typeof document === "undefined" ? null : document.createElement("canvas");
}

// The outer frame of a drawing hung in a slot: as big as the slot allows at the drawing's own proportions, never
// thinner than `min` of the slot on its short side.
export function frameSize(slot: { w: number; h: number }, width: number | null, height: number | null): { w: number; h: number } {
  const aspect = width && height && width > 0 && height > 0 ? width / height : 1;
  const a = Math.min(slot.w / slot.h / GALLERY_HANG.min, Math.max((slot.w / slot.h) * GALLERY_HANG.min, aspect));
  return a >= slot.w / slot.h ? { w: slot.w, h: slot.w / a } : { w: slot.h * a, h: slot.h };
}

export function buildDrawings(features: Feature[], options: DrawingsOptions = {}): Drawings {
  const A = GALLERY_ATLAS;
  const H = GALLERY_HANG;
  const slots: Slot[] = features
    .filter((f) => f.kind === "slot")
    .map((f) => ({ at: f.at ?? 0, box: f.box, w: f.w ?? 1.5, h: f.h ?? 1.5, label: f.label ?? [f.box[2], f.box[1]] }))
    .sort((a, b) => a.at - b.at);
  const card = features.find((f) => f.kind === "card")?.box ?? null;
  const list = options.list ?? defaultList;
  const image = options.image ?? defaultImage;
  const lang = options.lang ?? (typeof window === "undefined" ? "tr" : pickLang(window.location.search, navigator.language));
  const group = new THREE.Group();
  group.name = "galeri.drawings";
  // Never ghosted (station/ghostwalls.ts): it lies flat on the hall's far wall, which never stands between the camera
  // and the engram, and it is laid out again after the station loads, which a load-time split cannot follow.
  group.userData[NO_GHOST] = true;
  // The wall's plane: every slot lies on the same north wall face, the panels' faces stand `face` proud of it.
  const wallZ = slots.length ? slots[0].box[1] : card?.[1] ?? 0;
  const faceZ = wallZ + H.face;
  const material = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, color: "#ffffff" });
  material.name = "galeri.drawings.picture";
  const pictures = new THREE.Mesh(new THREE.BufferGeometry(), material);
  pictures.name = "galeri.drawings.pictures";
  pictures.visible = false;
  group.add(pictures);
  let framing: THREE.Mesh[] = [];
  let canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  let texture: THREE.CanvasTexture | null = null;
  let state: DrawingsState = "idle";
  let shown: Hung[] = [];
  let asked = -Infinity;
  let pending: Promise<void> | null = null;
  let changed = false;
  let redrawAsk: (() => void) | null = null;
  let clock = 0;
  const centre = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  if (slots.length) {
    const x0 = Math.min(...slots.map((s) => s.box[0]));
    const x1 = Math.max(...slots.map((s) => s.box[2]));
    centre.set((x0 + x1) / 2, HANG.centre, wallZ);
    sphere.set(centre, (x1 - x0) / 2 + 2);
  }

  const atlas = () => {
    if (canvas) return canvas;
    canvas = (options.canvas ?? defaultCanvas)();
    if (!canvas) return null;
    canvas.width = A.cols * A.cell;
    canvas.height = A.rows * A.cell;
    texture = new THREE.CanvasTexture(canvas as HTMLCanvasElement);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    material.map = texture;
    material.needsUpdate = true;
    return canvas;
  };
  const cellUv = (k: number) => {
    const u0 = (k % A.cols) / A.cols;
    const v1 = 1 - Math.floor(k / A.cols) / A.rows;
    return { u0, u1: u0 + 1 / A.cols, v0: v1 - 1 / A.rows, v1 };
  };
  const ctx2d = () => (atlas() as HTMLCanvasElement | null)?.getContext("2d") as CanvasRenderingContext2D | null;

  // The card's cell: a warm white card with the two lines in the gallery's ink.
  const paintCard = () => {
    const c = ctx2d();
    if (!c) return;
    const k = A.slots;
    const x = (k % A.cols) * A.cell;
    const y = Math.floor(k / A.cols) * A.cell;
    const s = A.cell;
    c.fillStyle = T.label;
    c.fillRect(x, y, s, s);
    c.fillStyle = T.venue;
    c.fillRect(x + s * 0.12, y + s * 0.3, s * 0.14, s * 0.018);
    c.fillStyle = T.labelInk;
    c.textBaseline = "alphabetic";
    c.font = `600 ${Math.round(s * 0.085)}px system-ui, sans-serif`;
    c.fillText(WORDS[lang].title, x + s * 0.12, y + s * 0.46);
    c.font = `400 ${Math.round(s * 0.045)}px system-ui, sans-serif`;
    c.fillText(WORDS[lang].line, x + s * 0.12, y + s * 0.56, s * 0.78);
  };

  const quad = (pos: number[], uv: number[], idx: number[], x0: number, y0: number, x1: number, y1: number, z: number, k: number) => {
    const base = pos.length / 3;
    const c = cellUv(k);
    pos.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z);
    uv.push(c.u0, c.v0, c.u1, c.v0, c.u1, c.v1, c.u0, c.v1);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  let laid: ReturnType<Drawings["frames"]> = [];
  // Lays the wall out for what is hung: frames, mats, labels and picture planes, or the card alone.
  const lay = () => {
    for (const m of framing) {
      group.remove(m);
      m.geometry.dispose();
    }
    framing = [];
    laid = [];
    const parts: Parts = new Map();
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const ink: Paint = { surface: "matte", color: T.frameInk };
    const white: Paint = { surface: "matte", color: T.frameWhite };
    const labelPaint: Paint = { surface: "matte", color: T.label };
    const print: Paint = { surface: "matte", color: T.labelInk };
    const z0 = faceZ + 0.001;
    shown.forEach((d, k) => {
      const s = slots[k];
      if (!s) return;
      const cx = (s.box[0] + s.box[2]) / 2;
      const f = frameSize(s, d.width, d.height);
      const y = HANG.centre;
      const [fx0, fx1, fy0, fy1] = [cx - f.w / 2, cx + f.w / 2, y - f.h / 2, y + f.h / 2];
      laid.push({ id: d.id, slot: k, x0: fx0, x1: fx1, y0: fy0, y1: fy1 });
      // A slim black frame round a white mat; the picture sits in the mat's window.
      cube(parts, ink, fx0, fy1 - H.bar, z0, fx1, fy1, z0 + H.depth);
      cube(parts, ink, fx0, fy0, z0, fx1, fy0 + H.bar, z0 + H.depth);
      cube(parts, ink, fx0, fy0 + H.bar, z0, fx0 + H.bar, fy1 - H.bar, z0 + H.depth);
      cube(parts, ink, fx1 - H.bar, fy0 + H.bar, z0, fx1, fy1 - H.bar, z0 + H.depth);
      cube(parts, white, fx0 + H.bar, fy0 + H.bar, z0, fx1 - H.bar, fy1 - H.bar, z0 + H.depth * 0.5);
      const m = H.bar + H.mat;
      quad(pos, uv, idx, fx0 + m, fy0 + m, fx1 - m, fy1 - m, z0 + H.depth * 0.5 + 0.0015, k);
      // The label on the viewer's right, at the slot's fixed place: a white card with lines of print.
      const L = HANG.label;
      const lx = s.label[0];
      cube(parts, labelPaint, lx, L.y - L.h / 2, z0, lx + L.w, L.y + L.h / 2, z0 + L.t);
      for (let r = 0; r < 3; r++) cube(parts, print, lx + 0.012, L.y + 0.022 - r * 0.022 - 0.004, z0 + L.t, lx + 0.012 + L.w * (r ? 0.55 : 0.8), L.y + 0.022 - r * 0.022 + 0.004, z0 + L.t + 0.002);
    });
    if (!shown.length && card) {
      // The card: a small white card in a slim frame at the middle of the wall, at eye level.
      const cx = (card[0] + card[2]) / 2;
      const w = 0.62;
      const y = HANG.centre - 0.1;
      cube(parts, ink, cx - w / 2 - 0.02, y - w / 2 - 0.02, z0, cx + w / 2 + 0.02, y + w / 2 + 0.02, z0 + 0.012);
      quad(pos, uv, idx, cx - w / 2, y - w / 2, cx + w / 2, y + w / 2, z0 + 0.0135, A.slots);
    }
    for (const m of merged(parts, "galeri.drawings.frame")) {
      // Flat on the wall: no shadow of their own to cast.
      m.castShadow = false;
      group.add(m);
      framing.push(m);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    pictures.geometry.dispose();
    setGeometry(pictures, g);
    pictures.visible = idx.length > 0 && !!texture;
    changed = true;
    redrawAsk?.();
  };

  const ask = async () => {
    asked = clock;
    state = state === "idle" ? "asking" : state;
    let got: Hung[];
    try {
      got = (await list()).slice(0, Math.min(A.slots, slots.length));
    } catch {
      got = [];
    }
    const same = got.length === shown.length && got.every((d, k) => d.id === shown[k].id);
    if (same && state !== "asking") return;
    const c = ctx2d();
    const ready: Hung[] = [];
    for (const d of got) {
      if (!c) break;
      try {
        const img = await image(d.id);
        const k = ready.length;
        const x = (k % A.cols) * A.cell;
        const y = Math.floor(k / A.cols) * A.cell;
        // The picture's window in the mat has the frame's proportions less the mat: the image is cropped to exactly
        // those proportions (centred) and drawn down into its square cell, so the plane shows it undistorted.
        const iw = d.width ?? img.width;
        const ih = d.height ?? img.height;
        const f = frameSize(slots[k], iw, ih);
        const m = (H.bar + H.mat) * 2;
        const wa = (f.w - m) / (f.h - m);
        const [sw, sh] = img.width / img.height > wa ? [img.height * wa, img.height] : [img.width, img.width / wa];
        c.fillStyle = T.frameWhite;
        c.fillRect(x, y, A.cell, A.cell);
        c.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, A.cell, A.cell);
        ready.push({ ...d, width: iw, height: ih });
      } catch {
        // A drawing that will not load is left out; the rest close up behind it.
      }
    }
    paintCard();
    shown = ready;
    state = ready.length ? "hung" : "none";
    if (texture) texture.needsUpdate = true;
    lay();
  };

  const wake = () => {
    if (!pending) pending = ask().finally(() => (pending = null));
    return pending;
  };

  return {
    group,
    state: () => state,
    hung: () => [...shown],
    wake,
    update(dt) {
      // Its own clock, from the frames' steps: the screen's time can stand still (a frozen still, reduced motion).
      clock += Math.max(0, dt);
      // The first look on the station's first drawn frame (the station loads after the house), then every `poll` seconds.
      if (!pending && slots.length && (state === "idle" || clock - asked >= A.poll)) void wake();
    },
    moving(seen) {
      if (state === "idle" && !pending && slots.length && (!seen || seen(sphere))) void wake();
      const was = changed;
      changed = false;
      return was;
    },
    frames: () => laid.map((f) => ({ ...f })),
    redraw(ask) {
      redrawAsk = ask;
    },
  };
}
