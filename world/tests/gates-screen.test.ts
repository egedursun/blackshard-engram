import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import config, { GATE, buildGate, shippedProblems } from "../vite.config";
import { EK_B, SHIPPED } from "../src/anim/ekb";
import { KITS, move } from "../src/anim/kits";
import type { MoveDef } from "../src/anim/kits/types";
import { buildProblems, shippedInput, type GateInput } from "../src/build-gate";
import { applyPose } from "../src/character/pose";
import { JOINTS, buildRig } from "../src/character/rig";
import { buildRobotRig } from "../src/character/robot";
import { CUT_WALL_HEIGHT, wallPieces } from "../src/scene/building";
import { FOLLOW_EASE, FOLLOW_HEIGHT, FOLLOW_WIDTH, SCREEN_RIGHT, SCREEN_UP, attachControls, groundTarget, type Controls } from "../src/scene/camera";
import { followStep as follow } from "../src/live/follow";
import { LIGHTS } from "../src/scene/theme";
import { itemsFor, runFor, sweep } from "./anim/harness";
import { builtAll, worldBox } from "./models";
import { tracked } from "./tracked";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

function files(dir: string, ext: RegExp, skip: RegExp = /$^/): string[] {
  return tracked(root, dir).filter((rel) => !skip.test(rel) && ext.test(rel.split("/").pop()!));
}

function grep(paths: string[], re: RegExp, only: (line: string) => string = (line) => line): string[] {
  const out: string[] = [];
  for (const p of paths)
    read(p)
      .split("\n")
      .forEach((line, i) => {
        if (re.test(only(line))) out.push(`${p}:${i + 1}: ${line.trim()}`);
      });
  return out;
}

class FakeCanvas extends EventTarget {
  clientWidth = 1000;
  clientHeight = 500;
  style: Record<string, string> = {};
  captured: number[] = [];
  setPointerCapture(id: number) {
    this.captured.push(id);
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
  }
}

const pointer = (type: string, pointerId: number, clientX: number, clientY: number) => Object.assign(new Event(type), { pointerId, clientX, clientY });

function camera(at: THREE.Vector3) {
  const canvas = new FakeCanvas();
  const controls: Controls = { view: { target: groundTarget(at, FOLLOW_HEIGHT), width: FOLLOW_WIDTH }, follow: true, dispose: () => {} };
  const clamp = vi.fn();
  const onFollow = vi.fn();
  attachControls(canvas as unknown as HTMLElement, controls, { max: () => 60, aspect: () => 2, clamp }, onFollow);
  return { canvas, controls, clamp, onFollow };
}

const followStep = (controls: Controls, x: number, z: number, dt: number, snap: boolean) => {
  if (controls.follow) follow(controls.view.target, { x, y: z }, dt, snap);
};

const along = (v: THREE.Vector3) => [v.dot(SCREEN_RIGHT), v.dot(SCREEN_UP)];

