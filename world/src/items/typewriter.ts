import * as THREE from "three";
import type { Seat, SequenceState } from "../anim/sequence";
import { CHAIR_BACK, restingSeat, smooth, tuckedSeat } from "../anim/sequence";
import { KEY_COLUMNS, KEY_ROWS, LINES_PER_PAGE, SPACE_KEY, STROKES_PER_LINE, lineWords } from "../anim/typing";
import type { Item } from "../layout";
import { TONES } from "../scene/theme";
import { FLUSH, G, mat, shared } from "./kit";

export const DESK_HEIGHT = 0.68;
export const DESK_TOP = 0.035;
export const LEG_INSET = 0.05;
export const APRON = 0.05;
export const SEAT_HEIGHT = 0.38;
export const CHAIR_BACK_OFFSET = CHAIR_BACK;
export const BACK_Z = 0.205;
export const BACK_RECLINE = 0.1;
export const BACK_PIVOT = 0.03;
export const STACK = { inset: 0.32, z: 0.21 };

const NONE = new THREE.Matrix4().makeScale(1e-6, 1e-6, 1e-6);
const CHAR_W = 0.0068;
const LINE_STEP = 0.0145;
const TRAVEL = STROKES_PER_LINE * CHAR_W;
const PAPER_W = 0.205;
const MAX_WORDS = 10;
const MACHINE_SCALE = 1.22;
const KEY_TILT = 0.38;
const LEVER_SLANT = 0.62;

const COLORS = {
  shell: TONES.typewriter.shell,
  shellShade: TONES.typewriter.shellShade,
  trim: TONES.typewriter.trim,
  key: TONES.typewriter.key,
  keyRim: TONES.typewriter.keyRim,
  rubber: TONES.typewriter.rubber,
  glow: TONES.typewriter.glow,
  lamp: TONES.typewriter.lamp,
  paper: TONES.typewriter.paper,
  ink: TONES.typewriter.ink,
  cushion: TONES.typewriter.cushion,
  dark: TONES.typewriter.dark,
};

export const LAMP = { anchor: "typewriter.lamp", pool: 2, park: -40, power: 2.6, distance: 2.2, angle: 0.75, penumbra: 0.6, decay: 1.4 };

export type LampPool = { group: THREE.Group; lights: THREE.SpotLight[]; follow(anchors: Iterable<THREE.Object3D | null | undefined>): void };

export function lampPool(n = LAMP.pool): LampPool {
  const group = new THREE.Group();
  group.name = "lamps";
  const park = (l: THREE.SpotLight) => {
    l.intensity = 0;
    l.position.set(0, LAMP.park, 0);
    l.target.position.set(0, LAMP.park - 1, 0);
  };
  const lights = Array.from({ length: n }, (_, i) => {
    const l = new THREE.SpotLight(COLORS.lamp, 0, LAMP.distance, LAMP.angle, LAMP.penumbra, LAMP.decay);
    l.name = `lamp.${i}`;
    l.castShadow = false;
    park(l);
    group.add(l, l.target);
    return l;
  });
  return {
    group,
    lights,
    follow(anchors) {
      const lit = [...anchors].filter((a): a is THREE.Object3D => !!a && (a.userData.power ?? 0) > 0).sort((a, b) => b.userData.power - a.userData.power);
      lights.forEach((l, i) => {
        const a = lit[i];
        if (!a) return park(l);
        l.intensity = a.userData.power;
        a.getWorldPosition(l.position);
        (a.userData.aim as THREE.Object3D).getWorldPosition(l.target.position);
      });
    },
  };
}

export type Typewriter = {
  group: THREE.Group;
  chair: THREE.Group;
  facing: number;
  update(state: SequenceState | null): void;
};

export function itemFacing(item: Item): number {
  return item.look - Math.PI;
}

