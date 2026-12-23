import type { Quality } from "./theme";

export type GpuHints = {
  renderer: string | null;
  maxTexture: number;
  memory: number | null;
  cores: number | null;
  mobile: boolean;
};

export const SOFTWARE = /swiftshader|llvmpipe|softpipe|lavapipe|software|microsoft basic render|mesa offscreen/i;
export const MOBILE_GPU = /mali|adreno|powervr|apple a\d|videocore|tegra/i;
export const WEAK_DESKTOP = /intel.*\b(hd|uhd) graphics|intel.*\bgma\b|radeon.*\b(r[2-7]|vega [3-8])\b|geforce (gt|mx)\s?\d/i;
export const HIGH_TEXTURE = 8192;

export function tierFor(h: GpuHints): Quality {
  const r = h.renderer ?? "";
  if (SOFTWARE.test(r) || h.maxTexture < 4096) return "low";
  if (h.mobile || MOBILE_GPU.test(r)) return h.maxTexture >= HIGH_TEXTURE && (h.memory ?? 4) >= 4 ? "medium" : "low";
  if ((h.memory !== null && h.memory < 4) || (h.cores !== null && h.cores < 4)) return "medium";
  if (WEAK_DESKTOP.test(r) || h.maxTexture < HIGH_TEXTURE) return "medium";
  return "high";
}

export function readGpu(): GpuHints {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  const mobile = nav.userAgentData?.mobile ?? /android|iphone|ipad|ipod|mobile/i.test(nav.userAgent);
  const hints: GpuHints = { renderer: null, maxTexture: HIGH_TEXTURE, memory: nav.deviceMemory ?? null, cores: nav.hardwareConcurrency || null, mobile };
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2");
  if (!gl) return { ...hints, maxTexture: 0 };
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  hints.renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "") || null;
  hints.maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return hints;
}

export function detectQuality(): Quality {
  try {
    return tierFor(readGpu());
  } catch {
    return "medium";
  }
}