describe("camera (spec 16, Ek A)", () => {
  it("follows the character and eases toward it every frame", () => {
    const { controls } = camera(new THREE.Vector3(5, 0, 5));
    expect([FOLLOW_WIDTH, FOLLOW_EASE, FOLLOW_HEIGHT]).toEqual([14, 5, 0.8]);
    const goal = groundTarget(new THREE.Vector3(9, 0, 7), FOLLOW_HEIGHT);
    const start = controls.view.target.clone();
    followStep(controls, 9, 7, 0.05, false);
    expect(controls.view.target.distanceTo(start.clone().lerp(goal, 0.05 * FOLLOW_EASE))).toBeLessThan(1e-9);
    for (let i = 0; i < 240; i++) followStep(controls, 9, 7, 1 / 60, false);
    expect(controls.view.target.distanceTo(goal)).toBeLessThan(1e-3);
    followStep(controls, 20, 3, 1 / 60, true);
    expect(controls.view.target.distanceTo(groundTarget(new THREE.Vector3(20, 0, 3), FOLLOW_HEIGHT))).toBeLessThan(1e-9);
    expect(controls.view.target.y).toBeCloseTo(FOLLOW_HEIGHT, 9);
  });

  it("pans with a drag, which stops following, and keeps the view inside the house", () => {
    const { canvas, controls, clamp } = camera(new THREE.Vector3(5, 0, 5));
    const before = controls.view.target.clone();
    canvas.dispatchEvent(pointer("pointerdown", 1, 500, 250));
    expect(canvas.captured).toEqual([1]);
    canvas.dispatchEvent(pointer("pointermove", 1, 500, 250));
    expect(controls.follow).toBe(true);
    canvas.dispatchEvent(pointer("pointermove", 1, 600, 230));
    expect(controls.follow).toBe(false);
    expect(clamp).toHaveBeenCalledWith(controls.view.target);
    const perPixel = FOLLOW_WIDTH / canvas.clientWidth;
    const [dx, dy] = along(controls.view.target.clone().sub(before));
    expect(dx).toBeCloseTo(-100 * perPixel, 6);
    expect(dy).toBeLessThan(0);
    expect(controls.view.target.y).toBeCloseTo(before.y, 9);
    canvas.dispatchEvent(pointer("pointerup", 1, 600, 230));
    const dragged = controls.view.target.clone();
    followStep(controls, 30, 20, 1 / 60, false);
    followStep(controls, 30, 20, 1 / 60, true);
    expect(controls.view.target.equals(dragged)).toBe(true);
    canvas.dispatchEvent(pointer("pointermove", 1, 700, 230));
    expect(controls.view.target.equals(dragged)).toBe(true);
    expect(canvas.style.touchAction).toBe("none");
  });

  it("goes back to following at the default width on a double-click", () => {
    const { canvas, controls, onFollow } = camera(new THREE.Vector3(5, 0, 5));
    canvas.dispatchEvent(pointer("pointerdown", 1, 500, 250));
    canvas.dispatchEvent(pointer("pointermove", 1, 420, 300));
    canvas.dispatchEvent(pointer("pointerup", 1, 420, 300));
    controls.view.width = 31;
    expect(controls.follow).toBe(false);
    canvas.dispatchEvent(new Event("dblclick"));
    expect(controls.follow).toBe(true);
    expect(controls.view.width).toBe(FOLLOW_WIDTH);
    expect(onFollow).toHaveBeenCalledTimes(1);
    followStep(controls, 12, 9, 1 / 60, true);
    expect(controls.view.target.distanceTo(groundTarget(new THREE.Vector3(12, 0, 9), FOLLOW_HEIGHT))).toBeLessThan(1e-9);
    controls.dispose();
    controls.follow = false;
    canvas.dispatchEvent(new Event("dblclick"));
    expect(controls.follow).toBe(false);
  });
});

function sameFrames(m: MoveDef, item: string | null) {
  const human = runFor(m, item, { loops: 1 });
  const robot = runFor(m, item, { loops: 1, robot: true });
  expect(robot.actor.robot).toBe(true);
  expect(human.actor.robot).toBe(false);
  const out: string[] = [];
  for (let t = 0; t <= human.end; t += 1 / 15) {
    const a = human.actor.at(t);
    const b = robot.actor.at(t);
    const pick = (f: typeof a) => ({ x: f.x, y: f.y, heading: f.heading, rootY: f.rootY, phase: f.phase, move: f.move, opacity: f.opacity, joints: f.pose.joints });
    if (JSON.stringify(pick(a)) !== JSON.stringify(pick(b))) out.push(`${m.id}@${item ?? "in place"} differs at ${t.toFixed(2)}`);
  }
  return out;
}

const general = KITS.flatMap((k) => k.moves).filter((m) => m.group === "general");
const tools = KITS.flatMap((k) => k.moves).filter((m) => m.group === "tool");

