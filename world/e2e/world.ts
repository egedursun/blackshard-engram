import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Page } from "@playwright/test";

import type { Point, ServerEnvelope, ServerEvent } from "../src/protocol";

export type Info = { world: string; control: string; blackshard: string; connection_id: number; key: string; free_keys: string[]; data: string };

export type Tool = { name: string; input?: unknown; result?: string };
export type TurnSpec = {
  answer?: string;
  tools?: Tool[];
  approvals?: { tool: number; state: "allowed" | "denied" | "cancelled"; gate?: string }[];
  holds?: { tool: number; gate: string }[];
  hold?: string;
  pause?: string;
  image?: string;
  run?: { run_id: string; wait?: boolean; robots: { title: string; tools?: Tool[]; report?: string; tell?: string; hold?: string }[] };
  ignore_stop?: boolean;
};

export type WorldNow = {
  open: boolean;
  state: { world_id: number; open: boolean; reason: { tr: string; en: string } | null };
  screens: number;
  visible: number;
  agent: Point | null;
  needs: number[];
  needs_open: boolean;
  outside: boolean;
  owners: Record<string, (string | null)[]>;
};

export type Calls = {
  calls: { tool: string; payload: { tool?: { call_id: string; name: string; status?: string }; job: { id: string }; status?: string }; answer: { decision?: string; reason?: string } }[];
  answers: { call_id: string; answer: { decision?: string; reason?: string }; at: number }[];
  chats: { body: { metadata?: { world_kind?: string; world_job?: string } }; job: { id: string } }[];
  world_tools: { tool: string; input: unknown; result: Record<string, unknown>; at: number }[];
  gone: [string, number][];
  ran: number;
};

export type Log = { event: string; at: number; job?: string; tool?: string; ms?: number };

export function info(): Info {
  const file = process.env.ENGRAM_WORLD_E2E;
  if (!file) throw new Error("run through npm run e2e so the setup starts the world");
  return JSON.parse(readFileSync(file, "utf8")) as Info;
}

export class Control {
  constructor(private base: string) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await fetch(this.base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
    return (await r.json()) as T;
  }

  turn(spec: TurnSpec): Promise<unknown> {
    return this.call("POST", "/turn", spec);
  }

  release(gate: string): Promise<unknown> {
    return this.call("POST", `/release/${encodeURIComponent(gate)}`);
  }

  sql<T = Record<string, unknown>>(query: string): Promise<T[]> {
    return this.call("GET", `/sql?q=${encodeURIComponent(query)}`);
  }

  // Keeps the world's engram at home (no outing starts) for the steps that need a house item: outside, every station
  // tool is used on the tablet where the engram stands (server bin/e2e.rs /indoors).
  indoors(id: number, on = true): Promise<unknown> {
    return this.call("POST", `/indoors/${id}`, { on });
  }

  world(id: number): Promise<WorldNow> {
    return this.call("GET", `/world/${id}`);
  }

  calls(): Promise<Calls> {
    return this.call("GET", "/calls");
  }

  logs(): Promise<Log[]> {
    return this.call("GET", "/logs");
  }

  silence(on: boolean): Promise<unknown> {
    return this.call("POST", `/silence?on=${on ? 1 : 0}`);
  }
}

type Layout = { items: { item: string; id: string; stand: [number, number]; pose: [number, number] }[] };

const here = dirname(fileURLToPath(import.meta.url));
const layout = JSON.parse(readFileSync(join(here, "..", "layout", "ev-yerlesimi.json"), "utf8")) as Layout;

export function stands(kind: string): Point[] {
  return layout.items.filter((i) => i.item === kind).flatMap((i) => [{ x: i.stand[0], y: i.stand[1] }, { x: i.pose[0], y: i.pose[1] }]);
}

export function copies(kind: string): string[] {
  return layout.items.filter((i) => i.item === kind).map((i) => i.id);
}

export function near(p: Point | null | undefined, spots: Point[], within = 0.35): boolean {
  return !!p && spots.some((s) => Math.hypot(s.x - p.x, s.y - p.y) <= within);
}

export type Event<K extends ServerEvent["type"]> = Extract<ServerEvent, { type: K }>;
export type Seen<K extends ServerEvent["type"]> = { seq: number; server_time: number; event: Event<K> };

export async function feed(page: Page): Promise<ServerEnvelope[]> {
  return page.evaluate(() => (window.__world?.feed ?? []) as ServerEnvelope[]);
}

export function of<K extends ServerEvent["type"]>(all: ServerEnvelope[], type: K, since = 0): Seen<K>[] {
  return all.filter((e) => e.event.type === type && e.seq > since) as Seen<K>[];
}

export async function lastSeq(page: Page): Promise<number> {
  const all = await feed(page);
  return all.length ? all[all.length - 1].seq : 0;
}

export type SceneActor = { x: number; y: number; animation: string | null; item: string | null };
export type Scene = {
  actors: Record<string, SceneActor>;
  items: Record<string, { lit: boolean; lock: boolean; queue: number | null }>;
  docks: Record<string, { robots: string[]; light: string }>;
  capsules: { color: "blue" | "green"; from: string; to: string }[];
  closed: boolean;
  passed?: Record<string, SceneActor[]>;
  passedItems?: Record<string, { lit: boolean; lock: boolean }[]>;
};
export type Sample = { at: number; scene: Scene | null };

