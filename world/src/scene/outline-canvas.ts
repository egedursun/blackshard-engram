import { polygon } from "../items/facet";

export function outline(g: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  const pts = polygon(r, 8, Math.PI / 8);
  g.moveTo(cx + pts[0].x, cy + pts[0].y);
  for (const p of pts.slice(1)) g.lineTo(cx + p.x, cy + p.y);
  g.closePath();
}
