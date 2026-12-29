// A run of the station's streetscape beds (src/station/landscape.ts) along a narrow verge of Kafe sokak: the beds are
// curbed on their long sides only, so the run's two ends are closed with stone end curbs (walls of kind "verge"),
// set inside the run's own span. `list` is [name, from, to] along the run; `across` the run's two edges; a run faces
// east or west runs along y, one facing north or south along x. Box coordinates are venue-local.
export const CURB = 0.09;

export function bedRun(out, bx, list, across, face) {
  const alongY = face === "east" || face === "west";
  const box = (a, b) => (alongY ? [across[0], a, across[1], b] : [a, across[0], b, across[1]]);
  const a0 = list[0][1];
  const b0 = list[list.length - 1][2];
  list.forEach(([name, a, b], i) => {
    const from = i === 0 ? a + CURB : a;
    const to = i === list.length - 1 ? b - CURB : b;
    out.obstacles.push({ name, box: bx(box(from, to)), face });
  });
  for (const [a, b] of [
    [a0, a0 + CURB],
    [b0 - CURB, b0],
  ])
    out.walls.push({ box: bx(box(a, b)), kind: "verge", side: face });
}
