import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

import type { PongBeat as Beat } from "../src/panel/games/aim/pong-pane";
import { Control, info, softwareGl } from "./world";

// A whole beer pong game played through in the built screen against the e2e world (a fast fake engram: both its balls
// at once on every turn), the owner throwing the moment its controls open: every throw's server time, its play's start
// and end on the pane, its callout, the camera's follow of a missed ball, and the controls opening, checked for no
// overlap; and the frames, the renderer's memory, the terrace's draw calls and the pane's DOM churn, next to the darts and
// archery panes. On demand only (ENGRAM_WORLD_PONG_PLAY=<out dir>): a game takes minutes.

const OUT = process.env.ENGRAM_WORLD_PONG_PLAY;

type Loaf = { at: number; d: number; block: number; render: number; scripts: { invoker: string; src: string; fn: string; d: number }[] };
type Perf = { frames: number[]; loaf: Loaf[]; long: { at: number; d: number; moment: string | null }[]; stats: { at: number; calls: number; geometries: number; textures: number; programs: number }[]; churn: number[] };

declare global {
  interface Window {
    __perf?: Perf & { open?: number };
  }
}

// Frame times (rAF deltas), the pane's renderer stats once a second, and the DOM records under the game pane per second
// (the per-frame moment attribute left out): a React re-render storm shows as a burst of records.
const RECORDER = `
  window.__perf = { frames: [], loaf: [], long: [], stats: [], churn: [] };
  // What a long frame spent its time on (Chromium's long animation frames): the scripts and the rendering.
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration < 60) continue;
        window.__perf.loaf.push({ at: e.startTime, d: e.duration, block: e.blockingDuration, render: e.renderStart ? e.startTime + e.duration - e.renderStart : 0, scripts: (e.scripts || []).map((x) => ({ invoker: x.invoker, src: (x.sourceURL || "").split("/").pop(), fn: x.sourceFunctionName, d: Math.round(x.duration) })) });
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {}
  let last = 0;
  const loop = (t) => {
    if (last) {
      window.__perf.frames.push(t - last);
      if (t - last > 34) window.__perf.long.push({ at: t, d: t - last, moment: document.querySelector("[data-skill]")?.getAttribute("data-pong-moment") ?? null });
    }
    last = t;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  window.__skill3d = {};
  let count = 0;
  const watch = () => {
    const pane = document.querySelector("[data-game-pane]");
    if (!pane) return setTimeout(watch, 200);
    new MutationObserver((list) => { for (const m of list) if (m.attributeName !== "data-pong-moment") count++; }).observe(pane, { subtree: true, childList: true, characterData: true, attributes: true });
  };
  watch();
  setInterval(() => {
    window.__perf.churn.push(count);
    count = 0;
    const s = Object.values(window.__skill3d || {})[0];
    if (s) window.__perf.stats.push({ at: performance.now(), calls: s.calls, geometries: s.geometries, textures: s.textures, programs: s.programs });
  }, 1000);
`;

async function signIn(page: Page): Promise<void> {
  const world = info();
  await page.goto(`${world.world}/?quality=high`);
  await page.locator("form[data-login]").waitFor({ timeout: 240_000 });
  await page.locator("#login-key").fill(world.key);
  await page.locator("form[data-login]").evaluate((f: HTMLFormElement) => f.requestSubmit());
  await page.locator("[data-composer]").waitFor({ timeout: 240_000 });
}

async function openGame(page: Page, kind: string): Promise<number> {
  const picker = page.locator("[data-game-picker]");
  if (!(await picker.count())) {
    if (await page.locator('header [data-action="games"]').count()) await page.locator('header [data-action="games"]').first().click();
    else {
      await page.locator('[data-action="more"]').first().click();
      await page.locator('[data-header-more] [data-action="games"]').click();
    }
  }
  await picker.waitFor({ timeout: 60_000 });
  await page.locator(`[data-kind="${kind}"]`).click();
  const at = await page.evaluate(() => performance.now());
  await page.locator('[data-action="start-game"]').click();
  return at;
}

