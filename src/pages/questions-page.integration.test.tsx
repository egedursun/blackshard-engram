import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emit } from "@tauri-apps/api/event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { AnswerDto, Profile } from "@/lib/api";
import { ALL_QUESTIONS } from "@/lib/questions";
import { prefs } from "@/lib/utils";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { NOW, answer } from "@/test/engram-fixtures";
import "@/test/heavy-page";

import { QuestionsPage } from "./questions-page";

const rec = vi.hoisted(() => ({ samples: 16000, startError: null as Error | null }));

vi.mock("@/components/icons", async (original) => ({
  ...(await original<object>()),
  CoverageMosaic: ({ cells }: { cells: unknown[] }) => <div data-testid="mosaic" data-cells={cells.length} />,
}));

vi.mock("@/lib/recorder", () => ({
  PcmRecorder: class {
    recording = false;
    get isRecording() {
      return this.recording;
    }
    async start(options: { onTick: (t: { elapsedMs: number; history: number[] }) => void }) {
      if (rec.startError) throw rec.startError;
      this.recording = true;
      options.onTick({ elapsedMs: 1500, history: [0.2, 0.6] });
    }
    async stop() {
      this.recording = false;
      return new Float32Array(rec.samples).fill(0.1);
    }
    async cancel() {
      this.recording = false;
    }
  },
}));

const view = () => within(screen.getByLabelText(t.questions.view.location).closest("header")!.parentElement!);

const profile = { id: "prof1", displayName: "Ege", createdAt: 0, lastSignedInAt: null, birthDate: null, passwordChangeRequired: false, language: "tr", gender: "other" } as Profile;
const Q = () => ALL_QUESTIONS;

function Harness({ initial = {}, modelReady = true, initialId }: { initial?: Record<string, AnswerDto>; modelReady?: boolean; initialId?: string }) {
  const [answers, setAnswers] = useState(initial);
  return (
    <QuestionsPage
      profile={profile}
      answers={answers}
      modelReady={modelReady}
      initialId={initialId}
      onAnswerChange={(id, dto) =>
        setAnswers((prev) => {
          const next = { ...prev };
          if (dto) next[id] = dto;
          else delete next[id];
          return next;
        })
      }
      onBusyChange={() => undefined}
      photos={[]}
      onPhotoAdded={() => undefined}
      onPhotoUpdated={() => undefined}
      onPhotoRemoved={() => undefined}
    />
  );
}

function backend(over: Record<string, unknown> = {}) {
  onCommands({
    import_formats: [{ label: "Text", extensions: ["txt", ".md"] }],
    specters_hidden: [],
    recording_file: "/data/a.wav",
    recording_peaks: [0.1, 0.5, 1],
    ...over,
  });
}

beforeEach(() => {
  rec.samples = 16000;
  rec.startError = null;
  window.localStorage.clear();
});
afterEach(() => setDeviceLanguage("tr"));

describe.each(["tr", "en"] as const)("questions page (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("typing an answer saves it and keeps an unsaved draft across visits", async () => {
    const q = Q()[0];
    backend({ save_answer_text: (args: unknown) => answer(q.id, { hasAudio: false, rawText: (args as { text: string }).text, status: "edited", editedText: null }) });
    const user = userEvent.setup();
    const { unmount } = render(<Harness />);
    expect(view().getByRole("heading", { level: 1, name: q.text })).toBeInTheDocument();
    const box = screen.getByPlaceholderText(t.questions.answer.textPlaceholder);
    await user.type(box, "  İlk anım  ");
    expect(screen.getByText(t.questions.entry.text.unsaved)).toBeInTheDocument();
    unmount();
    expect(prefs.get(`blackshard.entries.draft.prof1.answer.${q.id}`)).toBe("  İlk anım  ");
    render(<Harness />);
    expect(screen.getByText(t.questions.entry.text.draftRestored)).toBeInTheDocument();
    await user.click(view().getByRole("button", { name: t.questions.entry.text.save }));
    await screen.findByText(t.questions.entry.text.allSaved);
    expect(commandCalls("save_answer_text")[0]?.args).toEqual({ questionId: q.id, text: "İlk anım" });
    await waitFor(() => expect(prefs.get(`blackshard.entries.draft.prof1.answer.${q.id}`)).toBeNull());
  });

  test("editing saved text uses the edit command and can be discarded", async () => {
    const q = Q()[0];
    backend({ save_edit: (args: unknown) => answer(q.id, { editedText: (args as { text: string }).text, status: "edited", editedAt: NOW }) });
    const user = userEvent.setup();
    render(<Harness initial={{ [q.id]: answer(q.id) }} />);
    const box = screen.getByDisplayValue("Ham metin");
    await user.clear(box);
    await user.type(box, "Düzeltilmiş");
    await user.click(view().getByRole("button", { name: t.questions.entry.text.discard }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.questions.entry.confirm.discardAction }));
    expect(screen.getByDisplayValue("Ham metin")).toBeInTheDocument();
    await user.clear(box);
    await user.type(box, "Düzeltilmiş{Control>}s{/Control}");
    await waitFor(() => expect(commandCalls("save_edit")).toHaveLength(1));
    expect(await view().findByRole("button", { name: t.questions.entry.text.revert })).toBeInTheDocument();
    await user.click(view().getByRole("button", { name: t.questions.entry.text.revert }));
    expect(screen.getByDisplayValue("Ham metin")).toBeInTheDocument();
  });

});

