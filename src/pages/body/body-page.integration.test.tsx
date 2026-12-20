import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emit } from "@tauri-apps/api/event";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { BodyClone, BodyStatus } from "@/lib/api";
import { registerCloneJobHandlers, resetCloneJobs } from "@/lib/clone-jobs";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { BodyPage } from "@/pages/body-page";
import { parseMeasures } from "./create-panel";

const view = vi.hoisted(() => ({ fail: false, resets: 0, disposed: 0 }));

vi.mock("@/components/body/body-view.js", () => ({
  createBodyView: (_el: HTMLElement, _url: string, events: { onLoad: () => void; onError: () => void }) => {
    queueMicrotask(() => (view.fail ? events.onError() : events.onLoad()));
    return { reset: () => (view.resets += 1), dispose: () => (view.disposed += 1) };
  },
}));

const READY: BodyStatus = { supported: true, ready: true, modelsReady: true, runtimeReady: true, installing: false, engineAvailable: true, downloadedBytes: 1, expectedBytes: 1, requiredBytes: 0, freeBytes: 1 };
const CLONE: BodyClone = { heightCm: 172, weightKg: 68.5, coverage: 0.93, generationMs: 61_000, createdAt: Date.UTC(2026, 0, 6), modelPath: "/data/body/model/body.glb", photosChanged: false };
const PHOTOS = Array.from({ length: 8 }, (_, i) => `/data/body/photos/${i}.jpg`);

function Harness({ status = READY, clone: initial = null, profileId }: { status?: BodyStatus | null; clone?: BodyClone | null; profileId: string }) {
  const [clone, setClone] = useState<BodyClone | null>(initial);
  const install = { active: false, progress: null, stats: { bytesPerSecond: null, etaMs: null }, stageStartedAt: null, error: null, stopping: null, start: vi.fn() };
  return <BodyPage profileId={profileId} status={status} install={install as never} clone={clone} onCloneChange={setClone} />;
}

let unregister: () => void = () => {};
let counter = 0;
const nextProfile = () => `body${(counter += 1)}`;

beforeAll(() => {
  mockConvertFileSrc("macos");
  Blob.prototype.arrayBuffer ??= function arrayBuffer(this: Blob) {
    return new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(this);
    });
  };
});

beforeEach(() => {
  view.fail = false;
  view.resets = 0;
  onCommands({ body_photos: Array(8).fill(null), cancel_body: null });
});

afterEach(() => {
  unregister();
  resetCloneJobs();
  localStorage.clear();
});

