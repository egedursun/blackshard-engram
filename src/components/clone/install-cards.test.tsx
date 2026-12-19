import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { formatBytes } from "@/lib/format";
import { BodyInstallCard } from "@/pages/body/install-card";
import { DnaInstallCard } from "@/pages/dna/install-card";
import { FaceInstallCard } from "@/pages/face/install-card";
import { ModelCard } from "@/pages/voice/model-card";
import { ConfirmDeleteDialog } from "./confirm-delete-dialog";
import { ConsentCheck } from "./consent-check";
import { errorMessage } from "./errors";
import { createDetachedAudio, useExclusivePlayback } from "./exclusive-audio";
import { InstallCard, spaceLow, transferDetail } from "./install-card";
import { Steps } from "./steps";

const GB = 1024 ** 3;

function install(overrides: Record<string, unknown> = {}) {
  return {
    active: false,
    progress: null,
    stats: { bytesPerSecond: null, etaMs: null },
    stageStartedAt: null,
    error: null,
    stopping: null,
    start: vi.fn(),
    pause: vi.fn(),
    cancel: vi.fn(),
    dismissError: vi.fn(),
    ...overrides,
  };
}

function status(overrides: Record<string, unknown> = {}) {
  return {
    supported: true,
    ready: false,
    modelsReady: false,
    runtimeReady: false,
    dataReady: false,
    javaReady: true,
    installing: false,
    engineAvailable: true,
    downloadedBytes: 0,
    expectedBytes: 4 * GB,
    requiredBytes: 4 * GB,
    freeBytes: 100 * GB,
    accelerator: "mps",
    pack: "p",
    ...overrides,
  };
}

type Card = (props: { status: never; install: never }) => React.ReactNode;
const CARDS: [string, Card, () => { title: string; start: string; resume: string; missing: string }][] = [
  ["voice", ModelCard as unknown as Card, () => ({ title: t.voice.model.title, start: t.voice.model.download, resume: t.voice.model.resume, missing: t.voice.model.runtimeMissing })],
  ["face", FaceInstallCard as unknown as Card, () => ({ title: t.face.install.title, start: t.face.install.start, resume: t.face.install.resume, missing: t.face.install.engineMissing })],
  ["body", BodyInstallCard as unknown as Card, () => ({ title: t.body.install.title, start: t.body.install.start, resume: t.body.install.resume, missing: t.body.install.engineMissing })],
  ["dna", DnaInstallCard as unknown as Card, () => ({ title: t.dna.install.title, start: t.dna.install.start, resume: t.dna.install.resume, missing: t.dna.install.engineMissing })],
];

afterEach(() => {
  vi.useRealTimers();
});

describe.each(["en", "tr"] as const)("install cards (%s)", (lang) => {
  test.each(CARDS)("the %s card offers a download, then progress, pause and cancel", async (_name, Card, text) => {
    setDeviceLanguage(lang);
    const user = userEvent.setup();
    const idle = install();
    const { rerender } = render(<Card status={status() as never} install={idle as never} />);
    expect(screen.getAllByText(text().title).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: new RegExp(text().start) }));
    expect(idle.start).toHaveBeenCalledOnce();
    expect(screen.getByText(t.ui.install.space(formatBytes(4 * GB), formatBytes(100 * GB)))).toBeInTheDocument();

    const running = install({ active: true, progress: { stage: "download", downloadedBytes: GB, totalBytes: 4 * GB }, stats: { bytesPerSecond: 50 * 1024 * 1024, etaMs: 61_000 } });
    rerender(<Card status={status({ downloadedBytes: GB }) as never} install={running as never} />);
    expect(screen.getByText("25")).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`${formatBytes(GB)} / ${formatBytes(4 * GB)}`))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.ui.install.pause) }));
    expect(running.pause).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: new RegExp(t.ui.install.cancel) }));
    expect(running.cancel).toHaveBeenCalledOnce();

    rerender(<Card status={status({ downloadedBytes: GB }) as never} install={install({ active: true, stopping: "pause", progress: { stage: "download", downloadedBytes: GB, totalBytes: 4 * GB } }) as never} />);
    expect(screen.getByText(t.ui.install.pausing)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(t.ui.install.pause) })).toBeDisabled();

    const paused = install();
    rerender(<Card status={status({ downloadedBytes: GB }) as never} install={paused as never} />);
    expect(screen.getByText(t.ui.install.paused)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.ui.install.discard }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText(t.ui.install.discardBody(formatBytes(GB)))).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: t.ui.install.discard }));
    expect(paused.cancel).toHaveBeenCalledOnce();
  });

  test.each(CARDS)("the %s card explains a missing engine, low disk space and errors", async (_name, Card, text) => {
    setDeviceLanguage(lang);
    const user = userEvent.setup();
    const failed = install({ error: "disk on fire" });
    const { rerender } = render(<Card status={status({ engineAvailable: false }) as never} install={failed as never} />);
    expect(screen.getByText(text().missing)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: new RegExp(t.common.retry) })).toBeDisabled();
    expect(screen.getByText("disk on fire")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.close }));
    expect(failed.dismissError).toHaveBeenCalled();
    rerender(<Card status={status({ freeBytes: GB }) as never} install={install() as never} />);
    expect(screen.getByRole("button", { name: new RegExp(text().start) })).toBeDisabled();
    expect(screen.getByText(t.ui.install.spaceLow(formatBytes(4 * GB + 512 * 1024 * 1024), formatBytes(GB)))).toBeInTheDocument();
    rerender(<Card status={status({ freeBytes: null }) as never} install={install() as never} />);
    expect(screen.getByText(t.ui.install.spaceUnknown(formatBytes(4 * GB)))).toBeInTheDocument();
  });
});

