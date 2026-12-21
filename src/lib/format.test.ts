import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import {
  formatMonthShort,
  formatTimeWithSeconds,
  formatShortDate,
  formatBytes,
  formatCalendarDate,
  formatClock,
  formatCredits,
  formatDateTime,
  formatDecimal,
  formatInteger,
  formatLedgerCredits,
  formatMemoryDate,
  formatMonthYear,
  formatPercent,
  formatRelative,
  formatSpeed,
  formatTotalDuration,
  todayIso,
} from "@/lib/format";

const MB = 1024 * 1024;
const GB = 1024 * MB;

afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe("formatShortDate", () => {
  test("drops the year only within the current year", () => {
    const now = new Date();
    expect(formatShortDate(new Date(now.getFullYear(), 0, 5))).not.toMatch(String(now.getFullYear()));
    expect(formatShortDate("2019-03-04")).toMatch("2019");
    expect(formatShortDate("")).toBe("—");
  });
});

describe("formatClock", () => {
  test.each([
    [0, "00:00"],
    [-5000, "00:00"],
    [499, "00:00"],
    [500, "00:01"],
    [59_499, "00:59"],
    [61_000, "01:01"],
    [3_599_000, "59:59"],
    [3_600_000, "1:00:00"],
    [36_061_000, "10:01:01"],
  ])("%d ms is %s", (ms, text) => {
    expect(formatClock(ms)).toBe(text);
  });
});

