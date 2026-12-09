import type { BrainData } from "./generate";

export interface BrainOptions {
  interactive?: boolean;
  stride?: number;
  fps?: number;
  tilt?: number;
  zoom?: number;
  contain?: number;
  lift?: number;
  colors: string[];
  units: number[];
  order?: number[][];
  nfShell?: number;
}

export interface BrainView {
  setFill(units: number[], pulse: number[] | null, animate: boolean): void;
  replay(): void;
  setFocus(cats: number[] | null): void;
  resize(width: number, height: number): void;
  setActive(active: boolean): void;
  setOrb(mode: 0 | 1 | 2): void;
  setRotating(on: boolean): void;
  resetView(): void;
  capture(x: number, y: number): void;
  dispose(): void;
}

export function createBrain(canvas: HTMLCanvasElement, data: BrainData, options: BrainOptions): BrainView | null;
