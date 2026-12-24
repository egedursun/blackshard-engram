import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { palmWorld } from "../../src/fx/held";
import { worldJoint } from "../../src/anim/frame";
import { colorOf, glow, holding, loopAt, near, snap, visible, type Snap } from "./beat";

function parts(s: Snap, prefix: string): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  s.live?.root.traverse((o) => {
    if (o.name.startsWith(prefix)) out.push(o);
  });
  return out;
}

function part(s: Snap, name: string): THREE.Object3D | null {
  return parts(s, name).find((o) => o.name === name) ?? null;
}

const RED = 0xff5f7e;
const GREEN = 0x34d399;
const AMBER = 0xfbbf24;

function shown(s: Snap, prefix: string): THREE.Mesh[] {
  return parts(s, prefix).filter((o) => visible(o)) as THREE.Mesh[];
}

function bars(s: Snap, screen: "lower" | "upper"): THREE.Mesh[] {
  return shown(s, "fx.screen.bar").filter((m) => m.parent?.name === `fx.screen.${screen}`);
}

function hasColor(list: THREE.Object3D[], hex: number): boolean {
  return list.some((m) => near(colorOf(m), hex));
}

function worldPos(o: THREE.Object3D): THREE.Vector3 {
  o.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
}

function widest(list: THREE.Mesh[]): number {
  return list.reduce((a, m) => Math.max(a, m.scale.x), 0);
}

