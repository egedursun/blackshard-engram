export function createOrb(three: unknown, isGL2: boolean): {
  st: Record<string, unknown>;
  step(dt: number): void;
  draw(width: number, height: number): void;
  material: unknown;
  setMode(mode: number): void;
};
