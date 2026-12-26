import * as THREE from "three";

type Stroke = [number, number][];

const S: Record<string, Stroke[]> = {
  "0": [[[0, 0], [1, 0], [1, 1.6], [0, 1.6], [0, 0]]],
  "1": [[[0.3, 1.3], [0.6, 1.6], [0.6, 0]], [[0.25, 0], [0.95, 0]]],
  "2": [[[0, 1.6], [1, 1.6], [1, 0.8], [0, 0.8], [0, 0], [1, 0]]],
  "3": [[[0, 1.6], [1, 1.6], [1, 0], [0, 0]], [[0.2, 0.8], [1, 0.8]]],
  "4": [[[0, 1.6], [0, 0.8], [1, 0.8]], [[1, 1.6], [1, 0]]],
  "5": [[[1, 1.6], [0, 1.6], [0, 0.8], [1, 0.8], [1, 0], [0, 0]]],
  "6": [[[1, 1.6], [0, 1.6], [0, 0], [1, 0], [1, 0.8], [0, 0.8]]],
  "7": [[[0, 1.6], [1, 1.6], [0.4, 0]]],
  "8": [[[0, 0], [1, 0], [1, 1.6], [0, 1.6], [0, 0]], [[0, 0.8], [1, 0.8]]],
  "9": [[[0, 0], [1, 0], [1, 1.6], [0, 1.6], [0, 0.8], [1, 0.8]]],
  z: [[[0, 1.1], [1, 1.1], [0, 0], [1, 0]]],
  Z: [[[0, 1.6], [1, 1.6], [0, 0], [1, 0]]],
  W: [[[0, 1.6], [0.25, 0], [0.5, 0.9], [0.75, 0], [1, 1.6]]],
  C: [[[1, 1.6], [0, 1.6], [0, 0], [1, 0]]],
  D: [[[0, 0], [0, 1.6], [0.7, 1.6], [1, 1.3], [1, 0.3], [0.7, 0], [0, 0]]],
  O: [[[0, 0], [1, 0], [1, 1.6], [0, 1.6], [0, 0]]],
  L: [[[0, 1.6], [0, 0], [1, 0]]],
  U: [[[0, 1.6], [0, 0], [1, 0], [1, 1.6]]],
  "?": [[[0, 1.2], [0, 1.6], [1, 1.6], [1, 0.85], [0.5, 0.85], [0.5, 0.45]], [[0.5, 0.12], [0.5, 0]]],
  "!": [[[0.5, 1.6], [0.5, 0.45]], [[0.5, 0.12], [0.5, 0]]],
  "+": [[[0, 0.8], [1, 0.8]], [[0.5, 0.3], [0.5, 1.3]]],
  "-": [[[0.1, 0.8], [0.9, 0.8]]],
  "#": [[[0.3, 0], [0.3, 1.6]], [[0.7, 0], [0.7, 1.6]], [[0, 0.55], [1, 0.55]], [[0, 1.05], [1, 1.05]]],
};

export const PIXEL_DIGITS: Record<string, string[]> = {
  "0": ["###", "#.#", "#.#", "#.#", "###"],
  "1": ["##.", ".#.", ".#.", ".#.", "###"],
  "2": ["###", "..#", "###", "#..", "###"],
  "3": ["###", "..#", ".##", "..#", "###"],
  "4": ["#.#", "#.#", "###", "..#", "..#"],
  "5": ["###", "#..", "###", "..#", "###"],
  "6": ["###", "#..", "###", "#.#", "###"],
  "7": ["###", "..#", "..#", ".#.", ".#."],
  "8": ["###", "#.#", "###", "#.#", "###"],
  "9": ["###", "#.#", "###", "..#", "###"],
};

export function pixelText(str: string, gap = 1): string[] {
  const chars = [...str].map((ch) => PIXEL_DIGITS[ch]).filter((b): b is string[] => !!b);
  if (!chars.length) return [];
  const rows = Math.max(...chars.map((b) => b.length));
  return Array.from({ length: rows }, (_, r) => chars.map((b) => b[r] ?? ".".repeat(b[0].length)).join(".".repeat(gap)));
}

const unit = new THREE.BoxGeometry(1, 1, 1);

export function hasGlyph(ch: string): boolean {
  return ch in S;
}

export function text(str: string, height: number, material: THREE.Material, thickness = 0.16): THREE.Group {
  const g = new THREE.Group();
  g.name = `fx.text.${str}`;
  const k = height / 1.6;
  const advance = 1.45 * k;
  const width = str.length * advance - 0.45 * k;
  const t = thickness * k * 1.6 * 0.5;
  [...str].forEach((ch, i) => {
    const x0 = -width / 2 + i * advance;
    for (const stroke of S[ch] ?? []) {
      for (let j = 1; j < stroke.length; j++) {
        const [ax, ay] = stroke[j - 1];
        const [bx, by] = stroke[j];
        const len = Math.hypot(bx - ax, by - ay) * k;
        const m = new THREE.Mesh(unit, material);
        m.name = "fx.stroke";
        m.scale.set(len + t, t, t * 0.6);
        m.position.set(x0 + ((ax + bx) / 2) * k, ((ay + by) / 2) * k - height / 2, 0);
        m.rotation.z = Math.atan2(by - ay, bx - ax);
        m.castShadow = false;
        g.add(m);
      }
    }
  });
  return g;
}
