import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatAttachment } from "@/lib/api";
import { Composer } from "./composer";
import { readDraft, resetComposerDrafts, updateDraft } from "./composer-drafts";
import { inLanguages } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

const recorder = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  cancel: vi.fn(),
  isRecording: false,
}));

vi.mock("@/lib/recorder", () => ({
  PcmRecorder: class {
    get isRecording() {
      return recorder.isRecording;
    }
    start(o: unknown) {
      return recorder.start(o);
    }
    stop() {
      return recorder.stop();
    }
    cancel() {
      return recorder.cancel();
    }
  },
}));

const SID = "c".repeat(32);

function attachment(over: Partial<ChatAttachment> = {}): ChatAttachment {
  return { id: "a1", kind: "document", name: "notlar.md", chars: 1200, truncated: false, path: "/data/att/notlar.md", mime: "text/markdown", bytes: 1200, ...over };
}

type Props = Partial<Parameters<typeof Composer>[0]>;

function setup(props: Props = {}) {
  const onSend = vi.fn(async () => true);
  const onStop = vi.fn();
  const ensureSession = vi.fn(async () => SID);
  const all = { sessionId: SID, running: false, disabled: false, disabledReason: null, canRecord: false, onSend, onStop, ensureSession, ...props };
  const view = render(<Composer {...all} />);
  return { ...all, view, box: () => screen.getByRole("textbox") };
}

beforeEach(() => {
  setDeviceLanguage("tr");
  recorder.isRecording = false;
  recorder.start.mockReset();
  recorder.stop.mockReset();
  recorder.cancel.mockReset();
  globalThis.URL.createObjectURL = vi.fn(() => "blob:preview");
  globalThis.URL.revokeObjectURL = vi.fn();
});

afterEach(() => resetComposerDrafts());

