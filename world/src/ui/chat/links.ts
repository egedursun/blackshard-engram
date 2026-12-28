import { api } from "./blackshard/api";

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

export async function openSafe(href: string | null | undefined, protocols?: string[]): Promise<boolean> {
  const target = safeHref(href, protocols);
  if (!target) return false;
  try {
    await api.openExternal(target);
    return true;
  } catch {
    return false;
  }
}

export const WEB_ONLY = ["http:", "https:"];
