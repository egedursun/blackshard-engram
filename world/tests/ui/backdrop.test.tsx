import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKDROP, mountBackdrop, type Backdrop } from "../../src/sky/backdrop";
import { SCREEN_RIGHT } from "../../src/scene/camera";

const centre = { x: 26, y: 0, z: 24 };
const night = { mix: { winter: 1, spring: 0, summer: 0, autumn: 0 }, daylight: 0, dusk: 0, turn: 0 };
let open: Backdrop[] = [];

function mount(reducedMotion = false): Backdrop {
  const b = mountBackdrop(document, { reducedMotion, centre, delayMs: 10, random: () => 0.5 });
  open.push(b);
  return b;
}

describe("the space backdrop element", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    HTMLElement.prototype.animate = vi.fn() as unknown as HTMLElement["animate"];
  });
  afterEach(() => {
    for (const b of open) b.dispose();
    open = [];
    vi.useRealTimers();
  });

  it("mounts once behind the canvas, hidden from assistive tech, and replaces an older copy", () => {
    mount();
    const b = mount();
    expect(document.querySelectorAll(`#${BACKDROP.id}`)).toHaveLength(1);
    expect(document.body.firstElementChild).toBe(b.root);
    expect(b.root.getAttribute("aria-hidden")).toBe("true");
    expect(b.root.querySelectorAll(".bd-glint").length).toBe(BACKDROP.glints);
    expect(b.root.querySelectorAll(".bd-giant .bd-ring")).toHaveLength(2);
  });

  it("plays a shooting star and a ship on its own slow timers, and none under reduced motion", () => {
    const b = mount();
    const animate = HTMLElement.prototype.animate as unknown as ReturnType<typeof vi.fn>;
    vi.advanceTimersByTime(BACKDROP.ship.first[1] * 1000 + 1000);
    expect(animate.mock.calls.length).toBeGreaterThanOrEqual(2);
    for (const [frames, opts] of animate.mock.calls as [Keyframe[], KeyframeAnimationOptions][]) {
      expect(frames.every((f) => Object.keys(f).every((k) => ["transform", "opacity", "offset"].includes(k)))).toBe(true);
      expect([BACKDROP.meteor.ms, BACKDROP.ship.ms]).toContain(opts.duration);
    }
    b.dispose();
    animate.mockClear();
    const still = mount(true);
    expect(still.root.classList.contains("bd-still")).toBe(true);
    vi.advanceTimersByTime(BACKDROP.ship.every[1] * 3000);
    still.meteor();
    still.ship();
    expect(animate).not.toHaveBeenCalled();
  });

  it("moves the layers only when the pan changes past a quarter pixel, keeping the star tile wrapped", () => {
    const b = mount();
    const stars = b.root.querySelector<HTMLElement>(".bd-stars")!;
    const glints = b.root.querySelector<HTMLElement>(".bd-glints")!;
    b.follow(centre);
    const first = glints.style.transform;
    expect(first).toMatch(/translate3d\(/);
    b.follow({ x: centre.x + 0.01, y: centre.y, z: centre.z });
    expect(glints.style.transform).toBe(first);
    const far = 900;
    b.follow({ x: centre.x + SCREEN_RIGHT.x * far, y: centre.y, z: centre.z + SCREEN_RIGHT.z * far });
    const x = Number(/translate3d\((-?[\d.]+)px/.exec(stars.style.transform)![1]);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(BACKDROP.tile);
    expect(glints.style.transform).not.toBe(first);
  });

  it("tones its layers for the night and the dusk", () => {
    const b = mount();
    b.sky(night);
    const dusk = b.root.querySelector<HTMLElement>(".bd-dusk")!;
    expect(Number(dusk.style.opacity)).toBe(0);
    b.sky({ ...night, daylight: 0.5, dusk: 1 });
    expect(Number(dusk.style.opacity)).toBeGreaterThan(0);
    expect(b.root.querySelector<HTMLElement>(".bd-body")!.style.getPropertyValue("--lx")).toMatch(/%$/);
  });

  it("removes itself and its timers when disposed", () => {
    const b = mount();
    b.dispose();
    expect(document.getElementById(BACKDROP.id)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
