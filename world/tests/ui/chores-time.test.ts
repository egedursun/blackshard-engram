import { describe, expect, it } from "vitest";

import { choreRows, leftText, waitedText } from "../../src/panel/chores";

const M = 60_000;
const H = 60 * M;
const D = 24 * H;

describe("chore times in the counter list", () => {
  it("say how long a chore has waited and how long until a timed one is due, in tr and en", () => {
    expect([waitedText(20_000, "tr"), waitedText(M, "tr"), waitedText(12 * M, "tr"), waitedText(H, "tr"), waitedText(3 * H, "tr"), waitedText(3 * D, "tr")]).toEqual(["az önce", "1 dakikadır", "12 dakikadır", "1 saattir", "3 saattir", "3 gündür"]);
    expect([waitedText(3 * H, "en"), waitedText(47 * H, "en"), waitedText(2 * D, "en")]).toEqual(["3 hours", "47 hours", "2 days"]);
    expect([leftText(30_000, "tr"), leftText(5 * H - M, "tr"), leftText(48 * H - M, "tr"), leftText(5 * D, "tr")]).toEqual(["birazdan", "5 saat sonra", "2 gün sonra", "5 gün sonra"]);
    expect([leftText(59 * M, "en"), leftText(H, "en"), leftText(30 * H, "en")]).toEqual(["in 59 minutes", "in 1 hour", "in 30 hours"]);
  });

  it("puts the due chores first, oldest first, then the timed ones by how soon they come", () => {
    const now = 10 * D;
    const rows = choreRows(
      [
        { chore: "windows", since: now + 2 * D, stages: [now + 2 * D, now + 4 * D, now + 7 * D] },
        { chore: "dishes", since: now - H, stages: [now - H, now - H, now + D] },
        { chore: "sweep", since: now - 2 * D, stages: [now - 2 * D, now - D, now] },
        { chore: "dust", since: now + H, stages: [now + H, now + D, now + 2 * D] },
      ],
      now,
      "en",
    );
    expect(rows.map((r) => [r.label, r.when, r.due, r.stage])).toEqual([
      ["Sweeping", "2 days", true, 3],
      ["Dishes", "1 hour", true, 2],
      ["Dusting", "in 1 hour", false, 0],
      ["Cleaning the windows", "in 2 days", false, 0],
    ]);
  });

  it("tells a chore left unfinished with the share already done, so a restart shows the work left", () => {
    const now = 10 * D;
    const chores = [
      { chore: "dishes", since: now - H, stages: [now - H, now + D, now + 2 * D], done: 40 },
      { chore: "trash", since: now - H, stages: [now - H, now + D, now + 2 * D] },
    ];
    expect(choreRows(chores, now, "tr").map((r) => [r.label, r.part])).toEqual([
      ["Bulaşık", "Yarım kaldı · %40"],
      ["Çöp atma", undefined],
    ]);
    expect(choreRows(chores, now, "en")[0].part).toBe("Left unfinished · 40%");
  });
});
