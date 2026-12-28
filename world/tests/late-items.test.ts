import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import config, { LAZY } from "../vite.config";
import { house } from "../src/house";
import { ITEM_MODELS, decorPlacements, itemPlacements, loadLateItems, pieces, placementsVersion } from "../src/items/catalog";
import { LATE_ROOMS, isLateRoom } from "../src/items/late";
import { placeItem } from "../src/items/place";
import { buildBatches } from "../src/scene/instancer";
import { ownerBounds, ownerParts } from "../src/scene/occlusion";

const ROOT = join(__dirname, "..");
const lateIds = () => new Set(house.items.filter((i) => isLateRoom(i.room)).map((i) => i.id));

describe("rooms whose furniture loads after the screen starts", () => {
  it("names the cinema, the music room, the hobby room, the bowling alley, the archery range, the greenhouse, the life support room, the dance studio, the karaoke room, the spa center and the cooking studio as late rooms and loads their models once, bumping the placement version", async () => {
    expect(Object.keys(LATE_ROOMS)).toEqual(["sinema", "muzik", "hobi", "bowling", "okculuk", "sera", "makine", "dans", "karaoke", "spa", "mutfak"]);
    const before = placementsVersion();
    const again = await loadLateItems();
    expect(placementsVersion()).toBe(before);
    expect(again.length).toBeGreaterThan(0);
    for (const kind of ["craft_table", "pottery_wheel", "workbench", "easel", "train_table", "puzzle_table", "yoga_mat", "meditation_cushion", "juggling_spot", "bow_rack", "archery_target", "plant_bed", "control_console", "power_panel", "water_recycler", "oxygen_scrubber", "battery_bank", "dance_mark", "ballet_barre", "studio_sound", "studio_bench", "karaoke_stage", "karaoke_booth", "jukebox", "swimming_pool", "pool_lounger", "sauna", "steam_room", "jacuzzi", "massage_table", "massage_chair", "studio_stove", "studio_oven", "fryer", "studio_counter", "studio_pantry", "studio_fridge", "studio_sink", "studio_table"]) expect(ITEM_MODELS[kind], kind).toBeDefined();
  });

  it("places late items exactly as startup items are placed: same ids, boxes, yaw and copy index", () => {
    const late = itemPlacements().filter((p) => lateIds().has(p.id));
    expect(late.map((p) => p.id).sort()).toEqual([...lateIds()].sort());
    const seen = new Map<string, number>();
    for (const h of house.items) {
      const n = seen.get(h.item) ?? 0;
      seen.set(h.item, n + 1);
      if (!lateIds().has(h.id)) continue;
      expect(late.find((p) => p.id === h.id)).toEqual(placeItem(h, ITEM_MODELS[h.item], n));
    }
    const room = house.rooms.hobi;
    const decor = decorPlacements().filter((p) => p.box[0] >= room.x && p.box[2] <= room.x + room.w && p.box[1] >= room.y && p.box[3] <= room.y + room.h);
    expect(decor.map((p) => p.kind)).toEqual(expect.arrayContaining(["hobi tablo duvari", "comlek rafi", "maket vitrini", "origami sehpasi", "orgu merdiveni", "kagit fener"]));
  });

  it("folds late items into the startup batches: shared materials add no draw call, and they hide, ghost and bound like startup items", () => {
    const all = itemPlacements();
    const startup = pieces(all.filter((p) => !lateIds().has(p.id)));
    const late = pieces(all.filter((p) => lateIds().has(p.id)));
    const items = buildBatches(startup);
    const before = items.stats.batches;
    const meshes = items.group.children.length;
    items.extend(late);
    expect(items.stats.pieces).toBe(startup.length + late.length);
    expect(items.group.children.length - meshes).toBe(items.stats.batches - before);
    expect(items.stats.batches - before).toBeLessThanOrEqual(3);
    expect(items.stats.batches).toBeLessThan(buildBatches(startup).stats.batches + buildBatches(late).stats.batches);
    const fresh = buildBatches([...startup, ...late]);
    expect(items.stats.batches).toBe(fresh.stats.batches);
    expect(items.stats.instances).toBe(fresh.stats.instances);
    const owners = new Set(items.owners());
    for (const p of late) expect(owners.has(p.owner), p.owner).toBe(true);
    const craft = late.find((p) => p.owner.startsWith("craft_table"))!;
    const ghost = items.ghost(craft.owner);
    expect(ghost.name).toBe(`ghost.${craft.owner}`);
    expect(new THREE.Box3().setFromObject(ghost).isEmpty()).toBe(false);
    items.setHidden(craft.owner, true);
    items.setHidden(craft.owner, false);
    expect(ownerBounds(late, items.prototype).get(craft.owner)).toBeDefined();
    expect(ownerParts(late, items.prototype).get(craft.owner)).toBeDefined();
    for (const m of items.group.children) expect((m as THREE.BatchedMesh).boundingSphere === null || (m as THREE.BatchedMesh).boundingSphere!.radius > 0).toBe(true);
  });

  it("keeps the late room's code in lazy chunks, imported only dynamically, so it stays out of the startup budget", () => {
    for (const f of ["src/items/hobby/index.ts", "src/items/hobby/stations.ts", "src/hobby/layer.ts", "src/hobby/models.ts", "src/fx/props/hobby.ts", "src/fx/props/hobby/craft.ts", "src/anim/kits/hobby/pottery.ts"]) expect(LAZY.some((r) => r.test(`/w/${f}`)), f).toBe(true);
    const groups = (config as unknown as { build: { rolldownOptions: { output: { codeSplitting: { groups: { name: string; test: RegExp }[] } } } } }).build.rolldownOptions.output.codeSplitting.groups;
    const scene = groups.find((g) => g.name === "scene")!;
    expect(scene.test.test("/w/src/items/hobby/stations.ts")).toBe(false);
    expect(scene.test.test("/w/src/items/catalog.ts")).toBe(true);
    expect(readFileSync(join(ROOT, "src/items/late.ts"), "utf8")).toMatch(/import\("\.\/hobby\/index"\)/);
    expect(readFileSync(join(ROOT, "src/main.ts"), "utf8")).toMatch(/import\("\.\/hobby\/layer"\)/);
    const startup = ["src/main.ts", "src/items/catalog.ts", "src/items/late.ts", "src/world.ts", "src/house.ts", "src/scene/instancer.ts"];
    for (const f of startup) expect(readFileSync(join(ROOT, f), "utf8"), f).not.toMatch(/from "\.{1,2}\/(items\/)?hobby\/|from "\.\/hobby"/);
  });
});
