import { fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { C1, msg, rig, settle, snapshot, type Rig } from "./rig";

function type(r: Rig, value: string) {
  fireEvent.change(r.$("[data-composer] textarea")!, { target: { value } });
}

function enter(r: Rig) {
  fireEvent.keyDown(r.$("[data-composer] textarea")!, { key: "Enter" });
}

const draft = (r: Rig) => (r.$("[data-composer] textarea") as HTMLTextAreaElement).value;

describe("the panel keeps one person's chat apart from the next and in step with the server", () => {
  it("signing out forgets the conversations, the messages and the approvals; the next person's message goes to their own chat", async () => {
    const r = await rig({ messages: [msg({ message_id: 5, role: "person", text: "A'nın sırrı" })] });
    r.push(snapshot({ approvals: [{ actor: "agent", job_id: "j", call_id: "c", tool: "web_search", state: "waiting", item: null }] }));
    await settle();
    expect(document.body.textContent).toContain("A'nın sırrı");
    expect(r.c.state.approvals).toHaveLength(1);
    type(r, "yarım kalan");
    r.push({ type: "world_state", world_id: 1, name: "", open: false, reason: { code: "key_invalidated", tr: "Anahtar geçersiz.", en: "Key invalid." } });
    await settle();
    expect(r.$("[data-login]")).not.toBeNull();
    expect(r.c.state.selected).toBeNull();
    expect(r.c.state.messages).toEqual([]);
    expect(r.c.state.conversations).toEqual([]);
    expect(r.c.state.approvals).toEqual([]);
    expect(r.c.ui.draft).toBe("");
    expect(document.body.textContent).not.toContain("A'nın sırrı");
    r.api.conversations.mockResolvedValue({ conversations: [], total: 0, next_offset: null });
    r.api.messages.mockResolvedValue({ messages: [], total: 0, next_offset: null });
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_b" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    r.push(snapshot({ world: { world_id: 2, name: "", open: true, reason: null } }));
    await settle();
    expect(document.body.textContent).not.toContain("A'nın sırrı");
    type(r, "merhaba");
    enter(r);
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "merhaba", nonce: expect.any(String) });
  });

  it("does not send while the socket is down and keeps the draft for when it comes back", async () => {
    const r = await rig();
    r.push(snapshot());
    await settle();
    r.setSocket("closed");
    type(r, "kaybolmasın");
    enter(r);
    expect(r.sent.some((m) => (m as { type: string }).type === "send")).toBe(false);
    expect(draft(r)).toBe("kaybolmasın");
    expect((r.$('[data-action="send"]') as HTMLButtonElement).disabled).toBe(true);
    r.setSocket("open");
    enter(r);
    expect(r.sent.at(-1)).toEqual({ type: "send", text: "kaybolmasın", conversation_id: 1, nonce: expect.any(String) });
    expect(draft(r)).toBe("");
  });

  it("after a later snapshot it fetches the list and the open conversation again, so a lost delta is repaired", async () => {
    const r = await rig({ messages: [msg({ message_id: 9, text: "" })] });
    r.push(snapshot());
    await settle();
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "Mer", at: 0 });
    r.push({ type: "chat_delta", message_id: 9, conversation_id: 1, text: "ba", at: 5 }, 5);
    const lists = r.api.conversations.mock.calls.length;
    const pages = r.api.messages.mock.calls.length;
    r.api.messages.mockResolvedValue({ messages: [msg({ message_id: 9, text: "Merhaba" })], total: 1, next_offset: null });
    r.push(snapshot(), 5);
    await settle();
    expect(r.api.conversations.mock.calls.length).toBe(lists + 1);
    expect(r.api.messages.mock.calls.length).toBe(pages + 1);
    expect(r.c.message(9)!.text).toBe("Merhaba");
    expect(r.c.state.selected).toBe(1);
  });

  it("a snapshot of another world drops the old world's list and selection", async () => {
    const r = await rig({ messages: [msg({ message_id: 5, text: "eski evren" })] });
    r.push(snapshot());
    await settle();
    expect(r.c.state.selected).toBe(1);
    r.api.conversations.mockResolvedValue({ conversations: [{ ...C1, conversation_id: 30, title: "Yeni evren" }], total: 1, next_offset: null });
    r.api.messages.mockResolvedValue({ messages: [], total: 0, next_offset: null });
    r.push(snapshot({ world: { world_id: 9, name: "", open: true, reason: null } }));
    expect(r.c.state.messages.some((m) => m.text === "eski evren")).toBe(false);
    await settle();
    expect(r.c.state.conversations.map((c) => c.conversation_id)).toEqual([30]);
    expect(r.c.state.selected).toBe(30);
  });

  it("keeps attaching off with a hint until the server has told its limits", async () => {
    const r = await rig();
    const attach = () => r.$('[data-composer] button[aria-label]') as HTMLButtonElement;
    expect(attach().disabled).toBe(true);
    expect(attach().getAttribute("title")).toBe("Evrene bağlanınca dosya eklenebilir");
    await r.c.attach([new File(["x"], "a.txt")]);
    expect(r.api.upload).not.toHaveBeenCalled();
    r.push(snapshot());
    await settle();
    expect(attach().disabled).toBe(false);
    await r.c.attach([new File(["x"], "a.txt")]);
    expect(r.api.upload).toHaveBeenCalledTimes(1);
  });
});