describe("install card details", () => {
  test("a stage after the download shows its name and a running clock", () => {
    setDeviceLanguage("en");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    vi.setSystemTime(new Date(2026, 0, 1, 12, 0, 0));
    const startedAt = Date.now();
    render(<ModelCard status={status() as never} install={install({ active: true, progress: { stage: "runtime", downloadedBytes: 4 * GB, totalBytes: 4 * GB }, stageStartedAt: startedAt }) as never} />);
    expect(screen.getByText(t.voice.model.stages.runtime)).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByText(t.voice.model.elapsed("01:05"))).toBeInTheDocument();
  });

  test("an unknown stage falls back to a generic label and connecting shows before any progress", () => {
    setDeviceLanguage("en");
    const { rerender } = render(<BodyInstallCard status={status() as never} install={install({ active: true, progress: { stage: "mystery", downloadedBytes: 0, totalBytes: 0 } }) as never} />);
    expect(screen.getByText(t.body.installFallback)).toBeInTheDocument();
    rerender(<FaceInstallCard status={status() as never} install={install({ active: true }) as never} />);
    expect(screen.getByText(t.face.install.connecting)).toBeInTheDocument();
    rerender(<BodyInstallCard status={status({ supported: false }) as never} install={install() as never} />);
    expect(screen.getByText(t.body.install.unsupported)).toBeInTheDocument();
  });

  test("a finished DNA pack shows nothing, or a warning when Java is missing", () => {
    setDeviceLanguage("en");
    const { container, rerender } = render(<DnaInstallCard status={status({ dataReady: true, runtimeReady: true }) as never} install={install() as never} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<DnaInstallCard status={status({ dataReady: true, runtimeReady: true, javaReady: false }) as never} install={install() as never} />);
    expect(screen.getByText(t.dna.install.javaMissing)).toBeInTheDocument();
  });

  test("space and transfer helpers count the safety margin and the speed", () => {
    expect(spaceLow(undefined)).toBe(false);
    expect(spaceLow({ required: 0, free: 1 })).toBe(false);
    expect(spaceLow({ required: GB, free: null })).toBe(false);
    expect(spaceLow({ required: GB, free: GB + 100 })).toBe(true);
    expect(spaceLow({ required: GB, free: 2 * GB })).toBe(false);
    setDeviceLanguage("en");
    expect(transferDetail(1, 2, { bytesPerSecond: null, etaMs: null }, (s) => `@${s}`)).toBe(`${formatBytes(1)} / ${formatBytes(2)}`);
    expect(transferDetail(1, 2, { bytesPerSecond: 2048, etaMs: 2_000 }, (s) => `@${s}`)).toBe(`${formatBytes(1)} / ${formatBytes(2)} · @${formatBytes(2048)} · ${t.engram.eta.fewSeconds}`);
  });

  test("a bare install card resumes from a pause and shows a determinate ring only while downloading", async () => {
    setDeviceLanguage("tr");
    const user = userEvent.setup();
    const start = vi.fn();
    const { rerender } = render(
      <InstallCard icon={null} title="T" body="B" active={false} percent={null} stageLabel="s" detail={null} actionLabel="Go" retryLabel="Again" onStart={start} error={null} onDismissError={() => {}} paused />,
    );
    await user.click(screen.getByRole("button", { name: new RegExp(t.ui.install.resume) }));
    expect(start).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: t.ui.install.discard })).not.toBeInTheDocument();
    rerender(<InstallCard icon={null} title="T" body="B" active percent={null} stageLabel="unpacking" detail="d" actionLabel="Go" retryLabel="Again" onStart={start} error={null} onDismissError={() => {}} stopping="cancel" onCancel={() => {}} />);
    expect(screen.getByText(t.ui.install.cancelling)).toBeInTheDocument();
  });
});