describe.each(["tr", "en"] as const)("in %s", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("total duration picks the largest unit and pads seconds", () => {
    const expected = {
      tr: ["3 sn", "1 dk 05 sn", "2 sa 0 dk", "0 sn"],
      en: ["3 sec", "1 min 05 sec", "2 hr 0 min", "0 sec"],
    }[lang];
    expect([formatTotalDuration(3000), formatTotalDuration(65_000), formatTotalDuration(7_200_000), formatTotalDuration(-1)]).toEqual(expected);
  });

  test("numbers use the locale separators", () => {
    expect(formatInteger(1234567)).toBe(lang === "tr" ? "1.234.567" : "1,234,567");
    expect(formatDecimal(1.25)).toBe(lang === "tr" ? "1,3" : "1.3");
    expect(formatDecimal(2)).toBe("2");
  });

  test("speed is a ratio and a dash when either side is empty", () => {
    expect(formatSpeed(10_000, 4_000)).toBe(lang === "tr" ? "2,5×" : "2.5×");
    expect(formatSpeed(0, 10)).toBe("—");
    expect(formatSpeed(10, 0)).toBe("—");
    expect(formatSpeed(10, -1)).toBe("—");
  });

  test("percent is clamped to 0-100 and never shows NaN", () => {
    const fmt = (n: number) => (lang === "tr" ? `%${n}` : `${n}%`);
    expect(formatPercent(42.4)).toBe(fmt(42));
    expect(formatPercent(-3)).toBe(fmt(0));
    expect(formatPercent(250)).toBe(fmt(100));
    expect(formatPercent(Number.NaN)).toBe(fmt(0));
    expect(formatPercent(Number.POSITIVE_INFINITY)).toBe(fmt(0));
  });

  test("bytes move to the next unit when rounding reaches it", () => {
    const n = (s: string) => (lang === "tr" ? s : s.replace(",", "."));
    expect(formatBytes(0)).toBe("0 KB");
    expect(formatBytes(-10)).toBe("0 KB");
    expect(formatBytes(Number.NaN)).toBe("0 KB");
    expect(formatBytes(1)).toBe("1 KB");
    expect(formatBytes(1536)).toBe("2 KB");
    expect(formatBytes(MB - 1)).toBe("1 MB");
    expect(formatBytes(5 * MB)).toBe("5 MB");
    expect(formatBytes(1023.6 * MB)).toBe(n("1,00 GB"));
    expect(formatBytes(1.5 * GB)).toBe(n("1,50 GB"));
    expect(formatBytes(1000 * GB)).toBe(lang === "tr" ? "1.000,00 GB" : "1,000.00 GB");
  });

  test("credits drop trailing zeros and keep two digits", () => {
    expect(formatCredits(1_500_000)).toBe(lang === "tr" ? "1,5" : "1.5");
    expect(formatCredits(2_000_000)).toBe("2");
    expect(formatCredits(1_234_567)).toBe(lang === "tr" ? "1,23" : "1.23");
  });

  test("ledger credits show tiny amounts with two significant digits and no sign", () => {
    expect(formatLedgerCredits(-1_500_000)).toBe(lang === "tr" ? "1,5" : "1.5");
    expect(formatLedgerCredits(1234)).toBe(lang === "tr" ? "0,0012" : "0.0012");
    expect(formatLedgerCredits(-1234)).toBe(lang === "tr" ? "0,0012" : "0.0012");
    expect(formatLedgerCredits(0)).toBe("0");
  });

  test("memory dates follow the locale order and pass through what is not a date", () => {
    expect(formatMemoryDate("2003-03-14")).toBe(lang === "tr" ? "14 Mar 2003" : "Mar 14, 2003");
    expect(formatMemoryDate("2003-03-14T10:00:00Z")).toBe(lang === "tr" ? "14 Mar 2003" : "Mar 14, 2003");
    expect(formatMemoryDate("2003")).toBe("2003");
    expect(formatMemoryDate("")).toBe("—");
  });

  test("a timestamp shown as a calendar date uses the same order as memory dates", () => {
    expect(formatCalendarDate(new Date(2026, 5, 2, 20, 15).getTime())).toBe(lang === "tr" ? "2 Haz 2026" : "Jun 2, 2026");
    expect(formatCalendarDate(Number.NaN)).toBe("—");
  });

  test("relative time counts up to a day and then shows the date", () => {
    const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const S = { tr: ["az önce", "30 sn önce", "5 dk önce", "3 sa önce"], en: ["just now", "30 sec ago", "5 min ago", "3 hr ago"] }[lang];
    expect(formatRelative(now - 2000, now)).toBe(S[0]);
    expect(formatRelative(now + 60_000, now)).toBe(S[0]);
    expect(formatRelative(now - 30_000, now)).toBe(S[1]);
    expect(formatRelative(now - 5 * 60_000, now)).toBe(S[2]);
    expect(formatRelative(now - 3 * 3_600_000, now)).toBe(S[3]);
    expect(formatRelative(now - 2 * 86_400_000, now)).toBe(formatDateTime(now - 2 * 86_400_000));
  });

  test("date-time hides the year only for the current year", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0, 0));
    const thisYear = formatDateTime(new Date(2026, 0, 3, 9, 5).getTime());
    const lastYear = formatDateTime(new Date(2025, 0, 3, 9, 5).getTime());
    expect(thisYear).not.toMatch(/2026/);
    expect(lastYear).toMatch(/2025/);
    expect(thisYear).toMatch(/05/);
    if (lang === "tr") expect(thisYear).toMatch(/^3 Oca 09:05$/);
    else expect(thisYear).toMatch(/^Jan 3/);
    expect(formatDateTime(Number.NaN)).toBe("—");
  });

  test("month-year names the month and survives invalid input", () => {
    expect(formatMonthYear(new Date(2024, 1, 10).getTime())).toBe(lang === "tr" ? "Şubat 2024" : "February 2024");
    expect(formatMonthYear(Number.NaN)).toBe("—");
  });
});

test("today is the local calendar day, zero padded", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 5, 23, 59, 0));
  expect(todayIso()).toBe("2026-01-05");
});

describe("short month and seconds", () => {
  test("Turkish and English share one shape", () => {
    setDeviceLanguage("tr");
    expect(formatMonthShort("2026-11-15")).toBe("Kas");
    expect(formatTimeWithSeconds(new Date(2026, 11, 14, 8, 5, 9))).toBe("08:05:09");
    setDeviceLanguage("en");
    expect(formatMonthShort("2026-11-15")).toBe("Nov");
    expect(formatTimeWithSeconds(new Date(2026, 11, 14, 18, 5, 9))).toMatch(/^6:05:09\sPM$|^18:05:09$/);
    expect(formatMonthShort("nope")).toBe("—");
    expect(formatTimeWithSeconds("nope")).toBe("—");
  });
});