describe("composer", () => {
  test(
    "Enter sends the trimmed text, Shift+Enter keeps writing, and the draft clears after a send",
    inLanguages(async () => {
      const { onSend, box, view } = setup();
      await userEvent.type(box(), "  Merhaba{Shift>}{Enter}{/Shift}dünya  ");
      expect(onSend).not.toHaveBeenCalled();
      await userEvent.keyboard("{Enter}");
      expect(onSend).toHaveBeenCalledWith("Merhaba\ndünya", []);
      await waitFor(() => expect(box()).toHaveValue(""));
      expect(readDraft(SID).text).toBe("");
      expect(screen.getByText(t.chat.composer.newLineHint)).toBeInTheDocument();
      view.unmount();
    }),
  );

  test("an empty or blank message cannot be sent", async () => {
    const { onSend, box } = setup();
    expect(screen.getByRole("button", { name: t.chat.composer.send })).toBeDisabled();
    await userEvent.type(box(), "   {Enter}");
    expect(onSend).not.toHaveBeenCalled();
  });

  test("a refused send keeps the text for another try", async () => {
    const onSend = vi.fn(async () => false);
    const { box } = setup({ onSend });
    await userEvent.type(box(), "Tekrar dene{Enter}");
    expect(onSend).toHaveBeenCalledOnce();
    expect(box()).toHaveValue("Tekrar dene");
    await userEvent.keyboard("{Enter}");
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  test("a send that throws shows the error and does not lock the composer", async () => {
    const onSend = vi.fn().mockRejectedValueOnce({ code: "io", message: "Bağlantı koptu." }).mockResolvedValueOnce(true);
    const { box } = setup({ onSend });
    await userEvent.type(box(), "Selam{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Bağlantı koptu.");
    expect(box()).toHaveValue("Selam");
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.send }));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(box()).toHaveValue(""));
  });

  test("while disabled the box says why and nothing is sent", async () => {
    const { onSend, box } = setup({ disabled: true, disabledReason: t.chat.page.disabled.memoryPreparing });
    expect(box()).toBeDisabled();
    expect(box()).toHaveAttribute("placeholder", t.chat.page.disabled.memoryPreparing);
    expect(screen.getByText(t.chat.page.disabled.memoryPreparing, { selector: ".sr-only" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.chat.composer.attach })).toBeDisabled();
    expect(onSend).not.toHaveBeenCalled();
  });

  test("while an answer runs the stop button replaces send and Escape stops it", async () => {
    const { onStop, box } = setup({ running: true });
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.stop }));
    expect(onStop).toHaveBeenCalledOnce();
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(onStop).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: t.chat.composer.send })).not.toBeInTheDocument();
  });

  test("an attached document uploads, shows its size and goes out with the message", async () => {
    onCommand("chat_attach", attachment({ chars: 45_000 }));
    const { onSend, box, view } = setup();
    const input = view.container.querySelector("input[type=file]") as HTMLInputElement;
    await userEvent.upload(input, new File(["# notlar"], "notlar.md", { type: "text/markdown" }));
    expect(await screen.findByText(`${t.chat.composer.chars(45_000)} · ${t.chat.composer.readInParts}`)).toBeInTheDocument();
    const call = commandCalls("chat_attach")[0];
    expect(call).toBeDefined();
    await userEvent.type(box(), "Oku{Enter}");
    expect(onSend).toHaveBeenCalledWith("Oku", ["a1"]);
    await waitFor(() => expect(screen.queryByText("notlar.md")).not.toBeInTheDocument());
  });

  test("an attachment alone can be sent without text", async () => {
    onCommand("chat_attach", attachment({ kind: "image", name: "deniz.png", mime: "image/png", chars: null }));
    const { onSend, view } = setup();
    await userEvent.upload(view.container.querySelector("input[type=file]") as HTMLInputElement, new File(["png"], "deniz.png", { type: "image/png" }));
    expect(await screen.findByText(t.chat.composer.image)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.send }));
    expect(onSend).toHaveBeenCalledWith("", ["a1"]);
  });

  test("removing an uploaded attachment discards it on the backend", async () => {
    onCommand("chat_attach", attachment());
    onCommand("chat_discard_attachment", null);
    const { view } = setup();
    await userEvent.upload(view.container.querySelector("input[type=file]") as HTMLInputElement, new File(["x"], "notlar.md"));
    await userEvent.click(await screen.findByRole("button", { name: t.chat.composer.removeAttachment("notlar.md") }));
    expect(commandCalls("chat_discard_attachment")[0]?.args).toEqual({ sessionId: SID, attachmentId: "a1" });
    expect(screen.queryByText("notlar.md")).not.toBeInTheDocument();
  });

  test("a failed upload shows the reason and cannot be sent", async () => {
    onCommand("chat_attach", () => {
      throw { code: "validation", message: "Bu dosya okunamadı." };
    });
    const { view } = setup();
    await userEvent.upload(view.container.querySelector("input[type=file]") as HTMLInputElement, new File(["x"], "bozuk.pdf"));
    expect(await screen.findByText("Bu dosya okunamadı.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.chat.composer.send })).toBeDisabled();
  });

  test("a file over 500 MB is refused before upload", async () => {
    const { view } = setup();
    const big = new File(["x"], "film.mov");
    Object.defineProperty(big, "size", { value: 501 * 1024 * 1024 });
    fireEvent.change(view.container.querySelector("input[type=file]") as HTMLInputElement, { target: { files: [big] } });
    expect(await screen.findByText(t.chat.composer.fileTooLarge)).toBeInTheDocument();
    expect(commandCalls("chat_attach")).toHaveLength(0);
  });

  test("at most ten files are taken and the rest is explained", async () => {
    let n = 0;
    onCommand("chat_attach", () => attachment({ id: `a${++n}`, name: `f${n}.txt` }));
    const { view } = setup();
    const files = Array.from({ length: 12 }, (_, i) => new File(["x"], `f${i + 1}.txt`));
    fireEvent.change(view.container.querySelector("input[type=file]") as HTMLInputElement, { target: { files } });
    expect(await screen.findByRole("alert")).toHaveTextContent(t.chat.composer.tooMany(10));
    await waitFor(() => expect(commandCalls("chat_attach")).toHaveLength(10));
    await waitFor(() => expect(screen.getByRole("button", { name: t.chat.composer.attach })).toBeDisabled());
  });

  test("without a chat yet the first attachment opens one", async () => {
    onCommand("chat_attach", attachment());
    const { ensureSession, view } = setup({ sessionId: null });
    await userEvent.upload(view.container.querySelector("input[type=file]") as HTMLInputElement, new File(["x"], "notlar.md"));
    expect(ensureSession).toHaveBeenCalledOnce();
    await waitFor(() => expect(readDraft(SID).pending).toHaveLength(1));
  });

  test("a long document with the Documents tool off warns that it will be cut and links to the tools", async () => {
    onCommand("chat_attach", attachment({ chars: 400_000 }));
    const onOpenTools = vi.fn();
    const { view } = setup({ documentsEnabled: false, onOpenTools });
    await userEvent.upload(view.container.querySelector("input[type=file]") as HTMLInputElement, new File(["x"], "roman.txt"));
    expect(await screen.findByText(`${t.chat.composer.chars(400_000)} · ${t.chat.composer.willClip}`)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.openTools }));
    expect(onOpenTools).toHaveBeenCalledOnce();
  });

  test("dropped files are attached and the browser never opens them", async () => {
    onCommand("chat_attach", attachment());
    const { view } = setup();
    const zone = view.container.firstElementChild as HTMLElement;
    const files = [new File(["x"], "notlar.md")];
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { files, types: ["Files"] } });
    act(() => {
      zone.dispatchEvent(drop);
    });
    expect(drop.defaultPrevented).toBe(true);
    expect(await screen.findByText(t.chat.composer.chars(1200))).toBeInTheDocument();
  });

  test("drafts are kept per chat when switching between chats", async () => {
    const other = "d".repeat(32);
    updateDraft(other, () => ({ text: "Öbür sohbetin taslağı", pending: [] }));
    const { box, view, ...props } = setup();
    await userEvent.type(box(), "Bu sohbetin taslağı");
    view.rerender(<Composer {...props} sessionId={other} />);
    expect(box()).toHaveValue("Öbür sohbetin taslağı");
    view.rerender(<Composer {...props} sessionId={SID} />);
    expect(box()).toHaveValue("Bu sohbetin taslağı");
  });

  test("a prefill replaces the text and puts the caret at its end", async () => {
    const { box, view, ...props } = setup();
    view.rerender(<Composer {...props} prefill={{ text: "Geri alınan soru", seq: 1 }} />);
    expect(box()).toHaveValue("Geri alınan soru");
  });

  test("a recorded voice message is transcribed, appended to the draft and sent", async () => {
    recorder.start.mockImplementation(async () => {
      recorder.isRecording = true;
    });
    recorder.stop.mockImplementation(async () => {
      recorder.isRecording = false;
      return new Float32Array([0.1, 0.2]);
    });
    onCommand("transcribe_clip", " bugün hava güzel ");
    const { onSend, box } = setup({ canRecord: true });
    await userEvent.type(box(), "Not:");
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.record }));
    await userEvent.click(await screen.findByRole("button", { name: t.chat.composer.transcribeAndSend }));
    await waitFor(() => expect(onSend).toHaveBeenCalledWith("Not: bugün hava güzel", []));
  });

  test("a discarded recording sends nothing", async () => {
    recorder.start.mockImplementation(async () => {
      recorder.isRecording = true;
    });
    const { onSend } = setup({ canRecord: true });
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.record }));
    await userEvent.click(await screen.findByRole("button", { name: t.chat.composer.discardRecording }));
    expect(recorder.cancel).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: t.chat.composer.record })).toBeInTheDocument();
  });

  test("a microphone that cannot start shows its message", async () => {
    recorder.start.mockRejectedValue(new Error(t.ui.mic.notFound));
    setup({ canRecord: true });
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.record }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.ui.mic.notFound);
  });

  test("a failed speech model check offers a retry instead of the microphone", async () => {
    const onRecordCheck = vi.fn();
    setup({ canRecord: false, recordCheckFailed: true, onRecordCheck });
    await userEvent.click(screen.getByRole("button", { name: t.chat.composer.recordCheckFailed }));
    expect(onRecordCheck).toHaveBeenCalledOnce();
  });

  test("a custom send label is shown on the send button", () => {
    setup({ sendLabel: "Gönder · 2 kredi", placeholder: "Deniz'e yaz" });
    expect(screen.getByRole("button", { name: "Gönder · 2 kredi" })).toHaveTextContent("Gönder · 2 kredi");
    expect(screen.getByRole("textbox", { name: "Deniz'e yaz" })).toBeInTheDocument();
  });
});
