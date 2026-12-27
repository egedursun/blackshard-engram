import catalog from "../protocol/hobby.json";
import type { HobbyView } from "../protocol/HobbyView";
import type { WorkView } from "../protocol/WorkView";

export type Hobby = { id: string; item: string; display: string | null; works: string[]; colours: string[] };
export type Display = { id: string; decor: string; slots: number };

export const HOBBIES = catalog.hobbies as Hobby[];
export const DISPLAYS = catalog.displays as Display[];

let current: HobbyView | null = null;
let still: HobbyView | null | undefined;

export function hobbyOf(id: string): Hobby | undefined {
  return HOBBIES.find((h) => h.id === id);
}

export function work(hobby: string, w: string, colour: string, display = "", slot = 0, made = 0): WorkView {
  return { display, slot, hobby, work: w, colour, made_at: made };
}

export function preset(name: string): WorkView[] {
  const out: WorkView[] = [];
  let made = 1;
  for (const d of DISPLAYS) {
    const makers = HOBBIES.filter((h) => h.display === d.id);
    const n = name === "some" ? Math.ceil(d.slots / 2) : d.slots;
    for (let s = 0; s < n; s++) {
      const h = makers[(s + d.slots) % makers.length];
      const k = s + made;
      out.push(work(h.id, h.works[k % h.works.length], h.colours[(k * 3) % h.colours.length], d.id, s, made++));
    }
  }
  return out;
}

export function parseWorks(raw: string | null): WorkView[] | null {
  if (!raw) return null;
  if (raw === "full" || raw === "some") return preset(raw);
  const out: WorkView[] = [];
  for (const part of raw.split(",")) {
    const [display, slot, hobby, w, colour] = part.split(".");
    if (!display || !hobby || !w || !colour) continue;
    out.push(work(hobby, w, colour, display, Number(slot) || 0, out.length + 1));
  }
  return out;
}

export function parseMaking(raw: string | null): WorkView | null {
  if (!raw) return null;
  const [hobby, w, colour] = raw.split(".");
  const h = hobbyOf(hobby);
  if (!h || !h.works.length) return null;
  return work(hobby, h.works.includes(w) ? w : h.works[0], h.colours.includes(colour) ? colour : h.colours[0]);
}

export function stillView(search: string): HobbyView | null {
  if (still !== undefined) return still;
  const q = new URLSearchParams(search);
  const works = parseWorks(q.get("works"));
  const making = parseMaking(q.get("making"));
  still = works || making ? { works: works ?? [], making } : null;
  return still;
}

export function setHobby(view: HobbyView | null): void {
  current = view;
}

export function hobbyView(): HobbyView | null {
  return current;
}

export function making(hobby: string): WorkView | null {
  const m = current?.making ?? null;
  if (m && m.hobby === hobby) return m;
  const h = hobbyOf(hobby);
  if (!h || !h.works.length) return null;
  return work(hobby, h.works[0], h.colours[0]);
}
