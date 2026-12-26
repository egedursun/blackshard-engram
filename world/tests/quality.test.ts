import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { pieces } from "../src/items/catalog";
import { bevelSize } from "../src/items/kit";
import { facets } from "../src/items/facet";
import { FOLLOW_WIDTH } from "../src/scene/camera";
import { DETAIL, buildBatches } from "../src/scene/instancer";
import { NOISY_PCF, PCF_STEP, SMOOTH_PCF, smoothPcf, useSmoothShadows } from "../src/scene/shadows";
import { STARS, starField } from "../src/scene/stars";
import { tierFor, type GpuHints } from "../src/scene/gpu";
import { BRAND, QUALITY, QUALITY_PRESETS, qualityFrom } from "../src/scene/theme";

const desktop = (renderer: string | null, extra: Partial<GpuHints> = {}): GpuHints => ({ renderer, maxTexture: 16384, memory: 8, cores: 10, mobile: false, ...extra });

describe("default quality", () => {
  it("is high on a capable desktop GPU", () => {
    expect(QUALITY).toBe("high");
    for (const r of [
      "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)",
      "ANGLE (NVIDIA, NVIDIA GeForce RTX 3070 (0x00002484) Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (AMD, AMD Radeon RX 6800 XT Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)",
      "ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)",
      null,
    ])
      expect(tierFor(desktop(r)), String(r)).toBe("high");
  });

  it("drops to medium for weak integrated or entry GPUs and thin machines", () => {
    expect(tierFor(desktop("ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)"))).toBe("medium");
    expect(tierFor(desktop("Intel(R) HD Graphics 4000"))).toBe("medium");
    expect(tierFor(desktop("ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)"))).toBe("medium");
    expect(tierFor(desktop("NVIDIA GeForce MX150"))).toBe("medium");
    expect(tierFor(desktop("NVIDIA GeForce RTX 4090", { memory: 2 }))).toBe("medium");
    expect(tierFor(desktop("NVIDIA GeForce RTX 4090", { cores: 2 }))).toBe("medium");
    expect(tierFor(desktop("NVIDIA GeForce RTX 4090", { maxTexture: 4096 }))).toBe("medium");
  });

  it("drops to low for software renderers and small or mobile GPUs", () => {
    expect(tierFor(desktop("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)"))).toBe("low");
    expect(tierFor(desktop("llvmpipe (LLVM 15.0.7, 256 bits)"))).toBe("low");
    expect(tierFor(desktop("Microsoft Basic Render Driver"))).toBe("low");
    expect(tierFor(desktop("NVIDIA GeForce RTX 4090", { maxTexture: 2048 }))).toBe("low");
    expect(tierFor(desktop("Mali-G57", { mobile: true, maxTexture: 4096, memory: 2 }))).toBe("low");
    expect(tierFor(desktop("Adreno (TM) 740", { mobile: true, memory: 8 }))).toBe("medium");
    expect(tierFor(desktop("PowerVR Rogue GE8320", { memory: 2 }))).toBe("low");
    expect(tierFor(desktop("Apple A15 GPU", { mobile: true, memory: 4 }))).toBe("medium");
  });

  it("lets the query override the detected tier", () => {
    expect(qualityFrom("", "medium")).toBe("medium");
    expect(qualityFrom("?quality=high", "low")).toBe("high");
    expect(qualityFrom("?quality=low", "high")).toBe("low");
    expect(qualityFrom("?quality=ultra", "medium")).toBe("medium");
    expect(qualityFrom("")).toBe("high");
  });

  it("renders high at the full Retina pixel ratio", () => {
    expect(QUALITY_PRESETS.high.pixelRatio).toBe(2);
  });
});

describe("smooth shadow filter", () => {
  it("replaces the noise-rotated PCF taps with a fixed tent grid once", () => {
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const before = chunk.split(NOISY_PCF).length - 1;
    const once = smoothPcf(chunk);
    expect(once.split(NOISY_PCF).length - 1).toBe(Math.max(0, before - 1));
    expect(once).toContain(SMOOTH_PCF);
    useSmoothShadows();
    useSmoothShadows();
    expect(THREE.ShaderChunk.shadowmap_pars_fragment.split(SMOOTH_PCF).length - 1).toBe(1);
    const head = THREE.ShaderChunk.shadowmap_pars_fragment.indexOf("SHADOWMAP_TYPE_VSM");
    expect(THREE.ShaderChunk.shadowmap_pars_fragment.slice(0, head)).not.toContain(NOISY_PCF);
  });

  it("keeps every tier's filter radius tight enough for a smooth tent", () => {
    for (const q of ["low", "medium", "high"] as const) expect(QUALITY_PRESETS[q].shadowRadius * PCF_STEP).toBeLessThanOrEqual(1.5);
  });
});

describe("star layer", () => {
  it("is sparse, dim, deterministic and on brand", () => {
    const a = starField();
    expect(starField()).toEqual(a);
    expect(a.length).toBe(STARS.near + STARS.far);
    expect(a.length / (STARS.tile * STARS.tile)).toBeLessThan(1 / 4000);
    const palette = new Set<string>([STARS.white, ...STARS.tints]);
    for (const s of a) {
      expect(s.a).toBeLessThanOrEqual(STARS.maxAlpha);
      expect(s.r).toBeLessThan(1.5);
      expect(palette.has(s.color)).toBe(true);
      expect(s.x).toBeGreaterThanOrEqual(0);
      expect(s.x).toBeLessThan(STARS.tile);
    }
    expect([STARS.white, ...STARS.tints].every((c) => (Object.values(BRAND) as string[]).includes(c))).toBe(true);
    expect(a.filter((s) => s.glow).length).toBeLessThan(a.length * 0.05);
  });
});

describe("lighter geometry", () => {
  it("cuts every round part to at most eight facets a turn, and keeps a smaller count that was asked for", () => {
    expect(facets(24)).toBe(8);
    expect(facets(64)).toBe(8);
    expect(facets(6)).toBe(6);
    expect(facets(32, Math.PI)).toBe(4);
    expect(facets(3, Math.PI)).toBe(3);
    expect(facets(40, Math.PI / 2)).toBe(2);
  });

  it("drops bevels too small to see", () => {
    expect(bevelSize(0.01, 0.01, 0.01)).toBe(0);
    expect(bevelSize(0.2, 0.2, 0.2)).toBeGreaterThan(0.01);
    expect(bevelSize(1, 1, 1, 0.001)).toBe(0);
  });

  it("hides tiny props at house zoom without fighting the occlusion fade", () => {
    const b = buildBatches(pieces());
    expect(b.detailInstances()).toBeGreaterThan(100);
    const shown = () => {
      let n = 0;
      for (const m of b.group.children as THREE.BatchedMesh[]) {
        const info = (m as unknown as { _instanceInfo: unknown[] })._instanceInfo;
        for (let i = 0; i < info.length; i++) if (m.getVisibleAt(i)) n++;
      }
      return n;
    };
    const all = shown();
    expect(all).toBe(b.stats.instances);
    b.setDetail(false);
    expect(shown()).toBe(all - b.detailInstances());
    const owner = b.owners()[0];
    b.setHidden(owner, true);
    const hidden = shown();
    expect(hidden).toBeLessThan(all - b.detailInstances());
    b.setHidden(owner, false);
    expect(shown()).toBe(all - b.detailInstances());
    b.setHidden(owner, true);
    b.setDetail(true);
    expect(shown()).toBeLessThan(all);
    b.setHidden(owner, false);
    expect(shown()).toBe(all);
    expect(DETAIL.width).toBeGreaterThan(FOLLOW_WIDTH);
  });
});
