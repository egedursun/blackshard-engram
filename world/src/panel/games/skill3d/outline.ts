import { polygon } from "../../../items/facet";

export function octagon(cx: number, cy: number, r: number): string {
  return polygon(r, 8, Math.PI / 8)
    .map((p) => `${(cx + p.x).toFixed(3)},${(cy + p.y).toFixed(3)}`)
    .join(" ");
}

export function facetedArc(point: (v: number) => number[], v0: number, v1: number, steps: number): string {
  return Array.from({ length: steps + 1 }, (_, i) => point(v0 + ((v1 - v0) * i) / steps))
    .map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`)
    .join(" ");
}
