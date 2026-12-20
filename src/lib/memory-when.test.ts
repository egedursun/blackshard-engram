import { afterEach, describe, expect, test } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import {
  ageAt,
  compareMemories,
  encodeWhen,
  memoryLabel,
  memoryYears,
  monthNames,
  overlaps,
  parseWhen,
  partsFor,
  resolveWhen,
  seasonOf,
  spanContext,
  spanText,
  whenLabel,
  type WhenParts,
  whenTitle,
} from "@/lib/memory-when";

afterEach(() => setDeviceLanguage("tr"));

describe("parseWhen", () => {
  test.each<[string, WhenParts]>([
    ["2003-03-14", { precision: "day", date: "2003-03-14" }],
    ["  2003-03-14 ", { precision: "day", date: "2003-03-14" }],
    ["2004-02-29", { precision: "day", date: "2004-02-29" }],
    ["2003-07", { precision: "month", year: 2003, month: 7 }],
    ["2003-winter", { precision: "season", year: 2003, season: "winter" }],
    ["2003-autumn", { precision: "season", year: 2003, season: "autumn" }],
    ["1800", { precision: "year", year: 1800 }],
    ["age:7", { precision: "age", from: 7, to: 7 }],
    ["age:0-130", { precision: "age", from: 0, to: 130 }],
    ["1995..1998", { precision: "range", from: 1995, to: 1998 }],
  ])("%s parses", (raw, parts) => {
    expect(parseWhen(raw)).toEqual(parts);
  });

  test.each([
    "",
    "2003-13",
    "2003-00",
    "2003-02-30",
    "2003-02-29",
    "2003-fall",
    "1799",
    "203",
    "20030314",
    "03-2003",
    "2003-3",
    "2003-03-14T10:00",
    "age:",
    "age:9-8",
    "age:131",
    "age:3-5-7",
    "age:-5",
    "age:x",
    "1998..1995",
    "1995..1995",
    "1995..",
    "1990..1995..2000",
    "abcd-03",
  ])("%j is rejected like the backend does", (raw) => {
    expect(parseWhen(raw)).toBeNull();
  });

  test.each<WhenParts>([
    { precision: "day", date: "2003-03-14" },
    { precision: "month", year: 2003, month: 1 },
    { precision: "season", year: 1999, season: "summer" },
    { precision: "year", year: 1990 },
    { precision: "age", from: 4, to: 4 },
    { precision: "age", from: 4, to: 9 },
    { precision: "range", from: 1990, to: 1994 },
  ])("encode and parse round-trip %o", (parts) => {
    expect(parseWhen(encodeWhen(parts))).toEqual(parts);
  });

  test("single age encodes without a range", () => {
    expect(encodeWhen({ precision: "age", from: 4, to: 4 })).toBe("age:4");
    expect(encodeWhen({ precision: "month", year: 2003, month: 1 })).toBe("2003-01");
  });
});

describe("resolveWhen", () => {
  const birth = "1990-06-15";
  const today = "2026-12-19";

  test("clamps the span to birth and today", () => {
    expect(resolveWhen("1990", birth, today)).toEqual({ span: { from: birth, to: "1990-12-31" }, problem: null });
    expect(resolveWhen("2026", birth, today)).toEqual({ span: { from: "2026-01-01", to: today }, problem: null });
  });

  test("winter belongs to the year it ends in", () => {
    expect(resolveWhen("2004-winter", birth, today).span).toEqual({ from: "2003-12-01", to: "2004-02-29" });
    expect(resolveWhen("2003-winter", birth, today).span).toEqual({ from: "2002-12-01", to: "2003-02-28" });
  });

  test.each([
    ["2003-spring", "2003-03-01", "2003-05-31"],
    ["2003-summer", "2003-06-01", "2003-08-31"],
    ["2003-autumn", "2003-09-01", "2003-11-30"],
    ["2003-02", "2003-02-01", "2003-02-28"],
    ["1995..1997", "1995-01-01", "1997-12-31"],
  ])("%s covers %s to %s", (spec, from, to) => {
    expect(resolveWhen(spec, birth, today).span).toEqual({ from, to });
  });

  test("an age covers the year from one birthday to the day before the next", () => {
    expect(resolveWhen("age:10", birth, today).span).toEqual({ from: "2000-06-15", to: "2001-06-14" });
    expect(resolveWhen("age:0-1", birth, today).span).toEqual({ from: birth, to: "1992-06-14" });
  });

  test("a leap-day birthday falls back to the last day of February", () => {
    expect(resolveWhen("age:1", "2000-02-29", today).span).toEqual({ from: "2001-02-28", to: "2002-02-27" });
  });

  test("reports why a spec cannot be used", () => {
    expect(resolveWhen("garbage", birth, today)).toEqual({ span: null, problem: "invalid" });
    expect(resolveWhen("2027", birth, today)).toEqual({ span: null, problem: "future" });
    expect(resolveWhen("2026-12-20", birth, today)).toEqual({ span: null, problem: "future" });
    expect(resolveWhen("1989", birth, today)).toEqual({ span: null, problem: "beforeBirth" });
    expect(resolveWhen("1990-06-14", birth, today)).toEqual({ span: null, problem: "beforeBirth" });
    expect(resolveWhen(today, birth, today).problem).toBeNull();
  });
});

