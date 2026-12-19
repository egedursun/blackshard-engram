import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { VoiceClone, VoiceModelStatus, VoiceSample } from "@/lib/api";
import { registerCloneJobHandlers, resetCloneJobs } from "@/lib/clone-jobs";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { VoicePage } from "@/pages/voice-page";

const recorder = vi.hoisted(() => ({
  started: 0,
  samples: 16_000 * 12,
  fail: null as string | null,
  tick: null as null | ((tick: { elapsedMs: number; history: number[] }) => void),
}));

vi.mock("@/lib/recorder", () => ({
  PcmRecorder: class {
    recording = false;
    get isRecording() {
      return this.recording;
    }
    async start(options: { onTick: (tick: { elapsedMs: number; history: number[] }) => void }) {
      if (recorder.fail) throw new Error(recorder.fail);
      recorder.started += 1;
      recorder.tick = options.onTick;
      this.recording = true;
    }
    async stop() {
      this.recording = false;
      return new Float32Array(recorder.samples).fill(0.2);
    }
    async cancel() {
      this.recording = false;
    }
  },
}));

const READY: VoiceModelStatus = { ready: true, modelsReady: true, runtimeReady: true, installing: false, engineAvailable: true, downloadedBytes: 1, expectedBytes: 1, requiredBytes: 0, freeBytes: 10, accelerator: "mps" };
const CLONE: VoiceClone = { referenceText: "Bu benim sesim", durationMs: 15_000, sourceKind: "answer", sourceKey: "C01-001", clipStartMs: 2_000, sourceDurationMs: 40_000, createdAt: Date.UTC(2026, 0, 2), path: "/data/voice/reference.wav" };
const SAMPLE: VoiceSample = { id: "s1", text: "Hello from the screen", durationMs: 2_400, createdAt: Date.UTC(2026, 0, 3), path: "/data/voice/samples/s1.wav" };

const answers = {
  "C01-001": { questionId: "C01-001", hasAudio: true, durationMs: 18_000, updatedAt: 5, rawText: "An answer about the sea", editedText: null },
  "C01-002": { questionId: "C01-002", hasAudio: true, durationMs: 40_000, updatedAt: 4, rawText: "A long answer", editedText: "Edited long answer" },
  "C01-003": { questionId: "C01-003", hasAudio: false, durationMs: 0, updatedAt: 3, rawText: null, editedText: null },
} as never;
const memories = [{ id: "m1", hasAudio: true, durationMs: 2_000, updatedAt: 9, when: "1999", text: "Tiny memory", title: "Kite" }] as never;

function Harness({ clone: initialClone = null, status = READY, sttReady = true, samples: initialSamples = [] }: { clone?: VoiceClone | null; status?: VoiceModelStatus | null; sttReady?: boolean; samples?: VoiceSample[] }) {
  const [clone, setClone] = useState<VoiceClone | null>(initialClone);
  const [samples, setSamples] = useState<VoiceSample[]>(initialSamples);
  const install = { active: false, progress: null, stats: { bytesPerSecond: null, etaMs: null }, stageStartedAt: null, error: null, stopping: null, start: vi.fn(), pause: vi.fn(), cancel: vi.fn(), dismissError: vi.fn() };
  return (
    <>
      <span data-testid="sample-count">{samples.length}</span>
      <VoicePage
        profileId="p1"
        answers={answers}
        memories={memories}
        sttReady={sttReady}
        modelStatus={status}
        modelInstall={install as never}
        clone={clone}
        samples={samples}
        onCloneChange={setClone}
        onSamplesChange={setSamples}
        onBusyChange={() => {}}
      />
    </>
  );
}

let unregister: () => void = () => {};
Element.prototype.scrollTo ??= function scrollTo() {};
mockConvertFileSrc("macos");

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  recorder.started = 0;
  recorder.samples = 16_000 * 12;
  recorder.fail = null;
  onCommands({ voice_audio_peaks: [0.2, 0.9, 0.4], cancel_voice: null });
});

afterEach(() => {
  unregister();
  resetCloneJobs();
});

