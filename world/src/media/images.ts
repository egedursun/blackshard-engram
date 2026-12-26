export const IMAGE_EDGE_PX = 1568;
export const IMAGE_QUALITY = 0.9;
export const HEAD_BYTES = 32;
export const DECODE_MS = 20_000;
export const JPEG_MATTE = "#ffffff";

const SHOWN = ["image/png", "image/jpeg", "image/gif", "image/webp"];
const HEIF_BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];
const AVIF_BRANDS = ["avif", "avis"];
const IMAGE_NAME = /\.(png|jpe?g|gif|webp|heic|heif|avif|tiff?|bmp)$/i;

export type ImageWindow = { document: Document; URL: typeof URL; createImageBitmap?: Window["createImageBitmap"]; Image?: typeof Image };

function ascii(head: Uint8Array, at: number, text: string): boolean {
  return [...text].every((ch, i) => head[at + i] === ch.charCodeAt(0));
}

function bytes(head: Uint8Array, at: number, values: number[]): boolean {
  return values.every((v, i) => head[at + i] === v);
}

export function sniff(head: Uint8Array): string | null {
  if (bytes(head, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (bytes(head, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (ascii(head, 0, "GIF87a") || ascii(head, 0, "GIF89a")) return "image/gif";
  if (ascii(head, 0, "RIFF") && ascii(head, 8, "WEBP")) return "image/webp";
  if (bytes(head, 0, [0x49, 0x49, 0x2a, 0x00]) || bytes(head, 0, [0x4d, 0x4d, 0x00, 0x2a])) return "image/tiff";
  if (ascii(head, 0, "BM") && [12, 40, 52, 56, 64, 108, 124].includes(head[14] | (head[15] << 8))) return "image/bmp";
  if (ascii(head, 4, "ftyp")) {
    const brands = [8, 16, 20, 24, 28].map((at) => String.fromCharCode(...head.slice(at, at + 4)));
    if (brands.some((b) => AVIF_BRANDS.includes(b))) return "image/avif";
    if (brands.some((b) => HEIF_BRANDS.includes(b))) return "image/heic";
  }
  return null;
}

export function shownImage(mime: string): boolean {
  return SHOWN.includes(mime);
}

export function looksLikeImage(file: File): boolean {
  return file.type.startsWith("image/") || IMAGE_NAME.test(file.name);
}

function retyped(file: File, mime: string): File {
  return file.type === mime ? file : new File([file], file.name, { type: mime, lastModified: file.lastModified });
}

export function jpegName(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, "");
  return `${base || "image"}.jpg`;
}

type Drawable = { source: CanvasImageSource; width: number; height: number; done: () => void };

async function viaBitmap(win: ImageWindow, file: File): Promise<Drawable | null> {
  if (typeof win.createImageBitmap !== "function") return null;
  try {
    const bitmap = await win.createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
  } catch {
    return null;
  }
}

async function viaElement(win: ImageWindow, file: File): Promise<Drawable | null> {
  const Ctor = win.Image;
  if (typeof Ctor !== "function" || typeof win.URL?.createObjectURL !== "function") return null;
  const url = win.URL.createObjectURL(file);
  const img = new Ctor();
  try {
    await new Promise<void>((ok, fail) => {
      const timer = setTimeout(() => fail(new Error("slow")), DECODE_MS);
      img.onload = () => {
        clearTimeout(timer);
        ok();
      };
      img.onerror = () => {
        clearTimeout(timer);
        fail(new Error("decode"));
      };
      img.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty");
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => win.URL.revokeObjectURL(url) };
  } catch {
    win.URL.revokeObjectURL(url);
    return null;
  }
}

async function decoded(win: ImageWindow, file: File): Promise<Drawable | null> {
  return (await viaBitmap(win, file)) ?? (await viaElement(win, file));
}

function encoded(win: ImageWindow, drawn: Drawable, edge: number): Promise<Blob | null> {
  const scale = Math.min(1, edge / Math.max(drawn.width, drawn.height));
  const width = Math.max(1, Math.round(drawn.width * scale));
  const height = Math.max(1, Math.round(drawn.height * scale));
  const canvas = win.document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx || typeof canvas.toBlob !== "function") return Promise.resolve(null);
  ctx.fillStyle = JPEG_MATTE;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(drawn.source, 0, 0, width, height);
  return new Promise((ok) => canvas.toBlob((blob) => ok(blob), "image/jpeg", IMAGE_QUALITY));
}

export async function prepared(win: ImageWindow, file: File, edge = IMAGE_EDGE_PX): Promise<File> {
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
  } catch {
    return file;
  }
  const kind = sniff(head) ?? (looksLikeImage(file) && !shownImage(file.type) ? file.type || "image/unknown" : null);
  if (!kind) return file;
  if (kind === "image/gif") return retyped(file, kind);
  const drawn = await decoded(win, file);
  if (!drawn) return shownImage(kind) ? retyped(file, kind) : file;
  try {
    if (shownImage(kind) && Math.max(drawn.width, drawn.height) <= edge) return retyped(file, kind);
    const blob = await encoded(win, drawn, edge);
    if (!blob || !blob.size) return shownImage(kind) ? retyped(file, kind) : file;
    return new File([blob], jpegName(file.name), { type: "image/jpeg", lastModified: file.lastModified });
  } finally {
    drawn.done();
  }
}
