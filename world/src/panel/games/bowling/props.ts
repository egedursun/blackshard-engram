import * as THREE from "three";
import { G, mat } from "../../../items/kit";
import { ball } from "../../../items/facet";
import { Parts, facet, hull, lathe, prism } from "../pool/shape";
import { BOWL_TONES } from "../../../scene/theme";
import { laneCanvas, swirlCanvas, type LaneSection } from "../../../scene/bowling-canvas";
import { BALL, BALL_TEX, LANE, LANE_TEX, PIN, ROUGH } from "./rules";

export const BOARD = LANE.width / LANE.boards;
export const PITCH = LANE.width + 2 * LANE.gutter + LANE.cap;

export const boardX = (b: number, left = false): number => (left ? -1 : 1) * (LANE.width / 2 - (b - 0.5) * BOARD);

export function pinSpots(): [number, number][] {
  const row = PIN.spacing * Math.sin(Math.PI / 3);
  const at = (r: number, k: number): [number, number] => [(k * PIN.spacing) / 2, LANE.head + r * row];
  return [at(0, 0), at(1, -1), at(1, 1), at(2, -2), at(2, 0), at(2, 2), at(3, -3), at(3, -1), at(3, 1), at(3, 3)];
}

export type LaneSet = { group: THREE.Group; textures: THREE.Texture[] };

export function buildLanes(count: number, glow: string[]): LaneSet {
  const textures: THREE.Texture[] = [];
  const sections: (LaneSection & { rough: number; name: string })[] = [
    { from: -LANE.approach, to: 0, base: BOWL_TONES.approach, px: 1024, rough: ROUGH.approach, name: "approach" },
    { from: 0, to: LANE.oil, base: BOWL_TONES.lane, px: 2048, rough: ROUGH.oil, name: "oil" },
    { from: LANE.oil, to: LANE.head - 0.5, base: BOWL_TONES.dry, px: 1024, rough: ROUGH.dry, name: "dry" },
  ];
  const group = new THREE.Group();
  group.name = "bowling.lanes";
  const parts = new Parts();
  for (const s of sections) {
    const tex = new THREE.CanvasTexture(laneCanvas(s, LANE, LANE_TEX));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    textures.push(tex);
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: s.rough, metalness: 0 });
    m.name = `[bowling.lane.${s.name}]`;
    const geos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < count; i++) {
      const w = s.name === "approach" ? LANE.width + 2 * LANE.gutter + LANE.cap : LANE.width;
      const g = new THREE.PlaneGeometry(w, s.to - s.from);
      if (s.name === "approach") {
        const uv = g.getAttribute("uv") as THREE.BufferAttribute;
        const k = w / LANE.width;
        for (let j = 0; j < uv.count; j++) uv.setX(j, (uv.getX(j) - 0.5) * k + 0.5);
      }
      g.rotateX(-Math.PI / 2);
      g.translate(laneX(i), 0, -(s.from + s.to) / 2);
      geos.push(g);
    }
    tex.wrapS = THREE.ClampToEdgeWrapping;
    const mesh = new THREE.Mesh(mergeAll(geos), m);
    mesh.receiveShadow = true;
    mesh.name = `bowling.lane.${s.name}`;
    group.add(mesh);
  }
  const deck = mat(BOWL_TONES.deck, { rough: 0.3 });
  const steel = mat(BOWL_TONES.gutter, { rough: 0.35, metal: 0.55 });
  const cap = mat(BOWL_TONES.cap, { rough: 0.45 });
  const kick = mat(BOWL_TONES.kickback, { rough: 0.5 });
  const pit = mat(BOWL_TONES.pit, { rough: 1 });
  const curtain = mat(BOWL_TONES.curtain, { rough: 0.95 });
  const gutterGeo = gutter();
  for (let i = 0; i < count; i++) {
    const x0 = laneX(i);
    parts.add(G.box(LANE.width, 0.01, LANE.deckEnd - LANE.head + 0.5), deck, [x0, -0.005, -(LANE.head - 0.5 + LANE.deckEnd) / 2]);
    for (const xs of [-1, 1]) {
      const g = gutterGeo.clone();
      parts.add(g, steel, [x0 + xs * (LANE.width / 2 + LANE.gutter / 2), 0, -(LANE.deckEnd + 0.4) / 2 + 0.2]);
      const cx = x0 + xs * (LANE.width / 2 + LANE.gutter + LANE.cap / 2);
      parts.add(G.bev(LANE.cap, 0.05, LANE.kickback.from, 0.006), cap, [cx, 0.0, -LANE.kickback.from / 2]);
      const kh = LANE.kickback.height;
      parts.add(G.bev(LANE.cap, kh, LANE.kickback.to - LANE.kickback.from, 0.01), kick, [cx, kh / 2 - 0.02, -(LANE.kickback.from + LANE.kickback.to) / 2]);
    }
    parts.add(G.box(LANE.width + 2 * LANE.gutter, 0.4, 0.9), pit, [x0, -0.25, -(LANE.deckEnd + 0.45)]);
    parts.add(G.box(LANE.width + 2 * LANE.gutter + 0.2, 1.3, 0.04), curtain, [x0, 0.3, -(LANE.deckEnd + 0.95)]);
  }
  group.add(parts.build("bowling.lane.frame"));
  const strips = new Parts();
  for (let i = 0; i < count; i++)
    for (const xs of [-1, 1]) {
      const cx = laneX(i) + xs * (LANE.width / 2 + LANE.gutter + LANE.cap / 2);
      strips.add(G.box(0.012, 0.004, LANE.kickback.from - 1.4), mat(glow[i] ?? glow[0], { rough: 0.4, glow: 1.3 }), [cx, 0.052, -(LANE.kickback.from - 1.4) / 2 - 0.6]);
    }
  group.add(strips.build("glow.bowling.strips", { cast: false, receive: false }));
  return { group, textures };
}

