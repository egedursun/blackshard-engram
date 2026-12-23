import { EK_B, EXTRA_IDS } from "./ekb";
import { MOVES } from "./kits";
import type { MoveDef } from "./kits/types";

export const LEAD = ["idle", "walk", "artifact_create.typewriter"];

export type Entry = {
  id: string;
  group: string;
  item: string | null;
  turn?: number;
  enter?: number;
  loop?: number;
  exit?: number;
  held: string | null;
  stops?: string[];
  beats?: { id: string; at: number }[];
};

const r = (v: number) => Math.round(v * 1000) / 1000;

export function entryOf(m: MoveDef): Entry {
  const e: Entry = { id: m.id, group: m.group, item: m.item, held: null };
  if (m.group === "tool") {
    e.turn = r(m.loop);
    if (m.enter > 0) e.enter = r(m.enter);
    if (m.exit > 0) e.exit = r(m.exit);
  } else {
    if (m.enter > 0) e.enter = r(m.enter);
    e.loop = r(m.loop);
    if (m.exit > 0) e.exit = r(m.exit);
  }
  const { held: _drop, ...timed } = e;
  const out: Entry = { ...timed, held: m.held ?? _drop };
  if (m.stops?.length) out.stops = [...m.stops];
  if (m.beats?.length) out.beats = m.beats.map((b) => ({ id: b.id, at: b.at }));
  return out;
}

export function timingTable(moves: MoveDef[] = MOVES): { version: number; animations: Entry[] } {
  const order = [...LEAD, ...EK_B.map((l) => l.id), ...EXTRA_IDS.map((l) => l.id)];
  const seen = new Set<string>();
  const list: Entry[] = [];
  for (const id of order) {
    const m = moves.find((x) => x.id === id);
    if (!m || seen.has(id)) continue;
    seen.add(id);
    list.push(entryOf(m));
  }
  for (const m of moves) if (!seen.has(m.id)) list.push(entryOf(m));
  return { version: 1, animations: list };
}

export function timingJson(moves: MoveDef[] = MOVES): string {
  const t = timingTable(moves);
  const lines = t.animations.map((a) => "    " + JSON.stringify(a).replace(/":/g, '": ').replace(/,"/g, ', "'));
  return `{\n  "version": 1,\n  "animations": [\n${lines.join(",\n")}\n  ]\n}\n`;
}