describe("ageAt", () => {
  test.each([
    ["1990-06-15", "1990-06-15", 0],
    ["1990-06-15", "2000-06-14", 9],
    ["1990-06-15", "2000-06-15", 10],
    ["1990-06-15", "2000-05-30", 9],
    ["1990-06-15", "1980-01-01", 0],
    ["2000-02-29", "2001-02-28", 0],
    ["2000-02-29", "2001-03-01", 1],
  ])("born %s, on %s → %d", (birth, day, years) => {
    expect(ageAt(birth, day)).toBe(years);
  });
});

describe("labels", () => {
  test.each([
    ["tr", { day: "14 Mar 2003", month: "Mart 2003", year: "2003", range: /1995.*1998/ }],
    ["en", { day: "Mar 14, 2003", month: "March 2003", year: "2003", range: /1995.*1998/ }],
  ] as const)("in %s", (lang, expected) => {
    setDeviceLanguage(lang);
    expect(whenLabel("2003-03-14")).toBe(expected.day);
    expect(whenLabel("2003-03")).toBe(expected.month);
    expect(whenLabel("2003")).toBe(expected.year);
    expect(whenLabel("1995..1998")).toMatch(expected.range);
    expect(whenLabel("2004-winter")).toBe(lang === "tr" ? "2003–2004 kışı" : "Winter 2003–04");
    expect(whenLabel("2004-summer")).toMatch(/2004/);
    expect(whenLabel("age:7")).toMatch(/7/);
    expect(whenLabel("age:7-9")).toMatch(/7.*9/);
    expect(whenLabel("age:7")).not.toBe(whenLabel("age:7-9"));
    expect(whenLabel("broken")).toBe("broken");
    expect(whenLabel("")).toBe("—");
    expect(memoryLabel({ when: "2003" })).toBe("2003");
    expect(monthNames()).toHaveLength(12);
    expect(monthNames()[0]).toBe(lang === "tr" ? "Ocak" : "January");
  });

  test("span text joins two dates and collapses one", () => {
    setDeviceLanguage("en");
    expect(spanText({ from: "2003-01-01", to: "2003-01-01" })).toBe("Jan 1, 2003");
    expect(spanText({ from: "2003-01-01", to: "2003-12-31" })).toBe("Jan 1, 2003 – Dec 31, 2003");
  });

  test("span context shows years for ages and ages for dates", () => {
    setDeviceLanguage("en");
    expect(spanContext("2003-03-14", { from: "2003-03-14", to: "2003-03-14" }, "1990-01-01")).toBeNull();
    expect(spanContext("garbage", { from: "2003-03-14", to: "2003-03-14" }, "1990-01-01")).toBeNull();
    expect(spanContext("age:10", { from: "2000-06-15", to: "2001-06-14" }, "1990-06-15")).toBe("2000–2001");
    expect(spanContext("age:10", { from: "2000-01-01", to: "2000-12-31" }, "1990-01-01")).toBe("2000");
    expect(spanContext("2003", { from: "2003-01-01", to: "2003-12-31" }, null)).toBeNull();
    expect(spanContext("2003", { from: "2003-01-01", to: "2003-12-31" }, "1990-06-15")).toBe(whenLabel("age:12-13"));
    expect(spanContext("2003-07", { from: "2003-07-01", to: "2003-07-31" }, "1990-06-15")).toBe(whenLabel("age:13"));
  });
});

