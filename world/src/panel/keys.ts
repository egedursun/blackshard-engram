export function isMac(nav: { platform?: string; userAgent?: string } | undefined = globalThis.navigator): boolean {
  return /Mac|iPhone|iPad/.test(nav?.platform ?? "") || /Mac OS X/.test(nav?.userAgent ?? "");
}

export function modKey(mac = isMac()): string {
  return mac ? "⌘" : "Ctrl";
}

export function shiftKey(mac = isMac()): string {
  return mac ? "⇧" : "Shift";
}

export type Platform = "mac" | "windows" | "linux";

export function platformOf(nav: { platform?: string; userAgent?: string } | undefined = globalThis.navigator): Platform {
  if (isMac(nav)) return "mac";
  return /Win/.test(nav?.platform ?? "") || /Windows/.test(nav?.userAgent ?? "") ? "windows" : "linux";
}
