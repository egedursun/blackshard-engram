import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";

const qr = vi.hoisted(() => ({ result: null as null | string, frames: [] as { width: number; height: number }[] }));
vi.mock("./qr-decode", async (original) => ({
  ...(await original<typeof import("./qr-decode")>()),
  bestDecode: async () => async (frame: { width: number; height: number }) => {
    qr.frames.push({ width: frame.width, height: frame.height });
    return qr.result;
  },
}));

const { Scanner } = await import("./scanner");
const { CAMERA } = await import("./qr-decode");

interface FakeTrack {
  stop: () => void;
  getCapabilities: () => Record<string, unknown>;
  applyConstraints: (c: unknown) => Promise<void>;
}

function camera(get: () => Promise<unknown>) {
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: vi.fn(get) }, configurable: true });
}

function track(capabilities: Record<string, unknown> = {}): FakeTrack {
  return { stop: vi.fn(), getCapabilities: () => capabilities, applyConstraints: vi.fn(async () => undefined) };
}

function streamOf(one: FakeTrack) {
  return { getTracks: () => [one], getVideoTracks: () => [one] };
}

const drawn: number[][] = [];

beforeEach(() => {
  setDeviceLanguage("en");
  qr.result = null;
  qr.frames = [];
  drawn.length = 0;
  Object.defineProperty(HTMLMediaElement.prototype, "play", { value: vi.fn(async () => undefined), configurable: true });
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", { get: () => 4, configurable: true });
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { get: () => 1920, configurable: true });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { get: () => 1080, configurable: true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn((...args: unknown[]) => drawn.push(args.slice(1) as number[])),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4), width: w, height: h }),
  } as never);
});

describe("the pairing code scanner", () => {
  test("it asks the back camera for full HD and reads full-resolution frames, then stops the camera when closed", async () => {
    const one = track();
    camera(async () => streamOf(one));
    const onCode = vi.fn();
    const onCancel = vi.fn();
    const { unmount } = render(<Scanner message={null} onCode={onCode} onCancel={onCancel} />);
    expect(screen.getByRole("status")).toHaveTextContent(t.mobile.phone.scannerHint);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ video: CAMERA, audio: false });
    expect(CAMERA).toMatchObject({ facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } });
    await waitFor(() => expect(qr.frames.length).toBeGreaterThanOrEqual(3));
    expect(drawn.some(([, , w, h]) => w === 1920 && h === 1080), "every few frames the whole picture is read").toBe(true);
    expect(qr.frames.every((f) => Math.max(f.width, f.height) >= 720), "never shrunk to a small picture").toBe(true);
    qr.result = "#2123";
    await waitFor(() => expect(onCode).toHaveBeenCalledWith("#2123"));
    expect(screen.queryByRole("button", { name: t.mobile.phone.torchOn })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: t.mobile.phone.cancel }));
    expect(onCancel).toHaveBeenCalled();
    unmount();
    expect(one.stop).toHaveBeenCalled();
  });

  test("a camera with a light offers it and keeps focusing by itself", async () => {
    const one = track({ torch: true, focusMode: ["manual", "continuous"] });
    camera(async () => streamOf(one));
    render(<Scanner message={null} onCode={() => undefined} onCancel={() => undefined} />);
    const on = await screen.findByRole("button", { name: t.mobile.phone.torchOn });
    expect(one.applyConstraints).toHaveBeenCalledWith({ advanced: [{ focusMode: "continuous" }] });
    await userEvent.click(on);
    expect(one.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ torch: true }] });
    const off = await screen.findByRole("button", { name: t.mobile.phone.torchOff });
    expect(off).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(off);
    expect(one.applyConstraints).toHaveBeenLastCalledWith({ advanced: [{ torch: false }] });
    expect(await screen.findByRole("button", { name: t.mobile.phone.torchOn })).toBeInTheDocument();
  });

  test("a message from the phone replaces the hint", () => {
    camera(() => new Promise(() => undefined));
    render(<Scanner message="Not a code" onCode={() => undefined} onCancel={() => undefined} />);
    expect(screen.getByRole("status")).toHaveTextContent("Not a code");
  });

  test("a missing or refused camera is explained", async () => {
    camera(async () => {
      throw new DOMException("no", "NotAllowedError");
    });
    const { unmount } = render(<Scanner message={null} onCode={() => undefined} onCancel={() => undefined} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.mobile.phone.cameraDenied);
    unmount();
    camera(async () => {
      throw new DOMException("no", "NotFoundError");
    });
    const second = render(<Scanner message={null} onCode={() => undefined} onCancel={() => undefined} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.mobile.phone.cameraMissing);
    second.unmount();
    Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
    setDeviceLanguage("tr");
    render(<Scanner message={null} onCode={() => undefined} onCancel={() => undefined} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(t.mobile.phone.cameraMissing);
  });
});
