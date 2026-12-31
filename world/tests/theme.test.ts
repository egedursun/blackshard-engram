import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PALETTE } from "../src/character/rig";
import { ROBOT_PALETTE } from "../src/character/robot";
import { house } from "../src/house";
import { C } from "../src/items/kit";
import { COLORS, NO_CONTACT, ROOM_TINTS, RUGS, WALKABLE, contactBoxes, roomLines } from "../src/scene/building";
import { PANTRY_TONES, PRODUCE_TONES, SPA_TONES, STUDIO_TONES } from "../src/scene/theme-venues";
import { ACCENT, FLOORS, ITEM, LIGHTS, QUALITY, QUALITY_PRESETS, ROOM_ACCENT, RUG_TONES, STRUCTURE, TONES, contrast, luminance, qualityFrom } from "../src/scene/theme";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const THEME = join("src", "scene", "theme.ts");
const THEME_PARTS = new Set([THEME, join("src", "scene", "theme-hobby.ts"), join("src", "scene", "theme-venues.ts")]);
const SKY = new Set([join("src", "scene", "space.ts"), join("src", "scene", "exterior.ts")]);
const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|0x[0-9a-fA-F]{6}\b/;
const NUMERIC_COLOR = /\.(setRGB|setHex|setHSL)\(\s*[\d.]|new THREE\.Color\(\s*[\d.]/;

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (p.endsWith(".ts")) out.push(p);
  }
  return out;
}

const themed = [...sources(join(root, "src", "scene")), ...sources(join(root, "src", "items"))]
  .map((f) => relative(root, f))
  .filter((f) => !THEME_PARTS.has(f) && !SKY.has(f));

const hexes = (v: unknown): string[] => (typeof v === "string" ? [v] : Array.isArray(v) ? v.flatMap(hexes) : v && typeof v === "object" ? Object.values(v).flatMap(hexes) : []);