function summary(p: Perf, from: number, to: number, openAt: number) {
  let t = 0;
  const all: { at: number; d: number }[] = [];
  // Frame deltas are a running sum from the recorder's start; only their spacing matters here.
  for (const d of p.frames) all.push({ at: (t += d), d });
  const span = all.filter((f) => f.at >= from && f.at <= to);
  const open = all.filter((f) => f.at >= openAt && f.at <= openAt + 4000);
  const d = span.map((f) => f.d).sort((a, b) => a - b);
  const stats = p.stats.filter((s) => s.at >= from && s.at <= to);
  const settled = stats.filter((s) => s.at >= from + 5000);
  const range = (k: "geometries" | "textures" | "programs") => (settled.length ? [Math.min(...settled.map((s) => s[k])), Math.max(...settled.map((s) => s[k]))] : [0, 0]);
  return {
    seconds: +((to - from) / 1000).toFixed(1),
    fps: +(span.length / ((to - from) / 1000)).toFixed(1),
    p50: +(d[Math.floor(d.length * 0.5)] ?? 0).toFixed(1),
    p99: +(d[Math.floor(d.length * 0.99)] ?? 0).toFixed(1),
    max: +(d[d.length - 1] ?? 0).toFixed(1),
    long50: d.filter((x) => x > 50).length,
    long34: d.filter((x) => x > 34).length,
    openWorst: +Math.max(0, ...open.map((f) => f.d)).toFixed(1),
    calls: stats.length ? [Math.min(...stats.map((s) => s.calls)), Math.max(...stats.map((s) => s.calls))] : [0, 0],
    geometries: range("geometries"),
    textures: range("textures"),
    programs: range("programs"),
    churnMax: Math.max(0, ...p.churn),
    loaf: p.loaf.filter((f) => f.at >= from && f.at <= to).map((f) => ({ ...f, at: Math.round(f.at - from), d: Math.round(f.d), render: Math.round(f.render) })),
    longFrames: p.long.filter((f) => f.at >= from && f.at <= to).map((f) => ({ at: Math.round(f.at - from), d: Math.round(f.d), moment: f.moment })),
    geometrySteps: stats.filter((s, k) => k > 0 && s.geometries !== stats[k - 1].geometries).map((s) => ({ at: Math.round(s.at - from), geometries: s.geometries })),
  };
}

test.skip(!OUT, "a whole game on demand: ENGRAM_WORLD_PONG_PLAY=<out dir>");

