export const DART = {
  point: { len: 0.032, r: 0.001 },
  barrel: { len: 0.05, r: 0.00325, grooves: 6, groove: 0.0028, inset: 0.0004 },
  shaft: { len: 0.035, r: 0.0022 },
  flight: { len: 0.038, span: 0.017, front: 0.008, thick: 0.0005 },
  overlap: 0.009,
};

export const ARROW = {
  shaft: { len: 0.711, r: 0.00275 },
  point: { len: 0.022, r: 0.003 },
  nock: { len: 0.012, r: 0.0034, slot: 0.0025 },
  vane: { len: 0.044, high: 0.0095, thick: 0.0006, from: 0.028 },
};

export const BOW = {
  riser: 0.635,
  pocket: 0.3175,
  depth: 0.05,
  width: 0.032,
  grip: { y: [-0.085, 0.03] as [number, number], back: 0.035, w: 0.036 },
  rest: { y: 0.038, x: -0.014 },
  brace: 0.222,
  draw: 0.711,
  window: { y: [0.03, 0.17] as [number, number], cut: 0.012 },
  limb: {
    lens: [0.09, 0.09, 0.09, 0.09, 0.08, 0.06, 0.04],
    widths: [0.04, 0.036, 0.032, 0.028, 0.024, 0.02, 0.016],
    thick: 0.008,
    braced: [22, 30, 38, 44, 30, -6, -55],
    drawn: [30, 40, 50, 57, 50, 24, -8],
  },
  sight: { y: 0.135, reach: 0.22, x: -0.045, aperture: 0.007, pinY: -0.03 },
  stabiliser: { y: -0.13, len: 0.3, r: 0.008, weight: 0.028 },
  string: 0.0024,
  eye: [-0.012, 0.095, 0.015] as [number, number, number],
};

export const HAND = {
  palm: { w: 0.084, h: 0.096, d: 0.03 },
  finger: { r: 0.0088, segs: [0.044, 0.026, 0.022] },
  thumb: { r: 0.011, segs: [0.04, 0.03] },
  forearm: { w: 0.07, d: 0.064, len: 0.24 },
  cuff: { h: 0.014, pad: 0.005 },
};

export const RULERS = {
  small: { step: 0.01, n: 15 },
  large: { step: 0.1, n: 17 },
};