describe("theme module", () => {
  it("scans the scene and item sources", () => {
    expect(themed).toContain(join("src", "scene", "building.ts"));
    expect(themed).toContain(join("src", "items", "kit.ts"));
    expect(themed.length).toBeGreaterThan(20);
  });

  it("scene and item code holds no colour literals outside the theme", () => {
    const stray: string[] = [];
    for (const f of themed)
      readFileSync(join(root, f), "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (HEX.test(line) || NUMERIC_COLOR.test(line)) stray.push(`${f}:${i + 1}: ${line.trim()}`);
        });
    expect(stray).toEqual([]);
  });

  it("every light in the scene is built from the theme's lights", () => {
    const lights: { file: string; call: string; color: string }[] = [];
    for (const f of themed)
      for (const m of readFileSync(join(root, f), "utf8").matchAll(/new THREE\.(\w*Light)\(([^)]*)\)/g)) lights.push({ file: f, call: `${m[1]}(${m[2]})`, color: m[2].split(",")[0].trim() });
    const stage = lights.filter((l) => l.file === join("src", "scene", "stage.ts"));
    expect(stage.map((l) => l.call.split("(")[0]).sort()).toEqual(["DirectionalLight", "DirectionalLight", "DirectionalLight", "HemisphereLight"]);
    for (const l of stage) expect(l.call).toMatch(/^\w+Light\(LIGHTS\.\w+, LIGHTS\.\w+(, LIGHTS\.\w+)?\)$/);
    for (const l of lights) expect(l.color, l.call).toMatch(/^[A-Za-z_][\w.]*$/);
    for (const k of ["key", "fill", "rim", "hemiSky", "hemiGround"] as const) expect(hexes(LIGHTS[k])).toHaveLength(1);
    expect(LIGHTS.keyIntensity).toBeGreaterThan(LIGHTS.fillIntensity * 3);
    expect(LIGHTS.keyIntensity).toBeGreaterThan(LIGHTS.rimIntensity);
  });

  it("the building and item palettes are the theme's own objects", () => {
    expect(COLORS).toBe(STRUCTURE);
    expect(ROOM_TINTS).toBe(FLOORS);
    expect(C).toBe(ITEM);
  });

  it("every theme colour is a valid six digit hex", () => {
    const all = [...hexes(ACCENT), ...hexes(STRUCTURE), ...hexes(FLOORS), ...hexes(ROOM_ACCENT), ...hexes(RUG_TONES), ...hexes(LIGHTS), ...hexes(ITEM), ...hexes(TONES)];
    expect(all.length).toBeGreaterThan(200);
    for (const h of all) expect(h).toMatch(/^#[0-9a-f]{6}$/);
    const venues = [...hexes(PRODUCE_TONES), ...hexes(STUDIO_TONES), ...hexes(PANTRY_TONES), ...hexes(SPA_TONES)];
    expect(venues.length).toBeGreaterThan(100);
    for (const h of venues) expect(h).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("every room and the corridor has a floor and an accent", () => {
    for (const id of [...Object.keys(house.rooms), "koridor"]) {
      expect(FLOORS[id], id).toBeDefined();
      expect(ROOM_ACCENT[id], id).toBeDefined();
    }
  });
});

describe("contrast", () => {
  const floors = Object.entries(FLOORS);

  it("measures WCAG contrast", () => {
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBeCloseTo(1, 5);
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
  });

  it("every floor stands at least 7:1 off the cut wall faces", () => {
    for (const [id, f] of floors) expect(contrast(f, STRUCTURE.cut), id).toBeGreaterThanOrEqual(7);
  });

  it("every floor is noticeably darker than the wall panels", () => {
    for (const [id, f] of floors) {
      expect(luminance(f), id).toBeLessThan(luminance(STRUCTURE.wall));
      expect(contrast(f, STRUCTURE.wall), id).toBeGreaterThanOrEqual(1.7);
    }
  });

  it("the character's jacket reads at least 3:1 against every floor and the typing rug", () => {
    for (const [id, f] of floors) expect(contrast(f, PALETTE.suit), id).toBeGreaterThanOrEqual(3);
    expect(contrast(RUG_TONES.typing.color, PALETTE.suit)).toBeGreaterThanOrEqual(3);
    for (const [id, r] of Object.entries(RUG_TONES)) expect(contrast(r.color, PALETTE.suit), id).toBeGreaterThanOrEqual(2);
  });

  it("robots read on every floor through their plates and visors", () => {
    for (const [id, f] of floors) {
      expect(contrast(f, ROBOT_PALETTE.plate), id).toBeGreaterThanOrEqual(1.7);
      expect(contrast(f, ROBOT_PALETTE.visor), id).toBeGreaterThanOrEqual(7);
    }
  });

  it("white panels stand at least 10:1 off the navy trims", () => {
    for (const trim of [STRUCTURE.cut, STRUCTURE.frame, STRUCTURE.base, STRUCTURE.slab]) expect(contrast(STRUCTURE.wall, trim)).toBeGreaterThanOrEqual(10);
    expect(contrast(STRUCTURE.wall, STRUCTURE.panelSeam)).toBeGreaterThanOrEqual(1.5);
  });

  it("the accents glow at least 6.5:1 against the station structure", () => {
    for (const a of [ACCENT.primary, ACCENT.warm, ACCENT.amber, STRUCTURE.strip, STRUCTURE.hullLight]) {
      expect(contrast(a, STRUCTURE.cut)).toBeGreaterThanOrEqual(6.5);
      expect(contrast(a, STRUCTURE.hull)).toBeGreaterThanOrEqual(6);
    }
  });

  it("the obsidian table top stands at least 7:1 off the meeting floor and its rug, with crisp brand lines on it", () => {
    const O = TONES.obsidian;
    for (const tone of [O.body, O.violet, O.cyan]) {
      expect(contrast(tone, FLOORS.gorusme), tone).toBeGreaterThanOrEqual(7);
      expect(contrast(tone, RUG_TONES.meeting.color), tone).toBeGreaterThanOrEqual(5);
      expect(contrast(tone, RUG_TONES.meeting.inner), tone).toBeGreaterThanOrEqual(5);
      expect(contrast(tone, O.body), tone).toBeLessThan(1.2);
    }
    for (const line of [O.edge, O.ring, O.web, O.node]) expect(contrast(line, O.body), line).toBeGreaterThanOrEqual(4.5);
    expect(contrast(O.rim, O.body)).toBeGreaterThanOrEqual(2);
  });

  it("the station hull is darker than every floor", () => {
    for (const [id, f] of floors) expect(luminance(STRUCTURE.hull), id).toBeLessThan(luminance(f) / 4);
  });
});

describe("shading and quality", () => {
  it("quality presets grow from low to high and default to a known preset", () => {
    expect(QUALITY_PRESETS[QUALITY]).toBeDefined();
    expect(QUALITY_PRESETS.low.shadowMap).toBeLessThan(QUALITY_PRESETS.medium.shadowMap);
    expect(QUALITY_PRESETS.medium.shadowMap).toBeLessThan(QUALITY_PRESETS.high.shadowMap);
    expect(QUALITY_PRESETS.low.pixelRatio).toBeLessThanOrEqual(QUALITY_PRESETS.medium.pixelRatio);
    expect(QUALITY_PRESETS.medium.pixelRatio).toBeLessThanOrEqual(QUALITY_PRESETS.high.pixelRatio);
  });

  it("the quality toggle reads from the query and falls back to the theme default", () => {
    expect(qualityFrom("?quality=low")).toBe("low");
    expect(qualityFrom("?quality=high")).toBe("high");
    expect(qualityFrom("?quality=ultra")).toBe(QUALITY);
    expect(qualityFrom("")).toBe(QUALITY);
  });

  it("contact shadows sit under every item except the glass wall, walkable platforms and the bowling lane surfaces", () => {
    const boxes = contactBoxes();
    expect(boxes.length).toBe(house.items.filter((i) => !NO_CONTACT.has(i.item) && !WALKABLE.has(i.item)).length + house.obstacles.filter((o) => !["ses odasi duvari", "kurgu duvari", "cam bolme"].includes(o.name) && !NO_CONTACT.has(o.name)).length);
    expect([...NO_CONTACT].sort()).toEqual(["bowling pisti", "bowling_lane", "glass_wall"]);
  });

  it("each room's accent line stays inside the room and leaves its doors clear", () => {
    const lines = roomLines();
    expect(new Set(lines.map((l) => l.room))).toEqual(new Set(Object.keys(house.rooms)));
    for (const l of lines) {
      const r = house.rooms[l.room];
      expect(l.box[0]).toBeGreaterThanOrEqual(r.x - 1e-6);
      expect(l.box[1]).toBeGreaterThanOrEqual(r.y - 1e-6);
      expect(l.box[2]).toBeLessThanOrEqual(r.x + r.w + 1e-6);
      expect(l.box[3]).toBeLessThanOrEqual(r.y + r.h + 1e-6);
    }
    for (const d of house.doors) {
      const r = house.rooms[d.room];
      const mid = (d.a + d.b) / 2;
      const hz = d.side === "üst" || d.side === "alt";
      const edge = d.side === "üst" ? r.y : d.side === "alt" ? r.y + r.h : d.side === "sol" ? r.x : r.x + r.w;
      const blocking = lines.filter((l) => {
        const across = hz ? Math.abs((l.box[1] + l.box[3]) / 2 - edge) < 0.2 : Math.abs((l.box[0] + l.box[2]) / 2 - edge) < 0.2;
        const along = hz ? l.box[0] < mid && l.box[2] > mid : l.box[1] < mid && l.box[3] > mid;
        return across && along;
      });
      expect(blocking, `${d.room} ${d.side}`).toEqual([]);
    }
  });

  it("rugs take their colours from the theme", () => {
    const tones = new Set(hexes(RUG_TONES).concat(STRUCTURE.platform, STRUCTURE.platformGlow));
    for (const r of RUGS) {
      expect(tones.has(r.color)).toBe(true);
      expect(tones.has(r.inner)).toBe(true);
    }
  });
});