export function deskSize(item: Item): { w: number; d: number } {
  const dx = item.box[2] - item.box[0];
  const dy = item.box[3] - item.box[1];
  return Math.abs(Math.sin(itemFacing(item))) < 0.5 ? { w: dx, d: dy } : { w: dy, d: dx };
}

type StdOpts = { metal?: number; side?: THREE.Side; glow?: number; own?: boolean };

function std(color: string, roughness = 0.5, o: StdOpts = {}): THREE.MeshStandardMaterial {
  const m = mat(color, { rough: roughness, metal: o.metal, side: o.side, glow: o.glow });
  return o.own ? m.clone() : m;
}

let inkShared: THREE.MeshStandardMaterial | null = null;

function inkMaterial(): THREE.MeshStandardMaterial {
  if (!inkShared) {
    inkShared = std(COLORS.ink, 0.8, { own: true });
    inkShared.polygonOffset = true;
    inkShared.polygonOffsetFactor = -2;
    inkShared.polygonOffsetUnits = -2;
  }
  return inkShared;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const DECK_FRONT = 0.175;
const DECK_BACK = 0.0;

export function deckSurface(z: number): number {
  const f = Math.min(Math.max((DECK_FRONT - z) / (DECK_FRONT - DECK_BACK), 0), 1);
  return 0.052 + f * 0.03;
}

function bodyGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.19, 0);
  s.lineTo(0.19, 0.02);
  s.quadraticCurveTo(0.19, 0.03, 0.175, 0.03);
  s.lineTo(0.0, 0.06);
  s.lineTo(-0.02, 0.062);
  s.quadraticCurveTo(-0.04, 0.066, -0.045, 0.12);
  s.quadraticCurveTo(-0.05, 0.142, -0.075, 0.142);
  s.lineTo(-0.16, 0.142);
  s.quadraticCurveTo(-0.19, 0.142, -0.19, 0.11);
  s.lineTo(-0.19, 0);
  s.lineTo(0.19, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.42, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.007, bevelSegments: 1, curveSegments: 6 });
  g.rotateY(-Math.PI / 2);
  g.translate(0.21, 0.01, 0);
  g.computeVertexNormals();
  return g;
}

