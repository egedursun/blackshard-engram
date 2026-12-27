import { POWER } from "./rules";

export type DragMode = "pick" | "hold" | "aim" | "power";

export type DragState = { mode: DragMode; dx: number; draw: number };

export function powerOf(draw: number): number {
  return Math.max(0, Math.min(1, draw / POWER.maxDraw));
}

export function drawOfPx(px: number): number {
  return Math.max(0, Math.min(POWER.maxDraw, (px / POWER.pxFull) * POWER.maxDraw));
}

export class CueDrag {
  private x = 0;
  private y = 0;
  state: DragState | null = null;

  start(x: number, y: number, mode: DragMode): void {
    this.x = x;
    this.y = y;
    this.state = { mode, dx: 0, draw: 0 };
  }

  get active(): boolean {
    return this.state !== null;
  }

  move(x: number, y: number): DragState | null {
    const s = this.state;
    if (!s) return null;
    const dx = x - this.x;
    const dy = y - this.y;
    if (s.mode === "pick" || s.mode === "hold") {
      if (Math.hypot(dx, dy) < POWER.lock) return s;
      s.mode = s.mode === "pick" && dy > Math.abs(dx) ? "power" : "aim";
    }
    s.dx = dx;
    if (s.mode === "power") s.draw = drawOfPx(dy);
    return s;
  }

  end(): DragState | null {
    const s = this.state;
    this.state = null;
    return s;
  }
}

export function keyDraw(heldS: number): number {
  return POWER.maxDraw * Math.max(0, Math.min(1, heldS / POWER.keyFill));
}
