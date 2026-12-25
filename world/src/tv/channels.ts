import catalog from "../../assets/tv.json";

export type Named = { tr: string; en: string };
export type Program = { id: string; name: Named };
export type Channel = { id: string; number: number; name: Named; programs: Program[] };

export const CHANNELS: readonly Channel[] = catalog.channels;

export function channel(id: string): Channel | undefined {
  return CHANNELS.find((c) => c.id === id);
}

export function program(c: Channel | undefined, id: string): Program | undefined {
  return c?.programs.find((p) => p.id === id);
}