export function laneX(i: number): number {
  return i === 0 ? 0 : i % 2 === 1 ? -PITCH * Math.ceil(i / 2) : PITCH * (i / 2);
}

function mergeAll(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = new Parts();
  const tmp = new THREE.MeshBasicMaterial();
  for (const g of geos) parts.add(g, tmp);
  const built = parts.build("tmp");
  const mesh = built.children[0] as THREE.Mesh;
  const out = mesh.geometry;
  if (!out.getAttribute("uv")) {
    const uvs: number[] = [];
    for (const g of geos) {
      const src = g.index ? g.toNonIndexed() : g;
      const uv = src.getAttribute("uv") as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uvs.push(uv.getX(i), uv.getY(i));
    }
    out.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  }
  tmp.dispose();
  return out;
}

function gutter(): THREE.BufferGeometry {
  const w = LANE.gutter;
  const d = LANE.gutterDepth;
  const len = LANE.deckEnd + 0.4;
  const profile: [number, number][] = [
    [-w / 2, 0],
    [-w / 2 + 0.05, -d],
    [w / 2 - 0.05, -d],
    [w / 2, 0],
  ];
  const pos: number[] = [];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [ax, ay] = profile[i];
    const [bx, by] = profile[i + 1];
    const z0 = len / 2;
    const z1 = -len / 2;
    pos.push(ax, ay, z0, bx, by, z0, bx, by, z1, ax, ay, z0, bx, by, z1, ax, ay, z1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export function pinGeometry(): THREE.BufferGeometry {
  const body = lathe(PIN.profile, PIN.sides);
  const radiusAt = (y: number) => {
    for (let i = 1; i < PIN.profile.length; i++) {
      const [ra, ya] = PIN.profile[i - 1];
      const [rb, yb] = PIN.profile[i];
      if (y >= ya && y <= yb) return ra + ((rb - ra) * (y - ya)) / Math.max(1e-6, yb - ya);
    }
    return 0.02;
  };
  const parts = new Parts();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  parts.add(body, m, [0, 0, 0], [0, 0, 0], BOWL_TONES.pin);
  for (const [a, b] of PIN.stripes) parts.add(lathe([[radiusAt(a) + 0.0006, a], [radiusAt(b) + 0.0006, b]], PIN.sides), m, [0, 0, 0], [0, 0, 0], BOWL_TONES.pinStripe);
  const built = parts.build("pin");
  const geo = (built.children[0] as THREE.Mesh).geometry;
  m.dispose();
  geo.name = "bowling.pin";
  return geo;
}

export function pinMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.24, metalness: 0 });
  m.name = "[bowling.pin]";
  return m;
}

export function buildPins(count: number, material: THREE.Material): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(pinGeometry(), material, count);
  mesh.name = "bowling.pins";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export type Pinned = { x: number; y: number; tilt: number; dir: number; lift?: number };

