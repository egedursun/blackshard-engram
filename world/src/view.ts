export type ViewMode = "room" | "desk" | "close" | "follow" | "behind" | "side" | "parked";

const VIEWS: ViewMode[] = ["room", "desk", "close", "follow", "behind", "side", "parked"];

export type ViewOptions = {
  frozenAt: number | null;
  view: ViewMode;
  reducedMotion: boolean;
  hud: boolean;
};

export function parseView(search: string, prefersReduced: boolean): ViewOptions {
  const q = new URLSearchParams(search);
  const t = q.get("t");
  const parsed = t === null || t.trim() === "" ? NaN : Number(t);
  const motion = q.get("motion");
  return {
    frozenAt: Number.isFinite(parsed) && parsed >= 0 ? parsed : null,
    view: VIEWS.find((v) => v === q.get("view")) ?? "room",
    reducedMotion: motion === "reduce" ? true : motion === "full" ? false : prefersReduced,
    hud: q.get("hud") !== "0",
  };
}
