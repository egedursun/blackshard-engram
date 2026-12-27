import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createHost, type RendererLike } from "../../src/panel/games/skill3d/host";
import { GAME_CANVAS_EVENT } from "../../src/live/visibility";

function fake(calls: number) {
  const r = {
    rendered: 0,
    disposed: false,
    size: [0, 0] as [number, number],
    info: { autoReset: true, render: { calls: 0, triangles: 0 }, reset() {} },
    setPixelRatio() {},
    setSize(w: number, h: number) {
      r.size = [w, h];
    },
    render() {
      r.rendered++;
      r.info.render.calls = calls;
      r.info.render.triangles = calls * 10;
    },
    dispose() {
      r.disposed = true;
    },
  };
  return r;
}

const frame = () => new Promise((ok) => setTimeout(ok, 40));

describe("the shared skill 3D host", () => {
  it("renders on demand only, runs steps until they finish, reports draws and fires the budget hook", async () => {
    const canvas = document.createElement("canvas");
    const r = fake(30);
    const over = vi.fn();
    const host = createHost({ canvas, name: "t", budget: 20, renderer: () => r as unknown as RendererLike, onBudget: over });
    host.resize(400, 300);
    await frame();
    expect(r.rendered).toBe(1);
    expect(r.size).toEqual([400, 300]);
    expect(host.camera.aspect).toBeCloseTo(4 / 3);
    await frame();
    expect(r.rendered).toBe(1);
    let left = 3;
    host.animate(() => --left > 0);
    await frame();
    await frame();
    await frame();
    await frame();
    expect(left).toBe(0);
    const after = r.rendered;
    await frame();
    expect(r.rendered).toBe(after);
    expect(host.stats.calls).toBe(30);
    expect(over).toHaveBeenCalled();
    expect(over.mock.calls[0][0]).toMatchObject({ calls: 30, budget: 20 });
  });

  it("disposes what it tracks and the renderer, and stops rendering", async () => {
    const canvas = document.createElement("canvas");
    const r = fake(5);
    const host = createHost({ canvas, name: "d", budget: 50, renderer: () => r as unknown as RendererLike });
    const geo = host.track(new THREE.BoxGeometry(1, 1, 1));
    const spy = vi.spyOn(geo, "dispose");
    host.resize(100, 100);
    host.dispose();
    await frame();
    expect(spy).toHaveBeenCalled();
    expect(r.disposed).toBe(true);
    expect(r.rendered).toBe(0);
  });

  it("lets go of the resources it shares with the house and gives the GL context back when it closes", async () => {
    const canvas = document.createElement("canvas");
    const shared = new THREE.MeshStandardMaterial();
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const house = () => {};
    shared.addEventListener("dispose", house);
    const mine = () => {};
    const r = Object.assign(fake(5), {
      lost: 0,
      forceContextLoss() {
        r.lost++;
      },
      render() {
        r.rendered++;
        shared.addEventListener("dispose", mine);
        geo.addEventListener("dispose", mine);
      },
    });
    const host = createHost({ canvas, name: "free", budget: 50, renderer: () => r as unknown as RendererLike });
    host.scene.add(new THREE.Mesh(geo, shared));
    const disposed = [vi.spyOn(geo, "dispose"), vi.spyOn(shared, "dispose")];
    const closed = vi.fn();
    window.addEventListener(GAME_CANVAS_EVENT, closed);
    host.resize(100, 100);
    await frame();
    host.request();
    await frame();
    expect(r.rendered).toBe(2);
    expect(shared.hasEventListener("dispose", mine)).toBe(true);
    host.dispose();
    host.dispose();
    window.removeEventListener(GAME_CANVAS_EVENT, closed);
    await frame();
    expect(shared.hasEventListener("dispose", mine)).toBe(false);
    expect(geo.hasEventListener("dispose", mine)).toBe(false);
    expect(shared.hasEventListener("dispose", house)).toBe(true);
    for (const s of disposed) expect(s).not.toHaveBeenCalled();
    expect(THREE.EventDispatcher.prototype.addEventListener).toBe(THREE.Object3D.prototype.addEventListener);
    expect(r.lost).toBe(1);
    expect(r.rendered).toBe(2);
    expect(closed.mock.calls.at(-1)?.[0].detail).toEqual({ open: false, busy: false });
    expect(window.__skill3d?.free).toBeUndefined();
  });

  it("follows the reduced-motion preference and reads the theme tokens", () => {
    const listeners: ((e: { matches: boolean }) => void)[] = [];
    const mm = vi.spyOn(window, "matchMedia").mockImplementation(
      () => ({ matches: true, addEventListener: (_: string, cb: (e: { matches: boolean }) => void) => listeners.push(cb), removeEventListener() {} }) as unknown as MediaQueryList,
    );
    const host = createHost({ canvas: document.createElement("canvas"), name: "m", budget: 10, renderer: () => fake(1) as unknown as RendererLike });
    expect(host.reduced).toBe(true);
    const seen: boolean[] = [];
    host.onReduced((v) => seen.push(v));
    listeners.forEach((cb) => cb({ matches: false }));
    expect(host.reduced).toBe(false);
    expect(seen).toEqual([false]);
    expect(host.tokens.mine).toMatch(/^#/);
    expect(host.tokens.theirs).toMatch(/^#/);
    host.dispose();
    mm.mockRestore();
  });
});
