import { describe, expect, it } from "vitest";
import { house, overlaps, type Box } from "../src/house";
import { ACCESS_SLACK, accessDepth } from "../src/items/access-rules";
import { placements, specOf } from "../src/items/catalog";
import type { Placement } from "../src/items/spec";

const KNOWN: Record<string, string> = {};

function frontZone(p: Placement, depth: number): Box {
  const fx = Math.sin(p.yaw);
  const fz = Math.cos(p.yaw);
  const rx = Math.cos(p.yaw);
  const rz = -Math.sin(p.yaw);
  const pts: [number, number][] = [];
  for (const a of [-p.w / 2, p.w / 2])
    for (const b of [p.d / 2, p.d / 2 + depth]) pts.push([p.x + rx * a + fx * b, p.z + rz * a + fz * b]);
  const xs = pts.map((q) => q[0]);
  const zs = pts.map((q) => q[1]);
  return [Math.min(...xs) + ACCESS_SLACK, Math.min(...zs) + ACCESS_SLACK, Math.max(...xs) - ACCESS_SLACK, Math.max(...zs) - ACCESS_SLACK];
}

function encloses(a: Box, b: Box): boolean {
  return a[0] <= b[0] + ACCESS_SLACK && a[1] <= b[1] + ACCESS_SLACK && a[2] >= b[2] - ACCESS_SLACK && a[3] >= b[3] - ACCESS_SLACK;
}

function blockers(): { id: string; box: Box }[] {
  const out = house.walls.map((w, k) => ({ id: `wall#${k}`, box: w.box }));
  for (const p of placements()) if (!specOf(p).flat) out.push({ id: p.id, box: p.box });
  return out;
}

export function accessViolations(): string[] {
  const all = blockers();
  const bad: string[] = [];
  for (const p of placements()) {
    const access = specOf(p).access;
    if (!access) continue;
    const zone = frontZone(p, accessDepth(access, p.w));
    const hits = all.filter((b) => b.id !== p.id && !encloses(b.box, p.box) && overlaps(zone, b.box)).map((b) => b.id);
    if (hits.length && !KNOWN[p.id]) bad.push(`${p.id} (${p.kind}) front blocked by ${hits.join(", ")}`);
  }
  return bad;
}

describe("access zones (owner rule 2026-12-25)", () => {
  it("gives every piece with a door, shelf or front a clear zone of open floor across its full width", () => {
    expect(accessViolations()).toEqual([]);
  });

  it("lists only known exceptions that still exist and are still blocked", () => {
    const ids = new Set(placements().map((p) => p.id));
    for (const id of Object.keys(KNOWN)) expect(ids.has(id), id).toBe(true);
    const saved = { ...KNOWN };
    for (const id of Object.keys(saved)) delete KNOWN[id];
    const raw = accessViolations();
    Object.assign(KNOWN, saved);
    for (const id of Object.keys(saved)) expect(raw.some((v) => v.startsWith(`${id} `)), id).toBe(true);
  });
});
