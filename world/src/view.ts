import { bodyFor, type BodyType } from "./character/outfit";
import type { Seats } from "./anim/kits/types";

export type ViewMode = "room" | "desk" | "close" | "follow" | "behind" | "side" | "parked" | "house" | "portrait";

const VIEWS: ViewMode[] = ["room", "desk", "close", "follow", "behind", "side", "parked", "house", "portrait"];

export type Focus = { kind: "room" | "item" | "corridor" | "area" | "top" | "eye"; id: string };

export type ViewOptions = {
  frozenAt: number | null;
  view: ViewMode;
  focus: Focus | null;
  reducedMotion: boolean;
  hud: boolean;
  debug: boolean;
  actor: { x: number; y: number } | null;
  demo: Demo | null;
  body: BodyType | null;
  tv: string | null;
  game: string | null;
  cinema: string | null;
};

export type Demo = { anim: string | null; scene: string | null; copy: number; item: string | null; stop: number | null; cut: boolean; at: string | null; bay: number; robot: boolean; partner: boolean; seats: Seats | null; book: string | null; track: string | null; dish: string | null; under?: string | null; tool?: string | null; setDown?: boolean; board?: string | null };

export function parseDemo(q: URLSearchParams): Demo | null {
  const anim = q.get("anim");
  const scene = q.get("scene");
  if (!anim && !scene) return null;
  const n = (key: string): number | null => {
    const raw = q.get(key);
    const v = raw === null || raw.trim() === "" ? NaN : Number(raw);
    return Number.isFinite(v) ? v : null;
  };
  return {
    anim,
    scene,
    copy: Math.max(0, Math.round(n("copy") ?? 0)),
    item: q.get("item"),
    stop: n("stop"),
    cut: q.get("cut") === "1",
    at: q.get("at"),
    bay: Math.max(1, Math.round(n("bay") ?? 1)),
    robot: q.get("robot") === "1",
    partner: q.get("partner") === "1",
    seats: seatsOf(n("people"), q.get("lit")),
    book: q.get("book")?.trim() || null,
    track: q.get("track")?.trim() || null,
    dish: q.get("dish")?.trim() || null,
    // The tablet over a paused play (anim=tablet&under=<move>&tool=<tool>&setdown=1), and a board on it (board=chess).
    under: q.get("under")?.trim() || null,
    tool: q.get("tool")?.trim() || null,
    setDown: q.get("setdown") === "1",
    board: q.get("board")?.trim() || null,
  };
}

function seatsOf(people: number | null, lit: string | null): Seats | null {
  if (people === null) return null;
  const n = Math.max(0, Math.round(people));
  const on = lit === null ? Array.from({ length: n }, (_, i) => i) : lit.split(",").map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < n);
  return { people: n, lit: on };
}

export function parseActor(raw: string | null): { x: number; y: number } | null {
  const m = raw ? /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(raw) : null;
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

export function parseFocus(raw: string | null): Focus | null {
  if (!raw) return null;
  const m = /^(room|item|corridor|area|top|eye):([\p{L}\p{N}_. #,-]+)$/u.exec(raw);
  return m ? { kind: m[1] as Focus["kind"], id: m[2] } : null;
}

export function parseView(search: string, prefersReduced: boolean): ViewOptions {
  const q = new URLSearchParams(search);
  const t = q.get("t");
  const parsed = t === null || t.trim() === "" ? NaN : Number(t);
  const motion = q.get("motion");
  const raw = q.get("view");
  return {
    frozenAt: Number.isFinite(parsed) && parsed >= 0 ? parsed : null,
    view: VIEWS.find((v) => v === raw) ?? "follow",
    focus: parseFocus(raw),
    reducedMotion: motion === "reduce" ? true : motion === "full" ? false : prefersReduced,
    hud: q.get("hud") !== "0" && (q.get("debug") === "1" || parseDemo(q) !== null),
    debug: q.get("debug") === "1",
    actor: parseActor(q.get("actor")),
    demo: parseDemo(q),
    body: q.get("body") ? bodyFor(q.get("body")) : null,
    tv: q.get("tv")?.trim() || null,
    game: q.get("game")?.trim() || null,
    cinema: q.get("cinema")?.trim() || null,
  };
}
