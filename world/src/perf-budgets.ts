export const BUDGETS = {
  streamRenders: 24,
  streamRows: [40, 240] as const,
  needsTickRenders: 16,
  doingTickRenders: 6,
  clockTickRenders: 8,
  // The station layer as loaded (floor, hull, venues and their robots): draw calls of the main pass plus the
  // shadow pass, and triangles. A new venue fits by merging its static parts per material, as the shells do.
  stationDraws: 380,
  // Raised from 490,000 with the beach (#621): main stood at about 480,000 and the beach adds about 46,000 (its kiosk
  // robot is the house robot rig, about 20,000). Triangles are cheap on this GPU: the owner's frame_stats showed 4.6M
  // triangles in the whole-station view at 58 fps, so the bound stays only to catch a blow-up; draws, which do cost,
  // keep their 380.
  stationTriangles: 560_000,
};
