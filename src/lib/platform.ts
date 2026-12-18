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