export function shown(s: Sample, item: string): { lit: boolean; lock: boolean }[] {
  const drawn = s.scene?.items[item];
  return [...(s.scene?.passedItems?.[item] ?? []), ...(drawn ? [drawn] : [])];
}

export function played(s: Sample, actor: string): SceneActor[] {
  const drawn = s.scene?.actors[actor];
  return [...(s.scene?.passed?.[actor] ?? []), ...(drawn ? [drawn] : [])];
}

// Every move the screen placed on an actor's timeline between two wall-clock times (ms), drawn or not, with where the
// actor stood at its middle. A software GL draws about a frame a second and never shows a move as short as a shrug (the
// catch-up rule does not replay a move that began and ended between two frames), so checks there read this instead.
export async function placed(page: Page, actor: string, from: number, to = Date.now()): Promise<SceneActor[]> {
  return page.evaluate(
    ([name, a, b]) => {
      const w = window.__world;
      const body = w?.bodies?.get(name);
      if (!body || !w?.now) return [];
      const shift = w.now() - Date.now() / 1000;
      return body.actor.playedBetween(a / 1000 + shift, b / 1000 + shift).map((p) => {
        const f = body.actor.at(p.t);
        return { x: f.x, y: f.y, animation: p.move, item: null };
      });
    },
    [actor, from, to] as const,
  );
}

// Every state an item copy showed between two wall-clock times (ms), in any probed frame, drawn or passed between
// frames (probe-kit noteItems): what a software GL showed even when the check read the page only every few frames.
export async function itemsShown(page: Page, item: string, from: number, to = Date.now()): Promise<{ lit: boolean; lock: boolean }[]> {
  return page.evaluate(
    ([id, a, b]) => {
      const w = window.__world;
      if (!w?.itemTrail || !w.now) return [];
      const shift = w.now() - Date.now() / 1000;
      return w.itemTrail.filter((x) => x.id === id && x.t >= a / 1000 + shift && x.t <= b / 1000 + shift).map((x) => ({ lit: x.lit, lock: x.lock }));
    },
    [item, from, to] as const,
  );
}

export class Recorder {
  samples: Sample[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private busy = false;

  start(page: Page, every = 100): void {
    this.stop();
    this.timer = setInterval(() => {
      if (this.busy || page.isClosed()) return;
      this.busy = true;
      page
        .evaluate(() => {
          const w = window as unknown as { __recorded?: { at: number; scene: unknown }[]; __world?: { scene?: unknown } };
          if (!w.__recorded) {
            const recorded: { at: number; scene: unknown }[] = [];
            w.__recorded = recorded;
            let last: unknown;
            const frame = () => {
              const scene = w.__world?.scene ?? null;
              if (scene !== last) {
                last = scene;
                recorded.push({ at: Date.now(), scene: scene === null ? null : JSON.parse(JSON.stringify(scene)) });
              }
              requestAnimationFrame(frame);
            };
            requestAnimationFrame(frame);
          }
          return w.__recorded.splice(0) as Sample[];
        })
        .then((drained) => this.samples.push(...drained))
        .catch(() => {})
        .finally(() => (this.busy = false));
    }, every);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  between(from: number, to = Number.MAX_SAFE_INTEGER): Sample[] {
    return this.samples.filter((s) => s.at >= from && s.at <= to);
  }
}

export const NOTIFY_SHIM = `
  window.__notes = [];
  class RecordedNotification {
    static permission = "granted";
    static requestPermission() { return Promise.resolve("granted"); }
    constructor(title, options) { window.__notes.push({ title, body: (options && options.body) || "" }); }
  }
  window.Notification = RecordedNotification;
`;

// A hidden window as the browser has it: not visible and without focus. The screen counts a focused page as shown
// whatever its visibility state says (live/visibility.ts), so the focus goes with it.
export async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    Object.defineProperty(document, "hasFocus", { configurable: true, value: () => !h });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event(h ? "blur" : "focus"));
  }, hidden);
}

export async function clipped(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluate((host) => {
    const out: string[] = [];
    for (const el of [host, ...host.querySelectorAll("*")]) {
      if (!(el instanceof HTMLElement) || el.closest("[hidden], .hidden, .sr-only")) continue;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) continue;
      const style = getComputedStyle(el);
      if (style.display === "inline" || style.display === "none" || style.visibility === "hidden") continue;
      if (style.textOverflow === "ellipsis" || ["auto", "scroll"].includes(style.overflowX)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      const clips = ["hidden", "clip"].includes(style.overflowX);
      const text = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "");
      if ((clips || text) && el.scrollWidth > el.clientWidth + 1) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")} ${el.clientWidth}px < ${el.scrollWidth}px: ${(el.textContent ?? "").trim().slice(0, 40)}`);
    }
    return out;
  });
}

// Whether the browser draws with a software rasterizer (SwiftShader, World CI's GL; llvmpipe). Frame time measured there
// is the rasterizer's, not World's.
export async function softwareGl(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const name = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    return /swiftshader|llvmpipe|software/i.test(name);
  });
}
