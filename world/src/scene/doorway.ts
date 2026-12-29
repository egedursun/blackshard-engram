export type Passer = { x: number; y: number };

const passers = new Map<string, () => readonly Passer[]>();

export function passThroughDoors(name: string, where: () => readonly Passer[]): () => void {
  passers.set(name, where);
  return () => {
    if (passers.get(name) === where) passers.delete(name);
  };
}

export function doorwayActors(actors: readonly Passer[]): Passer[] {
  const out = [...actors];
  for (const where of passers.values()) for (const p of where()) out.push({ x: p.x, y: p.y });
  return out;
}

export function doorPassers(): string[] {
  return [...passers.keys()].sort();
}
