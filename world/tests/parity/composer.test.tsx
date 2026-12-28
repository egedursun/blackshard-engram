import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Composer as BlackshardComposer } from "@/components/chat/composer";
import { Composer as WorldComposer, type ComposerLabels } from "../../src/ui/chat/composer";
import { shape, sideBySide } from "./side";

const LABELS: ComposerLabels = { placeholder: "Message", placeholderNarrow: "Message", attach: "Add an image or document", send: "Send", queue: "Queue", sendNow: "Send now", sendNowHint: "", stop: "Stop", stopping: "Stopping", preparing: "Preparing…", removeFile: "Remove file", removeFileNamed: (n) => `Remove ${n}`, files: "Files", hint: "Enter to send", label: "Message" } as ComposerLabels;

const ignore = (name: string, el: Element) => name.startsWith("data-") || name === "id" || name === "aria-describedby" || (el.tagName === "INPUT" && name === "aria-label");

function clean(lines: string[]): string {
  return lines.map((l) => l.replace("@container/composer ", "")).join("\n");
}

describe("the composer looks the same in World's chat as in BlackShard's", () => {
  it("empty and idle", async () => {
    const sides = sideBySide(
      <BlackshardComposer sessionId={null} running={false} disabled={false} disabledReason={null} canRecord onSend={async () => true} onStop={() => {}} ensureSession={async () => null} placeholder="Message" />,
      <WorldComposer value="" onChange={() => {}} onSend={() => true} onStop={() => {}} onFiles={() => {}} onRemove={() => {}} files={[]} running={null} canSend={false} labels={LABELS} mic={{ available: true, sending: false, recording: null, error: null, onStart: () => {}, onSend: () => {}, onDiscard: () => {}, labels: { start: "Record a voice message", sending: "Transcribing", recording: "Recording", discard: "Discard", send: "Send" } } as never} />,
    );
    await act(async () => {});
    const form = sides.world.querySelector("form")!;
    const theirs = sides.blackshard;
    const row = (root: Element) => root.querySelector(":scope > div.flex.items-end")!;
    expect(clean(shape(row(form), ignore))).toBe(clean(shape(row(theirs), ignore)));
  });
});
