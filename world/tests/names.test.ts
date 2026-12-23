import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { ALIASES, CONTINUES, EK_B, EXTRA_IDS, IN_PLACE } from "../src/anim/ekb";
import { ACTIVITIES, ITEMS, NEEDS, TOOLS, activityName, baseId, itemName, nameOf, needName, toolName, type Name } from "../src/names";
import { label } from "../src/life/words";
import { demoLabel, label as hudLabel } from "../src/hud";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const layout = JSON.parse(readFileSync(join(root, "layout", "ev-yerlesimi.json"), "utf8")) as { items: { item: string; name: string }[] };
const animations = JSON.parse(readFileSync(join(root, "assets", "animations.json"), "utf8")) as { animations: { id: string; item: string | null }[] };

function human(name: Name | null, id: string): void {
  expect(name, id).not.toBeNull();
  for (const lang of ["tr", "en"] as const) {
    expect(name![lang].trim().length, `${id} ${lang}`).toBeGreaterThan(0);
    if (id !== "codex") expect(name![lang], `${id} ${lang} is not the raw id`).not.toBe(id);
  }
}

describe("one name table for items, activities and tools", () => {
  it("names every item kind in the house plan, in Turkish and English, matching the plan's Turkish", () => {
    const kinds = new Map(layout.items.map((i) => [i.item, i.name]));
    expect(kinds.size).toBeGreaterThan(50);
    for (const [kind, plan] of kinds) {
      human(itemName(kind), kind);
      if (kind !== "shower") expect(itemName(kind)!.tr.toLocaleLowerCase("tr-TR")).toBe(plan.toLocaleLowerCase("tr-TR"));
    }
  });

  it("names every animation and every item an animation uses", () => {
    for (const a of animations.animations) {
      human(nameOf(a.id), a.id);
      if (a.item) human(itemName(a.item), a.item);
    }
  });

  it("names every Ek B line, the extra ids, the continuations and the aliases", () => {
    for (const line of EK_B) {
      human(nameOf(line.id), line.id);
      if (line.item) human(itemName(line.item === IN_PLACE ? "in_place" : line.item), line.item);
    }
    for (const line of EXTRA_IDS) human(nameOf(line.id), line.id);
    for (const id of [...CONTINUES, ...Object.keys(ALIASES)]) human(toolName(id), id);
  });

  it("names the needs, activities and pastimes of 6.1 and 7.3 the way the spec does", () => {
    expect(Object.keys(NEEDS)).toEqual(["hunger", "thirst", "sleep", "hygiene", "oral", "toilet", "movement"]);
    for (const n of Object.keys(NEEDS)) {
      human(needName(n), n);
      expect(label("need", n, "tr")).toBe(NEEDS[n].tr);
    }
    expect(["eat", "drink", "sleep", "shower", "brush", "toilet", "exercise"].map((id) => activityName(id)!.tr)).toEqual(["Yemek", "Su", "Uyku", "Duş", "Diş", "Tuvalet", "Spor"]);
    expect(activityName("exercise", "treadmill")!.tr).toBe("Spor · Koşu bandı");
    expect(activityName("coffee")!.tr).toBe("Kahve");
  });

  it("gives tools a readable title and keeps the id apart", () => {
    expect(toolName("artifact_create")).toEqual({ tr: "Belge oluşturma", en: "Create a document" });
    expect(baseId("artifact_create.whiteboard")).toBe("artifact_create");
    expect(baseId("exercise.pull_up")).toBe("exercise.pull_up");
    expect(itemName("synthesizer_food")!.tr).toBe("Yemek sentezleyici");
    expect(itemName("orb_cabinet")!.tr).toBe("Anı küresi dolabı");
    expect(itemName("mail_tube")!.tr).toBe("Posta borusu");
    expect(nameOf("no_such_tool")).toBeNull();
    for (const table of [ITEMS, ACTIVITIES, TOOLS]) for (const [id, n] of Object.entries(table)) human(n, id);
  });

  it("uses the table in the HUD", () => {
    const line = hudLabel({ phase: "working" } as Parameters<typeof hudLabel>[0]);
    expect(line).toContain("Daktilo · Belge oluşturma");
    expect(line).not.toContain("artifact_create");
    expect(demoLabel("coffee", "loop")).toBe("Kahve / Coffee — Döngü / Loop");
  });
});
