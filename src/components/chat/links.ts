import { api } from "@/lib/api";

const SAFE_PROTOCOLS = ["http:", "https:", "mailto:"];

export function safeHref(href: string | null | undefined, protocols: string[] = SAFE_PROTOCOLS): string | null {
  if (!href) return null;
  try {
    const url = new URL(href.trim());
    if (!protocols.includes(url.protocol)) return null;
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.hostname) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function openSafe(href: string | null | undefined, protocols?: string[]): void {
  const target = safeHref(href, protocols);
  if (target) void api.openExternal(target).catch(() => undefined);
}

export const WEB_ONLY = ["http:", "https:"];
