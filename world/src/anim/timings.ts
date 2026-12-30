import { EK_B, EXTRA_IDS } from "./ekb";
import { MOVES } from "./kits";
import type { MoveDef } from "./kits/types";
import { PACED_SPEEDS } from "./paced";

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
  walkOut?: boolean;
  seated?: number;
  stops?: string[];
  marks?: number[];
  legs?: { phase: string; kind: string; station: string; dur: number; ease_mm?: number; min_ms?: number; grain_ms?: number }[];
  paced?: { walk_mms: number; enter: number; exit: number; legs: number[] }[];
  beats?: { id: string; at: number }[];
  halts?: { step: number; points: [number, number][] };
  spans?: Record<string, number>;
  edges?: { step: number; lanes: Record<string, [number, number, number, number][]> };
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
  if (m.walkOut) out.walkOut = true;
  if (m.seated !== undefined) out.seated = r(m.seated);
  if (m.stops?.length) out.stops = [...m.stops];
  if (m.marks?.length) out.marks = m.marks.map(r);
  if (m.legs?.length) out.legs = m.legs.map((l) => ({ phase: l.phase, kind: l.kind, station: l.station, dur: r(l.dur), ...(l.ease_mm !== undefined ? { ease_mm: l.ease_mm, min_ms: l.min_ms ?? 0, grain_ms: l.grain_ms ?? 100 } : {}) }));
  if (m.legs?.length && m.paced)
    out.paced = PACED_SPEEDS.map((v) => {
      const p = m.paced!(v);
      return { walk_mms: v, enter: r(p.enter), exit: r(p.exit), legs: (p.legs ?? []).map((l) => r(l.dur)) };
    });
  if (m.beats?.length) out.beats = m.beats.map((b) => ({ id: b.id, at: b.at }));
  if (m.halts) out.halts = m.halts();
  if (m.spans) out.spans = Object.fromEntries(Object.entries(m.spans).map(([k, v]) => [k, r(v)]));
  if (m.edges) out.edges = m.edges();
  return out;
}

export function timingTable(moves: MoveDef[] = MOVES, previous: Entry[] = []): { version: number; animations: Entry[] } {
  const order = [...LEAD, ...EK_B.map((l) => l.id), ...EXTRA_IDS.map((l) => l.id)];
  const seen = new Set<string>();
  const list: Entry[] = [];
  for (const id of order) {
    const m = moves.find((x) => x.id === id);
    const old = previous.find((x) => x.id === id);
    if ((!m && !old) || seen.has(id)) continue;
    seen.add(id);
    list.push(m ? entryOf(m) : old!);
  }
  for (const m of moves) if (!seen.has(m.id)) list.push(entryOf(m));
  return { version: 1, animations: list };
}

export function timingJson(moves: MoveDef[] = MOVES, previous: Entry[] = []): string {
  const t = timingTable(moves, previous);
  const lines = t.animations.map((a) => "    " + JSON.stringify(a).replace(/":/g, '": ').replace(/,"/g, ', "'));
  return `{\n  "version": 1,\n  "animations": [\n${lines.join(",\n")}\n  ]\n}\n`;
}
