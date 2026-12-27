export const TABLE = {
  w: 2.24,
  h: 1.12,
  ball: 0.028575,
  height: 0.79,
  cushion: 0.05,
  nose: 0.036,
  cushionTop: 0.044,
  rail: 0.12,
  railTop: 0.046,
  apron: 0.2,
  leg: 0.18,
  cornerMouth: 0.1143,
  sideMouth: 0.127,
  cornerJaw: [0.034, 0.05] as [number, number],
  sideJaw: [0.008, 0.045] as [number, number],
  cornerDrop: [0.022, 0.052] as [number, number],
  sideDrop: [0.04, 0.056] as [number, number],
  diamond: 0.008,
  casting: 0.16,
  spot: 0.008,
};

export const CUE = {
  length: 1.46,
  tip: 0.013,
  tipLen: 0.006,
  ferrule: 0.025,
  shaft: 0.71,
  straight: 0.3,
  joint: 0.021,
  collar: 0.022,
  forearm: 0.33,
  forearmEnd: 0.026,
  wrap: 0.25,
  wrapD: 0.0285,
  sleeve: 0.13,
  butt: 0.031,
  bumper: 0.012,
  points: 4,
  sides: 8,
};

export const BALL_TEX = { w: 512, h: 256, band: [0.27, 0.73] as [number, number], circle: 0.16, font: 0.17 };

export const GUIDE = { width: 0.0065, opacity: 0.9, stubOpacity: 0.75, object: 0.32, cue: 0.2, grab: 1.6, pullGap: 0.06, pullBand: 0.2 };

export const CAMERA = {
  behind: { dist: 1.1, pitch: 0.58, ahead: 0.3, fov: 46, min: 0.6, max: 1.8 },
  top: { height: 3.55, fov: 38 },
  overview: { height: 2.45, back: 1.9, look: -0.12, lean: 0.14, fov: 46 },
  snap: 0.3,
  engram: { back: 1.5, side: 1.6, height: 1.5, ahead: 0.5, near: 0.9, head: 1.3, knee: 0.5, fit: 0.92, min: 1.5 },
};

export const LIGHT = { hemi: 0.3, spot: 7, spotAngle: 1.0, spotPenumbra: 0.75, spotDecay: 1.4, fill: 0.5, shadowMap: 512 };

export const DRAWS = 48;

export const STANCE = {
  elevation: 4,
  tipGap: 0.012,
  cueClear: 0.025,
  back: 0.12,
  through: 0.1,
  open: 0.3,
  square: 0.8,
  root: { back: 1.24, side: 0.08 },
  sets: [[0.3, 0.08], [0.3, 0.0], [0.3, 0.16], [0.18, 0.08], [0.42, 0.08]] as [number, number][],
  lean: { hips: 1.1, spine: 0.28, chest: 0.22, neck: -0.65, head: -0.6, drop: -0.2, back: -0.1 },
  tiers: [
    { leans: [0.7, 0.8, 0.9, 1.0, 1.1], heights: [null], reach: 1.15, backs: [0.1, 1.1, 0.05] as [number, number, number], heel: 0, curl: 1, back: 1.52, bridges: [0.2, 0.17, 0.23, 0.15, 0.25] },
    { leans: [1.15, 1.25, 1.35], heights: [0.88, 0.92, 0.96, 1.0], reach: 1.3, backs: [0.02, 0.4, 0.04] as [number, number, number], heel: 0.07, curl: 0.25, back: 0, bridges: [0.22, 0.26, 0.3] },
  ] as { leans: number[]; heights: (number | null)[]; reach: number; backs: [number, number, number]; heel: number; curl: number; back: number; bridges: number[] }[],
  stretch: { back: 0.8, front: 0.45, side: 0.1 },
  legReach: 0.985,
  feet: { L: [0.98, 0.28] as [number, number], R: [1.52, -0.04] as [number, number], yawL: 0.3, yawR: 0.6 },
  toeLength: 0.14,
  bridgeIdeal: 0.2,
  railBridge: { at: 0.45, max: 0.55, rest: 0.012, cost: 0.25 },
  grips: [1.08, 1.12, 1.16, 1.2, 1.26, 1.32],
  gripIdeal: 1.14,
  margin: 0.01,
  chin: [0.07, 0.15] as [number, number],
  palmLeft: 0.035,
  palmUp: 0.05,
  gripDrop: 0.025,
  wristL: [-0.9, 0, 0] as [number, number, number],
  wristR: [0.2, 0, 0] as [number, number, number],
  look: 0.8,
};

export const REST = {
  open: 0.25,
  back: 0.42,
  backMax: 1.3,
  backStep: 0.06,
  sides: [0.05, -0.1, 0.2, -0.25],
  ahead: 0.12,
  gripSide: 0.18,
  gripHeight: 1.1,
  headBack: 0.25,
  handleSide: 0.12,
  handleUp: 0.07,
  lean: 0.3,
  neck: -0.15,
  head: -0.3,
  drop: -0.04,
  feet: { L: [-0.18, 0.18] as [number, number], R: [0.2, -0.14] as [number, number] },
  length: 1.52,
  head3: [0.11, 0.05, 0.02] as [number, number, number],
};


export const POWER = { lock: 8, pxFull: 170, maxDraw: 0.3, keyFill: 1.1, min: 0.04, hold: 0.25, warn: 0.6, sweet: [0.15, 0.6] as [number, number] };

export const AIM = { drag: 0.25, fine: 0.02, key: 0.5, keyFine: 0.05, spinStep: 0.1, zoom: 0.0015 };

export const ROUTINE = { orbit: [0.3, 0.5], settle: [0.1, 0.18], sweep: [0.22, 0.4], feather: [1, 1], featherS: [0.28, 0.34], featherM: [0.04, 0.08], pause: [0.12, 0.2], stroke: [0.12, 0.2], sweepDeg: [3, 7], fit: [0.7, 1.3] } as const;

export const PACE = { thrust: 0.09, thrustM: 0.02, cueHold: 0.35, beat: 0.45, skip: 5, flash: 0.7, overviewRate: 3.2, aimRate: 7, toast: 1700, tailSpeed: 0.3, tailRate: 3 };

export const CONTACT = { full: 2, floor: 0.12, voices: 4, window: 0.06 };

export function voiceGate(max = CONTACT.voices, window = CONTACT.window): (t: number) => boolean {
  let recent: number[] = [];
  return (t) => {
    if (recent.length && t < recent[recent.length - 1]) recent = [];
    recent = recent.filter((x) => t - x < window);
    if (recent.length >= max) return false;
    recent.push(t);
    return true;
  };
}

export function contactGain(speed: number): number {
  return Math.min(1, CONTACT.floor + Math.sqrt(Math.max(0, speed) / CONTACT.full));
}

export const SOUNDS: Record<string, string[]> = {
  strike: ["pool-strike-1", "pool-strike-2"],
  clack: ["pool-clack"],
  cushion: ["pool-cushion"],
  pocket: ["pool-pocket"],
};
