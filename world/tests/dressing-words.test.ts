import { describe, expect, it } from "vitest";
import { storyOf } from "../src/panel/story";
import { doingOf } from "../src/panel/status";
import { EMPTY, reduce, type Presence } from "../src/presence/store";
import type { ServerEnvelope, ServerEvent, Worn } from "../src/protocol";

const worn = (piece: string, colour: string | null): Worn => ({ piece, colour, pattern: "plain", tone: null });

function record(changed: unknown[] | null, status: string) {
  const input = JSON.stringify({ type: "wardrobe", ...(changed ? { changed } : {}) });
  return { kind: "life", name: "wardrobe", input, actor: "agent", status, result: null };
}

const SWEATER = [
  { part: "top", was: worn("tshirt", "white"), now: worn("sweater", "red") },
  { part: "bottom", was: worn("trousers", "navy"), now: worn("trousers", "grey") },
  { part: "beard", was: { style: "none", colour: "brown", tone: null }, now: { style: "goatee", colour: "brown", tone: null } },
];

const HOODIE = [
  { part: "top", was: worn("tshirt", "white"), now: worn("hoodie", "red") },
  { part: "outer", was: worn("jacket", "green"), now: null },
  { part: "shoes", was: worn("trainers", "brown"), now: worn("barefoot", null) },
  { part: "hair", was: { style: "long", colour: "brown", tone: null }, now: { style: "bun", colour: "brown", tone: null } },
];

describe("the activity log names what a dressing changed", () => {
  it("lists the pieces put on with their colours, and the hair or beard, in both languages", () => {
    expect(storyOf(record(SWEATER, "done"), "tr")).toBe("Giyindi: kırmızı kazak, gri kumaş pantolon · Sakal: keçi sakalı, kahverengi");
    expect(storyOf(record(SWEATER, "done"), "en")).toBe("Got dressed: red sweater, grey trousers · Beard: goatee, brown");
  });

  it("names what came off and a hair change on its own", () => {
    expect(storyOf(record(HOODIE, "done"), "tr")).toBe("Giyindi: kırmızı kapüşonlu · Çıkardı: ceket, spor ayakkabı · Saç: topuz, kahverengi");
    expect(storyOf(record(HOODIE, "done"), "en")).toBe("Got dressed: red hoodie · Took off: jacket, trainers · Hair: bun, brown");
    expect(storyOf(record([HOODIE[3]], "done"), "en")).toBe("Hair: bun, brown");
  });

  it("says it is getting dressed while it runs, that it started when cut, and keeps the browse words for a browse", () => {
    expect(storyOf(record(SWEATER, "running"), "tr")).toBe("Giyiniyor");
    expect(storyOf(record(SWEATER, "running"), "en")).toBe("Getting dressed");
    expect(storyOf(record(SWEATER, "cut"), "en")).toBe("Started getting dressed");
    expect(storyOf(record(null, "done"), "tr")).toBe("Gardırobu karıştırdı");
    expect(storyOf(record(null, "running"), "en")).toBe("Browsing the wardrobe");
  });
});

describe("the status card says Getting dressed only during a dressing run", () => {
  const ready: Presence = { ...EMPTY, ready: true, open: true };
  const env = (event: ServerEvent): ServerEnvelope => ({ seq: 1, server_time: 1, event });
  const start = (dress: boolean): ServerEvent => ({
    type: "animation_start",
    actor: "agent",
    animation: "wardrobe",
    item: "wardrobe_1",
    start: 1,
    first_cycle_ms: 1,
    ...(dress ? { dress: { beats: [{ slots: ["top"], look: { build: "medium" } as never }] } } : {}),
  });
  const state = (dressing: boolean): ServerEvent =>
    ({ type: "activity_state", activity_id: 1, activity: "wardrobe", variant: null, leisure: true, animation: "wardrobe", status: "walking", item: null, stops: [], forced: false, engine: false, source: "chat", started_at: null, ends_at: null, gained: null, at: 1, ...(dressing ? { dressing: true } : {}) }) as ServerEvent;

  it("while walking to the wardrobe and while dressing, in both languages", () => {
    expect(doingOf(reduce(ready, env(state(true))), "tr").text).toBe("Giyiniyor");
    expect(doingOf(reduce(ready, env(start(true))), "en").text).toBe("Getting dressed");
  });

  it("and keeps Picking something to wear for an idle browse", () => {
    expect(doingOf(reduce(ready, env(state(false))), "tr").text).toBe("Gardırobunu karıştırıyor");
    expect(doingOf(reduce(reduce(ready, env(start(true))), env(start(false))), "en").text).toBe("Picking something to wear");
  });
});
