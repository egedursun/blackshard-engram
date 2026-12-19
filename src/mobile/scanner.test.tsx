import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";

const qr = vi.hoisted(() => ({ result: null as null | { data: string } }));
vi.mock("jsqr", () => ({ default: vi.fn(() => qr.result) }));

const { Scanner } = await import("./scanner");

function camera(get: () => Promise<unknown>) {
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: vi.fn(get) }, configurable: true });
}

beforeEach(() => {
  setDeviceLanguage("en");
  qr.result = null;
  Object.defineProperty(HTMLMediaElement.prototype, "play", { value: vi.fn(async () => undefined), configurable: true });
  Object.defineProperty(HTMLMediaElement.prototype, "readyState", { get: () => 4, configurable: true });
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { get: () => 1440, configurable: true });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { get: () => 1080, configurable: true });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn(), getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(4), width: w, height: h }) } as never);
});

describe("the pairing code scanner", () => {
  test("it reads codes from the back camera and stops the camera when closed", async () => {
    const stop = vi.fn();
    camera(async () => ({ getTracks: () => [{ stop }] }));
    const onCode = vi.fn();
    const onCancel = vi.fn();
    const { unmount } = render(<Scanner message={null} onCode={onCode} onCancel={onCancel} />);
    expect(screen.getByRole("status")).toHaveTextContent(t.mobile.phone.scannerHint);
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: "environment" } }, audio: false });
    qr.result = { data: "#p=abc" };
    await waitFor(() => expect(onCode).toHaveBeenCalledWith("#p=abc"));
    await userEvent.click(screen.getByRole("button", { name: t.mobile.phone.cancel }));
    expect(onCancel).toHaveBeenCalled();
    unmount();
    expect(stop).toHaveBeenCalled();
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