const tmpQ = new THREE.Quaternion();
const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const one = new THREE.Vector3(1, 1, 1);
const axis = new THREE.Vector3();

export function placePin(mesh: THREE.InstancedMesh, i: number, x0: number, p: Pinned | null): void {
  if (!p) {
    tmpM.makeScale(0, 0, 0);
    mesh.setMatrixAt(i, tmpM);
    return;
  }
  axis.set(-Math.sin(p.dir), 0, -Math.cos(p.dir));
  tmpQ.setFromAxisAngle(axis, p.tilt);
  tmpV.set(x0 + p.x, p.lift ?? 0, -p.y);
  tmpM.compose(tmpV, tmpQ, one);
  mesh.setMatrixAt(i, tmpM);
}

export function ballTexture(tint: string): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(swirlCanvas(tint, BALL_TEX));
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildBall(tint: string): { group: THREE.Group; texture: THREE.Texture; materials: THREE.Material[] } {
  const texture = ballTexture(tint);
  const shell = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.14, metalness: 0.05 });
  shell.name = "[bowling.ball]";
  const holeMat = mat(BOWL_TONES.hole, { rough: 0.9 });
  const group = new THREE.Group();
  group.name = "ball.bowling";
  const sphere = new THREE.Mesh(ball(BALL.radius), shell);
  sphere.name = "ball.bowling.shell";
  sphere.castShadow = true;
  group.add(sphere);
  const holes = new Parts();
  const at = (theta: number, phi: number) => new THREE.Vector3(Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi));
  const span = BALL.span / BALL.radius;
  const gap = BALL.fingerGap / BALL.radius / 2;
  const list: [THREE.Vector3, number][] = [
    [at(0.55, Math.PI / 2), BALL.thumb],
    [at(0.55 + span * 0.92, Math.PI / 2 - gap), BALL.finger],
    [at(0.55 + span * 0.92, Math.PI / 2 + gap), BALL.finger],
  ];
  const rimMat = mat(BOWL_TONES.rim, { rough: 0.5 });
  for (const [n, r] of list) {
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const m = new THREE.Matrix4().compose(n.clone().multiplyScalar(BALL.radius - BALL.depth * 0.35), q, one);
    holes.addMatrix(prism(8, r, r * 0.92, BALL.depth), holeMat, m);
    const rim = new THREE.Matrix4().compose(n.clone().multiplyScalar(BALL.radius - BALL.depth * 0.45), q, one);
    holes.addMatrix(prism(8, r * 1.22, r * 1.22, BALL.depth * 0.8), rimMat, rim);
  }
  group.add(holes.build("ball.bowling.holes", { cast: false, receive: false }));
  return { group, texture, materials: [shell] };
}

export function buildMasking(count: number, glow: string[]): THREE.Group {
  const parts = new Parts();
  const span = PITCH * count + 0.3;
  parts.add(G.bev(span, 0.7, 1.6, 0.02), mat(BOWL_TONES.masking, { rough: 0.5 }), [0, 1.25, -(LANE.head + 0.2)]);
  parts.add(G.bev(span - 0.1, 0.58, 0.03, 0.008), mat(BOWL_TONES.face, { rough: 0.4 }), [0, 1.27, -(LANE.head - 0.62)]);
  for (let i = 0; i < count; i++) {
    const g = mat(glow[i] ?? glow[0], { rough: 0.4, glow: 1.4 });
    const cx = laneX(i);
    parts.add(G.box(LANE.width * 0.9, 0.012, 0.012), g, [cx, 0.98, -(LANE.head - 0.64)]);
    for (const k of [-1, 0, 1]) parts.add(G.bev(0.12, 0.12, 0.014, 0.004), g, [cx + k * 0.28, 1.38, -(LANE.head - 0.64)], [0, 0, Math.PI / 4]);
  }
  return parts.build("bowling.masking", { cast: false, receive: false });
}

export function buildSweep(): THREE.Group {
  const parts = new Parts();
  parts.add(G.bev(LANE.width + 0.1, 0.2, 0.05, 0.008), mat(BOWL_TONES.sweep, { rough: 0.35, metal: 0.4 }), [0, 0, 0]);
  parts.add(G.box(LANE.width + 0.06, 0.01, 0.052), mat(BOWL_TONES.sweepGlow, { rough: 0.4, glow: 1.2 }), [0, -0.09, 0]);
  const g = parts.build("bowling.sweep", { cast: false, receive: false });
  return g;
}

export { facet, hull };
