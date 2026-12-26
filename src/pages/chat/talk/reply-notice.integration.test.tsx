import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatMessage, ChatSession } from "@/lib/api";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { AssistantMessage, UserMessage } from "@/pages/chat/message-row";
import { NOW, PROFILE_ID, inLanguages, installBackend, message, session } from "@/test/backend";
import talk from "@/test/fixtures/talk.json";

const data = talk as unknown as Record<string, unknown> & { out: { items: ChatSession[] }; in: { items: ChatSession[] } };
const user = userEvent.setup({ delay: null });
const PEER = "00".repeat(16);
const CONVERSATION = "c2".repeat(16);
const REPLY = "Önce LLVM'in Auto-Vectorization belgesini oku, sonra küçük bir döngüyü -Rpass ile derle.";
const own = session({ id: "k1".repeat(16), title: "Derleyici sorusu" });

function kendi(pane: "contact" | "room" = "contact"): ChatMessage[] {
  return [
    message({ sessionId: own.id, role: "user", content: { text: "Deniz'in Expert'ine iyi bir kaynak sor.", attachments: [] }, createdAt: NOW - 40 * 60_000 }),
    message({
      sessionId: own.id,
      role: "assistant",
      content: { blocks: [{ type: "tool", id: "k1", name: "engram_contact", input: { to: PEER, specters: ["expert"], message: "Hangi kaynağı önerirsin?", price: 2 }, status: "done", result: JSON.stringify({ status: "sent", message_id: "t3".repeat(16), conversation: CONVERSATION }) }] },
      createdAt: NOW - 35 * 60_000,
    }),
    message({
      sessionId: own.id,
      role: "user",
      content: { text: REPLY, attachments: [], origin: { kind: "collective_reply", peer: PEER, name: "Deniz Kaya", conversation: CONVERSATION, message: "t3".repeat(16), specters: ["expert"], pane, ...(pane === "room" ? { room: "r1".repeat(16) } : {}) } },
      createdAt: NOW - 30 * 60_000,
    }),
  ];
}

const contacts = [{ thread: { direction: "out", peer: PEER, conversation: CONVERSATION, kind: "a2a", sessionId: own.id, specters: ["expert"], createdAt: NOW - 36 * 60_000 }, person: { peer: PEER, name: "Deniz Kaya", photo: null, saved: true, blocked: false, updatedAt: NOW }, messages: [] }];

function open(tab: "own" | "out" | "in", target: ChatSession, extra: Record<string, unknown> = {}, ownMessages: ChatMessage[] = kendi()) {
  installBackend({
    chat_sessions_page: (a: { tab: string }) => (a.tab === "out" || a.tab === "in" ? data[a.tab] : { items: [own], nextOffset: null, total: 1 }),
    chat_messages: (a: { sessionId: string }) => (a.sessionId === own.id ? ownMessages : (data[`messages:${a.sessionId}`] ?? [])),
    collective_thread: (a: { sessionId: string }) => data[`thread:${a.sessionId}`] ?? null,
    collective_thread_specters: null,
    collective_agent_conversations: (a: { sessionId: string }) => (a.sessionId === own.id ? contacts : []),
    ...extra,
  });
  localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(target.id));
  localStorage.setItem(`blackshard.chat.tab.${PROFILE_ID}`, JSON.stringify(tab));
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

function list(): HTMLElement {
  return document.querySelector("ol.space-y-7") as HTMLElement;
}

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => resetComposerDrafts());

