export type Instrument = "piano" | "harp" | "guitar" | "violin" | "flute";

export type Hand = "L" | "R";

export type Note = { at: number; dur: number; pitch: number; hand: Hand; string?: number; fret?: number; bow?: 1 | -1 };

export type Score = { bpm: number; meter: number; bars: number; notes: Note[] };

const n = (at: number, dur: number, pitch: number, hand: Hand, extra: Partial<Note> = {}): Note => ({ at, dur, pitch, hand, ...extra });

const pianoLeft = (root: number, chord: number, bar: number): Note[] => [n(bar * 3, 1, root, "L"), n(bar * 3 + 1, 2, chord, "L")];

export const SCORES: Record<Instrument, Score> = {
  piano: {
    bpm: 72,
    meter: 3,
    bars: 4,
    notes: [
      ...pianoLeft(43, 59, 0),
      ...pianoLeft(45, 57, 1),
      ...pianoLeft(43, 59, 2),
      ...pianoLeft(45, 57, 3),
      n(1, 1, 78, "R"),
      n(2, 1, 81, "R"),
      n(3, 1, 79, "R"),
      n(4, 1, 78, "R"),
      n(5, 1, 73, "R"),
      n(6, 1, 71, "R"),
      n(7, 1, 73, "R"),
      n(8, 1, 74, "R"),
      n(9, 3, 69, "R"),
    ],
  },
  harp: {
    bpm: 66,
    meter: 4,
    bars: 3,
    notes: [
      ...[0, 4, 8].flatMap((b, k) => {
        const root = [48, 45, 50][k];
        return [n(b, 1, root, "L"), n(b + 1, 1, root + 7, "L"), n(b + 2, 1, root + 12, "R"), n(b + 2.5, 0.5, root + 16, "R"), n(b + 3, 1, root + 19, "R")];
      }),
    ],
  },
  guitar: {
    bpm: 96,
    meter: 4,
    bars: 4,
    notes: [0, 1, 2, 3].flatMap((bar) => {
      const fret = [2, 1, 3, 3][bar];
      const pitch = [57, 53, 60, 55][bar];
      const out: Note[] = [n(bar * 4, 4, pitch, "L", { fret, string: [3, 4, 2, 1][bar] })];
      for (const [beat, dir] of [
        [0, 1],
        [1, 1],
        [1.5, -1],
        [2.5, -1],
        [3, 1],
        [3.5, -1],
      ] as [number, 1 | -1][])
        out.push(n(bar * 4 + beat, 0.5, pitch, "R", { bow: dir }));
      return out;
    }),
  },
  violin: {
    bpm: 80,
    meter: 4,
    bars: 4,
    notes: [
      n(0, 2, 69, "R", { string: 2, bow: 1 }),
      n(2, 1, 71, "R", { string: 2, bow: -1 }),
      n(3, 1, 73, "R", { string: 2, bow: 1 }),
      n(4, 2, 74, "R", { string: 1, bow: -1 }),
      n(6, 2, 76, "R", { string: 1, bow: 1 }),
      n(8, 1, 74, "R", { string: 1, bow: -1 }),
      n(9, 1, 73, "R", { string: 2, bow: 1 }),
      n(10, 2, 71, "R", { string: 2, bow: -1 }),
      n(12, 2, 69, "R", { string: 2, bow: 1 }),
      n(14, 2, 69, "R", { string: 2, bow: -1 }),
    ],
  },
  flute: {
    bpm: 84,
    meter: 4,
    bars: 4,
    notes: [
      n(0, 1, 74, "L"),
      n(1, 1, 76, "L"),
      n(2, 2, 78, "R"),
      n(4, 1, 79, "R"),
      n(5, 1, 78, "R"),
      n(6, 2, 76, "L"),
      n(8, 1, 74, "L"),
      n(9, 1, 71, "R"),
      n(10, 2, 73, "R"),
      n(12, 4, 74, "L"),
    ],
  },
};

export function beatSeconds(s: Score): number {
  return 60 / s.bpm;
}

export function loopSeconds(s: Score): number {
  return s.bars * s.meter * beatSeconds(s);
}

export function beatAt(s: Score, t: number): number {
  const total = s.bars * s.meter;
  const b = t / beatSeconds(s);
  return ((b % total) + total) % total;
}

export function barBeats(s: Score): { id: string; at: number }[] {
  return Array.from({ length: s.bars }, (_, k) => ({ id: `bar${k + 1}`, at: Math.round(k * s.meter * beatSeconds(s) * 1000) / 1000 }));
}

export function noteTimes(s: Score): { at: number; dur: number; pitch: number; hand: Hand }[] {
  const b = beatSeconds(s);
  return s.notes.map((x) => ({ at: x.at * b, dur: x.dur * b, pitch: x.pitch, hand: x.hand }));
}

export type Cursor = { prev: Note | null; next: Note | null; since: number; until: number; held: boolean };

export function cursor(s: Score, hand: Hand, beat: number, pick: (x: Note) => boolean = () => true): Cursor {
  const total = s.bars * s.meter;
  const list = s.notes.filter((x) => x.hand === hand && pick(x)).sort((a, b) => a.at - b.at);
  if (!list.length) return { prev: null, next: null, since: 0, until: total, held: false };
  let prev = list[list.length - 1];
  let prevAt = prev.at - total;
  let next = list[0];
  let nextAt = next.at + (beat >= list[list.length - 1].at ? total : 0);
  for (let i = 0; i < list.length; i++) {
    if (list[i].at <= beat) {
      prev = list[i];
      prevAt = list[i].at;
      next = list[(i + 1) % list.length];
      nextAt = i + 1 < list.length ? list[i + 1].at : list[0].at + total;
    }
  }
  return { prev, next, since: beat - prevAt, until: nextAt - beat, held: beat - prevAt < prev.dur };
}
