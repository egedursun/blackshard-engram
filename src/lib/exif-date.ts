function readAscii(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length && offset + i < view.byteLength; i++) {
    const code = view.getUint8(offset + i);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function findTag(view: DataView, ifd: number, little: boolean, tag: number): number | null {
  if (ifd + 2 > view.byteLength) return null;
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > view.byteLength) return null;
    if (view.getUint16(entry, little) === tag) return entry;
  }
  return null;
}

function asciiValue(view: DataView, tiff: number, entry: number, little: boolean): string {
  const length = view.getUint32(entry + 4, little);
  const offset = length > 4 ? tiff + view.getUint32(entry + 8, little) : entry + 8;
  return readAscii(view, offset, length);
}

function toIsoDate(value: string): string | null {
  const match = /^(\d{4}):(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) return null;
  if (Number(y) < 1900 || date.getTime() > Date.now() + 86_400_000) return null;
  return `${y}-${m}-${d}`;
}

export async function readExifDate(file: Blob): Promise<string | null> {
  if (file.type && file.type !== "image/jpeg") return null;
  try {
    const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
    if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
    let offset = 2;
    while (offset + 4 <= view.byteLength) {
      const marker = view.getUint16(offset);
      const size = view.getUint16(offset + 2);
      if (marker === 0xffe1 && readAscii(view, offset + 4, 4) === "Exif") {
        const tiff = offset + 10;
        const little = view.getUint16(tiff) === 0x4949;
        const ifd0 = tiff + view.getUint32(tiff + 4, little);
        const exifPointer = findTag(view, ifd0, little, 0x8769);
        if (exifPointer !== null) {
          const exifIfd = tiff + view.getUint32(exifPointer + 8, little);
          for (const tag of [0x9003, 0x9004]) {
            const entry = findTag(view, exifIfd, little, tag);
            const date = entry !== null ? toIsoDate(asciiValue(view, tiff, entry, little)) : null;
            if (date) return date;
          }
        }
        const fallback = findTag(view, ifd0, little, 0x0132);
        return fallback !== null ? toIsoDate(asciiValue(view, tiff, fallback, little)) : null;
      }
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      offset += 2 + size;
    }
  } catch {
    return null;
  }
  return null;
}
