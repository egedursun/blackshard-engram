import { afterEach, describe, expect, it } from "vitest";
import { SERVED, lookFor, serveLooks } from "../../src/character/outfit";
import { rig, settle, snapshot } from "./rig";

afterEach(() => {
  serveLooks(null);
});

function done(activity: string, status = "done") {
  return { type: "activity_state", activity_id: 9, activity, variant: null, leisure: true, animation: activity, status, item: null, stops: [], forced: false, engine: false, source: "chat", started_at: 1, ends_at: 2, gained: null, at: 2 };
}

describe("dressing at the wardrobe", () => {
  it("reads the new look once dressing ends and redraws the body in it", async () => {
    const r = await rig();
    await settle();
    const hoodie = { ...SERVED.male, top: { piece: "hoodie", colour: "red", pattern: "plain", tone: null }, outer: null };
    const before = (r.api.settings as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    (r.api.settings as unknown as { mockResolvedValue: (v: unknown) => void }).mockResolvedValue({ looks: { male: hoodie, female: hoodie } });
    r.push(done("wardrobe", "running"));
    r.push(done("coffee"));
    await settle();
    expect((r.api.settings as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(before);
    r.push(done("wardrobe"));
    await settle();
    expect((r.api.settings as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(before + 1);
    expect(lookFor("male").outfit.dress?.top?.piece).toBe("hoodie");
  });

  it("reads the look again after a dressing that was cut, since what was already put on stays on", async () => {
    const r = await rig();
    await settle();
    const calls = () => (r.api.settings as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    const before = calls();
    r.push(done("wardrobe", "cut"));
    await settle();
    expect(calls()).toBe(before + 1);
  });

  it("reads the look again on a reconnect's snapshot, but not on the first one", async () => {
    const r = await rig();
    await settle();
    const calls = () => (r.api.settings as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    const before = calls();
    r.push(snapshot());
    await settle();
    expect(calls()).toBe(before);
    r.push(snapshot());
    await settle();
    expect(calls()).toBe(before + 1);
  });
});
