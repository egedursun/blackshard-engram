import { t } from "@/i18n";
import { isRemote } from "@/lib/preview-flag";

export type Platform = "macos" | "windows" | "linux";

function detect(): Platform {
  if (typeof navigator === "undefined") return "macos";
  const source = `${navigator.userAgent} ${navigator.platform ?? ""}`;
  if (/Mac|iPhone|iPad/i.test(source)) return "macos";
  if (/Win/i.test(source)) return "windows";
  return "linux";
}

export const platform: Platform = detect();

export function deviceKind(): string {
  if (typeof navigator === "undefined") return "Linux";
  const ua = navigator.userAgent;
  if (/iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  return "Linux";
}

export function shortcutLabel(key: string): string {
  return platform === "macos" ? `⌘${key}` : `Ctrl+${key}`;
}

export function microphoneDeniedMessage(): string {
  if (isRemote) return t.ui.mic.deniedPhone;
  switch (platform) {
    case "macos":
      return t.ui.mic.deniedMac;
    case "windows":
      return t.ui.mic.deniedWindows;
    default:
      return t.ui.mic.deniedOther;
  }
}