describe("entry flows", () => {
  let n = 0;
  let lang: "tr" | "en" = "tr";
  beforeEach(() => {
    lang = n++ % 2 === 0 ? "tr" : "en";
    setDeviceLanguage(lang);
  });

  test("recording, reviewing and saving transcribes automatically", async () => {
    const q = Q()[0];
    const transcribed = answer(q.id, { rawText: "Konuşmamın metni", status: "transcribed" });
    let resolveTranscribe!: (v: AnswerDto) => void;
    backend({
      save_recording: answer(q.id, { rawText: null, status: "recorded" }),
      transcribe_answer: () => new Promise<AnswerDto>((r) => (resolveTranscribe = r)),
    });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(view().getByRole("button", { name: t.questions.entry.record.start }));
    expect(await view().findByRole("timer")).toHaveTextContent("00:02");
    await user.click(view().getByRole("button", { name: t.questions.entry.record.stop }));
    await user.click(await view().findByRole("button", { name: t.questions.entry.review.saveAndTranscribe }));
    await screen.findByText(t.questions.entry.transcribing.title);
    await act(async () => {
      await emit("transcription://progress", { questionId: "other", percent: 90 });
      await emit("transcription://progress", { questionId: q.id, percent: 40 });
    });
    expect(screen.getByText(lang === "tr" ? "%40" : "40%")).toBeInTheDocument();
    expect(view().getByRole("button", { name: t.questions.view.next })).toBeDisabled();
    await act(async () => resolveTranscribe(transcribed));
    expect(await screen.findByDisplayValue("Konuşmamın metni")).toBeInTheDocument();
    expect(commandCalls("transcribe_answer")[0]?.args).toEqual({ questionId: q.id, force: false });
  });

  test("a too-short recording is rejected and a failed save keeps the take", async () => {
    rec.samples = 100;
    backend({ save_recording: () => Promise.reject({ message: "disk full" }) });
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(view().getByRole("button", { name: t.questions.entry.record.start }));
    await user.click(await view().findByRole("button", { name: t.questions.entry.record.stop }));
    expect(await screen.findByText(t.questions.entry.tooShort)).toBeInTheDocument();
    rec.samples = 32000;
    await user.click(view().getByRole("button", { name: t.questions.entry.record.start }));
    await user.click(await view().findByRole("button", { name: t.questions.entry.record.stop }));
    await user.click(await view().findByRole("button", { name: t.questions.entry.review.saveAndTranscribe }));
    expect(await screen.findByText(t.questions.entry.saveFailed("disk full"))).toBeInTheDocument();
    await user.click(view().getByRole("button", { name: t.questions.entry.review.discard }));
    expect(view().getByRole("button", { name: t.questions.entry.record.start })).toBeInTheDocument();
  });

  test("a recording can be cancelled and a denied microphone is explained", async () => {
    backend();
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(view().getByRole("button", { name: t.questions.entry.record.start }));
    await user.click(await view().findByRole("button", { name: t.questions.entry.record.cancel }));
    expect(view().getByRole("button", { name: t.questions.entry.record.start })).toBeInTheDocument();
    rec.startError = new Error(t.ui.mic.notFound);
    await user.click(view().getByRole("button", { name: t.questions.entry.record.start }));
    expect(await screen.findByText(t.ui.mic.notFound)).toBeInTheDocument();
  });

  test("an existing recording can be retranscribed, removed and the answer deleted", async () => {
    const q = Q()[0];
    backend({
      transcribe_answer: answer(q.id, { rawText: "Yeni döküm" }),
      remove_answer_audio: answer(q.id, { hasAudio: false }),
      delete_answer: null,
    });
    const user = userEvent.setup();
    render(<Harness initial={{ [q.id]: answer(q.id) }} />);
    await user.click(view().getByRole("button", { name: t.questions.entry.audio.retranscribe }));
    let dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.questions.entry.confirm.transcribeAction }));
    expect(await screen.findByDisplayValue("Yeni döküm")).toBeInTheDocument();
    expect(commandCalls("transcribe_answer")[0]?.args).toEqual({ questionId: q.id, force: true });
    await user.click(view().getByRole("button", { name: t.questions.entry.audio.remove }));
    dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(t.questions.entry.confirm.removeAudioKeepText);
    await user.click(within(dialog).getByRole("button", { name: t.questions.entry.confirm.removeAudioAction }));
    await view().findByRole("button", { name: t.questions.entry.record.add });
    await user.click(view().getByRole("button", { name: new RegExp(t.questions.entry.remove.action) }));
    dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.questions.entry.confirm.deleteAction }));
    await view().findByRole("button", { name: t.questions.entry.record.start });
    expect(commandCalls("delete_answer")).toHaveLength(1);
  });

  test("a document import appends its text and an oversized file is refused", async () => {
    backend({ extract_file: { text: "  Belgeden gelen metin \n", kind: "text", format: "txt", fileName: "not.txt" } });
    const user = userEvent.setup();
    const { container } = render(<Harness />);
    const inputs = container.querySelectorAll<HTMLInputElement>("input[type=file]");
    const doc = inputs[1];
    await waitFor(() => expect(doc.accept).toBe(".txt,.md"));
    await user.type(screen.getByPlaceholderText(t.questions.answer.textPlaceholder), "Önce bu");
    await user.upload(doc, new File(["x"], "not.txt", { type: "text/plain" }));
    expect(await screen.findByDisplayValue(/Önce bu\s+Belgeden gelen metin/)).toBeInTheDocument();
    expect(screen.getByText(t.questions.entry.importing.imported("not.txt", "20"))).toBeInTheDocument();
    const big = new File(["x"], "big.wav", { type: "audio/wav" });
    Object.defineProperty(big, "size", { value: 300 * 1024 * 1024 });
    fireEvent.change(inputs[0], { target: { files: [big] } });
    expect(await screen.findByText(t.questions.entry.importing.tooLarge)).toBeInTheDocument();
  });

  test("audio import over an existing recording asks first", async () => {
    const q = Q()[0];
    backend({ import_answer_audio: answer(q.id, { rawText: null, status: "recorded" }), transcribe_answer: answer(q.id, { rawText: "Dosyadan" }) });
    const user = userEvent.setup();
    const { container } = render(<Harness initial={{ [q.id]: answer(q.id, { rawText: null, status: "recorded" }) }} />);
    const audio = container.querySelectorAll<HTMLInputElement>("input[type=file]")[0];
    await user.upload(audio, new File(["a"], "ses.m4a", { type: "audio/mp4" }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: t.questions.entry.confirm.importAction }));
    expect(await screen.findByDisplayValue("Dosyadan")).toBeInTheDocument();
  });
});