function buildMachine(lit: { accent: THREE.MeshStandardMaterial }) {
  const machine = new THREE.Group();
  machine.name = "typewriter";
  const shell = std(COLORS.shell, 0.32);
  const shade = std(COLORS.shellShade, 0.42);
  const rubber = std(COLORS.rubber, 0.75);
  const keyMat = std(COLORS.key, 0.38);
  const rimMat = std(COLORS.keyRim, 0.28, { metal: 0.6 });
  const chrome = std(TONES.typewriter.chrome, 0.22, { metal: 0.85 });

  const body = mesh(shared("tw.body", bodyGeometry), shell);
  body.name = "typewriter.body";
  body.userData.boxes = [
    [-0.22, 0, -0.005, 0.22, 0.075, 0.205],
    [-0.22, 0, -0.205, 0.22, 0.165, -0.005],
  ];
  machine.add(body);
  const foot = mesh(G.bev(0.44, 0.012, 0.37, 0.003), shade, 0, 0.006, 0);
  foot.name = "typewriter.foot";
  machine.add(foot);
  const strip = mesh(G.box(0.4, 0.007, 0.004), lit.accent, 0, 0.026, 0.199);
  strip.name = "glow.strip";
  strip.castShadow = false;
  machine.add(strip);

  const keyCount = KEY_ROWS * KEY_COLUMNS;
  const capGeo = G.cyl(0.0125, 0.0125, 0.006, 20);
  const rimGeo = shared("tw.rim", () => new THREE.TorusGeometry(0.0128, 0.0017, 4, 12).rotateX(Math.PI / 2));
  const leverGeo = shared("tw.lever", () => new THREE.BoxGeometry(0.0034, 0.0018, 1).translate(0, 0, -0.5));
  const dotGeo = shared("tw.dot", () => new THREE.CircleGeometry(0.0042, 12).rotateX(-Math.PI / 2));
  const caps = new THREE.InstancedMesh(capGeo, keyMat, keyCount);
  caps.name = "typewriter.keys";
  const rims = new THREE.InstancedMesh(rimGeo, rimMat, keyCount);
  rims.name = "typewriter.rims";
  const levers = new THREE.InstancedMesh(leverGeo, chrome, keyCount);
  levers.name = "typewriter.levers";
  const dots = new THREE.InstancedMesh(dotGeo, std(TONES.typewriter.dots, 0.5), keyCount);
  dots.name = "typewriter.letters";
  caps.castShadow = true;
  rims.castShadow = false;
  const base: THREE.Vector3[] = [];
  const leverLength: number[] = [];
  const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(KEY_TILT, 0, 0));
  const slant = new THREE.Quaternion().setFromEuler(new THREE.Euler(-LEVER_SLANT, 0, 0));
  for (let r = 0; r < KEY_ROWS; r++) {
    for (let c = 0; c < KEY_COLUMNS; c++) {
      const z = 0.152 - r * 0.036;
      const x = (c - (KEY_COLUMNS - 1) / 2) * 0.0322 + (r % 2 ? 0.008 : -0.004) + r * 0.002;
      const y = deckSurface(z) + 0.026 + r * 0.011;
      base.push(new THREE.Vector3(x, y, z));
      let len = 0.03;
      for (let k = 0; k < 4; k++) len = (y - 0.004 - (deckSurface(z - len * Math.cos(LEVER_SLANT)) - 0.006)) / Math.sin(LEVER_SLANT);
      leverLength.push(len);
    }
  }
  const m = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  const up = (d: number) => new THREE.Vector3(0, d, 0).applyQuaternion(tilt);
  const setKey = (i: number, press: number) => {
    const p = base[i].clone();
    p.y -= press * 0.007;
    m.compose(p, tilt, one);
    caps.setMatrixAt(i, m);
    m.compose(p.clone().add(up(0.0028)), tilt, one);
    rims.setMatrixAt(i, m);
    m.compose(p.clone().add(up(0.003 + FLUSH)), tilt, one);
    dots.setMatrixAt(i, m);
    m.compose(p.clone().add(up(-0.004)), slant, new THREE.Vector3(1, 1, leverLength[i]));
    levers.setMatrixAt(i, m);
  };
  for (let i = 0; i < keyCount; i++) setKey(i, 0);
  machine.add(levers, caps, rims, dots);

  const spaceBar = mesh(G.bev(0.22, 0.016, 0.02, 0.004), keyMat, 0, deckSurface(0.186) + 0.016, 0.188);
  spaceBar.name = "typewriter.space";
  machine.add(spaceBar);
  const spaceY = spaceBar.position.y;
  for (const sx of [-1, 1]) machine.add(mesh(G.box(0.004, 0.02, 0.004), chrome, sx * 0.09, spaceY - 0.014, 0.188));

  const basket = new THREE.Mesh(shared("tw.basket", () => new THREE.RingGeometry(0.035, 0.105, 24, 1, 0, Math.PI)), std(COLORS.dark, 0.5, { side: THREE.DoubleSide }));
  basket.rotation.x = -1.05;
  basket.position.set(0, 0.112, -0.03);
  machine.add(basket);
  const bars = new THREE.InstancedMesh(G.box(0.0022, 0.07, 0.0015), chrome, 21);
  for (let i = 0; i < 21; i++) {
    const a = (i / 20) * Math.PI;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.05, 0, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a - Math.PI / 2)));
    const local = new THREE.Vector3(Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.003).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.05, 0, 0)));
    m.compose(local.add(new THREE.Vector3(0, 0.112, -0.03)), q, one);
    bars.setMatrixAt(i, m);
  }
  machine.add(bars);
  const guide = mesh(G.bev(0.03, 0.012, 0.006, 0.002), chrome, 0, 0.17, -0.07);
  machine.add(guide);

  const carriage = new THREE.Group();
  carriage.name = "carriage";
  carriage.position.set(0, 0.188, -0.105);
  machine.add(carriage);
  const rail = mesh(G.bev(0.51, 0.022, 0.06, 0.005), shell, 0, -0.013, -0.025);
  rail.name = "typewriter.rail";
  carriage.add(rail);
  const platen = mesh(G.cyl(0.026, 0.026, 0.44, 24), rubber);
  platen.rotation.z = Math.PI / 2;
  platen.name = "typewriter.platen";
  platen.position.set(0, 0.012, 0);
  carriage.add(platen);
  for (const sx of [-1, 1]) {
    const knob = mesh(G.cyl(0.024, 0.024, 0.03, 20), shell, sx * 0.24, 0.012, 0);
    knob.rotation.z = Math.PI / 2;
    carriage.add(knob);
    const cap = mesh(G.cyl(0.013, 0.013, 0.012, 16), lit.accent, sx * 0.258, 0.012, 0);
    cap.rotation.z = Math.PI / 2;
    carriage.add(cap);
  }
  const bail = mesh(G.cyl(0.0025, 0.0025, 0.42, 8), chrome, 0, 0.03, 0.03);
  bail.rotation.z = Math.PI / 2;
  carriage.add(bail);
  const lever = new THREE.Group();
  lever.position.set(-0.235, 0.03, 0.01);
  const leverArm = mesh(G.bev(0.007, 0.11, 0.007, 0.0015), chrome, 0, 0.0, 0.05);
  leverArm.rotation.x = Math.PI / 2 - 0.35;
  lever.add(leverArm);
  const leverTip = mesh(G.bev(0.018, 0.016, 0.022, 0.004), keyMat, 0, 0.018, 0.103);
  leverTip.name = "typewriter.lever.tip";
  lever.add(leverTip);
  lever.rotation.y = -0.35;
  carriage.add(lever);

  const paper = new THREE.Group();
  paper.name = "typewriter.page";
  paper.position.set(0, 0.035, -0.012);
  paper.rotation.x = -0.2;
  carriage.add(paper);
  const sheetGeo = shared("tw.sheet", () => new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
  const sheetMat = std(COLORS.paper, 0.85, { side: THREE.DoubleSide });
  const sheet = new THREE.Mesh(sheetGeo, sheetMat);
  sheet.name = "typewriter.paper";
  sheet.scale.set(PAPER_W, 0.1, 1);
  sheet.castShadow = true;
  sheet.receiveShadow = true;
  paper.add(sheet);
  const wordGeo = shared("tw.word", () => new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0));
  const words = new THREE.InstancedMesh(wordGeo, inkMaterial(), LINES_PER_PAGE * MAX_WORDS);
  words.name = "typewriter.ink";
  words.visible = false;
  words.frustumCulled = false;
  words.castShadow = false;
  for (let i = 0; i < words.count; i++) words.setMatrixAt(i, NONE);
  paper.add(words);

  return {
    machine,
    carriage,
    lever,
    paper,
    sheet,
    words,
    setKey,
    caps,
    rims,
    levers,
    dots,
    spaceBar,
    spaceY,
  };
}

