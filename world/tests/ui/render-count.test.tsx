import { act } from "react";
import { describe, expect, it, vi } from "vitest";

const renders = vi.hoisted(() => new Map<string, number>());

vi.mock("../../src/ui/chat/markdown", async (load) => {
  const real = await load<typeof import("../../src/ui/chat/markdown")>();
  const Counted = (props: Parameters<typeof real.Markdown>[0]) => {
    const key = props.text.split(" ")[0];
    renders.set(key, (renders.get(key) ?? 0) + 1);
    return <real.Markdown {...props} />;
  };
  return { ...real, Markdown: Counted };
});

import { msg, rig, snapshot } from "./rig";

describe("streaming stays cheap", () => {
  it("re-renders only the streaming message when a delta arrives, and batches deltas per frame", async () => {
    const history = Array.from({ length: 300 }, (_, i) => msg({ message_id: i + 1, seq: i + 1, text: `m${i + 1} eski cevap`, created_at: 1_000 + i }));
    const r = await rig({ messages: history, manualFrames: true });
    r.push(snapshot());
    r.runFrames();
    r.push({ type: "message", ...msg({ message_id: 999, seq: 400, status: "streaming", text: "akan" }) });
    r.push({ type: "chat_state", answering: { conversation_id: 1, message_id: 999, stopping: false }, queued: [] });
    r.runFrames();
    expect(document.querySelectorAll("li[data-id]")).toHaveLength(301);
    renders.clear();
    const changed = new Set<Element>();
    const list = document.querySelector("[data-messages] ol")!;
    const observer = new MutationObserver((records) => {
      for (const rec of records) {
        const li = (rec.target instanceof Element ? rec.target : rec.target.parentElement)?.closest("li[data-id]");
        changed.add(li ?? rec.target as Element);
      }
    });
    observer.observe(list, { subtree: true, childList: true, characterData: true, attributes: true });
    r.push({ type: "chat_delta", message_id: 999, conversation_id: 1, text: " bir", at: 4 });
    r.push({ type: "chat_delta", message_id: 999, conversation_id: 1, text: " iki", at: 8 });
    r.push({ type: "chat_delta", message_id: 999, conversation_id: 1, text: " üç", at: 12 });
    expect(renders.size).toBe(0);
    expect(r.frames).toHaveLength(1);
    r.runFrames();
    await act(async () => await Promise.resolve());
    const records = observer.takeRecords();
    for (const rec of records) changed.add((rec.target instanceof Element ? rec.target : rec.target.parentElement)!.closest("li[data-id]")!);
    observer.disconnect();
    expect([...renders.entries()]).toEqual([["akan", 1]]);
    expect([...changed].map((el) => el?.getAttribute("data-id"))).toEqual(["999"]);
    expect(document.querySelector('li[data-id="999"] p')!.textContent).toBe("akan bir iki üç");
  });
});
