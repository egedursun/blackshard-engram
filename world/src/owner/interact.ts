import * as THREE from "three";
import type { ActorFrame } from "../anim/actor";
import { copiesOf, spot } from "../anim/spots";
import { house, type HouseItem } from "../house";
import { rightOf } from "../layout";
import type { Name } from "../names";
import { stationItems } from "../station/registry";
import { channel } from "../tv/channels";
import type { TvView } from "../protocol/TvView";
import { UseMenu, type Entry, type Level, type MenuWords } from "./menu";
import { choicesOf, offersFor, titleOf, type Choice, type Offer, type Offers } from "./offers";
import { usable, type Shift, type Use } from "./play";

// What the crosshair rests on in first person and what F does there (DUNYAYA-GIRIS.md "Etkileşim"): the nearest
// item the look meets within reach gets a glowing rim round its silhouette (owner/outline.ts) and its name shows
// under the crosshair;
// F opens the menu of what the engram does there, and the chosen one plays on the person's body (owner/play.ts).
// The engram's work stations answer with a hint instead, and a seat the engram holds is never taken: another copy
// of it is offered (a free cinema seat), or a place beside it on the same bench (the corner sofa), or a hint.

export const INTERACT = {
  // How far the look reaches (metres, from the eyes to where it meets the item).
  reach: 2.2,
  // A look at most this much up (the ray's rise per unit) also takes what lies ahead on the floor plan.
  level: 0.12,
  // The look meets an item this much outside its box (metres): across, above its top, and across on the floor plan.
  give: 0.06,
  over: 0.3,
  side: 0.15,
  // How far above the window's bottom the hint sits while the body does something (px).
  foot: 96,
  // Kinds looked at from further (the TV on the wall, from across the room).
  far: { tv: 4.6 } as Record<string, number>,
  // Items nearer than this are looked at (the body's centre to the item's box).
  near: 3.2,
  // Nearer than this to a seat's spot, the engram is on that seat (metres).
  seat: 0.45,
  // A place beside the engram on the same bench: this far along it, kept this far inside its ends.
  beside: [0.75, -0.75, 1.5, -1.5],
  inside: 0.18,
  apart: 0.6,
};

export type Lang = "tr" | "en";

// The scene side (main.ts): the live clock, the engram, who holds an item on the server, the items' heights, the
// glow cue.
export type InteractWorld = {
  engram(): ActorFrame | null;
  holder(id: string): string | null;
  height(id: string): number;
  glow(g: { id: string } | null): void;
};

// The body side (owner/first-person.ts).
export type InteractBody = {
  x: number;
  y: number;
  lang(): Lang;
  // What the body does now (null while it walks by the keys), and at which item.
  doing(): Use | null;
  start(use: Use, shift: Shift): void;
  stop(): void;
  retune(tv: TvView, activity: string): void;
};

const WORDS = {
  use: { tr: "Kullan", en: "Use" },
  stand: { tr: "Kalk", en: "Get up" },
  stop: { tr: "Bırak", en: "Stop" },
  channel: { tr: "Kanal", en: "Channel" },
  work: { tr: "Bu engramın çalışma alanı", en: "This is the engram's workspace" },
  taken: { tr: "Engram şu an burada", en: "The engram is here now" },
  free: { tr: "boş yer", en: "a free seat" },
  beside: { tr: "engramın yanında", en: "beside the engram" },
  watching: { tr: "engram izliyor", en: "the engram is watching" },
  back: { tr: "Geri", en: "Back" },
  foot: { tr: "1–9 ya da ↑↓ Enter · Esc kapat", en: "1–9 or ↑↓ Enter · Esc closes" },
  doingFoot: { tr: "F ya da W A S D: kalk", en: "F or W A S D: get up" },
  retuneKey: { tr: "T: kanal", en: "T: channel" },
} satisfies Record<string, Name>;

type Target = { item: HouseItem; offers: Offers; at: number };

const ray = new THREE.Ray();
const hit = new THREE.Vector3();
const box = new THREE.Box3();
const centre = new THREE.Vector2();

export class Interact {
  readonly menu: UseMenu;
  private target: Target | null = null;
  private list: HouseItem[] = [];
  private listed = -1;
  private screen = { x: 0, y: 0 };

  constructor(
    doc: Document,
    private readonly world: InteractWorld,
    private readonly body: InteractBody,
  ) {
    this.menu = new UseMenu(doc);
  }

