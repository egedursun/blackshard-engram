import { vi } from "vitest";

export interface DrawnText {
  text: string;
  x: number;
  y: number;
  font: string;
  align: string;
}

export interface FakeContext {
  texts: DrawnText[];
  images: unknown[];
  calls: string[];
}

export function installCanvas(options: { alpha?: (x: number, y: number, w: number, h: number) => number; blob?: Blob | null } = {}): { contexts: FakeContext[] } {
  const contexts: FakeContext[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    const canvas = this;
    const record: FakeContext = { texts: [], images: [], calls: [] };
    contexts.push(record);
    const state: Record<string, unknown> = { font: "10px sans-serif", textAlign: "left", letterSpacing: "0px" };
    const gradient = () => ({ addColorStop: () => undefined });
    const methods: Record<string, (...args: never[]) => unknown> = {
      fillText: (text: string, x: number, y: number) => {
        record.texts.push({ text, x, y, font: String(state.font), align: String(state.textAlign) });
      },
      measureText: (text: string) => {
        const size = Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10);
        return { width: [...text].length * size * 0.55 };
      },
      drawImage: (img: unknown) => {
        record.images.push(img);
      },
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        const data = new Uint8ClampedArray(w * h * 4);
        for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) data[(py * w + px) * 4 + 3] = options.alpha?.(px, py, w, h) ?? 255;
        return { data, width: w, height: h };
      },
      createLinearGradient: gradient,
      createRadialGradient: gradient,
    };
    return new Proxy(
      {},
      {
        get(_, key: string) {
          if (key === "canvas") return canvas;
          if (key in methods) return methods[key];
          if (key in state) return state[key];
          return (...args: unknown[]) => {
            record.calls.push(key);
            return args.length ? undefined : undefined;
          };
        },
        set(_, key: string, value) {
          state[key] = value;
          return true;
        },
      },
    ) as unknown as RenderingContext;
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (callback: BlobCallback) {
    callback(options.blob === undefined ? new Blob(["png"], { type: "image/png" }) : options.blob);
  });
  return { contexts };
}
