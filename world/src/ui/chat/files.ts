export type FileKind = "image" | "audio" | "document";

export type FileRef = { file_id: string; url: string; kind: FileKind; name: string; mime: string; size: number };

export const FILES_ROUTE = "/api/files/";

export function fileOf(url: string, files: readonly FileRef[]): FileRef | null {
  if (!url.startsWith(FILES_ROUTE)) return null;
  const id = url.slice(FILES_ROUTE.length);
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  return files.find((f) => f.file_id === id) ?? { file_id: id, url, kind: "document", name: id, mime: "application/octet-stream", size: 0 };
}

export function safeLink(url: string | null | undefined): string | null {
  const u = (url ?? "").trim();
  if (u.startsWith(FILES_ROUTE)) return fileOf(u, []) ? u : null;
  if (/^https?:\/\/[^\s<>"'`]+$/i.test(u)) {
    try {
      return new URL(u).hostname ? u : null;
    } catch {
      return null;
    }
  }
  if (/^mailto:[^\s<>"'`]+$/i.test(u)) return u;
  return null;
}

export function filesOf(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  const files = [...(data.files ?? [])];
  if (files.length) return files;
  return [...(data.items ?? [])].filter((i) => i.kind === "file").map((i) => i.getAsFile()).filter((f): f is File => f !== null);
}