  private say(n: Name): string {
    return n[this.body.lang()];
  }

  private items(): HouseItem[] {
    const station = stationItems();
    if (this.listed !== station.length) {
      this.listed = station.length;
      this.list = [...house.items, ...station].filter((i) => {
        const o = offersFor(i.item);
        return o.work || o.offers.length > 0;
      });
    }
    return this.list;
  }

  /// The item the look from `camera` through the screen point (`ndcX`, `ndcY`) meets first within reach. A look that
  /// meets nothing (level over a low seat, as the view eases back to level) takes what lies ahead on the floor plan:
  /// the first item the look's way across crosses within reach.
  pick(camera: THREE.Camera, ndcX = 0, ndcY = 0): Target | null {
    centre.set(ndcX, ndcY);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(centre, camera);
    ray.copy(raycaster.ray);
    let best: Target | null = null;
    let flat: Target | null = null;
    const o = ray.origin;
    const across = Math.hypot(ray.direction.x, ray.direction.z);
    const ux = across > 1e-6 ? ray.direction.x / across : 0;
    const uz = across > 1e-6 ? ray.direction.z / across : 0;
    const down = ray.direction.y < INTERACT.level;
    for (const i of this.items()) {
      const reach = INTERACT.far[i.item] ?? INTERACT.reach;
      const near = Math.max(INTERACT.near, reach + 1);
      const [x0, y0, x1, y1] = i.box;
      const dx = Math.max(x0 - this.body.x, 0, this.body.x - x1);
      const dy = Math.max(y0 - this.body.y, 0, this.body.y - y1);
      if (dx * dx + dy * dy > near * near) continue;
      const g = INTERACT.give;
      box.min.set(x0 - g, 0, y0 - g);
      box.max.set(x1 + g, Math.max(0.3, this.world.height(i.id)) + INTERACT.over, y1 + g);
      // A walk-in item (a shower, the sauna) the eyes stand in is met where they are.
      const d = box.containsPoint(o) ? 0 : ray.intersectBox(box, hit) ? hit.distanceTo(o) : Infinity;
      if (d <= reach && (!best || d < best.at)) best = { item: i, offers: offersFor(i.item), at: d };
      if ((d <= reach && !offersFor(i.item).work) || !down || across < 1e-6) continue;
      const f = slab(o.x, o.z, ux, uz, x0 - INTERACT.side, y0 - INTERACT.side, x1 + INTERACT.side, y1 + INTERACT.side);
      if (f <= INTERACT.reach && (!flat || f < flat.at)) flat = { item: i, offers: offersFor(i.item), at: f };
    }
    // A look that meets one of the engram's work stations over a low item the person can use (a bench, a planter in
    // front of a desk) rests on the low item.
    if (best?.offers.work && flat && !flat.offers.work) return flat;
    return best ?? flat;
  }

  /// One frame: what the crosshair (at `x`, `y` on the page) rests on, lit and named.
  frame(camera: THREE.Camera, x: number, y: number, viewing: boolean): void {
    this.screen = { x, y };
    const doing = this.body.doing();
    if (!viewing) {
      this.clear();
      return;
    }
    if (doing) {
      this.target = null;
      this.world.glow(null);
      const tv = doing.tv ? ` · ${this.say(WORDS.retuneKey)}` : "";
      // Low on the view, out of the way of what the body does.
      this.menu.label(`${this.say(WORDS.doingFoot)}${tv}`, null, x, Math.max(y + 24, (typeof window !== "undefined" ? window.innerHeight : 2 * y) - INTERACT.foot));
      return;
    }
    const t = this.pick(camera);
    this.target = t;
    this.world.glow(t && !t.offers.work ? { id: t.item.id } : null);
    if (!t) this.menu.label(null, null, x, y);
    else if (t.offers.work) this.menu.label(this.say(WORDS.work), null, x, y);
    else this.menu.label(this.say(t.offers.name), "F", x, y);
  }

  /// The item the crosshair rests on, if any (the probe).
  aimed(): string | null {
    return this.target?.item.id ?? null;
  }

  /// A click at the screen point (`ndcX`, `ndcY`): the menu of the item under it, when one is in reach.
  click(camera: THREE.Camera, ndcX: number, ndcY: number): void {
    if (this.menu.open || this.body.doing()) return;
    const t = this.pick(camera, ndcX, ndcY);
    if (!t || t.offers.work) return;
    this.target = t;
    const level = this.levelFor(t);
    if (level) this.menu.show(level, this.screen.x, this.screen.y, this.words());
  }