describe("clone building blocks", () => {
  test("steps mark what is done and point at the next one", () => {
    render(<Steps label="progress" items={[{ label: "one", done: true }, { label: "two", done: false }, { label: "three", done: false }]} />);
    const items = within(screen.getByRole("list", { name: "progress" })).getAllByRole("listitem");
    expect(items.map((i) => i.getAttribute("aria-current"))).toEqual([null, "step", null]);
    expect(items[2]).toHaveTextContent("3");
  });

  test("a consent box reports its value and can be locked", async () => {
    const user = userEvent.setup();
    const change = vi.fn();
    const { rerender } = render(<ConsentCheck checked={false} onChange={change}>I agree</ConsentCheck>);
    await user.click(screen.getByText("I agree"));
    expect(change).toHaveBeenCalledWith(true);
    rerender(<ConsentCheck checked disabled onChange={change}>I agree</ConsentCheck>);
    expect(screen.getByRole("checkbox")).toBeDisabled();
    expect(screen.getByRole("checkbox")).toBeChecked();
  });

  test("the delete dialog confirms or cancels", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmDeleteDialog open title="Delete?" body="Gone forever" cancelLabel="Keep" confirmLabel="Delete" onCancel={onCancel} onConfirm={onConfirm} />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    await user.click(screen.getByRole("button", { name: "Keep" }));
    expect(onCancel).toHaveBeenCalled();
  });

  test("cancellations are not shown as errors", () => {
    expect(errorMessage(new Error("İşlem iptal edildi"))).toBeNull();
    expect(errorMessage({ code: "cancelled", message: "Cancelled by you" })).toBeNull();
    expect(errorMessage({ code: "model", message: "Out of memory" })).toBe("Out of memory");
  });

  test("starting one recording pauses every other one, on the page or detached", () => {
    function Host() {
      useExclusivePlayback();
      return (
        <>
          <audio data-testid="a" />
          <audio data-testid="b" />
        </>
      );
    }
    render(<Host />);
    const [a, b] = [screen.getByTestId("a") as HTMLAudioElement, screen.getByTestId("b") as HTMLAudioElement];
    const pausedA = vi.spyOn(a, "pause").mockImplementation(() => {});
    Object.defineProperty(a, "paused", { value: false, configurable: true });
    Object.defineProperty(b, "paused", { value: false, configurable: true });
    const pausedB = vi.spyOn(b, "pause").mockImplementation(() => {});
    const detached = createDetachedAudio();
    Object.defineProperty(detached.audio, "paused", { value: false, configurable: true });
    const pausedDetached = vi.spyOn(detached.audio, "pause").mockImplementation(() => {});
    vi.spyOn(detached.audio, "load").mockImplementation(() => {});
    b.dispatchEvent(new Event("play"));
    expect(pausedA).toHaveBeenCalled();
    expect(pausedB).not.toHaveBeenCalled();
    expect(pausedDetached).toHaveBeenCalled();
    pausedA.mockClear();
    detached.audio.dispatchEvent(new Event("play"));
    expect(pausedA).toHaveBeenCalled();
    detached.release();
    pausedDetached.mockClear();
    a.dispatchEvent(new Event("play"));
    expect(pausedDetached).not.toHaveBeenCalled();
  });
});