describe("robots and the agent share the moves (Ek B.0, B.2)", () => {
  it("has every general move and every tool line of Ek B as a shared move", () => {
    expect(general.map((m) => m.id).sort()).toEqual(EK_B.filter((l) => l.section === "B.0").map((l) => l.id).sort());
    expect(EK_B.filter((l) => l.group === "tool").every((l) => tools.some((m) => m.id === l.id))).toBe(true);
    expect(SHIPPED).toContain("tool");
  });

  it("drives the robot rig with the same joints as the human rig", () => {
    const human = buildRig();
    const robot = buildRobotRig();
    expect(Object.keys(robot.joints).sort()).toEqual([...JOINTS].sort());
    const f = runFor(move("think"), null, { loops: 1, robot: true }).actor.at(1.2);
    applyPose(human, f.pose);
    applyPose(robot, f.pose);
    for (const j of JOINTS) expect(robot.joints[j].quaternion.angleTo(human.joints[j].quaternion), j).toBeLessThan(1e-6);
  });

  it("plays every general move on a robot exactly as on the agent", () => {
    expect(general.length).toBe(18);
    expect(general.flatMap((m) => sameFrames(m, itemsFor(m)[0]))).toEqual([]);
  });

  it("plays every tool move on a robot exactly as on the agent", () => {
    expect(tools.length).toBeGreaterThanOrEqual(104);
    expect(tools.flatMap((m) => sameFrames(m, itemsFor(m)[0]))).toEqual([]);
  });

  const robotProblems = (moves: typeof tools) => {
    const problems: string[] = [];
    for (const m of moves) {
      const item = itemsFor(m)[0];
      const r = sweep(m, runFor(m, item, { robot: true, loops: 1 }));
      problems.push(
        ...r.hits.slice(0, 2).map((h) => `${m.id}@${item}: hit ${h.body}/${h.part} at ${h.t.toFixed(2)}`),
        ...r.jumps.slice(0, 2).map((j) => `${m.id}@${item}: jump ${j.joint} ${j.d.toFixed(3)} at ${j.t.toFixed(2)}`),
        ...r.reach.slice(0, 2).map((x) => `${m.id}@${item}: reach ${x.side} ${x.e.toFixed(3)} at ${x.t.toFixed(2)}`),
      );
    }
    return problems;
  };

  it("keeps the robot body clear and continuous through every general move but the walk", () => {
    expect(robotProblems(general.filter((g) => g.id !== "walk"))).toEqual([]);
  });

  it("keeps the robot body clear and continuous through every tool move", () => {
    expect(robotProblems(tools)).toEqual([]);
  });
});



describe("wall cut (spec 16.2)", () => {
  it("cuts only walls and leaves every item at its own height, whatever the cut height", async () => {
    expect(CUT_WALL_HEIGHT).toBe(0.35);
    expect(new Set(wallPieces().map((p) => p.kind))).toEqual(new Set(["wall", "partition", "glass-partition"]));
    expect(wallPieces().filter((p) => p.height === "cut").every((p) => p.y1 <= CUT_WALL_HEIGHT + 1e-9)).toBe(true);
    const heights = new Map(builtAll().map((b) => [b.p.id, worldBox(b.root).max.y]));
    const tall = [...heights.values()].filter((h) => h > CUT_WALL_HEIGHT + 0.5);
    expect(tall.length).toBeGreaterThan(100);
    for (const b of builtAll())
      b.root.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const m of mat ? (Array.isArray(mat) ? mat : [mat]) : []) expect(m.clippingPlanes?.length ?? 0, b.p.id).toBe(0);
      });
    vi.resetModules();
    vi.doMock("../src/house", async (orig) => {
      const m = await orig<typeof import("../src/house")>();
      return { ...m, house: { ...m.house, wall_cut_height: 1.2 } };
    });
    try {
      const building = await import("../src/scene/building");
      const catalog = await import("../src/items/catalog");
      await catalog.loadLateItems();
      expect(building.CUT_WALL_HEIGHT).toBe(1.2);
      expect(building.wallPieces().some((p) => p.height === "cut" && Math.abs(p.y1 - 1.2) < 1e-9)).toBe(true);
      const changed = catalog.placements().filter((p) => Math.abs(worldBox(catalog.placed(p)).max.y - heights.get(p.id)!) > 1e-9);
      expect(changed.map((p) => p.id)).toEqual([]);
      expect(catalog.placements().length).toBe(heights.size);
    } finally {
      vi.doUnmock("../src/house");
      vi.resetModules();
    }
  });
});