describe.each(["en", "tr"] as const)("body page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("eight photos and a height make a body, with progress and a finished model", async () => {
    const user = userEvent.setup();
    onCommand("save_body_photo", () => "/data/body/photos/x.jpg");
    let finish: (clone: BodyClone) => void = () => {};
    onCommand("create_body_clone", () => new Promise<BodyClone>((resolve) => (finish = resolve)));
    const made: BodyClone[] = [];
    unregister = registerCloneJobHandlers({ onSample: () => {}, onFaceCreated: () => {}, onBodyCreated: (c) => made.push(c) });
    render(<Harness profileId={nextProfile()} />);
    expect(await screen.findByText(t.body.section.needPhotos(8))).toBeInTheDocument();
    const inputs = () => Array.from(document.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
    for (let slot = 0; slot < 8; slot++) await user.upload(inputs()[slot], new File([new Uint8Array([slot])], `${slot}.jpg`, { type: "image/jpeg" }));
    await waitFor(() => expect(commandCalls("save_body_photo")).toHaveLength(8));
    expect(await screen.findByText(t.body.photos.count(8))).toBeInTheDocument();
    expect(screen.getByText(t.body.section.needHeight)).toBeInTheDocument();
    await user.type(screen.getByLabelText(new RegExp(t.body.measures.height)), "17x2");
    await user.type(screen.getByLabelText(new RegExp(t.body.measures.weight)), "68,5");
    await user.click(screen.getByText(t.body.section.consent));
    await user.click(screen.getByRole("button", { name: new RegExp(t.body.section.create) }));
    await waitFor(() => expect(commandCalls("create_body_clone")).toHaveLength(1));
    expect(commandCalls("create_body_clone")[0].args).toEqual({ heightCm: 172, weightKg: 68.5 });
    await act(async () => {
      await emit("body://progress", { stage: "fit", progress: 0.25 });
    });
    expect(await screen.findByText(new RegExp(t.body.section.cancelJob))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.body.section.cancelJob) }));
    expect(commandCalls("cancel_body")).toHaveLength(1);
    await act(async () => finish(CLONE));
    expect(made).toEqual([CLONE]);
  });

  test("a finished body shows its measures, warns about changed photos and can be deleted", async () => {
    const user = userEvent.setup();
    onCommands({ body_photos: PHOTOS, delete_body_clone: null, get_body_clone: CLONE });
    render(<Harness profileId={nextProfile()} clone={{ ...CLONE, photosChanged: true, weightKg: null }} />);
    expect(screen.getByText(t.body.section.photosChanged)).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.body.section.resetView) }));
    expect(view.resets).toBe(1);
    await user.click(screen.getByRole("button", { name: new RegExp(t.body.section.recreate) }));
    await user.click(screen.getByRole("button", { name: new RegExp(t.body.section.cancel) }));
    await waitFor(() => expect(commandCalls("get_body_clone")).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.delete) }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.body.confirm.delete }));
    await waitFor(() => expect(commandCalls("delete_body_clone")).toHaveLength(1));
    expect(await screen.findByText(t.body.section.needPhotos(8))).toBeInTheDocument();
  });

  test("a photo is removed or replaced from its slot, and refused uploads are reported", async () => {
    const user = userEvent.setup();
    onCommands({ body_photos: PHOTOS, delete_body_photo: null });
    onCommand("save_body_photo", () => {
      throw { code: "validation", message: "This photo is too small" };
    });
    render(<Harness profileId={nextProfile()} />);
    const first = await screen.findByRole("button", { name: new RegExp(`${t.body.photos.slotLabel(1, t.body.directions[0])}.*${t.body.photos.remove}`) });
    await user.click(first);
    await waitFor(() => expect(commandCalls("delete_body_photo")[0].args).toEqual({ slot: 0 }));
    const slot = screen.getAllByRole("figure")[1].querySelector("div")!;
    fireEvent.dragOver(slot);
    fireEvent.drop(slot, { dataTransfer: { files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] } });
    expect(await screen.findByText("This photo is too small")).toBeInTheDocument();
  });

  test("a failed photo list, a broken model view and a missing engine are all explained", async () => {
    onCommand("body_photos", () => {
      throw { code: "io", message: "Disk read failed" };
    });
    view.fail = true;
    render(<Harness profileId={nextProfile()} clone={CLONE} status={{ ...READY, ready: false, engineAvailable: false }} />);
    expect(await screen.findByText(t.body.photos.loadFailed)).toBeInTheDocument();
    expect(screen.getByText("Disk read failed")).toBeInTheDocument();
    expect(await screen.findByText(t.body.section.loadFailed)).toBeInTheDocument();
    expect(screen.getByText(t.body.install.engineMissing)).toBeInTheDocument();
  });
});

describe("body measures", () => {
  test("height is required and both values must be in range, with a comma allowed", () => {
    expect(parseMeasures({ height: "172,5", weight: "" })).toEqual({ height: 172.5, weight: null, heightOk: true, weightOk: true });
    expect(parseMeasures({ height: "", weight: "70" }).heightOk).toBe(false);
    expect(parseMeasures({ height: "300", weight: "1" })).toMatchObject({ heightOk: false, weightOk: false });
  });

  test("saved measures are restored for the same profile", async () => {
    setDeviceLanguage("en");
    localStorage.setItem("blackshard.body.measures.kept", JSON.stringify({ height: "181", weight: "" }));
    render(<Harness profileId="kept" />);
    expect(await screen.findByDisplayValue("181")).toBeInTheDocument();
  });
});
