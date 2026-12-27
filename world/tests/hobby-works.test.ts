import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { decorPlacements } from "../src/items/catalog";
import { fitted, hobbyLayer, slotOf } from "../src/hobby/layer";
import { buildWork } from "../src/hobby/models";
import { DISPLAYS, HOBBIES, making, parseMaking, parseWorks, preset, setHobby, work } from "../src/hobby/state";
import catalog from "../src/protocol/hobby.json";

const places = () => new Map(decorPlacements().map((p) => [p.kind, p]));

describe("finished hobby work on the room's displays", () => {
  it("reads the server's catalog: every maker has a display with bounded slots, works and colours", () => {
    expect(HOBBIES).toEqual(catalog.hobbies);
    expect(DISPLAYS.map((d) => [d.id, d.slots])).toEqual([["art_wall", 8], ["pottery_shelf", 8], ["model_vitrine", 6], ["origami_table", 6], ["textile_ladder", 4]]);
    for (const h of HOBBIES) expect(h.display === null, h.id).toBe(h.works.length === 0);
  });

  it("builds every work in every colour as a visible model that fits its display slot", () => {
    const p = places();
    for (const h of HOBBIES.filter((x) => x.display)) {
      const d = DISPLAYS.find((x) => x.id === h.display)!;
      for (const w of h.works)
        for (const c of h.colours) {
          const v = work(h.id, w, c, d.id, d.slots - 1, 7);
          const at = slotOf(v, p)!;
          expect(at, `${h.id} ${w}`).not.toBeNull();
          const g = fitted(v, at.slot);
          const box = new THREE.Box3().setFromObject(g);
          expect(box.isEmpty(), `${h.id} ${w}`).toBe(false);
          const size = box.getSize(new THREE.Vector3());
          expect(size.x, `${h.id} ${w} width`).toBeLessThanOrEqual(at.slot.w + 1e-6);
          expect(size.y, `${h.id} ${w} height`).toBeLessThanOrEqual(at.slot.h + 1e-6);
        }
    }
  });

  it("varies by work and colour: two works of one hobby, or one work in two colours, look different", () => {
    const colours = (g: THREE.Object3D) => {
      const out = new Set<string>();
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m?.color) out.add(m.color.getHexString());
      });
      return [...out].sort().join(",");
    };
    const shape = (g: THREE.Object3D) => new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()).toArray().map((v) => v.toFixed(3)).join(",");
    expect(shape(buildWork({ hobby: "pottery", work: "vase", colour: "blue", made_at: 1 }))).not.toBe(shape(buildWork({ hobby: "pottery", work: "bowl", colour: "blue", made_at: 1 })));
    expect(colours(buildWork({ hobby: "pottery", work: "vase", colour: "blue", made_at: 1 }))).not.toBe(colours(buildWork({ hobby: "pottery", work: "vase", colour: "green", made_at: 1 })));
    expect(colours(buildWork({ hobby: "painting", work: "landscape", colour: "red", made_at: 1 }))).not.toBe(colours(buildWork({ hobby: "painting", work: "landscape", colour: "teal", made_at: 1 })));
  });

  it("draws a full room of work in one mesh and rebuilds only when the works change", () => {
    const layer = hobbyLayer();
    layer.set({ works: preset("full"), making: null });
    const full = layer.stats();
    expect(full.works).toBe(DISPLAYS.reduce((a, d) => a + d.slots, 0));
    expect(full.meshes).toBe(1);
    const geo = (layer.group.children[0] as THREE.Mesh).geometry;
    layer.set({ works: preset("full"), making: null });
    expect((layer.group.children[0] as THREE.Mesh).geometry).toBe(geo);
    layer.set({ works: [], making: null });
    expect(layer.stats()).toEqual({ meshes: 0, vertices: 0, works: 0 });
    expect(layer.group.children.every((m) => !m.visible)).toBe(true);
  });

  it("parses still views and tells the moves what is being made", () => {
    expect(parseWorks("pottery_shelf.3.pottery.jug.terracotta")).toEqual([work("pottery", "jug", "terracotta", "pottery_shelf", 3, 1)]);
    expect(parseWorks("some")!.length).toBe(DISPLAYS.reduce((a, d) => a + Math.ceil(d.slots / 2), 0));
    expect(parseMaking("origami.fox.blue")).toEqual(work("origami", "fox", "blue"));
    setHobby({ works: [], making: work("painting", "portrait", "pink") });
    expect(making("painting")?.work).toBe("portrait");
    expect(making("pottery")?.work).toBe("vase");
    setHobby(null);
  });
});