function buildDesk(item: Item, accent: THREE.MeshStandardMaterial) {
  const desk = new THREE.Group();
  const top = std(COLORS.shell, 0.38);
  const leg = std(COLORS.shellShade, 0.5);
  const { w, d } = deskSize(item);
  const slab = mesh(G.bev(w + 0.02, DESK_TOP, d + 0.02, 0.006), top, 0, DESK_HEIGHT - DESK_TOP / 2, 0);
  slab.name = "desk.top";
  desk.add(slab);
  const legH = DESK_HEIGHT - DESK_TOP;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const legMesh = mesh(G.bev(0.034, legH, 0.034, 0.005), leg, sx * (w / 2 - LEG_INSET), legH / 2, sz * (d / 2 - LEG_INSET));
      legMesh.name = "desk.leg";
      desk.add(legMesh);
    }
    const side = mesh(G.bev(0.022, APRON, d - 2 * LEG_INSET, 0.004), leg, sx * (w / 2 - LEG_INSET), legH - APRON / 2, 0);
    side.name = "desk.apron";
    desk.add(side);
    const foot = mesh(G.bev(0.024, 0.02, d - 2 * LEG_INSET, 0.004), leg, sx * (w / 2 - LEG_INSET), 0.07, 0);
    foot.name = "desk.rail";
    desk.add(foot);
  }
  const back = mesh(G.bev(w - 2 * LEG_INSET, APRON, 0.022, 0.004), leg, 0, legH - APRON / 2, -d / 2 + LEG_INSET);
  back.name = "desk.apron";
  desk.add(back);
  const drawer = mesh(G.bev(0.37, 0.06, d - 0.15, 0.006), leg, w / 2 - LEG_INSET - 0.2, legH - 0.03, -0.02);
  drawer.name = "desk.drawer";
  desk.add(drawer);
  const pull = mesh(G.bev(0.12, 0.008, 0.012, 0.002), accent, w / 2 - LEG_INSET - 0.2, legH - 0.03, d / 2 - 0.0865);
  pull.name = "desk.pull";
  pull.castShadow = false;
  desk.add(pull);
  const edge = mesh(G.box(w - 0.06, 0.006, 0.004), accent, 0, DESK_HEIGHT - DESK_TOP / 2, d / 2 + 0.0115);
  edge.name = "glow.edge";
  edge.castShadow = false;
  desk.add(edge);

  const paperMat = std(COLORS.paper, 0.9);
  const stack = new THREE.Group();
  stack.name = "desk.stack";
  for (let i = 0; i < 6; i++) {
    const s = mesh(G.box(0.205, 0.0035, 0.29), paperMat, 0, DESK_HEIGHT + 0.002 + FLUSH + i * 0.0036, 0);
    s.rotation.y = Math.sin(i * 2.3) * 0.04;
    stack.add(s);
  }
  stack.position.set(-w / 2 + STACK.inset, 0, STACK.z);
  stack.rotation.y = -0.18;
  desk.add(stack);
  return desk;
}

