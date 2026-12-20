import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emit } from "@tauri-apps/api/event";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { FaceClone, FaceStatus } from "@/lib/api";
import { registerCloneJobHandlers, resetCloneJobs } from "@/lib/clone-jobs";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { FaceAvatar } from "@/components/face-avatar";
import { assess } from "@/components/face-photo-checks";
import { FacePage } from "@/pages/face-page";

const renderer = vi.hoisted(() => ({
  mode: "ok" as "ok" | "empty" | "throw",
  disposed: 0,
  viewer: null as null | Record<string, unknown>,
}));

vi.mock("gaussian-splat-renderer-for-lam", () => ({
  GaussianSplatRenderer: {
    getInstance: async (container: HTMLElement, _url: string, options: { loadProgress: (p: number) => void }) => {
      if (renderer.mode === "throw") throw new Error("WebGL is not available");
      if (renderer.mode === "empty") {
        console.error("splat download failed");
        return undefined;
      }
      container.appendChild(document.createElement("canvas"));
      options.loadProgress(0.4);
      const vec = () => ({ set: vi.fn() });
      const controls = () => ({ target: vec(), update: vi.fn(), stopListenToKeyEvents: vi.fn() });
      renderer.viewer = { camera: { position: vec() }, controls: controls(), perspectiveControls: controls() };
      return { dispose: () => (renderer.disposed += 1), viewer: renderer.viewer };
    },
  },
}));

const READY: FaceStatus = { ready: true, modelsReady: true, runtimeReady: true, installing: false, engineAvailable: true, downloadedBytes: 1, expectedBytes: 1, requiredBytes: 0, freeBytes: 1 };
const CLONE: FaceClone = { sourceKind: "camera", generationMs: 42_000, createdAt: Date.UTC(2026, 0, 5), packagePath: "/data/face/avatar.zip", previewPath: "/data/face/preview.png" };

function Harness({ status = READY, clone: initial = null, profileId }: { status?: FaceStatus | null; clone?: FaceClone | null; profileId: string }) {
  const [clone, setClone] = useState<FaceClone | null>(initial);
  const install = { active: false, progress: null, stats: { bytesPerSecond: null, etaMs: null }, stageStartedAt: null, error: null, stopping: null, start: vi.fn(), pause: vi.fn(), cancel: vi.fn(), dismissError: vi.fn() };
  return <FacePage profileId={profileId} status={status} install={install as never} clone={clone} onCloneChange={setClone} onBusyChange={() => {}} onOpenAccount={() => {}} />;
}

let unregister: () => void = () => {};
let counter = 0;
const nextProfile = () => `profile${(counter += 1)}`;

function stubImage(width: number, height: number, fail = false) {
  Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => width });
  Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", { configurable: true, get: () => height });
  HTMLImageElement.prototype.decode = fail ? () => Promise.reject(new Error("bad")) : () => Promise.resolve();
}

const fakeContext = {
  drawImage: vi.fn(),
  translate: vi.fn(),
  scale: vi.fn(),
  getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 7) * 30) }),
};

beforeAll(() => {
  mockConvertFileSrc("macos");
  Blob.prototype.arrayBuffer ??= function arrayBuffer(this: Blob) {
    return new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(this);
    });
  };
  URL.createObjectURL = () => "blob:photo";
  URL.revokeObjectURL = () => {};
  HTMLCanvasElement.prototype.getContext = (() => fakeContext) as never;
  HTMLCanvasElement.prototype.toBlob = function toBlob(cb: BlobCallback) {
    cb(new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }));
  };
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  Object.defineProperty(HTMLVideoElement.prototype, "videoWidth", { configurable: true, get: () => 1280 });
  Object.defineProperty(HTMLVideoElement.prototype, "videoHeight", { configurable: true, get: () => 720 });
});