  clear(): void {
    this.target = null;
    this.world.glow(null);
    this.menu.label(null, null, 0, 0);
    this.menu.close();
  }

  /// F (or a click on the item): the menu for what the crosshair rests on, or, while the body does something, an end.
  press(): void {
    if (this.menu.open) {
      this.menu.close();
      return;
    }
    if (this.body.doing()) {
      this.body.stop();
      return;
    }
    const t = this.target;
    if (!t || t.offers.work) return;
    const level = this.levelFor(t);
    if (level) this.menu.show(level, this.screen.x, this.screen.y, this.words());
  }

  /// T while watching: the channels (or the cinema's genres) to turn to.
  retune(): void {
    const doing = this.body.doing();
    if (!doing?.tv) return;
    const pick = doing.move === "tv" ? "tv" : "cinema";
    const choices = choicesOf(doing.move, pick);
    const level: Level = {
      title: this.say(WORDS.channel),
      entries: choices.map((c) => ({ label: this.say(c.name), marked: c.detail === (pick === "tv" ? doing.tv?.channel : doing.tv?.program), run: () => this.body.retune(this.viewOf(pick, doing.move, c.detail!), `${doing.move}:${c.detail}`) })),
    };
    this.menu.show(level, this.screen.x, this.screen.y, this.words());
  }

  private words(): MenuWords {
    return { back: this.say(WORDS.back), foot: this.say(WORDS.foot) };
  }

  /// Whether the engram (or a robot) holds the item, and where it sits on it.
  private taken(id: string): { x: number; y: number } | null {
    const s = spot(id);
    const holder = this.world.holder(id);
    const e = this.world.engram();
    if (e && e.opacity > 0.5) {
      if (e.items.some((i) => i.id === id && i.actor)) return { x: e.x, y: e.y };
      if (e.phase !== "walking" && e.move && Math.hypot(e.x - s.pose.x, e.y - s.pose.y) < INTERACT.seat) return { x: e.x, y: e.y };
    }
    return holder ? { x: s.pose.x, y: s.pose.y } : null;
  }

  /// The place to use item `id` of `kind`: that item, another copy nobody holds (the nearest), or the same seat
  /// `shift` along its bench; null when it is taken and there is no room.
  private placeFor(id: string, kind: string): { item: string; shift: Shift; note: Name | null } | null {
    const held = this.taken(id);
    if (!held) return { item: id, shift: { x: 0, y: 0 }, note: null };
    const s = spot(id);
    const others = copiesOf(kind).filter((c) => c.id !== id && !this.taken(c.id));
    if (others.length) {
      const free = others.reduce((a, b) => (Math.hypot(b.pose.x - s.pose.x, b.pose.y - s.pose.y) < Math.hypot(a.pose.x - s.pose.x, a.pose.y - s.pose.y) ? b : a));
      return { item: free.id, shift: { x: 0, y: 0 }, note: WORDS.free };
    }
    const seat = benchOf(s.pose) ?? s.box;
    const r = rightOf(s.poseLook);
    for (const d of INTERACT.beside) {
      const p = { x: s.pose.x + r.x * d, y: s.pose.y + r.y * d };
      const m = INTERACT.inside;
      if (p.x < seat[0] + m || p.x > seat[2] - m || p.y < seat[1] + m || p.y > seat[3] - m) continue;
      if (Math.hypot(p.x - held.x, p.y - held.y) < INTERACT.apart) continue;
      return { item: id, shift: { x: r.x * d, y: r.y * d }, note: WORDS.beside };
    }
    return null;
  }

  private levelFor(t: Target): Level | null {
    const title = this.say(t.offers.name);
    // The item, then what shares its seat (the TV is watched from the corner sofa's seat: the sofa offers it too).
    const entries: Entry[] = [];
    let taken = false;
    for (const i of [t.item, ...this.coSeated(t.item)]) {
      const offers = offersFor(i.item).offers.filter((o) => (o.move ? usable(o.move) : o.choices.some((c) => usable(c.move))));
      if (!offers.length) continue;
      const place = this.placeFor(i.id, i.item);
      if (!place) {
        taken = true;
        continue;
      }
      const note = place.note ? this.say(place.note) : undefined;
      for (const o of offers) entries.push(this.entryOf(o, place.item, place.shift, note));
    }
    if (!entries.length) return taken ? { title, entries: [{ label: this.say(WORDS.taken) }] } : null;
    // One option with choices (the coffee machine, the TV): its choices at once.
    if (entries.length === 1 && entries[0].children) return entries[0].children();
    return { title, entries };
  }

