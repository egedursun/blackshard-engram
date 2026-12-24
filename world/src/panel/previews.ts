const previews = new Map<number, string>();

export const PREVIEWS_KEPT = 24;

function revokeUrl(url: string): void {
  try {
    URL.revokeObjectURL(url);
  } catch {
    return;
  }
}

export function rememberPreview(id: number, url: string): void {
  previews.delete(id);
  previews.set(id, url);
  while (previews.size > PREVIEWS_KEPT) {
    const [oldest, old] = previews.entries().next().value as [number, string];
    previews.delete(oldest);
    revokeUrl(old);
  }
}

export function forgetPreviews(): void {
  for (const url of previews.values()) revokeUrl(url);
  previews.clear();
}

export function previewOfSent(id: number): string | undefined {
  return previews.get(id);
}
