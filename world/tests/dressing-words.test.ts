import { describe, expect, it } from "vitest";
import { storyOf } from "../src/panel/story";
import { doingOf } from "../src/panel/status";
import { EMPTY, reduce, type Presence } from "../src/presence/store";
import type { ServerEnvelope, ServerEvent } from "../src/protocol";

function record(change: string[] | null, status: string, where: "input" | "result" = "input") {
  const body = JSON.stringify({ type: "wardrobe", ...(change ? { change } : {}) });
  const result = where === "result" ? JSON.stringify({ status, affects: "none", change }) : null;
  return { kind: "life", name: "wardrobe", input: where === "input" ? body : `${body.slice(0, 40)}…`, actor: "agent", status, result };
}

const SWEATER = ["top=sweater/red", "bottom=trousers/grey", "beard=goatee/brown"];

const HOODIE = ["top=hoodie/red", "outer=-jacket", "shoes=-trainers", "hair=bun/brown"];

describe("the activity log names what a dressing changed", () => {
  it("lists the pieces put on with their colours, and the hair or beard, in both languages", () => {
    expect(storyOf(record(SWEATER, "done"), "tr")).toBe("Giyindi: kırmızı kazak, gri kumaş pantolon · Sakal: keçi sakalı, kahverengi");
    expect(storyOf(record(SWEATER, "done"), "en")).toBe("Got dressed: red sweater, grey trousers · Beard: goatee, brown");
  });

  it("names the swimsuit, the swim shirt and the swim shorts in both languages", () => {
    expect(storyOf(record(["one_piece=swimsuit/navy"], "done"), "tr")).toBe("Giyindi: lacivert mayo");
    expect(storyOf(record(["one_piece=swimsuit/navy"], "done"), "en")).toBe("Got dressed: navy swimsuit");
    const swim = ["top=swim_shirt/blue", "bottom=swim_shorts/orange", "one_piece=-swimsuit"];
    expect(storyOf(record(swim, "done"), "tr")).toBe("Giyindi: mavi yüzme tişörtü, turuncu deniz şortu · Çıkardı: mayo");
    expect(storyOf(record(swim, "done"), "en")).toBe("Got dressed: blue swim shirt, orange swim shorts · Took off: swimsuit");
  });

  it("names what came off and a hair change on its own", () => {
    expect(storyOf(record(HOODIE, "done"), "tr")).toBe("Giyindi: kırmızı kapüşonlu · Çıkardı: ceket, spor ayakkabı · Saç: topuz, kahverengi");
    expect(storyOf(record(HOODIE, "done"), "en")).toBe("Got dressed: red hoodie · Took off: jacket, trainers · Hair: bun, brown");
    expect(storyOf(record([HOODIE[3]], "done"), "en")).toBe("Hair: bun, brown");
  });

  it("reads the change from the result, so a list row with a cut-off input still names it", () => {
    expect(storyOf(record(SWEATER, "done", "result"), "tr")).toBe("Giyindi: kırmızı kazak, gri kumaş pantolon · Sakal: keçi sakalı, kahverengi");
  });

  it("says it is getting dressed while it runs, that it started when cut, and keeps the browse words for a browse", () => {
    expect(storyOf(record(SWEATER, "running"), "tr")).toBe("Giyiniyor");
    expect(storyOf(record(SWEATER, "running"), "en")).toBe("Getting dressed");
    expect(storyOf(record(SWEATER, "cut"), "en")).toBe("Started getting dressed");
    expect(storyOf(record(null, "done"), "tr")).toBe("Gardırobu karıştırdı");
    expect(storyOf(record(null, "running"), "en")).toBe("Browsing the wardrobe");
  });
});

describe("a change of body, build, skin or eyes is told as a change of look", () => {
  const IDENTITY = ["body=female", "build=large", "skin=tan", "eyes=green"];

  it("names the new body, build, skin and eyes in both languages", () => {
    expect(storyOf(record(IDENTITY, "done"), "tr")).toBe("Beden: kadın, iri · Ten: esmer · Göz: yeşil");
    expect(storyOf(record(IDENTITY, "done"), "en")).toBe("Body: female, large · Skin: tan · Eyes: green");
    expect(storyOf(record([IDENTITY[1], ...SWEATER.slice(0, 1)], "done"), "en")).toBe("Body: large · Got dressed: red sweater");
  });

  it("says it is changing its look while running and started when cut, and getting dressed once clothes change too", () => {
    expect(storyOf(record(IDENTITY, "running"), "tr")).toBe("Görünüşünü değiştiriyor");
    expect(storyOf(record(IDENTITY, "running"), "en")).toBe("Changing its look");
    expect(storyOf(record(IDENTITY, "cut"), "en")).toBe("Started changing its look");
    expect(storyOf(record([...IDENTITY, SWEATER[0]], "running"), "en")).toBe("Getting dressed");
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

  it("and says Changing its look when only the body, skin, eyes, hair or beard change", () => {
    const restyle: ServerEvent = { type: "animation_start", actor: "agent", animation: "wardrobe", item: "wardrobe_1", start: 1, first_cycle_ms: 1, dress: { beats: [{ slots: ["body"], look: { build: "medium" } as never }, { slots: ["hair"], look: { build: "medium" } as never }] } };
    expect(doingOf(reduce(ready, env(restyle)), "tr").text).toBe("Görünüşünü değiştiriyor");
    const walking = { ...(state(true) as object), restyle: true } as ServerEvent;
    expect(doingOf(reduce(ready, env(walking)), "en").text).toBe("Changing its look");
  });

  it("and keeps Picking something to wear for an idle browse", () => {
    expect(doingOf(reduce(ready, env(state(false))), "tr").text).toBe("Gardırobunu karıştırıyor");
    expect(doingOf(reduce(reduce(ready, env(start(true))), env(start(false))), "en").text).toBe("Picking something to wear");
  });
});