function camera(error?: string) {
  const track = { stop: vi.fn(), onended: null as null | (() => void), getSettings: () => ({ deviceId: "cam-1" }) };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: error ? () => Promise.reject(new DOMException("no", error)) : () => Promise.resolve(stream),
      enumerateDevices: () => Promise.resolve([{ kind: "videoinput", deviceId: "cam-1", label: "Front" }, { kind: "videoinput", deviceId: "cam-2", label: "" }]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  });
  return track;
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  renderer.mode = "ok";
  renderer.disposed = 0;
  onCommands({ get_profile_photo: null, cancel_face: null });
});

afterEach(() => {
  unregister();
  resetCloneJobs();
  vi.useRealTimers();
});

describe.each(["en", "tr"] as const)("face page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("an uploaded photo is checked, consented and turned into a face", async () => {
    const user = userEvent.setup();
    stubImage(1024, 1024);
    camera();
    let finish: (clone: FaceClone) => void = () => {};
    onCommand("create_face_clone", () => new Promise<FaceClone>((resolve) => (finish = resolve)));
    const made: FaceClone[] = [];
    unregister = registerCloneJobHandlers({ onSample: () => {}, onFaceCreated: (c) => made.push(c), onBodyCreated: () => {} });
    render(<Harness profileId={nextProfile()} />);
    await user.click(screen.getByRole("radio", { name: t.face.capture.upload }));
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File([new Uint8Array(10)], "me.png", { type: "image/png" }));
    expect(await screen.findByText(t.face.capture.reviewTitle)).toBeInTheDocument();
    const create = screen.getByRole("button", { name: new RegExp(t.face.section.create) });
    expect(create).toBeDisabled();
    await user.click(screen.getByText(t.face.section.consent));
    await user.click(create);
    await waitFor(() => expect(commandCalls("create_face_clone")).toHaveLength(1));
    await act(async () => {
      await emit("face://progress", { job: "avatar", stage: "fit", progress: 0.5 });
    });
    expect(await screen.findByText(t.face.stages.fit ?? t.face.stageFallback)).toBeInTheDocument();
    await act(async () => finish(CLONE));
    expect(made).toEqual([CLONE]);
  });

  test("uploads that are the wrong type, unreadable or too small are refused", async () => {
    const user = userEvent.setup({ applyAccept: false });
    camera();
    render(<Harness profileId={nextProfile()} />);
    await user.click(screen.getByRole("radio", { name: t.face.capture.upload }));
    const input = () => document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input(), new File(["x"], "me.gif", { type: "image/gif" }));
    expect(await screen.findByText(t.face.capture.wrongType)).toBeInTheDocument();
    stubImage(100, 100, true);
    await user.upload(input(), new File(["x"], "me.jpg", { type: "image/jpeg" }));
    expect(await screen.findByText(t.face.capture.openFailed)).toBeInTheDocument();
    stubImage(300, 200);
    fireEvent.drop(input().parentElement!, { dataTransfer: { files: [new File(["x"], "me.webp", { type: "image/webp" })] } });
    expect(await screen.findByText(t.face.capture.tooSmall(300, 200))).toBeInTheDocument();
  });

  test("the camera opens, shoots after the timer and can retake", async () => {
    const user = userEvent.setup();
    camera();
    render(<Harness profileId={nextProfile()} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.capture.openCamera) }));
    expect(await screen.findByText(t.face.capture.framingHint)).toBeInTheDocument();
    expect(await screen.findByRole("combobox", { name: t.face.capture.cameraSelect })).toHaveTextContent(t.face.capture.cameraFallback(2));
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.capture.now) }));
    expect(await screen.findByText(t.face.capture.reviewTitle)).toBeInTheDocument();
    expect(screen.getByText(t.face.capture.meta(1280, 720, true))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.capture.retake) }));
    expect(await screen.findByText(t.face.capture.framingHint)).toBeInTheDocument();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.face.capture.timerShort) }));
    const countdown = () => document.querySelector('[aria-live="assertive"]');
    expect(countdown()).toHaveTextContent("3");
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.face.capture.cancelTimer) }));
    expect(countdown()).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(t.face.capture.timerShort) }));
    for (let i = 0; i < 3; i++) await act(async () => vi.advanceTimersByTime(1000));
    expect(screen.getByText(t.face.capture.reviewTitle)).toBeInTheDocument();
  });

  test.each([
    ["NotFoundError", () => t.face.capture.cameraNotFound],
    ["NotReadableError", () => t.face.capture.cameraBusy],
    ["NotAllowedError", () => t.face.capture.cameraError],
  ])("a camera that fails with %s says why", async (name, message) => {
    const user = userEvent.setup();
    camera(name);
    render(<Harness profileId={nextProfile()} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.capture.openCamera) }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message());
    expect(screen.getByRole("button", { name: new RegExp(t.common.retry) })).toBeInTheDocument();
  });

  test("a lost camera stops the preview", async () => {
    const user = userEvent.setup();
    const track = camera();
    render(<Harness profileId={nextProfile()} />);
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.capture.openCamera) }));
    await screen.findByText(t.face.capture.framingHint);
    act(() => track.onended?.());
    expect(await screen.findByText(t.face.capture.cameraLost)).toBeInTheDocument();
  });

  test("the profile photo can be used directly, or added first", async () => {
    const user = userEvent.setup();
    camera();
    onCommand("get_profile_photo", { path: "/p/photo.jpg", width: 900, height: 900, crop: { x: 0, y: 0, width: 1, height: 1 }, quality: { brightness: 0.1, contrast: 0.2, sharpness: 2 }, source: "upload", updatedAt: 7 });
    onCommand("create_face_clone", CLONE);
    render(<Harness profileId={nextProfile()} />);
    await user.click(screen.getByRole("radio", { name: t.face.capture.profile }));
    expect(await screen.findByText(t.face.capture.profileSource.meta(900, 900))).toBeInTheDocument();
    expect(screen.getByText(t.face.capture.badWarning)).toBeInTheDocument();
    await user.click(screen.getByText(t.face.section.consent));
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.section.create) }));
    await waitFor(() => expect(commandCalls("create_face_clone")).toHaveLength(1));
  });

  test("without a profile photo the page sends you to add one", async () => {
    const user = userEvent.setup();
    camera();
    const opened = vi.fn();
    const install = { active: false, progress: null, stats: { bytesPerSecond: null, etaMs: null }, stageStartedAt: null, error: null, stopping: null, start: vi.fn() };
    render(<FacePage profileId={nextProfile()} status={READY} install={install as never} clone={null} onCloneChange={() => {}} onBusyChange={() => {}} onOpenAccount={opened} />);
    await user.click(screen.getByRole("radio", { name: t.face.capture.profile }));
    await user.click(await screen.findByRole("button", { name: new RegExp(t.face.capture.profileSource.add) }));
    expect(opened).toHaveBeenCalledOnce();
  });

  test("a made face is shown, can be recreated or deleted", async () => {
    const user = userEvent.setup();
    camera();
    onCommand("delete_face_clone", null);
    render(<Harness profileId={nextProfile()} clone={CLONE} />);
    expect(screen.getByText(new RegExp(t.face.section.fromCamera))).toBeInTheDocument();
    expect(screen.getByAltText(t.face.section.usedPhotoAlt)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.section.recreate) }));
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.section.cancel) }));
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.delete) }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.face.confirm.delete }));
    await waitFor(() => expect(commandCalls("delete_face_clone")).toHaveLength(1));
    expect(await screen.findByRole("radio", { name: t.face.capture.camera })).toBeInTheDocument();
  });

  test("a failed creation is shown on the panel and can be dismissed", async () => {
    const user = userEvent.setup();
    camera();
    onCommand("create_face_clone", () => {
      throw { code: "validation", message: "No face was found" };
    });
    onCommand("get_profile_photo", { path: "/p/photo.jpg", width: 900, height: 900, crop: { x: 0, y: 0, width: 1, height: 1 }, quality: null, source: "upload", updatedAt: 8 });
    render(<Harness profileId={nextProfile()} />);
    await user.click(screen.getByRole("radio", { name: t.face.capture.profile }));
    await user.click(await screen.findByText(t.face.section.consent));
    await user.click(screen.getByRole("button", { name: new RegExp(t.face.section.create) }));
    expect(await screen.findByText("No face was found")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.close }));
    expect(screen.queryByText("No face was found")).not.toBeInTheDocument();
  });

  test("an engine that is not installed keeps creation locked", () => {
    camera();
    render(<Harness profileId={nextProfile()} status={{ ...READY, ready: false }} />);
    expect(screen.getByText(t.face.section.installFirst)).toBeInTheDocument();
    expect(screen.getAllByText(t.face.install.title).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: new RegExp(t.face.capture.openCamera) })).toBeDisabled();
  });
});

