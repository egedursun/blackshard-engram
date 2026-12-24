import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { msg, rig, settle, snapshot } from "./rig";

describe("messages removed by going back in a chat", () => {
  it("drop from every open screen, and the count and the activity window are read again", async () => {
    const r = await rig({
      messages: [
        msg({ message_id: 1, seq: 1, role: "person", text: "Merhaba" }),
        msg({ message_id: 2, seq: 2, text: "Selam" }),
        msg({ message_id: 3, seq: 3, role: "person", text: "Notu değiştir" }),
        msg({ message_id: 4, seq: 4, text: "Değiştirdim." }),
      ],
    });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    act(() => r.c.toggleActivity(true));
    await settle();
    const listed = r.api.activity.mock.calls.length;
    const counted = r.api.conversations.mock.calls.length;
    r.push({ type: "messages_removed", conversation_id: 1, from_seq: 3 });
    await act(async () => {
      await new Promise((ok) => setTimeout(ok, 400));
    });
    expect(r.$$("li[data-id]").map((li) => li.getAttribute("data-id"))).toEqual(["1", "2"]);
    expect(r.c.state.messages.map((m) => m.seq)).toEqual([1, 2]);
    expect(r.api.activity.mock.calls.length).toBeGreaterThan(listed);
    expect(r.api.conversations.mock.calls.length).toBeGreaterThan(counted);
  });

  it("leave another conversation's open messages alone", async () => {
    const r = await rig({ messages: [msg({ message_id: 1, seq: 1, role: "person", text: "Merhaba" }), msg({ message_id: 2, seq: 2, text: "Selam" })] });
    r.push(snapshot());
    await act(() => r.c.select(1));
    await settle();
    r.push({ type: "messages_removed", conversation_id: 2, from_seq: 1 });
    expect(r.c.state.messages.map((m) => m.seq)).toEqual([1, 2]);
  });
});
