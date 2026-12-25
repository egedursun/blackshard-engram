import { act, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { IMAGE_EDGE_PX, jpegName, prepared, sniff, type ImageWindow } from "../../src/panel/images";
import { RECEIVED_IMAGE, SENT_IMAGE } from "../../src/ui/chat/media";
import { forgetPreviews } from "../../src/panel/previews";
import { msg, rig, settle, snapshot } from "./rig";

const BLACKSHARD = import.meta.glob<string>(["../../../src/pages/chat/message-row.tsx", "../../../src/pages/chat/talk/talk-parts.tsx"], { query: "?raw", import: "default", eager: true });
const bsRow = BLACKSHARD["../../../src/pages/chat/message-row.tsx"];
const bsTalk = BLACKSHARD["../../../src/pages/chat/talk/talk-parts.tsx"];

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const head = (...parts: (number[] | string)[]) => {
  const out: number[] = [];
  for (const p of parts) out.push(...(typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p));
  while (out.length < 32) out.push(0);
  return new Uint8Array(out);
};
const file = (bytes: Uint8Array<ArrayBuffer>, name: string, type: string) => new File([bytes], name, { type });

function fakeWindow(size: { width: number; height: number } | null) {
  const drawn: number[][] = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ fillStyle: "", fillRect: () => undefined, drawImage: (_s: unknown, _x: number, _y: number, w: number, h: number) => drawn.push([w, h]) }),
    toBlob: (done: (b: Blob) => void, type: string) => done(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2])], { type })),
  };
  const win: ImageWindow = {
    document: { createElement: () => canvas } as unknown as Document,
    URL,
    createImageBitmap: (async () => {
      if (!size) throw new Error("unsupported");
      return { ...size, close: () => undefined };
    }) as unknown as Window["createImageBitmap"],
  };
  return { win, drawn };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("images are recognised by their bytes, the way BlackShard does it", () => {
  it("names every picture format a Mac or a phone hands over", () => {
    expect(sniff(head(PNG))).toBe("image/png");
    expect(sniff(head([0xff, 0xd8, 0xff, 0xe1]))).toBe("image/jpeg");
    expect(sniff(head("GIF89a"))).toBe("image/gif");
    expect(sniff(head("RIFF", [0, 0, 0, 0], "WEBPVP8 "))).toBe("image/webp");
    expect(sniff(head([0x49, 0x49, 0x2a, 0x00]))).toBe("image/tiff");
    expect(sniff(head([0x4d, 0x4d, 0x00, 0x2a]))).toBe("image/tiff");
    expect(sniff(head("BM", [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 40, 0]))).toBe("image/bmp");
    expect(sniff(head([0, 0, 0, 0x18], "ftypheic"))).toBe("image/heic");
    expect(sniff(head([0, 0, 0, 0x18], "ftypmif1", [0, 0, 0, 0], "mif1heic"))).toBe("image/heic");
    expect(sniff(head([0, 0, 0, 0x1c], "ftypavif"))).toBe("image/avif");
    expect(sniff(head("%PDF-1.7"))).toBeNull();
    expect(sniff(head("BM is not a bitmap"))).toBeNull();
    expect(jpegName("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
    expect(jpegName(".heic")).toBe("image.jpg");
  });

  it("re-encodes a HEIC photo as a JPEG no wider than BlackShard's edge", async () => {
    const { win, drawn } = fakeWindow({ width: 4032, height: 3024 });
    const out = await prepared(win, file(head([0, 0, 0, 0x18], "ftypheic"), "IMG_0001.HEIC", "image/heic"));
    expect(out.type).toBe("image/jpeg");
    expect(out.name).toBe("IMG_0001.jpg");
    expect(drawn).toEqual([[IMAGE_EDGE_PX, Math.round((3024 * IMAGE_EDGE_PX) / 4032)]]);
  });

  it("re-encodes a TIFF paste even when it is small, so it can show", async () => {
    const { win } = fakeWindow({ width: 400, height: 300 });
    const out = await prepared(win, file(head([0x49, 0x49, 0x2a, 0x00]), "image.tiff", "image/tiff"));
    expect(out.type).toBe("image/jpeg");
  });

  it("downscales a 4K screenshot and keeps a small PNG as it is, typed by its bytes", async () => {
    const big = fakeWindow({ width: 3840, height: 2160 });
    const shot = await prepared(big.win, file(head(PNG), "Screenshot.png", "image/png"));
    expect(shot.type).toBe("image/jpeg");
    expect(big.drawn[0][0]).toBe(IMAGE_EDGE_PX);
    const small = fakeWindow({ width: 800, height: 600 });
    const typed = await prepared(small.win, file(head(PNG), "ekran", ""));
    expect(typed.type).toBe("image/png");
    expect(typed.name).toBe("ekran");
    expect(small.drawn).toEqual([]);
  });

  it("leaves a file the browser can't decode as it was, and leaves documents alone", async () => {
    const { win } = fakeWindow(null);
    const heic = file(head([0, 0, 0, 0x18], "ftypheic"), "foto.heic", "image/heic");
    expect(await prepared(win, heic)).toBe(heic);
    const pdf = file(head("%PDF-1.7"), "kira.pdf", "application/pdf");
    expect(await prepared(win, pdf)).toBe(pdf);
  });
});

describe("a sent image shows in the bubble", () => {
  it("live from the preview, then after a reload from the history, at BlackShard's thumbnail size", async () => {
    vi.stubGlobal("createImageBitmap", async () => ({ width: 640, height: 480, close: () => undefined }));
    const preview = "blob:http://world.test/onizleme";
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue(preview);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    await act(() => r.c.select(1));
    await settle();
    r.api.upload.mockImplementationOnce(async (f: File) => ({ attachment_id: 41, name: f.name, mime: f.type, size: f.size, chars: null }));
    const pasted = new DataTransfer();
    pasted.items.add(file(head(PNG), "image.png", ""));
    await act(async () => {
      fireEvent.paste(r.$("[data-composer] textarea")!, { clipboardData: pasted });
    });
    await settle();
    expect(r.api.upload).toHaveBeenCalledTimes(1);
    expect((r.api.upload.mock.calls[0][0] as File).type).toBe("image/png");
    expect(created).toHaveBeenCalled();
    fireEvent.change(r.$("[data-composer] textarea")!, { target: { value: "Bu resme bak" } });
    await act(async () => {
      fireEvent.click(r.$('[data-action="send"]')!);
    });
    expect(r.sent).toContainEqual(expect.objectContaining({ type: "send", text: "Bu resme bak", attachments: [41] }));
    const sentImage = { attachment_id: 41, name: "image.png", mime: "image/png", size: 32, chars: null };
    r.push({ type: "message", ...msg({ message_id: 90, seq: 9, role: "person", text: "Bu resme bak", attachments: [sentImage] }) });
    await settle();
    const live = r.$('li[data-id="90"] [data-sent-file="image"] img')!;
    expect(live.getAttribute("src")).toBe(preview);
    expect(live.className).toContain("h-28");
    act(() => {
      r.mounted.controller.dispose();
      r.mounted.root.unmount();
    });
    forgetPreviews();
    expect(document.querySelector('li[data-id="90"]')).toBeNull();

    const again = await rig({ messages: [msg({ message_id: 90, seq: 9, role: "person", text: "Bu resme bak", attachments: [sentImage] })] });
    again.push(snapshot());
    await act(() => again.c.select(1));
    await settle();
    const kept = again.$('li[data-id="90"] [data-sent-file="image"] img')!;
    expect(kept.getAttribute("src")).toBe("/api/attachments/41");
    expect(kept.getAttribute("alt")).toBe("image.png");
  });

  it("uses BlackShard's sent and received image sizes and the sent row layout", () => {
    expect(bsRow).toContain(`imageClassName="${SENT_IMAGE}"`);
    expect(bsRow).toContain('<div className="flex max-w-[80%] flex-wrap justify-end gap-2">');
    expect(bsTalk).toContain(`imageClassName="${RECEIVED_IMAGE}"`);
  });

  it("a drop that carries no readable file says so instead of doing nothing", async () => {
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    await act(() => r.c.select(1));
    await settle();
    const section = r.$("[data-composer]")!.closest("section")!;
    const empty = { types: ["Files"], files: [], items: [] } as unknown as DataTransfer;
    await act(async () => {
      fireEvent.drop(section, { dataTransfer: empty });
    });
    expect(r.c.ui.toasts.map((t) => t.title)).toContain("Bırakılan öğe okunamadı. Dosyayı bir klasörden sürükle ya da ataç düğmesiyle seç.");
    expect(r.api.upload).not.toHaveBeenCalled();
  });

  it("an image the browser can't open goes as a file and the panel says why", async () => {
    vi.stubGlobal("createImageBitmap", async () => {
      throw new Error("unsupported");
    });
    const r = await rig();
    r.push(snapshot({ limits: { attachments_max: 5, attachments_total_bytes: 10_000_000 } }));
    await act(() => r.c.select(1));
    await settle();
    const proto = Object.getPrototypeOf(document.createElement("img")) as { src: string };
    const setter = Object.getOwnPropertyDescriptor(proto, "src")!;
    Object.defineProperty(proto, "src", {
      configurable: true,
      set(this: HTMLImageElement) {
        setTimeout(() => this.onerror?.(new Event("error")), 0);
      },
      get: setter.get,
    });
    try {
      await act(() => r.c.attach([file(head([0, 0, 0, 0x18], "ftypheic"), "foto.heic", "image/heic")]));
      await settle();
    } finally {
      Object.defineProperty(proto, "src", setter);
    }
    expect(r.c.ui.toasts.map((t) => t.title)).toContain("Bu görsel açılamadı; dosya olarak eklendi.");
    expect((r.api.upload.mock.calls[0][0] as File).name).toBe("foto.heic");
  });
});