function buildLamp(lampGlow: THREE.MeshStandardMaterial) {
  const lamp = new THREE.Group();
  const white = std(COLORS.shell, 0.3);
  const dark = std(COLORS.dark, 0.5);
  const base = mesh(G.cyl(0.065, 0.072, 0.018, 28), white, 0, 0.009, 0);
  base.name = "lamp.base";
  lamp.add(base);
  const hinge = mesh(G.bev(0.028, 0.024, 0.028, 0.004), dark, 0, 0.03, 0.0);
  hinge.name = "lamp.joint";
  lamp.add(hinge);
  const arm1 = mesh(G.bev(0.015, 0.34, 0.015, 0.003), white, 0, 0.17, 0.03);
  arm1.name = "lamp.arm";
  arm1.rotation.x = 0.18;
  lamp.add(arm1);
  const elbow = mesh(G.bev(0.03, 0.03, 0.03, 0.005), dark, 0, 0.335, 0.06);
  elbow.name = "lamp.joint";
  lamp.add(elbow);
  const arm2 = mesh(G.bev(0.014, 0.24, 0.014, 0.003), white, 0.0, 0.36, 0.17);
  arm2.name = "lamp.arm";
  arm2.rotation.x = Math.PI / 2 - 0.25;
  lamp.add(arm2);
  const head = new THREE.Group();
  head.name = "lamp.head";
  head.position.set(0, 0.385, 0.285);
  const shadeGeo = shared("tw.shade", () => new THREE.CylinderGeometry(0.03, 0.065, 0.07, 28, 1, true).rotateX(-Math.PI / 2));
  const shade = mesh(shadeGeo, std(COLORS.shell, 0.3, { side: THREE.DoubleSide }), 0, 0, 0);
  shade.name = "lamp.shade";
  head.add(shade);
  const cap = mesh(G.cyl(0.031, 0.031, 0.022, 24), std(COLORS.shell, 0.3), 0, 0, -0.046);
  cap.name = "lamp.cap";
  cap.rotation.x = -Math.PI / 2;
  head.add(cap);
  const bulb = new THREE.Mesh(G.circle(0.056, 28), lampGlow);
  bulb.name = "glow.bulb";
  bulb.position.z = 0.03;
  head.add(bulb);
  lamp.add(head);
  return { lamp, head };
}

