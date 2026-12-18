import { fileUrl, remoteLink } from "./core";

export function onPhone(): boolean {
  return remoteLink() !== null;
}

export function pickFiles(options: { accept?: string; multiple?: boolean } = {}): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = options.multiple ?? false;
    if (options.accept) input.accept = options.accept;
    input.style.display = "none";
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish(Array.from(input.files ?? [])));
    input.addEventListener("cancel", () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

export async function stageFiles(files: File[]): Promise<string[]> {
  const link = remoteLink();
  if (!link) return [];
  const paths: string[] = [];
  for (const file of files) paths.push(await link.stage(file, file.name));
  return paths;
}

export async function pickAndStage(options: { accept?: string; multiple?: boolean } = {}): Promise<string[]> {
  return stageFiles(await pickFiles(options));
}

export async function downloadPath(path: string | null): Promise<string | null> {
  if (!path) return null;
  const response = await fetch(fileUrl(path));
  if (!response.ok) throw new Error(String(response.status));
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = path.split(/[\\/]/).pop() ?? "file";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return path;
}
