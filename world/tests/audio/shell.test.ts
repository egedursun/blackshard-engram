import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { AudioCause } from "../../src/audio/engine";
import { audibleIn, tellShell } from "../../src/audio/report";
import { SHELL } from "../../src/audio/rules";
import type { AudioReport } from "../../src/protocol/AudioReport";

function report(over: Partial<AudioReport>): AudioReport {
  return { shown: true, focused: true, fade_peak: 0.05, keep_peak: 0, ...over } as AudioReport;
}

describe("the page tells the desktop shell whether it is making sound", () => {
  it("counts as audible only while in front and measuring a real signal before the speakers", () => {
    expect(audibleIn(report({}))).toBe(true);
    expect(audibleIn(report({ fade_peak: 0, keep_peak: SHELL.audiblePeak }))).toBe(true);
    expect(audibleIn(report({ fade_peak: SHELL.audiblePeak / 2, keep_peak: 0 }))).toBe(false);
    expect(audibleIn(report({ shown: false }))).toBe(false);
    expect(audibleIn(report({ focused: false }))).toBe(false);
    expect(audibleIn(report({ fade_peak: -1, keep_peak: -1 }))).toBe(false);
  });

  it("sends on every change and keeps an audible page fresh, only from the level checks, and survives a failing bridge", async () => {
    let t = 0;
    let current = report({});
    let fn: (c: AudioCause) => void = () => undefined;
    const engine = { observe: (f: (c: AudioCause) => void) => ((fn = f), () => undefined), report: () => current };
    const calls: [string, unknown][] = [];
    tellShell(engine, (cmd, args) => {
      calls.push([cmd, args]);
      return calls.length === 2 ? Promise.reject(new Error("bridge gone")) : Promise.resolve();
    }, () => t);
    fn("check");
    fn("check");
    fn("gesture");
    expect(calls).toEqual([[SHELL.command, { audible: true }]]);
    t += SHELL.everyMs;
    fn("check");
    expect(calls).toHaveLength(2);
    current = report({ fade_peak: 0 });
    fn("check");
    t += SHELL.everyMs * 5;
    fn("check");
    expect(calls.slice(2)).toEqual([[SHELL.command, { audible: false }]]);
    await Promise.resolve();
  });

  it("is wired for the live desktop screen and the shell may call it", () => {
    const main = readFileSync(join(__dirname, "..", "..", "src", "main.ts"), "utf8");
    expect(main).toMatch(/if \(live && shellInvoke\) tellShell\(audio, shellInvoke\);/);
    const bridge = readFileSync(join(__dirname, "..", "..", "desktop", "src", "bridge.rs"), "utf8");
    expect(bridge).toContain(`"${SHELL.command}"`);
  });
});