describe("question navigation", () => {
  test("buttons, arrow keys and the sidebar move between questions and remember the last one", async () => {
    setDeviceLanguage("en");
    backend();
    const user = userEvent.setup();
    const [first, second, third] = Q();
    const { unmount } = render(<Harness />);
    await user.click(view().getByRole("button", { name: t.questions.view.next }));
    expect(view().getByRole("heading", { level: 1, name: second.text })).toBeInTheDocument();
    await user.keyboard("{ArrowRight}");
    expect(view().getByRole("heading", { level: 1, name: third.text })).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    await user.click(view().getByRole("button", { name: t.questions.view.prev }));
    expect(view().getByRole("heading", { level: 1, name: first.text })).toBeInTheDocument();
    expect(view().getByRole("button", { name: t.questions.view.prev })).toBeDisabled();
    await user.click(view().getByRole("button", { name: t.questions.view.next }));
    unmount();
    render(<Harness />);
    expect(view().getByRole("heading", { level: 1, name: second.text })).toBeInTheDocument();
  });

  test("an initial question wins over the remembered one and the sidebar filters", async () => {
    setDeviceLanguage("en");
    backend();
    const user = userEvent.setup();
    const last = Q()[Q().length - 1];
    render(<Harness initialId={last.id} initial={{ [Q()[0].id]: answer(Q()[0].id), [Q()[1].id]: answer(Q()[1].id, { status: "recorded", rawText: null }) }} />);
    expect(view().getByRole("heading", { level: 1, name: last.text })).toBeInTheDocument();
    expect(view().getByRole("button", { name: t.questions.view.next })).toBeDisabled();
    await user.type(screen.getByRole("searchbox", { name: t.questions.sidebar.searchLabel }), Q()[1].id);
    await waitFor(() => expect(screen.getByText(t.questions.sidebar.countFiltered(1, Q().length))).toBeInTheDocument());
    await user.click(within(document.querySelector("aside")!).getAllByRole("button", { name: new RegExp(t.questions.number(Q()[1].index + 1)) }).at(-1)!);
    expect(view().getByRole("heading", { level: 1, name: Q()[1].text })).toBeInTheDocument();
    await user.clear(screen.getByRole("searchbox", { name: t.questions.sidebar.searchLabel }));
    await user.type(screen.getByRole("searchbox", { name: t.questions.sidebar.searchLabel }), "zzzzzz-nothing");
    expect(await screen.findByText(t.ui.noResults.searched(t.common.nouns.question))).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: t.ui.noResults.clearSearch }).at(-1)!);
    expect(screen.getByRole("searchbox", { name: t.questions.sidebar.searchLabel })).toHaveValue("");
  });

  test("without the speech model the editor says so", () => {
    setDeviceLanguage("en");
    backend();
    const q = Q()[0];
    onCommand("recording_file", null);
    render(<Harness modelReady={false} initial={{ [q.id]: answer(q.id, { rawText: null, status: "recorded" }) }} />);
    expect(screen.getByText(t.questions.view.modelRequired)).toBeInTheDocument();
    expect(screen.getByText(t.questions.entry.audio.needModel)).toBeInTheDocument();
    expect(view().getByRole("button", { name: t.questions.entry.audio.transcribe })).toBeDisabled();
  });
});