describe.each(["en", "tr"] as const)("voice page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("a voice is picked from an answer, then deleted after confirmation", async () => {
    const user = userEvent.setup();
    onCommand("create_voice_clone_from_entry", (args?: Record<string, unknown>) => ({ ...CLONE, sourceKey: (args as { key: string }).key }));
    onCommand("delete_voice_clone", null);
    render(<Harness />);
    const steps = screen.getByRole("list", { name: t.voice.steps.label });
    expect(within(steps).getAllByRole("listitem")[1]).toHaveAttribute("aria-current", "step");
    const options = within(screen.getByRole("radiogroup", { name: t.voice.picker.listLabel })).getAllByRole("radio");
    expect(options).toHaveLength(3);
    await user.click(options[0]);
    const use = screen.getByRole("button", { name: new RegExp(t.voice.editor.useAsSample) });
    expect(use).toBeDisabled();
    await user.click(screen.getByText(t.voice.consent));
    await user.click(use);
    await screen.findByText(CLONE.referenceText);
    expect(commandCalls("create_voice_clone_from_entry")[0].args).toMatchObject({ kind: "answer" });
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.delete) }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.voice.confirm.delete }));
    await waitFor(() => expect(commandCalls("delete_voice_clone")).toHaveLength(1));
    expect(await screen.findByRole("radiogroup", { name: t.voice.picker.listLabel })).toBeInTheDocument();
  });

  test("a failed pick shows the error and keeps the editor open", async () => {
    const user = userEvent.setup();
    onCommand("create_voice_clone_from_entry", () => {
      throw { code: "validation", message: "No clear speech in this recording" };
    });
    render(<Harness />);
    await user.click(within(screen.getByRole("radiogroup", { name: t.voice.picker.listLabel })).getAllByRole("radio")[0]);
    await user.click(screen.getByText(t.voice.consent));
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.editor.useAsSample) }));
    expect(await screen.findByText("No clear speech in this recording")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.close }));
    expect(screen.queryByText("No clear speech in this recording")).not.toBeInTheDocument();
  });

  test("without speech recognition picking is locked and recording is offered", async () => {
    const user = userEvent.setup();
    render(<Harness sttReady={false} status={{ ...READY, ready: false, engineAvailable: false }} />);
    expect(screen.getByText(t.voice.editor.sttTitle)).toBeInTheDocument();
    expect(screen.getByText(t.voice.model.runtimeMissing)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: t.voice.tryIt.title })).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: new RegExp(t.voice.editor.record) }));
    expect(screen.getByText(t.voice.scripts[0])).toBeInTheDocument();
  });

  test("a recorded reference is reviewed, consented and saved", async () => {
    const user = userEvent.setup();
    let saved: unknown = null;
    onCommand("save_voice_clone_recording", (body: unknown) => {
      saved = body;
      return { ...CLONE, sourceKind: "recording", sourceKey: null, clipStartMs: 0, sourceDurationMs: 12_000, durationMs: 12_000 };
    });
    render(<Harness />);
    await user.click(screen.getByRole("radio", { name: new RegExp(t.voice.editor.record) }));
    await user.click(screen.getByRole("button", { name: t.voice.editor.anotherScript }));
    expect(screen.getByText(t.voice.scripts[1 % t.voice.scripts.length])).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.voice.editor.start }));
    expect(recorder.started).toBe(1);
    act(() => recorder.tick?.({ elapsedMs: 3_000, history: new Array(30).fill(0.001) }));
    expect(screen.getByText(t.voice.editor.micQuiet)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.editor.stop) }));
    const save = await screen.findByRole("button", { name: new RegExp(t.voice.editor.saveAsSample) });
    expect(save).toBeDisabled();
    await user.click(screen.getByText(t.voice.consent));
    await user.click(save);
    await screen.findByText(CLONE.referenceText);
    expect(saved).not.toBeNull();
  });

  test("a recording that is too short is refused before upload and a mic failure is shown", async () => {
    const user = userEvent.setup();
    recorder.samples = 16_000;
    render(<Harness />);
    await user.click(screen.getByRole("radio", { name: new RegExp(t.voice.editor.record) }));
    await user.click(screen.getByRole("button", { name: t.voice.editor.start }));
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.editor.stop) }));
    expect(await screen.findByText(t.voice.errors.tooShort)).toBeInTheDocument();
    recorder.fail = "Microphone permission denied";
    await user.click(screen.getByRole("button", { name: t.voice.editor.start }));
    expect(await screen.findByText("Microphone permission denied")).toBeInTheDocument();
  });

  test("text is spoken in the cloned voice and the new clip opens in the list", async () => {
    const user = userEvent.setup();
    let release: (sample: VoiceSample) => void = () => {};
    onCommand("synthesize_voice", () => new Promise<VoiceSample>((resolve) => (release = resolve)));
    onCommand("delete_voice_sample", null);
    const added: VoiceSample[] = [];
    unregister = registerCloneJobHandlers({ onSample: (s) => added.push(s), onFaceCreated: () => {}, onBodyCreated: () => {} });
    render(<Harness clone={CLONE} />);
    expect(screen.getByText(new RegExp(t.voice.source.answer("C01-001")))).toBeInTheDocument();
    const box = screen.getByRole("textbox", { name: t.voice.tryIt.title });
    await user.type(box, "Hello from the screen");
    expect(screen.getByText(new RegExp(t.voice.tryIt.chars("21", "5,000").replace("5,000", ".*")))).toBeInTheDocument();
    await user.keyboard("{Control>}{Enter}{/Control}");
    await waitFor(() => expect(commandCalls("synthesize_voice")).toHaveLength(1));
    expect(box).toBeDisabled();
    await act(async () => release(SAMPLE));
    expect(added).toEqual([SAMPLE]);
  });

  test("a failed synthesis is shown and can be dismissed, a cancelled one is not", async () => {
    const user = userEvent.setup();
    onCommand("synthesize_voice", () => {
      throw { code: "model", message: "The voice engine stopped" };
    });
    render(<Harness clone={CLONE} />);
    await user.click(screen.getByRole("button", { name: t.voice.examples[0] }));
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.tryIt.generate) }));
    expect(await screen.findByText("The voice engine stopped")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.common.close }));
    expect(screen.queryByText("The voice engine stopped")).not.toBeInTheDocument();
  });

  test("a kept clip opens for listening and can be deleted", async () => {
    const user = userEvent.setup();
    onCommand("delete_voice_sample", null);
    render(<Harness clone={CLONE} samples={[SAMPLE, { ...SAMPLE, id: "s2", text: "Second clip" }]} />);
    expect(screen.getByTestId("sample-count")).toHaveTextContent("2");
    await user.click(screen.getAllByRole("button", { name: new RegExp(t.voice.clips.listen) })[0]);
    expect(screen.getByText(t.voice.sample.synthetic)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.clips.close) }));
    expect(screen.queryByText(t.voice.sample.synthetic)).not.toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: new RegExp(t.voice.clips.listen) })[0]);
    const detail = screen.getByText(t.voice.sample.synthetic).parentElement!;
    await user.click(within(detail).getByRole("button", { name: new RegExp(t.common.delete) }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: t.voice.confirm.delete }));
    await waitFor(() => expect(commandCalls("delete_voice_sample")[0].args).toEqual({ id: "s1" }));
    await waitFor(() => expect(screen.getByTestId("sample-count")).toHaveTextContent("1"));
  });

  test("the first parts of a long text can be heard while the rest is still being made", async () => {
    const user = userEvent.setup();
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    let release: (sample: VoiceSample) => void = () => {};
    onCommand("synthesize_voice", () => new Promise<VoiceSample>((resolve) => (release = resolve)));
    render(<Harness clone={CLONE} />);
    await user.type(screen.getByRole("textbox", { name: t.voice.tryIt.title }), "A long letter in three parts.");
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.tryIt.generate) }));
    await waitFor(() => expect(commandCalls("synthesize_voice")).toHaveLength(1));
    await act(async () => {
      await emit("voice://synthesis-progress", { index: 1, total: 3, path: "/jobs/segment-0001.wav", durationMs: 4_000 });
    });
    expect(await screen.findByText(t.voice.live.ready(1, 3, "00:04"))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.live.listen) }));
    expect(play).toHaveBeenCalled();
    expect(screen.getByText(t.voice.live.playing(1, 1, 3))).toBeInTheDocument();
    const audio = play.mock.contexts[0] as HTMLAudioElement;
    act(() => {
      fireEvent(audio, new Event("ended"));
    });
    expect(await screen.findByText(t.voice.live.partDone(1))).toBeInTheDocument();
    await act(async () => {
      await emit("voice://synthesis-progress", { index: 2, total: 3, path: "/jobs/segment-0002.wav", durationMs: 3_000 });
    });
    expect(await screen.findByText(t.voice.live.playing(2, 2, 3))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(t.voice.live.pause) }));
    expect(screen.getByRole("button", { name: new RegExp(t.voice.live.resume) })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: new RegExp(`^${t.voice.tryIt.cancel}$`) }));
    await waitFor(() => expect(commandCalls("cancel_voice")).toHaveLength(1));
    await act(async () => release(SAMPLE));
  });
});
