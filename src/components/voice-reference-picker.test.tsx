import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import { beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { onCommands } from "@/test/ipc";
import { PendingPlayer } from "@/pages/voice/pending-player";
import { buildCandidates, VoiceReferencePicker } from "./voice-reference-picker";
import { questionNumber } from "@/lib/questions";

const answers = {
  "C01-001": { questionId: "C01-001", hasAudio: true, durationMs: 18_000, updatedAt: 5, rawText: "Sea and sand", editedText: null },
  "C01-002": { questionId: "C01-002", hasAudio: true, durationMs: 40_000, updatedAt: 9, rawText: "Long answer", editedText: "Edited long answer" },
  "C01-003": { questionId: "C01-003", hasAudio: true, durationMs: 2_000, updatedAt: 1, rawText: null, editedText: null },
  "C01-004": { questionId: "C01-004", hasAudio: false, durationMs: 0, updatedAt: 1, rawText: "silent", editedText: null },
} as never;
const memories = [{ id: "m1", hasAudio: true, durationMs: 6_000, updatedAt: 7, when: "1999", rawText: "Kite flying", editedText: null }] as never;

beforeAll(() => {
  mockConvertFileSrc("macos");
  Element.prototype.scrollTo ??= function scrollTo() {};
  URL.createObjectURL = () => "blob:pending";
  URL.revokeObjectURL = () => {};
});

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
});

describe.each(["en", "tr"] as const)("voice reference picker (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("candidates are graded by length and only recordings with audio are offered", () => {
    const list = buildCandidates(answers, memories);
    expect(list.map((c) => [c.key, c.fit])).toEqual([
      ["C01-001", "ideal"],
      ["C01-002", "trim"],
      ["C01-003", "tooShort"],
      ["m1", "short"],
    ]);
    expect(list.find((c) => c.key === "C01-002")?.text).toBe("Edited long answer");
  });

  test("the list filters by source and words, sorts, and can be reset", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<VoiceReferencePicker candidates={buildCandidates(answers, memories)} selectedId={null} onSelect={onSelect} />);
    const radios = () => within(screen.getByRole("radiogroup", { name: t.voice.picker.listLabel })).getAllByRole("radio");
    expect(radios()[0]).toHaveTextContent(questionNumber("C01-001"));
    await user.click(screen.getByRole("radio", { name: new RegExp(t.voice.picker.memories) }));
    expect(radios()).toHaveLength(1);
    await user.click(screen.getByRole("radio", { name: new RegExp(t.voice.picker.all) }));
    fireEvent.change(screen.getByRole("combobox", { name: t.voice.picker.sortLabel }), { target: { value: "longest" } });
    expect(radios()[0]).toHaveTextContent(questionNumber("C01-002"));
    fireEvent.change(screen.getByRole("combobox", { name: t.voice.picker.sortLabel }), { target: { value: "oldest" } });
    expect(radios()[0]).toHaveTextContent(questionNumber("C01-003"));
    for (const sort of ["recent", "shortest", "suggested"]) fireEvent.change(screen.getByRole("combobox", { name: t.voice.picker.sortLabel }), { target: { value: sort } });
    await user.type(screen.getByRole("searchbox", { name: t.voice.picker.searchLabel }), "sand");
    expect(radios()).toHaveLength(1);
    await user.click(radios()[0]);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ key: "C01-001" }));
    await user.type(screen.getByRole("searchbox", { name: t.voice.picker.searchLabel }), "zzz");
    expect(screen.getByText(t.ui.noResults.searched(t.common.nouns.recording))).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: t.ui.noResults.clearSearch }).at(-1)!);
    expect(radios()).toHaveLength(4);
  });

  test("a recording is previewed, stopped, and a missing file is marked", async () => {
    const user = userEvent.setup();
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    onCommands({ recording_file: "/rec/C01-001.wav", memory_recording_file: null });
    render(<VoiceReferencePicker candidates={buildCandidates(answers, memories)} selectedId="answer:C01-001" onSelect={() => {}} />);
    const plays = () => screen.getAllByRole("button", { name: t.voice.picker.play });
    await user.click(plays()[0]);
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(await screen.findByRole("button", { name: t.voice.picker.stop })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.voice.picker.stop }));
    await user.click(screen.getByRole("radio", { name: new RegExp(t.voice.picker.memories) }));
    await user.click(plays()[0]);
    await waitFor(() => expect(plays()[0]).toHaveAttribute("title", t.voice.picker.playFailed));
  });

  test("with nothing recorded the picker explains where samples come from", () => {
    render(<VoiceReferencePicker candidates={[]} selectedId={null} onSelect={() => {}} />);
    expect(screen.getByText(t.voice.picker.emptyTitle)).toBeInTheDocument();
  });

  test("a fresh recording can be played back and scrubbed before it is kept", async () => {
    const user = userEvent.setup();
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const { container } = render(<PendingPlayer samples={new Float32Array(16_000 * 3).fill(0.2)} />);
    expect(screen.getByText("00:03")).toBeInTheDocument();
    const audio = container.querySelector("audio")!;
    Object.defineProperty(audio, "paused", { configurable: true, get: () => true });
    await user.click(screen.getByRole("button", { name: t.voice.player.play }));
    expect(play).toHaveBeenCalled();
    fireEvent.play(audio);
    expect(screen.getByRole("button", { name: t.voice.player.pause })).toBeInTheDocument();
    Object.defineProperty(audio, "duration", { configurable: true, get: () => 3 });
    Object.defineProperty(audio, "currentTime", { configurable: true, writable: true, value: 1.5 });
    fireEvent.timeUpdate(audio);
    fireEvent.ended(audio);
    expect(screen.getByRole("button", { name: t.voice.player.play })).toBeInTheDocument();
  });
});