describe("build gate (spec 16)", () => {
  const input = shippedInput();
  const without = (over: Partial<GateInput>): GateInput => ({ ...input, ...over });

  it("finds nothing to stop in the shipped animations, layout and models", async () => {
    expect(buildProblems(input)).toEqual([]);
    expect(await shippedProblems()).toEqual([]);
    expect(input.lines).toBe(EK_B);
    const declared = (JSON.parse(read("layout/ev-yerlesimi.json")) as { items: { item: string }[] }).items.map((i) => i.item);
    expect(declared.length).toBeGreaterThan(0);
    expect([...input.items].sort()).toEqual(declared.sort());
  });

  it("rejects an Ek B line with no animation or no timing entry, and an item or decor with no model", () => {
    expect(buildProblems(without({ timed: input.timed.filter((id) => id !== "web_search") }))).toEqual(["Ek B line web_search has no entry in assets/animations.json"]);
    expect(buildProblems(without({ hasMove: (id) => id !== "think" && input.hasMove(id) }))).toEqual(["Ek B line think has no animation"]);
    expect(buildProblems(without({ lines: [...input.lines, { id: "new_tool", group: "tool" }] }))).toEqual(["Ek B line new_tool has no animation", "Ek B line new_tool has no entry in assets/animations.json"]);
    expect(buildProblems(without({ itemModels: input.itemModels.filter((k) => k !== "bookshelf") }))).toEqual(["item bookshelf in layout/ev-yerlesimi.json has no model"]);
    const decor = input.decor[0];
    expect(buildProblems(without({ decorModels: input.decorModels.filter((k) => k !== decor) }))).toEqual([`decor ${decor} in layout/ev-yerlesimi.json has no model`]);
  });

  it("is a build-only plugin of the vite config that fails the build on any problem", async () => {
    const plugins = (config.plugins ?? []).flat(3) as unknown as { name?: string; apply?: unknown }[];
    const gate = plugins.find((p) => p?.name === GATE);
    expect(gate?.apply).toBe("build");
    expect(JSON.parse(read("package.json")).scripts.check).toMatch(/vite build/);
    const ctx = { error: (m: string) => { throw new Error(m); } };
    const broken = buildGate(async () => ["item x in layout/ev-yerlesimi.json has no model"]);
    (broken.buildStart as (this: unknown) => void).call(ctx);
    await expect((broken.buildEnd as (this: unknown) => Promise<void>).call(ctx)).rejects.toThrow(/build gate: 1 problem\(s\)\nitem x in layout\/ev-yerlesimi.json has no model/);
    const clean = buildGate(async () => []);
    (clean.buildStart as (this: unknown) => void).call(ctx);
    await expect((clean.buildEnd as (this: unknown) => Promise<void>).call(ctx)).resolves.toBeUndefined();
  });
});

type Route = { path: string; methods: string[]; at: string };

