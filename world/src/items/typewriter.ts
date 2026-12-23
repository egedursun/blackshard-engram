import * as THREE from "three";
import type { Seat, SequenceState } from "../anim/sequence";
import { CHAIR_BACK, restingSeat, smooth, tuckedSeat } from "../anim/sequence";
import { KEY_COLUMNS, KEY_ROWS, LINES_PER_PAGE, SPACE_KEY, STROKES_PER_LINE, lineWords } from "../anim/typing";
import type { Item } from "../layout";
import { TONES } from "../scene/theme";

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

function std(color: string, roughness = 0.5, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0, ...extra });
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function roundedBox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  const bevel = Math.min(r * 0.5, h * 0.3);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  g.computeVertexNormals();
  return g;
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
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.42, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 4, curveSegments: 12 });
  g.rotateY(-Math.PI / 2);
  g.translate(0.21, 0.01, 0);
  g.computeVertexNormals();
  return g;
}

function buildMachine(lit: { accent: THREE.MeshStandardMaterial }) {
  const machine = new THREE.Group();
  machine.name = "typewriter";
  const shell = std(COLORS.shell, 0.32, { envMapIntensity: 0.9 });
  const shade = std(COLORS.shellShade, 0.42);
  const rubber = std(COLORS.rubber, 0.75);
  const keyMat = std(COLORS.key, 0.38);
  const rimMat = std(COLORS.keyRim, 0.28, { metalness: 0.6 });
  const chrome = std(TONES.typewriter.chrome, 0.22, { metalness: 0.85 });

  const body = mesh(bodyGeometry(), shell);
  body.name = "typewriter.body";
  body.userData.boxes = [
    [-0.22, 0, -0.005, 0.22, 0.075, 0.205],
    [-0.22, 0, -0.205, 0.22, 0.165, -0.005],
  ];
  machine.add(body);
  const foot = mesh(roundedBox(0.43, 0.012, 0.36, 0.03), shade, 0, 0, 0);
  machine.add(foot);
  const strip = mesh(new THREE.BoxGeometry(0.4, 0.007, 0.004), lit.accent, 0, 0.026, 0.198);
  strip.castShadow = false;
  machine.add(strip);

  const keyCount = KEY_ROWS * KEY_COLUMNS;
  const capGeo = new THREE.CylinderGeometry(0.0125, 0.0125, 0.006, 28);
  const rimGeo = new THREE.TorusGeometry(0.0128, 0.0017, 8, 28);
  rimGeo.rotateX(Math.PI / 2);
  const leverGeo = new THREE.BoxGeometry(0.0034, 0.0018, 1);
  leverGeo.translate(0, 0, -0.5);
  const dotGeo = new THREE.CircleGeometry(0.0042, 16);
  dotGeo.rotateX(-Math.PI / 2);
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
    m.compose(p.clone().add(up(0.0032)), tilt, one);
    dots.setMatrixAt(i, m);
    m.compose(p.clone().add(up(-0.004)), slant, new THREE.Vector3(1, 1, leverLength[i]));
    levers.setMatrixAt(i, m);
  };
  for (let i = 0; i < keyCount; i++) setKey(i, 0);
  machine.add(levers, caps, rims, dots);

  const spaceBar = mesh(new THREE.CapsuleGeometry(0.0095, 0.2, 4, 12), keyMat, 0, deckSurface(0.186) + 0.016, 0.188);
  spaceBar.rotation.z = Math.PI / 2;
  machine.add(spaceBar);
  const spaceY = spaceBar.position.y;
  for (const sx of [-1, 1]) machine.add(mesh(new THREE.BoxGeometry(0.004, 0.02, 0.004), chrome, sx * 0.09, spaceY - 0.012, 0.188));

  const basket = new THREE.Mesh(new THREE.RingGeometry(0.035, 0.105, 40, 1, 0, Math.PI), std(COLORS.dark, 0.5, { side: THREE.DoubleSide }));
  basket.rotation.x = -1.05;
  basket.position.set(0, 0.112, -0.03);
  machine.add(basket);
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0022, 0.07, 0.0015), chrome, 21);
  for (let i = 0; i < 21; i++) {
    const a = (i / 20) * Math.PI;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.05, 0, 0)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, a - Math.PI / 2)));
    const local = new THREE.Vector3(Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0.003).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.05, 0, 0)));
    m.compose(local.add(new THREE.Vector3(0, 0.112, -0.03)), q, one);
    bars.setMatrixAt(i, m);
  }
  machine.add(bars);
  const guide = mesh(new THREE.BoxGeometry(0.03, 0.012, 0.006), chrome, 0, 0.17, -0.07);
  machine.add(guide);

  const carriage = new THREE.Group();
  carriage.name = "carriage";
  carriage.position.set(0, 0.188, -0.105);
  machine.add(carriage);
  const rail = mesh(roundedBox(0.5, 0.022, 0.05, 0.01), shell, 0, -0.024, -0.025);
  carriage.add(rail);
  const platen = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.44, 32), rubber);
  platen.rotation.z = Math.PI / 2;
  platen.name = "typewriter.platen";
  platen.position.set(0, 0.012, 0);
  carriage.add(platen);
  for (const sx of [-1, 1]) {
    const knob = mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.03, 28), shell, sx * 0.24, 0.012, 0);
    knob.rotation.z = Math.PI / 2;
    carriage.add(knob);
    const cap = mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 20), lit.accent, sx * 0.258, 0.012, 0);
    cap.rotation.z = Math.PI / 2;
    carriage.add(cap);
  }
  const bail = mesh(new THREE.CylinderGeometry(0.0025, 0.0025, 0.42, 8), chrome, 0, 0.03, 0.03);
  bail.rotation.z = Math.PI / 2;
  carriage.add(bail);
  const lever = new THREE.Group();
  lever.position.set(-0.235, 0.03, 0.01);
  const leverArm = mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.11, 8), chrome, 0, 0.0, 0.05);
  leverArm.rotation.x = Math.PI / 2 - 0.35;
  lever.add(leverArm);
  const leverTip = mesh(new THREE.SphereGeometry(0.009, 16, 10), keyMat, 0, 0.018, 0.103);
  lever.add(leverTip);
  lever.rotation.y = -0.35;
  carriage.add(lever);

  const paper = new THREE.Group();
  paper.name = "typewriter.page";
  paper.position.set(0, 0.035, -0.012);
  paper.rotation.x = -0.2;
  carriage.add(paper);
  const sheetGeo = new THREE.PlaneGeometry(1, 1);
  sheetGeo.translate(0, 0.5, 0);
  const sheetMat = std(COLORS.paper, 0.85, { side: THREE.DoubleSide });
  const sheet = new THREE.Mesh(sheetGeo, sheetMat);
  sheet.name = "typewriter.paper";
  sheet.scale.set(PAPER_W, 0.1, 1);
  sheet.castShadow = true;
  sheet.receiveShadow = true;
  paper.add(sheet);
  const inkMat = std(COLORS.ink, 0.8, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const wordGeo = new THREE.PlaneGeometry(1, 1);
  wordGeo.translate(0.5, 0, 0);
  const words: THREE.Mesh[][] = [];
  for (let l = 0; l < LINES_PER_PAGE; l++) {
    const row: THREE.Mesh[] = [];
    for (let w = 0; w < MAX_WORDS; w++) {
      const wm = new THREE.Mesh(wordGeo, inkMat);
      wm.visible = false;
      wm.position.z = 0.0006;
      paper.add(wm);
      row.push(wm);
    }
    words.push(row);
  }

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
  const slab = mesh(roundedBox(w, DESK_TOP, d, 0.03), top, 0, DESK_HEIGHT - DESK_TOP, 0);
  slab.name = "desk.top";
  desk.add(slab);
  const legH = DESK_HEIGHT - DESK_TOP;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const legMesh = mesh(new THREE.CylinderGeometry(0.018, 0.014, legH, 16), leg, sx * (w / 2 - LEG_INSET), legH / 2, sz * (d / 2 - LEG_INSET));
      legMesh.name = "desk.leg";
      desk.add(legMesh);
    }
    const side = mesh(new THREE.BoxGeometry(0.022, APRON, d - 2 * LEG_INSET), leg, sx * (w / 2 - LEG_INSET), legH - APRON / 2, 0);
    side.name = "desk.apron";
    desk.add(side);
    const foot = mesh(new THREE.BoxGeometry(0.03, 0.02, d - 2 * LEG_INSET), leg, sx * (w / 2 - LEG_INSET), 0.07, 0);
    foot.name = "desk.rail";
    desk.add(foot);
  }
  const back = mesh(new THREE.BoxGeometry(w - 2 * LEG_INSET, APRON, 0.022), leg, 0, legH - APRON / 2, -d / 2 + LEG_INSET);
  back.name = "desk.apron";
  desk.add(back);
  const drawer = mesh(roundedBox(0.36, 0.06, d - 0.16, 0.01), leg, w / 2 - LEG_INSET - 0.2, legH - 0.06, -0.02);
  drawer.name = "desk.drawer";
  desk.add(drawer);
  const pull = mesh(new THREE.BoxGeometry(0.12, 0.008, 0.012), accent, w / 2 - LEG_INSET - 0.2, legH - 0.03, d / 2 - 0.08);
  pull.name = "desk.pull";
  pull.castShadow = false;
  desk.add(pull);
  const edge = mesh(new THREE.BoxGeometry(w - 0.06, 0.006, 0.006), accent, 0, DESK_HEIGHT - 0.03, d / 2 + 0.001);
  edge.name = "glow.edge";
  edge.castShadow = false;
  desk.add(edge);

  const paperMat = std(COLORS.paper, 0.9);
  const stack = new THREE.Group();
  stack.name = "desk.stack";
  for (let i = 0; i < 6; i++) {
    const s = mesh(new THREE.BoxGeometry(0.205, 0.0035, 0.29), paperMat, 0, DESK_HEIGHT + 0.002 + i * 0.0036, 0);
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
  lamp.add(mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.018, 32), white, 0, 0.009, 0));
  const arm1 = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.34, 12), white, 0, 0.17, 0.03);
  arm1.rotation.x = 0.18;
  lamp.add(arm1);
  const elbow = mesh(new THREE.SphereGeometry(0.016, 16, 10), dark, 0, 0.335, 0.06);
  lamp.add(elbow);
  const arm2 = mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 12), white, 0.0, 0.36, 0.17);
  arm2.rotation.x = Math.PI / 2 - 0.25;
  lamp.add(arm2);
  const head = new THREE.Group();
  head.name = "lamp.head";
  head.position.set(0, 0.385, 0.285);
  const shadeGeo = new THREE.CylinderGeometry(0.03, 0.065, 0.07, 32, 1, true);
  shadeGeo.rotateX(-Math.PI / 2);
  const shade = mesh(shadeGeo, std(COLORS.shell, 0.3, { side: THREE.DoubleSide }), 0, 0, 0);
  shade.name = "lamp.shade";
  head.add(shade);
  const cap = mesh(new THREE.SphereGeometry(0.03, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), std(COLORS.shell, 0.3), 0, 0, -0.035);
  cap.rotation.x = -Math.PI / 2;
  head.add(cap);
  const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.056, 32), lampGlow);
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
  const seat = mesh(roundedBox(0.46, 0.045, 0.44, 0.08), shell, 0, SEAT_HEIGHT - 0.075, 0);
  seat.name = "chair.seat";
  const pad = mesh(roundedBox(0.42, 0.03, 0.4, 0.07), cushion, 0, SEAT_HEIGHT - 0.03, 0);
  pad.name = "chair.cushion";
  chair.add(seat, pad);
  const back = new THREE.Group();
  back.name = "chair.back";
  back.position.set(0, SEAT_HEIGHT + BACK_PIVOT, BACK_Z);
  back.rotation.x = BACK_RECLINE;
  const panel = mesh(roundedBox(0.44, 0.42, 0.035, 0.02), shell, 0, 0.07, 0);
  panel.name = "chair.backrest";
  const backPad = mesh(roundedBox(0.38, 0.3, 0.02, 0.02), cushion, 0, 0.13, -0.0275);
  backPad.name = "chair.backpad";
  back.add(panel, backPad);
  chair.add(back);
  for (const sx of [-1, 1]) {
    const post = mesh(new THREE.BoxGeometry(0.03, 0.14, 0.03), dark, sx * 0.17, SEAT_HEIGHT + 0.02, BACK_Z + 0.02);
    chair.add(post);
  }
  chair.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, SEAT_HEIGHT - 0.12, 16), dark, 0, (SEAT_HEIGHT - 0.12) / 2 + 0.05, 0));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spoke = mesh(new THREE.BoxGeometry(0.03, 0.022, 0.26), shell, Math.sin(a) * 0.13, 0.055, Math.cos(a) * 0.13);
    spoke.rotation.y = a;
    chair.add(spoke);
    chair.add(mesh(new THREE.SphereGeometry(0.022, 12, 8), dark, Math.sin(a) * 0.25, 0.022, Math.cos(a) * 0.25));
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

  const accent = std(COLORS.glow, 0.4, { emissive: new THREE.Color(COLORS.glow), emissiveIntensity: 0.15 });
  const lampGlow = std(COLORS.lamp, 0.4, { emissive: new THREE.Color(COLORS.lamp), emissiveIntensity: 0.05, side: THREE.DoubleSide });

  const desk = buildDesk(item, accent);
  group.add(desk);
  const tw = buildMachine({ accent });
  const machineZ = d / 2 - 0.012 - 0.19 * MACHINE_SCALE;
  tw.machine.position.set(-0.04, DESK_HEIGHT, machineZ);
  tw.machine.scale.setScalar(MACHINE_SCALE);
  group.add(tw.machine);

  const { lamp, head: lampHead } = buildLamp(lampGlow);
  lamp.position.set(-w / 2 + 0.22, DESK_HEIGHT, -d / 2 + 0.2);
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

  const spot = active ? new THREE.SpotLight(COLORS.lamp, 0, 2.2, 0.75, 0.6, 1.4) : null;
  if (spot) {
    spot.position.copy(lampAt);
    spot.target.position.set(-0.04, DESK_HEIGHT, machineZ);
    spot.castShadow = false;
    group.add(spot, spot.target);
  }

  const chair = buildChair();
  chair.name = `${item.id}.chair`;
  const rest = active ? restingSeat(item) : tuckedSeat(item);

  let lastPressed = -1;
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
      if (spot) spot.intensity = lit * 2.6;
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
        const row = tw.words[slot];
        const visibleLine = cycle >= 0 && slot <= onPage;
        const ws = visibleLine ? lineWords(line) : [];
        const typed = slot < onPage ? Infinity : Math.round(progress * STROKES_PER_LINE);
        const y = 0.022 + (onPage - slot + feed) * LINE_STEP;
        let cursor = 0;
        for (let w = 0; w < MAX_WORDS; w++) {
          const wm = row[w];
          const len = ws[w];
          if (len === undefined || cursor >= typed) {
            wm.visible = false;
            cursor += (len ?? 0) + 1;
            continue;
          }
          const shown = Math.min(len, typed - cursor);
          wm.visible = shown > 0;
          wm.position.x = -TRAVEL / 2 + cursor * CHAR_W;
          wm.position.y = y;
          wm.scale.set(Math.max(shown * CHAR_W - 0.0012, 0.0001), 0.0042, 1);
          cursor += len + 1;
        }
      }
    },
  };
}