describe("seasonOf and partsFor", () => {
  test.each([
    [1, 2004, "winter", 2004],
    [2, 2004, "winter", 2004],
    [12, 2003, "winter", 2004],
    [3, 2004, "spring", 2004],
    [8, 2004, "summer", 2004],
    [11, 2004, "autumn", 2004],
  ])("month %d of %d is %s %d", (month, year, season, inYear) => {
    expect(seasonOf(month, year)).toEqual({ season, year: inYear });
  });

  const birth = "1990-06-15";
  const today = "2026-12-19";
  const day = { from: "2003-12-10", to: "2003-12-10" };

  test("switching precision keeps the anchor day", () => {
    expect(partsFor("day", day, birth, today)).toEqual({ precision: "day", date: "2003-12-10" });
    expect(partsFor("month", day, birth, today)).toEqual({ precision: "month", year: 2003, month: 12 });
    expect(partsFor("season", day, birth, today)).toEqual({ precision: "season", year: 2004, season: "winter" });
    expect(partsFor("year", day, birth, today)).toEqual({ precision: "year", year: 2003 });
    expect(partsFor("age", day, birth, today)).toEqual({ precision: "age", from: 13, to: 13 });
    expect(partsFor("range", day, birth, today)).toEqual({ precision: "range", from: 2002, to: 2004 });
  });

  test("a multi-year anchor keeps its years for ranges and ages", () => {
    const span = { from: "1995-01-01", to: "1998-12-31" };
    expect(partsFor("range", span, birth, today)).toEqual({ precision: "range", from: 1995, to: 1998 });
    expect(partsFor("age", span, birth, today)).toEqual({ precision: "age", from: 4, to: 8 });
  });

  test("an age span that reaches the future is cut at today", () => {
    expect(partsFor("age", { from: "2026-01-01", to: "2027-06-01" }, birth, today)).toEqual({ precision: "age", from: 35, to: 36 });
  });

  test("a range never starts before the birth year or ends after this year", () => {
    expect(partsFor("range", { from: "1990-07-01", to: "1990-07-01" }, birth, today)).toEqual({ precision: "range", from: 1990, to: 1991 });
    expect(partsFor("range", { from: "2026-07-01", to: "2026-07-01" }, birth, today)).toEqual({ precision: "range", from: 2025, to: 2026 });
    const parts = partsFor("range", { from: "2026-07-01", to: "2026-07-01" }, "2026-01-01", today);
    expect(parts.precision === "range" && parts.to > parts.from).toBe(true);
  });
});

describe("ordering and filters", () => {
  const m = (dateFrom: string, dateTo: string, createdAt = 0) => ({ dateFrom, dateTo, createdAt });

  test("memories sort by start, then end, then creation", () => {
    const list = [m("2003-01-01", "2003-12-31", 2), m("2003-01-01", "2003-01-31", 5), m("2001-01-01", "2001-01-01"), m("2003-01-01", "2003-01-31", 1)];
    expect([...list].sort(compareMemories)).toEqual([list[2], list[3], list[1], list[0]]);
  });

  test("years covered by a memory", () => {
    expect(memoryYears(m("2001-05-01", "2003-02-01"))).toEqual([2001, 2002, 2003]);
    expect(memoryYears(m("2003-05-01", "2003-06-01"))).toEqual([2003]);
    expect(memoryYears(m("2004-01-01", "2003-01-01"))).toEqual([]);
    expect(memoryYears(m("xxxx", "2003-01-01"))).toEqual([]);
  });

  test("overlap treats empty bounds as open", () => {
    const x = m("2003-03-01", "2003-05-31");
    expect(overlaps(x, "", "")).toBe(true);
    expect(overlaps(x, "2003-05-31", "")).toBe(true);
    expect(overlaps(x, "2003-06-01", "")).toBe(false);
    expect(overlaps(x, "", "2003-03-01")).toBe(true);
    expect(overlaps(x, "", "2003-02-28")).toBe(false);
    expect(overlaps(x, "2003-04-01", "2003-04-02")).toBe(true);
  });
});

describe("whenTitle", () => {
  test("a single day reads in words, anything vaguer keeps its label", () => {
    setDeviceLanguage("tr");
    expect(whenTitle("2026-12-20")).toBe("20 Aralık 2026");
    expect(whenTitle("2003-07")).toBe(whenLabel("2003-07"));
    setDeviceLanguage("en");
    expect(whenTitle("2026-12-20")).toBe("December 20, 2026");
  });
});
