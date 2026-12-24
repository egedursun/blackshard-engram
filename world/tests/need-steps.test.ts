import { describe, expect, it } from "vitest";

import { needStep, shortDuration } from "../src/life/settings";

const words = { day: "d", hour: "h", minute: "min" };

describe("need run-down steps", () => {
  it("steps by 10 minutes under two hours, 30 under a day and an hour above", () => {
    expect([needStep(10, 1), needStep(115, 1), needStep(120, 1), needStep(1420, 1), needStep(1440, 1), needStep(1470, 1)]).toEqual([20, 120, 150, 1440, 1500, 1500]);
    expect([needStep(20, -1), needStep(120, -1), needStep(150, -1), needStep(1440, -1), needStep(1500, -1), needStep(1470, -1)]).toEqual([10, 110, 120, 1410, 1440, 1440]);
  });

  it("writes a duration with its two largest units", () => {
    expect([shortDuration(45, words), shortDuration(150, words), shortDuration(1440, words), shortDuration(1530, words), shortDuration(10_080, words)]).toEqual(["45 min", "2 h 30 min", "1 d", "1 d 1 h", "7 d"]);
  });
});