describe("command beats (Ek B)", () => {
  it("shell_run cracks the knuckles, types and ripples the server lights", () => {
    const a = snap("shell_run", loopAt("shell_run", 0.12));
    expect(palmWorld(a.af, "L").distanceTo(palmWorld(a.af, "R"))).toBeLessThan(0.2);
    const rows = (s: Snap) => [...new Set(shown(s, "fx.server.wave").map((m) => Math.round(m.position.y * 100)))].join();
    const b = snap("shell_run", loopAt("shell_run", 0.5));
    const rb = rows(b);
    expect(rb.length).toBeGreaterThan(0);
    expect(bars(b, "lower").length).toBeGreaterThan(3);
    expect(rows(snap("shell_run", loopAt("shell_run", 0.53)))).not.toBe(rb);
  });

  it("shell_output puts the hands behind the head and scrolls lines on the top screen", () => {
    const s = snap("shell_output", loopAt("shell_output", 0.5));
    const head = worldJoint(s.af, "head");
    for (const side of ["L", "R"] as const) expect(palmWorld(s.af, side).y).toBeGreaterThan(head.y - 0.05);
    const a = bars(s, "upper");
    expect(a.length).toBeGreaterThan(10);
    const ya = a.map((m) => m.position.y.toFixed(3)).join();
    const yb = bars(snap("shell_output", loopAt("shell_output", 0.53)), "upper").map((m) => m.position.y.toFixed(3)).join();
    expect(ya).not.toBe(yb);
  });

  it("shell_stop lifts the guard, hits the stop button and the server lights go out then come back", () => {
    const lift = snap("shell_stop", loopAt("shell_stop", 1.45 / 3.5));
    expect(part(lift, "server.guard")!.rotation.x).toBeLessThan(-0.8);
    expect(part(lift, "server.guard")!.position.y).toBeGreaterThan(1.2);
    const hit = snap("shell_stop", loopAt("shell_stop", 1.82 / 3.5));
    expect(visible(part(hit, "fx.server.alarm"))).toBe(true);
    const dark = snap("shell_stop", loopAt("shell_stop", 2.35 / 3.5));
    const rows = parts(dark, "fx.server.off") as THREE.Mesh[];
    expect(rows.length).toBe(9);
    expect(rows.every((m) => m.visible && (m.material as THREE.MeshStandardMaterial).opacity > 0.9)).toBe(true);
    const mid = snap("shell_stop", loopAt("shell_stop", 2.95 / 3.5));
    const lit = (parts(mid, "fx.server.off") as THREE.Mesh[]).filter((m) => m.visible).length;
    expect(lit).toBeGreaterThan(0);
    expect(lit).toBeLessThan(9);
    const end = snap("shell_stop", loopAt("shell_stop", 0.98));
    expect((parts(end, "fx.server.off") as THREE.Mesh[]).some((m) => m.visible)).toBe(false);
  });

  it("file_view branches folders on screen and grows the touched file", () => {
    const early = bars(snap("file_view", loopAt("file_view", 0.1)), "lower");
    const n0 = early.length;
    const tree = bars(snap("file_view", loopAt("file_view", 0.45)), "lower");
    expect(tree.length).toBeGreaterThan(n0);
    expect(hasColor(tree, AMBER)).toBe(true);
    const w0 = widest(tree);
    const grown = bars(snap("file_view", loopAt("file_view", 2.4 / 3.4)), "lower");
    expect(widest(grown)).toBeGreaterThan(w0);
  });

  it("file_create opens a window and fills lines top to bottom while typing", () => {
    const a = bars(snap("file_create", loopAt("file_create", 0.25)), "lower");
    const b = bars(snap("file_create", loopAt("file_create", 0.85)), "lower");
    expect(b.length).toBeGreaterThan(a.length);
  });

  it("file_str_replace flashes the old line red and writes a green one", () => {
    expect(hasColor(bars(snap("file_str_replace", loopAt("file_str_replace", 0.15)), "lower"), RED)).toBe(true);
    const late = bars(snap("file_str_replace", loopAt("file_str_replace", 0.85)), "lower");
    expect(hasColor(late, GREEN)).toBe(true);
    expect(hasColor(late, RED)).toBe(false);
  });

  it("file_insert drags a ready block in from the side screen", () => {
    const left = (k: number) => Math.min(...bars(snap("file_insert", loopAt("file_insert", k)), "lower").filter((m) => near(colorOf(m), GREEN)).map((m) => m.position.x));
    const a = left(0.25);
    expect(Number.isFinite(a)).toBe(true);
    expect(left(0.7)).toBeLessThan(a - 0.3);
  });

  it("file_move pulls a visible disk from the server and plugs it into another slot", () => {
    const out = snap("file_move", loopAt("file_move", 1.5 / 2.7));
    const disk = part(out, "fx.disk")!;
    expect(visible(disk)).toBe(true);
    expect(glow(part(out, "fx.disk.led"))).toBeGreaterThan(1);
    expect(palmWorld(out.af, "R").distanceTo(worldPos(disk))).toBeLessThan(0.16);
    expect(hasColor(bars(out, "lower"), AMBER)).toBe(true);
    const y0 = worldPos(part(snap("file_move", loopAt("file_move", 0.05)), "fx.disk")!).y;
    const y1 = worldPos(part(snap("file_move", loopAt("file_move", 0.95)), "fx.disk")!).y;
    expect(Math.abs(y1 - y0)).toBeGreaterThan(0.08);
  });

  it("file_delete pulls the file off the screen, crumples it and throws it over the shoulder", () => {
    expect(holding(snap("file_delete", loopAt("file_delete", 0.68 / 3.1)), "file_sheet", "R")).toBe(true);
    expect(holding(snap("file_delete", loopAt("file_delete", 1.3 / 3.1)), "paper_ball", "R")).toBe(true);
    const fly = snap("file_delete", loopAt("file_delete", 2.1 / 3.1));
    const ball = fly.held.shown().find((h) => h.kind === "paper_ball");
    expect(ball).toBeTruthy();
    expect(palmWorld(fly.af, "R").distanceTo(ball!.position)).toBeGreaterThan(0.2);
  });

  it("file_open pulls the big desk lever and the file opens like doors", () => {
    const r0 = part(snap("file_open", loopAt("file_open", 0.05)), "lever")!.rotation.x;
    const r1 = part(snap("file_open", loopAt("file_open", 1.6 / 3.2)), "lever")!.rotation.x;
    expect(Math.abs(r1 - r0)).toBeGreaterThan(0.5);
    const halves = (s: Snap) => bars(s, "lower").filter((m) => near(colorOf(m), AMBER)).map((m) => m.position.x);
    const a = halves(snap("file_open", loopAt("file_open", 1.0 / 3.2)));
    const b = halves(snap("file_open", loopAt("file_open", 2.0 / 3.2)));
    expect(Math.max(...b) - Math.min(...b)).toBeGreaterThan(Math.max(...a) - Math.min(...a) + 0.2);
  });

  it("computer puts on VR goggles with a strap around the head, clicks in the air and the screens mirror it", () => {
    const s = snap("computer", loopAt("computer", 0.7));
    const vr = part(s, "fx.vr")!;
    expect(visible(vr)).toBe(true);
    const head = worldJoint(s.af, "head", [0, 0.13, 0]);
    const visor = worldPos(part(s, "fx.vr.visor")!);
    expect(visor.distanceTo(head)).toBeLessThan(0.25);
    expect(Math.abs(part(s, "fx.vr.strap")!.rotation.x)).toBeLessThan(0.05);
    const band = new THREE.Box3().setFromObject(part(s, "fx.vr.band")!);
    expect(band.containsPoint(worldJoint(s.af, "head", [0, 0.15, 0]))).toBe(true);
    expect(shown(s, "fx.cursor").length).toBe(2);
    expect(visible(part(snap("computer", loopAt("computer", 0.03)), "vr.visor"))).toBe(true);
  });

  it("web_search opens a world map with lit dots and lists results below", () => {
    const s = snap("web_search", loopAt("web_search", 0.9));
    expect(bars(s, "upper").filter((m) => near(colorOf(m), AMBER)).length).toBeGreaterThan(4);
    expect(bars(s, "lower").length).toBeGreaterThan(4);
  });

  it("web_fetch touches a map point and the page grows to fill the screen", () => {
    const a = bars(snap("web_fetch", loopAt("web_fetch", 1.0 / 2.9)), "upper");
    expect(a.length).toBeGreaterThan(0);
    const small = widest(bars(snap("web_fetch", loopAt("web_fetch", 1.2 / 2.9)), "lower"));
    const big = widest(bars(snap("web_fetch", loopAt("web_fetch", 2.2 / 2.9)), "lower"));
    expect(big).toBeGreaterThan(small);
  });

  it("codex scrolls its violet-headed session on the lower screen", () => {
    const s = bars(snap("codex", loopAt("codex", 0.5)), "lower");
    expect(hasColor(s, 0x8b6cff)).toBe(true);
    expect(s.length).toBeGreaterThan(8);
  });

  it("external_mcp tints the core, shows the logo and reaches energy arms into both palms", () => {
    const s = snap("external_mcp", loopAt("external_mcp", 0.5));
    expect(shown(s, "fx.logo").length).toBe(1);
    const arms = shown(s, "fx.energy");
    expect(arms.length).toBeGreaterThan(20);
    for (const side of ["L", "R"] as const) {
      const p = palmWorld(s.af, side);
      expect(Math.min(...arms.map((m) => worldPos(m).distanceTo(p)))).toBeLessThan(0.08);
    }
    expect(s.af.heading).toBeGreaterThan(Math.PI / 4 - (100 * Math.PI) / 180);
  });

  it("task_create writes the note in the palm, tears it off and sticks it on the first column", () => {
    const write = snap("task_create", loopAt("task_create", 0.6 / 3.2));
    expect(holding(write, "note_pad", "L")).toBe(true);
    expect(holding(write, "pen", "R")).toBe(true);
    const tear = snap("task_create", loopAt("task_create", 1.45 / 3.2));
    const note = tear.held.shown().find((h) => h.kind === "sticky_note");
    expect(note).toBeTruthy();
    expect(note!.position.distanceTo(palmWorld(tear.af, "R"))).toBeLessThan(0.12);
    const stuck = snap("task_create", loopAt("task_create", 2.5 / 3.2));
    expect(stuck.held.shown().some((h) => h.kind === "sticky_note")).toBe(false);
    expect(shown(stuck, "fx.note").length).toBeGreaterThan(0);
  });

  it("task_update drags the note to the next column where it changes colour", () => {
    const na = shown(snap("task_update", loopAt("task_update", 0.5 / 2.8)), "fx.note")[0];
    const xa = na.position.x;
    const ca = colorOf(na)!.getHex();
    const nb = shown(snap("task_update", loopAt("task_update", 2.2 / 2.8)), "fx.note")[0];
    expect(Math.abs(nb.position.x - xa)).toBeGreaterThan(0.2);
    expect(colorOf(nb)!.getHex()).not.toBe(ca);
    expect(palmWorld(snap("task_update", loopAt("task_update", 1.2 / 2.8)).af, "R").distanceTo(worldPos(shown(snap("task_update", loopAt("task_update", 1.2 / 2.8)), "fx.note")[0]))).toBeLessThan(0.12);
  });

  it("task_list runs a finger over the notes and each touched note glows", () => {
    const seen = new Set<string>();
    for (let k = 0.15; k < 0.82; k += 0.05) {
      const s = snap("task_list", loopAt("task_list", k));
      for (const g of shown(s, "fx.note.glow")) seen.add(`${g.position.x.toFixed(2)},${g.position.y.toFixed(2)}`);
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  it("trigger_create seats a new switch in the empty slot, twists it and its light comes on", () => {
    expect(holding(snap("trigger_create", loopAt("trigger_create", 0.5 / 2.8)), "switch_module", "L", 0.16)).toBe(true);
    const twist = snap("trigger_create", loopAt("trigger_create", 1.15 / 2.8));
    expect(visible(part(twist, "fx.module"))).toBe(true);
    expect(Math.abs(part(twist, "fx.module")!.rotation.z)).toBeGreaterThan(0.2);
    const lit = snap("trigger_create", loopAt("trigger_create", 1.8 / 2.8));
    expect(part(lit, "fx.module")!.rotation.z).toBeCloseTo(0, 3);
    expect(glow(part(lit, "fx.module.lamp"))).toBeGreaterThan(1);
    expect(shown(lit, "fx.socket").length).toBe(1);
  });

  it("trigger_update moves the cable plug to the other socket and its light changes colour", () => {
    const a = snap("trigger_update", loopAt("trigger_update", 0.2 / 3.4));
    const xa = part(a, "fx.plug")!.position.x;
    const lampA = shown(a, "fx.lamp.plug").filter((m) => m.name === "fx.lamp.plug");
    expect(near(colorOf(lampA[0]), AMBER)).toBe(true);
    const b = snap("trigger_update", loopAt("trigger_update", 1.75 / 3.4));
    expect(Math.abs(part(b, "fx.plug")!.position.x - xa)).toBeGreaterThan(0.15);
    const lampB = shown(b, "fx.lamp.plug").filter((m) => m.name === "fx.lamp.plug");
    expect(near(colorOf(lampB[0]), GREEN)).toBe(true);
  });

  it("trigger_list presses the main button and the remaining time appears above each switch", () => {
    expect(visible(part(snap("trigger_list", loopAt("trigger_list", 0.7 / 2.6)), "fx.main.halo"))).toBe(true);
    const s = snap("trigger_list", loopAt("trigger_list", 1.5 / 2.6));
    expect(shown(s, "fx.text.").length).toBe(11);
    expect(shown(snap("trigger_list", loopAt("trigger_list", 0.1)), "fx.text.").length).toBe(0);
  });

  it("trigger_history scrolls past runs as green and red peaks on the small screen", () => {
    const a = snap("trigger_history", loopAt("trigger_history", 0.3));
    const peaks = shown(a, "fx.history").filter((m) => m.name === "fx.history");
    expect(peaks.length).toBeGreaterThan(8);
    const xs = peaks.map((m) => m.position.x.toFixed(3)).join();
    const all = [0.3, 0.6, 0.9].flatMap((k) => shown(snap("trigger_history", loopAt("trigger_history", k)), "fx.history").filter((m) => m.name === "fx.history"));
    expect(hasColor(all, GREEN)).toBe(true);
    expect(hasColor(all, RED)).toBe(true);
    const b = shown(snap("trigger_history", loopAt("trigger_history", 0.5)), "fx.history").filter((m) => m.name === "fx.history");
    expect(b.map((m) => m.position.x.toFixed(3)).join()).not.toBe(xs);
  });

  it("trigger_delete pulls the lever down, the light goes out and the switch comes out of its slot", () => {
    const rest = snap("trigger_delete", loopAt("trigger_delete", 0.05));
    expect(glow(part(rest, "fx.pulled.lamp"))).toBeGreaterThan(1);
    const lever0 = part(rest, "fx.pulled.lever")!.rotation.x;
    const z0 = part(rest, "fx.pulled")!.position.z;
    const down = snap("trigger_delete", loopAt("trigger_delete", 0.95 / 3.0));
    expect(part(down, "fx.pulled.lever")!.rotation.x - lever0).toBeGreaterThan(0.9);
    expect(glow(part(down, "fx.pulled.lamp"))).toBeLessThan(0.1);
    const out = snap("trigger_delete", loopAt("trigger_delete", 1.8 / 3.0));
    expect(part(out, "fx.pulled")!.position.z - z0).toBeGreaterThan(0.12);
    expect(shown(out, "fx.socket").length).toBe(1);
  });

  it("agent_run raises the station lever and lights the robot status board", () => {
    const rest = snap("agent_run", loopAt("agent_run", 0.02));
    const r0 = part(rest, "lever")!.rotation.x;
    const g0 = glow(parts(rest, "face.robot")[0]);
    const up = snap("agent_run", loopAt("agent_run", 0.8));
    expect(Math.abs(part(up, "lever")!.rotation.x - r0)).toBeGreaterThan(0.3);
    expect(glow(parts(up, "face.robot")[0])).toBeGreaterThan(g0);
  });
});