function haloMaterial(color: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader:
      "uniform vec3 uColor; uniform float uStrength; varying vec2 vUv; void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.2); gl_FragColor = vec4(uColor * a * uStrength, 1.0); }",
  });
}

function buildChair() {
  const chair = new THREE.Group();
  chair.name = "chair";
  const shell = std(COLORS.shell, 0.35);
  const cushion = std(COLORS.cushion, 0.75);
  const dark = std(COLORS.dark, 0.45);
  const seat = mesh(G.bev(0.48, 0.045, 0.46, 0.008), shell, 0, SEAT_HEIGHT - 0.0525, 0);
  seat.name = "chair.seat";
  const pad = mesh(G.bev(0.43, 0.03, 0.41, 0.01), cushion, 0, SEAT_HEIGHT - 0.015, 0);
  pad.name = "chair.cushion";
  chair.add(seat, pad);
  const back = new THREE.Group();
  back.name = "chair.back";
  back.position.set(0, SEAT_HEIGHT + BACK_PIVOT, BACK_Z);
  back.rotation.x = BACK_RECLINE;
  const panel = mesh(G.bev(0.45, 0.42, 0.04, 0.01), shell, 0, 0.28, 0);
  panel.name = "chair.backrest";
  const backPad = mesh(G.bev(0.39, 0.3, 0.026, 0.008), cushion, 0, 0.28, -0.0305);
  backPad.name = "chair.backpad";
  back.add(panel, backPad);
  chair.add(back);
  for (const sx of [-1, 1]) {
    const post = mesh(G.bev(0.03, 0.14, 0.03, 0.005), dark, sx * 0.17, SEAT_HEIGHT + 0.02, BACK_Z + 0.02);
    post.name = "chair.post";
    chair.add(post);
  }
  const column = mesh(G.cyl(0.022, 0.022, SEAT_HEIGHT - 0.12, 16), dark, 0, (SEAT_HEIGHT - 0.12) / 2 + 0.05, 0);
  column.name = "chair.column";
  chair.add(column);
  const hub = mesh(G.bev(0.07, 0.03, 0.07, 0.006), dark, 0, 0.055, 0);
  hub.name = "chair.hub";
  chair.add(hub);
  const rubber = std(TONES.typewriter.rubber, 0.7);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = mesh(G.bev(0.03, 0.022, 0.26, 0.005), shell, Math.sin(a) * 0.13, 0.055, Math.cos(a) * 0.13);
    spoke.name = "chair.spoke";
    spoke.rotation.y = a;
    chair.add(spoke);
    const fork = mesh(G.bev(0.028, 0.022, 0.04, 0.004), dark, Math.sin(a) * 0.25, 0.035, Math.cos(a) * 0.25);
    fork.name = "chair.castor.fork";
    fork.rotation.y = a;
    chair.add(fork);
    const wheel = mesh(G.cyl(0.017, 0.017, 0.018, 16), rubber, Math.sin(a) * 0.25, 0.017, Math.cos(a) * 0.25);
    wheel.name = "chair.castor";
    wheel.rotation.set(0, a, Math.PI / 2);
    chair.add(wheel);
  }
  return chair;
}