describe("face avatar", () => {
  test("the 3D face loads, can be re-centred and is disposed when it leaves", async () => {
    setDeviceLanguage("en");
    const user = userEvent.setup();
    const { unmount } = render(<FaceAvatar packagePath="/data/face/avatar.zip" version={1} />);
    expect(screen.getByText(new RegExp(t.face.avatar.loading))).toBeInTheDocument();
    const reset = await screen.findByRole("button", { name: new RegExp(t.face.avatar.resetView) });
    expect(screen.getByLabelText(t.face.avatar.controlsLabel)).toBeInTheDocument();
    await user.click(reset);
    const camera = (renderer.viewer as { camera: { position: { set: ReturnType<typeof vi.fn> } } }).camera;
    expect(camera.position.set).toHaveBeenCalledWith(0, 1.675, 0.6);
    const input = document.createElement("input");
    document.body.appendChild(input);
    const keyListener = vi.fn();
    window.addEventListener("keydown", keyListener);
    fireEvent.keyDown(input, { key: "a" });
    expect(keyListener).not.toHaveBeenCalled();
    window.removeEventListener("keydown", keyListener);
    unmount();
    expect(renderer.disposed).toBe(1);
  });

  test("a failed load explains itself and can be retried, and a lost GPU context is reported", async () => {
    setDeviceLanguage("tr");
    const user = userEvent.setup();
    renderer.mode = "throw";
    const { container } = render(<FaceAvatar packagePath="/data/face/avatar.zip" version={2} />);
    expect(await screen.findByText("WebGL is not available")).toBeInTheDocument();
    expect(screen.getByText(t.face.avatar.loadFailed)).toBeInTheDocument();
    renderer.mode = "empty";
    vi.spyOn(console, "error").mockImplementation(() => {});
    await user.click(screen.getByRole("button", { name: t.face.avatar.retry }));
    expect(await screen.findByText("splat download failed")).toBeInTheDocument();
    renderer.mode = "ok";
    await user.click(screen.getByRole("button", { name: t.face.avatar.retry }));
    await screen.findByRole("button", { name: new RegExp(t.face.avatar.resetView) });
    act(() => {
      container.querySelector("canvas")!.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    });
    expect(await screen.findByText(t.face.avatar.contextLost)).toBeInTheDocument();
  });

  test("without a package there is nothing to load", () => {
    setDeviceLanguage("en");
    render(<FaceAvatar packagePath="" version={1} />);
    expect(screen.getByText(t.face.avatar.loadFailed)).toBeInTheDocument();
  });

  test("photo checks grade light, sharpness and detail", () => {
    setDeviceLanguage("en");
    const c = t.face.capture.checks;
    expect(assess({ brightness: 0.5, contrast: 0.2, sharpness: 20 }).map((x) => x.level)).toEqual(["good", "good", "good"]);
    expect(assess({ brightness: 0.1, contrast: 0.01, sharpness: 1 }).map((x) => x.hint)).toEqual([c.tooDark, c.blurry, c.flat]);
    expect(assess({ brightness: 0.95, contrast: 0.2, sharpness: 6 }).map((x) => x.level)).toEqual(["warn", "warn", "good"]);
    expect(assess({ brightness: 0.95, contrast: 0.2, sharpness: 6 })[0].hint).toBe(c.tooBright);
  });
});
