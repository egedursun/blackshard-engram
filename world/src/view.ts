export type ViewMode = "room" | "desk" | "close" | "follow" | "behind" | "side" | "parked" | "house";

const VIEWS: ViewMode[] = ["room", "desk", "close", "follow", "behind", "side", "parked", "house"];

export type Focus = { kind: "room" | "item" | "corridor"; id: string };

export type ViewOptions = {
  frozenAt: number | null;
  view: ViewMode;
  focus: Focus | null;
  reducedMotion: boolean;
  hud: boolean;
  bench: boolean;
  actor: { x: number; y: number } | null;
};

export function parseActor(raw: string | null): { x: number; y: number } | null {
  const m = raw ? /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(raw) : null;
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
}

export function parseFocus(raw: string | null): Focus | null {
  if (!raw) return null;
  const m = /^(room|item|corridor):([\p{L}\p{N}_. #-]+)$/u.exec(raw);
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
    hud: q.get("hud") !== "0",
    bench: q.get("bench") === "1",
    actor: parseActor(q.get("actor")),
  };
}