export function placeChair(chair: THREE.Object3D, seat: Seat): void {
  const yaw = seat.heading - Math.PI;
  chair.rotation.set(0, yaw, 0);
  chair.position.set(seat.x + Math.sin(yaw) * CHAIR_BACK_OFFSET, 0, seat.y + Math.cos(yaw) * CHAIR_BACK_OFFSET);
}

export function buildTypewriter(item: Item, active = true): Typewriter {
  const group = new THREE.Group();
  group.name = item.id;
  const cx = (item.box[0] + item.box[2]) / 2;
  const cz = (item.box[1] + item.box[3]) / 2;
  const facing = itemFacing(item);
  group.position.set(cx, 0, cz);
  group.rotation.y = facing;
  const { w, d } = deskSize(item);

  const accent = std(COLORS.glow, 0.4, { glow: 0.15, own: active });
  const lampGlow = std(COLORS.lamp, 0.4, { glow: 0.05, side: THREE.DoubleSide, own: active });

  const desk = buildDesk(item, accent);
  group.add(desk);
  const tw = buildMachine({ accent });
  const machineZ = d / 2 - 0.012 - 0.19 * MACHINE_SCALE;
  tw.machine.position.set(-0.04, DESK_HEIGHT, machineZ);
  tw.machine.scale.setScalar(MACHINE_SCALE);
  group.add(tw.machine);

  const { lamp, head: lampHead } = buildLamp(lampGlow);
  lamp.position.set(-w / 2 + 0.12, DESK_HEIGHT, -d / 2 + 0.11);
  lamp.rotation.y = 0.55;
  lamp.scale.setScalar(1.25);
  group.add(lamp);
  group.updateMatrixWorld(true);
  const aim = new THREE.Vector3(-0.04, DESK_HEIGHT + 0.12, machineZ - 0.05).applyMatrix4(group.matrixWorld);
  lampHead.lookAt(aim);
  group.updateMatrixWorld(true);
  const lampAt = group.worldToLocal(lampHead.getWorldPosition(new THREE.Vector3()));

  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.85), haloMaterial(COLORS.lamp));
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(-0.08, DESK_HEIGHT + 0.0015, 0.08);
  halo.renderOrder = 2;
  halo.name = "glow.desk";
  group.add(halo);
  const underGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.66), haloMaterial(COLORS.glow));
  underGlow.rotation.x = -Math.PI / 2;
  underGlow.position.set(-0.04, DESK_HEIGHT + 0.002, machineZ - 0.01);
  underGlow.renderOrder = 2;
  underGlow.name = "glow.under";
  group.add(underGlow);
  const floorHalo = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.0), haloMaterial(COLORS.glow));
  floorHalo.rotation.x = -Math.PI / 2;
  floorHalo.position.set(0, 0.004, 0.25);
  floorHalo.renderOrder = 2;
  floorHalo.name = "glow.floor";
  group.add(floorHalo);

  const spot = active ? new THREE.Object3D() : null;
  if (spot) {
    spot.name = LAMP.anchor;
    spot.position.copy(lampAt);
    const aim = new THREE.Object3D();
    aim.position.set(-0.04, DESK_HEIGHT, machineZ);
    spot.userData = { power: 0, aim };
    group.add(spot, aim);
  }

  const chair = buildChair();
  chair.name = `${item.id}.chair`;
  const rest = active ? restingSeat(item) : tuckedSeat(item);

  let lastPressed = -1;
  const word = new THREE.Matrix4();
  const wordAt = new THREE.Vector3();
  const wordSize = new THREE.Vector3();
  const still = new THREE.Quaternion();
  return {
    group,
    chair,
    facing,
    update(state: SequenceState | null) {
      placeChair(chair, state ? state.seat : rest);
      const busy = state?.beat === "type_fast" ? 1 : 0;
      const lit = (state?.lit ?? 0) * (0.88 + 0.12 * busy);
      accent.emissiveIntensity = 0.15 + lit * 2.4;
      lampGlow.emissiveIntensity = 0.05 + lit * 2.2;
      if (spot) spot.userData.power = lit * LAMP.power;
      (halo.material as THREE.ShaderMaterial).uniforms.uStrength.value = lit * 0.5;
      (underGlow.material as THREE.ShaderMaterial).uniforms.uStrength.value = lit * 0.55;
      (floorHalo.material as THREE.ShaderMaterial).uniforms.uStrength.value = lit * 0.22;

      const ty = state?.typing ?? null;
      const cycle = state?.phase === "working" ? state.cycle : -1;
      const pressing = ty && ty.sinceStroke < 0.07 ? ty.key : -1;
      const press = ty && pressing >= 0 ? smooth(1 - ty.sinceStroke / 0.07) : 0;
      if (lastPressed >= 0 && lastPressed !== SPACE_KEY) tw.setKey(lastPressed, 0);
      tw.spaceBar.position.y = tw.spaceY;
      if (pressing >= 0 && pressing !== SPACE_KEY) tw.setKey(pressing, press);
      if (pressing === SPACE_KEY) tw.spaceBar.position.y = tw.spaceY - 0.005 * press;
      lastPressed = pressing;
      tw.caps.instanceMatrix.needsUpdate = true;
      tw.rims.instanceMatrix.needsUpdate = true;
      tw.levers.instanceMatrix.needsUpdate = true;
      tw.dots.instanceMatrix.needsUpdate = true;

      let inked = false;
      let progress = 0;
      let feed = 0;
      if (ty) {
        progress = ty.lineProgress;
        feed = smooth(ty.returning / 0.5);
        const back = smooth((ty.returning - 0.1) / 0.6);
        tw.carriage.position.x = TRAVEL / 2 - TRAVEL * progress * (1 - back);
        tw.lever.rotation.z = -0.4 * Math.sin(ty.returning * Math.PI);
      } else {
        tw.carriage.position.x = TRAVEL / 2;
        tw.lever.rotation.z = 0;
      }
      const page = cycle >= 0 ? Math.floor(cycle / LINES_PER_PAGE) : 0;
      const first = page * LINES_PER_PAGE;
      const onPage = cycle >= 0 ? cycle - first : -1;
      const height = 0.15 + Math.max(0, onPage + feed) * LINE_STEP;
      tw.sheet.scale.y = height;
      for (let slot = 0; slot < LINES_PER_PAGE; slot++) {
        const line = first + slot;
        const visibleLine = cycle >= 0 && slot <= onPage;
        const ws = visibleLine ? lineWords(line) : [];
        const typed = slot < onPage ? Infinity : Math.round(progress * STROKES_PER_LINE);
        const y = 0.022 + (onPage - slot + feed) * LINE_STEP;
        let cursor = 0;
        for (let w = 0; w < MAX_WORDS; w++) {
          const at = slot * MAX_WORDS + w;
          const len = ws[w];
          if (len === undefined || cursor >= typed) {
            tw.words.setMatrixAt(at, NONE);
            cursor += (len ?? 0) + 1;
            continue;
          }
          const shown = Math.min(len, typed - cursor);
          if (shown > 0) {
            inked = true;
            tw.words.setMatrixAt(at, word.compose(wordAt.set(-TRAVEL / 2 + cursor * CHAR_W, y, 0.0006), still, wordSize.set(Math.max(shown * CHAR_W - 0.0012, 0.0001), 0.0042, 1)));
          } else tw.words.setMatrixAt(at, NONE);
          cursor += len + 1;
        }
      }
      tw.words.visible = inked;
      tw.words.instanceMatrix.needsUpdate = true;
    },
  };
}
