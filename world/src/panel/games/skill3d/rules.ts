export const HOST = {
  pixelRatio: 1.5,
  fov: 45,
  near: 0.02,
  far: 60,
  envBlur: 0.04,
  envIntensity: 0.35,
  maxStep: 0.05,
};

export const TICK = { id: "switch-click", gain: 0.18, steps: 10, rise: 0.5 };

export const SOUND = {
  route: "/sfx-games/",
  gain: 1,
  ramp: 0.08,
  late: 0.5,
};

export const RIG_SHADOW = { skip: /^body\.(eye|brow|mouth|ear|cuff|chest\.panel|sole|knee|elbow|top\.inner)/ };

export const HUD = { hintKey: "engram-world-hint-", meter: { w: 14, h: 150 } };