test("beer pong plays turn by turn: no throw over another, the owner's controls open only when the last one is over, and it runs smooth", async ({ browser }) => {
  test.setTimeout(1_500_000);
  const world = info();
  const control = new Control(world.control);
  // The fake engram: both balls of its turn at once, at the owner's cups.
  const spots = [
    [0, 140],
    [-46, 60],
    [46, 60],
    [0, 300],
    [-92, -20],
    [92, -20],
  ];
  for (let k = 0; k < 90; k++) {
    const shot = (n: number) => ({ name: "game", input: { action: "shoot", aim: { x: spots[n % spots.length][0], y: spots[n % spots.length][1], power: 0.5 } } });
    await fetch(world.control + "/turn", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ game: true, answer: "", tools: [shot(k * 2), shot(k * 2 + 1)] }) });
  }
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, locale: "tr-TR" });
  await context.addInitScript(() => {
    localStorage.setItem("engram-world-lang", "tr");
    localStorage.setItem("engram-world-coach-seen", "1");
    for (const k of ["pong", "darts", "archery"]) localStorage.setItem(`engram-world-hint-${k}`, "1");
  });
  await context.addInitScript(RECORDER);
  const page = await context.newPage();
  const soft = await softwareGl(page);
  const report: Record<string, unknown> = { softwareGl: soft };
  try {
    await signIn(page);
    // The darts and archery panes for comparison: open, then aim for 12 s.
    for (const kind of ["darts", "archery"]) {
      const openAt = await openGame(page, kind);
      await page.locator(`[data-skill="${kind}"] [data-hud]`).waitFor({ timeout: 60_000 });
      const canvas = page.locator(`[data-skill-canvas="${kind}"]`);
      const box = (await canvas.boundingBox())!;
      const from = await page.evaluate(() => performance.now());
      for (let k = 0; k < 60; k++) {
        await page.mouse.move(box.x + box.width * (0.35 + 0.3 * Math.sin(k / 6)), box.y + box.height * (0.4 + 0.15 * Math.cos(k / 5)));
        await page.waitForTimeout(200);
      }
      const to = await page.evaluate(() => performance.now());
      report[kind] = summary((await page.evaluate(() => window.__perf!)) as Perf, from, to, openAt);
      // Nothing thrown yet, so going back to the games drops the game.
      await page.locator('[data-action="back-to-games"]').first().click();
      await page.locator("[data-game-picker]").waitFor({ timeout: 60_000 });
    }
    await page.evaluate(() => (window.__pongBeats = []));
    const openAt = await openGame(page, "beer_pong");
    const pane = page.locator('[data-skill="pong"]');
    await pane.locator("[data-hud]").waitFor({ timeout: 60_000 });
    const from = await page.evaluate(() => performance.now());
    const canvas = page.locator('[data-skill-canvas="pong"]');
    let thrown = 0;
    const deadline = Date.now() + 1_200_000;
    while (Date.now() < deadline) {
      const state = await page.evaluate(() => {
        const root = document.querySelector('[data-skill="pong"]');
        return { ready: root?.getAttribute("data-pong-ready") ?? (document.querySelector('[data-meter="power"][data-kind="pong"]') ? "yes" : "no"), over: !!document.querySelector("[data-pong-result]") };
      });
      if (state.over) break;
      if (state.ready !== "yes") {
        await page.waitForTimeout(40);
        continue;
      }
      // Rapid owner throws, the moment the controls open: mostly at the cups, now and then long (a full meter) or wide.
      const plan = thrown % 5 === 3 ? "long" : thrown % 5 === 1 ? "wide" : "cup";
      await canvas.focus();
      if (plan === "wide") for (let k = 0; k < 16; k++) await canvas.press("ArrowRight");
      await page.keyboard.down(" ");
      await page.waitForTimeout(plan === "long" ? 1150 : 420);
      await page.keyboard.up(" ");
      if (plan === "wide") for (let k = 0; k < 16; k++) await canvas.press("ArrowLeft");
      thrown++;
      await page.waitForTimeout(60);
    }
    // The game's last throw plays out.
    await page.waitForTimeout(12_000);
    const to = await page.evaluate(() => performance.now());
    report.pong = summary((await page.evaluate(() => window.__perf!)) as Perf, from, to, openAt);
    const origin = await page.evaluate(() => performance.timeOrigin);
    const beats = (await page.evaluate(() => window.__pongBeats ?? [])) as Beat[];
    type Thrown = { by: number; at: number; landing: string; then: string; rerack: boolean };
    const game = (await control.sql<{ board: string }>("SELECT json_extract(state, '$.board') AS board FROM games WHERE kind = 'beer_pong' ORDER BY id DESC LIMIT 1"))[0];
    const find = (o: unknown): Thrown[] | null => {
      if (!o || typeof o !== "object") return null;
      const r = o as Record<string, unknown>;
      if (Array.isArray(r.throws)) return r.throws as Thrown[];
      for (const v of Object.values(r)) {
        const f = find(v);
        if (f) return f;
      }
      return null;
    };
    const throws = find(typeof game.board === "string" ? JSON.parse(game.board) : game.board) ?? [];
    const rows = throws.map((t, i) => {
      const b = (what: string) => beats.find((x) => x.i === i && x.what === what);
      const start = b("start");
      const end = b("end");
      const verdict = b("verdict");
      const by = t.by === 0 ? "owner" : "engram";
      const release = by === "owner" ? beats.filter((x) => x.what === "release" && x.i === i).at(-1) : undefined;
      const unlock = by === "owner" ? beats.filter((x) => x.what === "unlock" && x.i === i).at(-1) : undefined;
      const rel = (x?: Beat) => (x ? Math.round(origin + x.now - throws[0].at) : null);
      return { i, by, landing: t.landing, then: t.then, rerack: t.rerack, server: t.at - throws[0].at, unlock: rel(unlock), release: rel(release), start: rel(start), verdict: rel(verdict), end: rel(end), follow: start?.follow ? +start.follow.toFixed(2) : 0, rate: start?.rate ?? 1 };
    });
    report.throws = rows;
    const problems: string[] = [];
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      if (r.start === null || r.end === null) {
        problems.push(`throw ${k} never played`);
        continue;
      }
      const prev = rows[k - 1];
      if (prev && prev.end !== null && r.start < prev.end) problems.push(`throw ${k} started ${prev.end - r.start} ms before throw ${k - 1} ended`);
      if (r.by === "owner" && prev && prev.end !== null && r.unlock !== null && r.unlock < prev.end) problems.push(`the controls opened for throw ${k} ${prev.end - r.unlock} ms before throw ${k - 1} ended`);
      if (r.by === "owner" && r.release !== null && r.start - r.release > 600) problems.push(`the owner's throw ${k} started playing ${r.start - r.release} ms after its release`);
      if (r.by === "engram" && prev?.by === "owner" && r.server - prev.server < 2500) problems.push(`the engram threw ${r.server - prev.server} ms after the owner's ball ${k - 1}`);
      if (r.verdict !== null && (r.verdict < r.start || r.verdict > r.end)) problems.push(`throw ${k}'s callout outside its play`);
    }
    report.problems = problems;
    if (OUT) {
      mkdirSync(OUT, { recursive: true });
      const file = join(OUT, "pong-play.json");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(report, null, 2));
    }
    expect(rows.length).toBeGreaterThan(10);
    expect(problems).toEqual([]);
  } finally {
    await context.close();
  }
});
