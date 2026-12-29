export const BUDGETS = {
  streamRenders: 24,
  streamRows: [40, 240] as const,
  needsTickRenders: 16,
  doingTickRenders: 6,
  clockTickRenders: 8,
  // The station layer as loaded (floor, hull, venues and their robots): draw calls of the main pass plus the
  // shadow pass, and triangles. A new venue fits by merging its static parts per material, as the shells do.
  stationDraws: 380,
  stationTriangles: 490_000,
};
