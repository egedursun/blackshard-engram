import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createCharge, type ChargeHandlers } from "../../src/panel/games/skill3d/charge";
import { CONTROL_WORDS, type SkillKind } from "../../src/panel/games/skill3d/control-words";
import { hintRows, zoneOf } from "../../src/panel/games/skill3d/controls";

const PANES: Record<SkillKind, string> = {
  pool: "src/panel/games/pool/PoolPane.tsx",
  bowling: "src/panel/games/bowling/BowlingPane.tsx",
  darts: "src/panel/games/aim/darts-pane.tsx",
  archery: "src/panel/games/aim/archery-pane.tsx",
  pong: "src/panel/games/aim/pong-pane.tsx",
};

const source = (path: string) => readFileSync(join(__dirname, "../..", path), "utf8");

describe("the skill games speak one control language", () => {
  it("every pane uses the shared hint card, power meter, skip button, callout and charge input, and none keeps its own", () => {
    for (const [kind, path] of Object.entries(PANES)) {
      const src = source(path);
      expect(src, kind).toMatch(/from "\.\.\/skill3d\/controls"/);
      expect(src, kind).toMatch(/from "\.\.\/skill3d\/charge"/);
      for (const used of [`<HintCard kind="${kind}"`, `<PowerMeter kind="${kind}"`, "<SkipButton", "<Callout", "useCharge(", "usePowerMeter(", `useFirstHint("${kind}")`]) expect(src, `${kind} uses ${used}`).toContain(used);
      for (const own of ["<Meter", "<Coach", "<FirstHint", "fillMeter", "useHint(", '" " && !e.repeat', "startCharge();", "endCharge(", "data-action=\"skip\""]) expect(src, `${kind} has no own ${own}`).not.toContain(own);
    }
  });

  it("lays every HUD element out in the shared frame's rows and columns, never by absolute position over another", () => {
    for (const [kind, path] of Object.entries(PANES)) {
      const src = source(path);
      expect(src, kind).toContain("<HudFrame");
      const absolute = (src.match(/className="[^"]*\babsolute\b[^"]*"/g) ?? []).filter((c) => !c.includes("inset-0 grid place-items-center"));
      expect(absolute, `${kind} positions nothing absolutely`).toEqual([]);
    }
    const shared = source("src/panel/games/skill3d/controls.tsx") + source("src/panel/games/skill3d/hud.tsx");
    expect(shared).not.toMatch(/\babsolute\b/);
  });

  it("writes every first-time hint as the same three rows: aim, hold and release, and one extra", () => {
    for (const lang of ["tr", "en"] as const) {
      const w = CONTROL_WORDS[lang];
      for (const kind of Object.keys(PANES) as SkillKind[]) {
        const rows = hintRows(w, kind);
        expect(rows).toHaveLength(3);
        expect(rows[0].title).toBe(w.aim);
        expect(rows[0].keys).toEqual(["←", "→"]);
        expect(rows[1].how).toMatch(lang === "tr" ? /^basılı tut, bırak: \S/ : /^hold, release to \S/);
        expect(rows[1].keys).toEqual([w.space]);
        expect(rows[2].title.length).toBeGreaterThan(0);
        expect(rows.map((r) => r.how).join(" ")).not.toMatch(/\{\w+\}/);
      }
    }
  });

  it("colours the meter the same way everywhere: white below the band, green in it, amber past it", () => {
    expect(zoneOf(0.2, [0.45, 0.55])).toBe("low");
    expect(zoneOf(0.5, [0.45, 0.55])).toBe("sweet");
    expect(zoneOf(0.7, [0.45, 0.55])).toBe("high");
    const meter = source("src/panel/games/skill3d/controls.tsx");
    expect(meter).toMatch(/fill-white\/90[^"]*group-data-\[zone=high\]:fill-warning[^"]*group-data-\[zone=sweet\]:fill-success/);
  });
});

describe("the shared charge input", () => {
  const rig = (can = true) => {
    const h: ChargeHandlers = { canStart: () => can, onStart: vi.fn(), onRelease: vi.fn(), onCancel: vi.fn() };
    const key = (k: string, repeat = false) => ({ key: k, repeat, preventDefault: vi.fn() });
    return { h, c: createCharge(() => h), key };
  };

  it("holds the left button or Space to charge and releases to shoot, ignoring key repeat", () => {
    const { h, c, key } = rig();
    expect(c.pointerDown({ button: 0 })).toBe(true);
    expect(c.keyDown(key(" ", true))).toBe(true);
    expect(h.onStart).toHaveBeenCalledTimes(1);
    c.release(performance.now() + 500);
    expect(h.onRelease).toHaveBeenCalledTimes(1);
    expect((h.onRelease as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBeGreaterThan(0.4);
    c.keyDown(key(" "));
    c.keyUp(key(" "));
    expect(h.onStart).toHaveBeenCalledTimes(2);
    expect(h.onRelease).toHaveBeenCalledTimes(2);
  });

  it("lets Esc or a right click cancel, and starts nothing when it is not your turn", () => {
    const { h, c, key } = rig();
    c.start();
    c.keyDown(key("Escape"));
    expect(h.onCancel).toHaveBeenCalledTimes(1);
    c.start();
    c.pointerDown({ button: 2 });
    expect(h.onCancel).toHaveBeenCalledTimes(2);
    c.release();
    expect(h.onRelease).not.toHaveBeenCalled();
    const idle = rig(false);
    expect(idle.c.start()).toBe(false);
    expect(idle.h.onStart).not.toHaveBeenCalled();
  });
});