describe("a Specter's reply to the clone's own contact", () => {
  test(
    "shows in the clone's chat only as a notice that opens the conversation with the reply",
    inLanguages(async () => {
      const view = open("own", own);
      const notice = (await screen.findByText(t.chat.talk.replyNotice.replied)).closest("[data-reply-notice]") as HTMLElement;
      expect(notice).toHaveAttribute("data-reply-notice", "contact");
      expect(within(notice).getByText("Deniz Kaya")).toBeInTheDocument();
      expect(list().textContent).not.toContain(REPLY);
      expect(notice.querySelector(".rounded-2xl")).toBeNull();
      await user.click(within(notice).getByRole("button", { name: new RegExp(t.chat.talk.replyNotice.open) }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(t.chat.talk.contact.with("Deniz Kaya"))).toBeInTheDocument();
      expect(await within(dialog).findByText(/Auto-Vectorization belgesini oku/)).toBeInTheDocument();
      view.unmount();
    }),
  );

  test(
    "a reply heard in the clone's room is a room notice",
    inLanguages(async () => {
      const view = open("own", own, {}, kendi("room"));
      const notice = (await screen.findByText(t.chat.talk.replyNotice.inRoom)).closest("[data-reply-notice]") as HTMLElement;
      expect(notice).toHaveAttribute("data-reply-notice", "room");
      expect(list().textContent).not.toContain(REPLY);
      view.unmount();
    }),
  );

  test(
    "is reachable from the person's Giden thread, which otherwise renders as before",
    inLanguages(async () => {
      const giden = data.out.items[0];
      const view = open("out", giden, { collective_clone_threads: (a: { peer: string }) => (a.peer === PEER ? { contacts, rooms: [] } : { contacts: [], rooms: [] }) });
      expect(await screen.findByText(/Önce LoopVectorize geçişinin maliyet modelini oku/)).toBeInTheDocument();
      const line = (await screen.findByText(t.chat.talk.cloneThreads.title)).closest("[data-clone-threads]") as HTMLElement;
      await user.click(within(line).getByRole("button", { name: new RegExp(t.chat.talk.cloneThreads.contact) }));
      const dialog = await screen.findByRole("dialog");
      expect(await within(dialog).findByText(/Auto-Vectorization belgesini oku/)).toBeInTheDocument();
      view.unmount();
    }),
  );
});

describe("conversations the owner has with others", () => {
  test(
    "an owner-initiated Giden thread shows the Specter's replies as full message rows, never as notices",
    inLanguages(async () => {
      const giden = data.out.items[0];
      const view = open("out", giden);
      expect(await screen.findByText(/Önce LoopVectorize geçişinin maliyet modelini oku/)).toBeInTheDocument();
      expect(list().textContent).toContain("Önce LoopVectorize geçişinin maliyet modelini oku");
      expect(document.querySelector("[data-reply-notice]")).toBeNull();
      expect(document.querySelector("[data-clone-threads]")).toBeNull();
      view.unmount();
    }),
  );

  test(
    "a Gelen thread keeps the replies its Specter heard back as message rows",
    inLanguages(async () => {
      const gelen = data.in.items[0];
      const view = open("in", gelen);
      expect(await screen.findByText(/Yeni başlayan biri için en kolayı şeffaf bir taban sırrıdır/)).toBeInTheDocument();
      expect(document.querySelector("[data-reply-notice]")).toBeNull();
      view.unmount();
    }),
  );

  test("a room reply in Giden and a reply heard in a Gelen chain stay full message rows", () => {
    const ROOM_REPLY = "Önce ölçüm: her gece çalışan bir performans takımı.";
    const roomReply = message({ sessionId: "s0".repeat(16), role: "assistant", content: { blocks: [{ type: "text", text: ROOM_REPLY }], origin: { kind: "collective_reply", peer: PEER, name: "Deniz Kaya", conversation: CONVERSATION, message: "t1".repeat(16), room: "r0".repeat(16) } } });
    const chainReply = message({ sessionId: "i1".repeat(16), role: "user", content: { text: REPLY, attachments: [], origin: { kind: "collective_reply", peer: PEER, name: "Deniz Kaya", conversation: CONVERSATION, message: "t2".repeat(16) } } });
    render(
      <ol>
        <AssistantMessage message={roomReply} isLast={false} canRegenerate={false} fixed author={{ name: "Deniz Kaya", photo: null, seed: PEER }} speech={null} canSpeak={false} profileId={PROFILE_ID} name="Elif" initial="E" specterName="Expert" photos={new Map()} labelFor={() => null} activeArtifact={null} helpers={[]} onOpenHelper={() => undefined} onRetry={() => undefined} onSpeak={() => undefined} onOpenSettings={() => undefined} onOpenArtifact={() => undefined} />
        <UserMessage message={chainReply} onOpenArtifact={() => undefined} canRewind={false} onRewind={() => undefined} />
      </ol>,
    );
    expect(screen.getByText(ROOM_REPLY)).toBeInTheDocument();
    expect(screen.getByText(/Auto-Vectorization belgesini oku/)).toBeInTheDocument();
    expect(document.querySelector("[data-reply-notice]")).toBeNull();
  });
});