function serverRoutes(): Route[] {
  const out: Route[] = [];
  for (const p of files("server/src", /\.rs$/, /^server\/src\/(tests|testkit)(\/|$)/)) {
    const text = read(p);
    for (const m of text.matchAll(/\.route(?:_service)?\(\s*"([^"]+)"\s*,([^\n]*)/g)) {
      out.push({ path: m[1], methods: [...m[2].matchAll(/\b(get|post|patch|put|delete)\(/g)].map((x) => x[1]), at: p });
    }
  }
  return out;
}

describe("scope (spec 1, 3, 3.3, Ek A)", () => {
  const EDITING = /edit|regenerat|rewrite|redo|resend/i;

  it("has no server route that edits a message; the retry route answers a failed message again or regenerates the newest finished answer, as BlackShard's Regenerate", () => {
    const routes = serverRoutes();
    expect(routes.length).toBeGreaterThan(15);
    expect(routes.filter((r) => EDITING.test(r.path))).toEqual([]);
    expect(routes.filter((r) => /message/.test(r.path)).map((r) => [r.path, r.methods]).sort()).toEqual([
      ["/api/conversations/{id}/messages", ["get"]],
      ["/api/helpers/{run}/{index}/message", ["post"]],
      ["/api/messages/{id}/retry", ["post"]],
      ["/api/messages/{id}/speech", ["get", "post"]],
      ["/api/messages/{id}/speech/play", ["post"]],
    ]);
    expect(
      routes.filter((r) => /rewind|truncat|cut|drop/i.test(r.path)).map((r) => [r.path, r.methods]),
      "R1-10: going back from a person's message (BlackShard's rewind) is the one route that removes later messages; it never edits a message or regenerates an answer",
    ).toEqual([["/api/rewind", ["get", "post"]]]);
    const screen = [...read("src/protocol/ScreenMessage.ts").matchAll(/"type": "(\w+)"/g)].map((m) => m[1]);
    expect(screen).toContain("send");
    expect(screen.filter((t) => EDITING.test(t))).toEqual([]);
  });

  it("has no phone app and no voice chat in the screen, the desktop app or the server; the microphone only dictates a clip into the composer", () => {
    const code = [...files("src", /\.(ts|tsx)$/), ...files("desktop/src", /\.rs$/), ...files("server/src", /\.rs$/)];
    expect(grep(code, /SpeechRecognition|webkitSpeech|speechSynthesis|mobile_entry_point/)).toEqual([]);
    expect([...new Set(grep(code, /getUserMedia|MediaRecorder/).map((hit) => hit.split(":")[0]))]).toEqual(["src/ui/chat/recorder.ts"]);
    expect(grep(code, /from "\.\.\/ui\/chat\/recorder"|from "\.\/recorder"/).map((hit) => hit.split(":")[0])).toEqual(["src/panel/composer.tsx"]);
    expect(
      serverRoutes()
        .filter((r) => /voice|audio|speech|phone|mobile/i.test(r.path))
        .map((r) => [r.path, r.methods, r.at])
        .sort(),
      "A34: an answer is only read aloud in the clone's voice; nothing takes the person's voice as a message",
    ).toEqual([
      ["/api/messages/{id}/speech", ["get", "post"], "server/src/speech.rs"],
      ["/api/messages/{id}/speech/play", ["post"], "server/src/speech.rs"],
      ["/api/voice", ["get"], "server/src/speech.rs"],
      ["/api/voice/stop", ["post"], "server/src/speech.rs"],
    ]);
    expect(grep(["server/src/speech.rs"], /Bytes|Multipart|transcri/)).toEqual([]);
    expect(tracked(root, "desktop/gen")).toEqual([]);
    expect(["android", "apple"].filter((p) => existsSync(join(root, "desktop", "gen", p)))).toEqual([]);
    const tauri = JSON.parse(read("desktop/tauri.conf.json"));
    expect(Object.keys(tauri.bundle ?? {}).filter((k) => /android|ios/i.test(k))).toEqual([]);
    expect(Object.values(JSON.parse(read("package.json")).scripts as Record<string, string>).filter((s) => /tauri (android|ios)/.test(s))).toEqual([]);
  });

  it("runs the server as one process on this computer: one server binary, embedded in the desktop app", () => {
    const cargo = read("server/Cargo.toml");
    const bins = cargo.split("[[bin]]").slice(1).map((b) => ({ name: b.match(/name = "([^"]+)"/)?.[1], gated: /required-features/.test(b.split(/\n\[/)[0]) }));
    expect(bins.filter((b) => !b.gated).map((b) => b.name)).toEqual(["engram-world-server"]);
    expect(read("desktop/Cargo.toml")).toMatch(/^engram-world-server = \{ path = "\.\.\/server" \}$/m);
    expect(read("desktop/src/server.rs")).toMatch(/http::serve_until\(/);
    const spawn = /process::Command|Command::new|sidecar|externalBin|spawn_blocking\(\s*\|\|\s*std::process/;
    const shipped = (dir: string) => files(dir, /\.rs$/).filter((f) => !/\/(tests|testkit)\//.test(f));
    expect(grep([...shipped("desktop/src"), ...shipped("server/src"), "desktop/tauri.conf.json"], spawn)).toEqual([]);
    const rules = read("server/src/rules.rs");
    expect(rules).toMatch(/listen_host: "127\.0\.0\.1",/);
    expect(rules).toMatch(/default_base_url: "http:\/\/127\.0\.0\.1:\d+",/);
  });

  it("keeps the Apache 2.0 notice naming the wake and memory code adapted from BlackShard", () => {
    const notice = read("server/NOTICE");
    expect(notice).toMatch(/licensed under the Apache License, Version 2\.0/);
    expect(notice).toMatch(/Portions are adapted from BlackShard/);
    const entry = (file: string) => notice.split(/\n(?=- )/).find((e) => e.startsWith(`- ${file}:`)) ?? "";
    expect(entry("src/wake.rs")).toMatch(/src-tauri\/src\/agent\/proactive\.rs/);
    expect(entry("src/memory.rs")).toMatch(/src-tauri\/src\/agent\/summary\.rs/);
    expect(existsSync(join(root, "server/src/wake.rs")) && existsSync(join(root, "server/src/memory.rs"))).toBe(true);
    expect(read("server/Cargo.toml")).toMatch(/^license = "Apache-2\.0"$/m);
  });

  it("has its day and night only from the server calendar: nothing in the world scene reads the clock, and the lights stay the theme's four", () => {
    const scene = [...files("src", /\.(ts|tsx)$/, /^src\/(panel|ui|life|protocol)(\/|$)/)];
    expect(scene.length).toBeGreaterThan(50);
    expect(grep(scene, /\bDate\b|getHours|getUTCHours|toLocaleTimeString|DateTimeFormat/)).toEqual([]);
    // Time-of-day words in the scene's code (comments aside): the beach's sunset pastime and its sunset benches are the
    // names of a pastime and a place (plaj_sunset, "Watching the sunset", plaj_sunset_bench, kits/plaj/sunset.ts), not a
    // clock, so those names are left out first.
    const named = (line: string) =>
      line
        .replace(/\/\/.*$/, "")
        .replace(/plaj_sunset\w*|sunset_?bench\w*|plajSunset|sunsetFrame|"\.\/sunset"|Watching the sunset/gi, "")
        .replace(/\bSUNSET\b/g, "");
    expect(grep(scene, /time_?of_?day|day_?night|day_?cycle|is_?night|sunset|sunrise/i, named)).toEqual([]);
    const reading = new Set(grep(scene, /\.(daylight|dusk)\b|day_fraction|\bDaylight\b|\bdaylight\./).map((l) => l.split(":")[0]));
    // The space, the backdrop and the beach's painted sky are handed the daylight's input (main.ts `.sky(daylight.input)`)
    // and read only that, never the calendar.
    expect([...reading].sort()).toEqual(["src/live/calendar.ts", "src/main.ts", "src/scene/daylight.ts", "src/scene/space.ts", "src/sky/backdrop.ts", "src/station/plaj/scene.ts"]);
    for (const f of ["src/scene/space.ts", "src/sky/backdrop.ts", "src/station/plaj/scene.ts"]) {
      expect(read(f), f).not.toMatch(/live\/calendar|\bcalendarIn\b|new Daylight\b|\binputOf\(/);
    }
    expect(grep(["src/main.ts"], /\bplanetLook\(|\bbackdrop\??\.sky\(/).map((l) => l.split(": ").slice(1).join(": "))).toEqual([
      "const planet = planetLook(RESTING.mix, 0);",
      "building.space.setSky(planetLook(daylight.input.mix, daylight.input.turn, planet, daylight.input));",
      "backdrop?.sky(daylight.input);",
      "backdrop.sky(daylight.input);",
    ]);
    expect(grep(["src/main.ts"], /\bdaylight\.set\(/).length).toBe(1);
    expect(read("src/main.ts")).toMatch(/const c = live \? calendarIn\(env\) : null;/);
    const stage = read("src/scene/stage.ts");
    const lights = [...stage.matchAll(/new THREE\.(\w*Light)\(([^)]*)\)/g)];
    expect(lights.map((m) => m[1]).sort()).toEqual(["DirectionalLight", "DirectionalLight", "DirectionalLight", "HemisphereLight"]);
    for (const m of lights) for (const arg of m[2].split(",")) expect(arg.trim()).toMatch(/^LIGHTS\.\w+$/);
    const apply = stage.slice(stage.indexOf("export function applyLight"), stage.indexOf("\n}\n", stage.indexOf("export function applyLight")));
    const set = [...stage.matchAll(/^.*\.(intensity|color)\s*=(?!=).*$/gm)].map((m) => m[0].trim());
    expect(set.length).toBeGreaterThan(0);
    for (const line of set) {
      expect(apply.includes(line), line).toBe(true);
      expect(line, line).toMatch(/= s\.\w+;$/);
    }
    expect(grep(["src/main.ts"], /\.(intensity|color)\s*=(?!=)/)).toEqual([]);
    for (const [k, v] of Object.entries(LIGHTS)) expect(typeof v === "number" || typeof v === "string", k).toBe(true);
  });
});