  /// The other items whose seat is this item's seat (within `seat`), each once.
  private coSeated(item: HouseItem): HouseItem[] {
    const p = item.pose;
    return this.items().filter((i) => i.id !== item.id && !offersFor(i.item).work && Math.hypot(i.pose[0] - p[0], i.pose[1] - p[1]) < INTERACT.seat);
  }

  private entryOf(o: Offer, item: string, shift: Shift, note: string | undefined): Entry {
    if (!o.choices.length) return { label: this.say(o.name), note, run: () => this.begin({ move: o.move!, item, activity: o.move! }, shift) };
    return {
      label: this.say(o.name),
      note,
      children: () => ({ title: this.say(o.name), entries: this.choiceEntries(o, item, shift) }),
    };
  }

  private choiceEntries(o: Offer, item: string, shift: Shift): Entry[] {
    const e = this.world.engram();
    const watched = e?.items.find((i) => i.tv && i.move === o.move && i.phase !== "idle")?.tv ?? null;
    const shown = (c: Choice) => (o.pick === "tv" ? watched?.channel === c.detail : o.pick === "cinema" ? watched?.program === c.detail : false);
    const list = o.choices.filter((c) => usable(c.move));
    const ordered = [...list.filter(shown), ...list.filter((c) => !shown(c))];
    return ordered.map((c) => ({
      label: this.say(c.name),
      note: shown(c) ? this.say(WORDS.watching) : undefined,
      marked: shown(c),
      run: () => this.begin(this.useOf(o, c, item, shown(c) ? watched : null), shift),
    }));
  }

  private useOf(o: Offer, c: Choice, item: string, watched: TvView | null): Use {
    if (o.pick === "tv" || o.pick === "cinema") {
      const tv = watched ? { ...watched, lines: { tr: [...watched.lines.tr], en: [...watched.lines.en] } } : this.viewOf(o.pick, c.move, c.detail!);
      return { move: c.move, item, tv, activity: `${c.move}:${c.detail}` };
    }
    if (o.pick === "book") {
      const title = titleOf("book", c.move, c.detail!, Date.now() / 1000);
      return { move: c.move, item, book: { title: title ? this.say(title) : this.say(c.name), genre: c.detail! }, activity: `${c.move}:${c.detail}` };
    }
    return { move: c.move, item, activity: c.move };
  }

  private viewOf(pick: "tv" | "cinema", _move: string, detail: string): TvView {
    if (pick === "cinema") return { channel: "cinema", program: detail, lines: { tr: [], en: [] } };
    const c = channel(detail);
    const programs = c?.programs ?? [];
    const program = programs.length ? programs[Math.floor(Date.now() / 60000) % programs.length].id : "";
    return { channel: detail, program, lines: { tr: [], en: [] } };
  }

  private begin(use: Use, shift: Shift): void {
    this.world.glow(null);
    this.body.start(use, shift);
  }

  dispose(): void {
    this.clear();
    this.menu.dispose();
  }
}

/// The bench a seat's spot lies on (the corner sofa the TV's seat is on): the house item whose box holds it.
function benchOf(p: { x: number; y: number }): [number, number, number, number] | null {
  const on = [...house.items, ...stationItems()].find((i) => p.x >= i.box[0] && p.x <= i.box[2] && p.y >= i.box[1] && p.y <= i.box[3]);
  return on ? on.box : null;
}

/// How far along the way (ux, uz) from (x, z) the box [x0, z0, x1, z1] is first met on the floor plan (0 inside,
/// Infinity when never).
export function slab(x: number, z: number, ux: number, uz: number, x0: number, z0: number, x1: number, z1: number): number {
  let lo = 0;
  let hi = Infinity;
  for (const [p, u, a, b] of [
    [x, ux, x0, x1],
    [z, uz, z0, z1],
  ] as const) {
    if (Math.abs(u) < 1e-9) {
      if (p < a || p > b) return Infinity;
      continue;
    }
    let t0 = (a - p) / u;
    let t1 = (b - p) / u;
    if (t0 > t1) [t0, t1] = [t1, t0];
    lo = Math.max(lo, t0);
    hi = Math.min(hi, t1);
    if (lo > hi) return Infinity;
  }
  return lo;
}
