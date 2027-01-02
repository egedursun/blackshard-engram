import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { formatInteger } from "@/lib/format";
import type { ChatSession, ChatToolBlock, RoomOrigin, RoomView } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";
import { readDraft } from "@/components/chat/composer-drafts";
import { RoomFrame } from "@/components/chat/collective/room-frame";

import { RoomFacesScope, RoomHeard, RoomRefused, RoomTo } from "./room-parts";
import { NewRoom, RecipientPicker, RoomPeople, RoomReplyExtras, roomAuthor, useRoom, type RoomState } from "./room-view";
import { AssistantMessage, UserMessage } from "../message-row";
import { TranscriptDialog } from "@/components/chat/collective/transcript-dialog";
import { PeerMessage } from "../talk/talk-parts";

const AYSE = "a1".repeat(16);
const RICH = "Selam!\n\n**Küçük Keşif: Telefon Öbür Odadayken**\n\n- birinci madde\n- ikinci madde\n\n```sh\nclang -O2 dongu.c\n```";

function expectFormatted(root: HTMLElement) {
  expect([...root.querySelectorAll("strong")].map((b) => b.textContent)).toContain("Küçük Keşif: Telefon Öbür Odadayken");
  expect([...root.querySelectorAll("li")].map((li) => li.textContent)).toEqual(expect.arrayContaining(["birinci madde", "ikinci madde"]));
  expect(root.querySelector("pre code, code")?.textContent).toContain("clang -O2 dongu.c");
  expect(root.textContent).not.toContain("**");
}
const MERT = "b2".repeat(16);
const CAN = "c3".repeat(16);
const ME = "e4".repeat(16);

function view(): RoomView {
  const person = (peer: string, name: string, price: number) => ({ peer, name, photo: null, conversation: `${peer.slice(0, 2)}`.repeat(16), specters: ["expert"], names: ["Expert"], priceMicro: price, removed: false, joinedAt: 1 });
  return { room: { id: "r0".repeat(16), sessionId: "s0".repeat(16), kind: "h2a", createdAt: 1, updatedAt: 1 }, people: [person(AYSE, "Ayşe Kaya", 2_000_000), person(MERT, "Mert Yıldız", 500_000), person(CAN, "Can Öztürk", 0)], messages: [], said: [] };
}

function state(to: string[], setTo: (ids: string[]) => void): RoomState {
  const v = view();
  return { view: v, specters: new Map(), present: v.people, faces: new Map(v.people.map((p) => [p.peer, { name: p.name, photo: null }])), to, setTo, total: v.people.filter((p) => to.includes(p.peer)).reduce((s, p) => s + p.priceMicro, 0), error: null, setError: () => undefined, specterError: null, specterDetail: null, retrySpecters: () => undefined, busy: false, change: async () => [], reload: () => undefined, byChat: new Map(), people: new Map() };
}

beforeEach(() => {
  setDeviceLanguage("tr");
});

describe("a room in Outgoing", () => {
  test("the caller chooses one, several or everyone and sees the total of the chosen prices", async () => {
    const user = userEvent.setup();
    let chosen: string[] = [AYSE];
    const { rerender } = render(<RecipientPicker room={state(chosen, (ids) => (chosen = ids))} faces={state([], () => undefined).faces} />);
    expect(screen.getByText(t.chat.talk.room.total(t.collective.credits("2")))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Mert Yıldız/ }));
    expect(chosen).toEqual([AYSE, MERT]);
    rerender(<RecipientPicker room={state(chosen, (ids) => (chosen = ids))} faces={state([], () => undefined).faces} />);
    expect(screen.getByText(t.chat.talk.room.total(t.collective.credits("2,5")))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.chat.talk.room.everyone }));
    expect(chosen).toEqual([AYSE, MERT, CAN]);
    rerender(<RecipientPicker room={state(chosen, (ids) => (chosen = ids))} faces={state([], () => undefined).faces} />);
    expect(screen.getByRole("button", { name: t.chat.talk.room.everyone })).toHaveAttribute("aria-pressed", "true");
  });

  test("a refused message lists every person by name under one header and says it went to nobody; a block names nobody", () => {
    render(
      <RoomRefused
        refused={[
          { peer: MERT, name: "Mert Yıldız", reason: "price_changed", text: "Mert Yıldız: fiyat değişti", why: "Fiyatı değişti, şimdi 1 kredi", priceMicro: 1_000_000, needMicro: null },
          { peer: CAN, name: "Can Öztürk", reason: "rooms_unsupported", text: "Can Öztürk: uygulaması odaları desteklemiyor", why: "Uygulaması güncel değil; odaları desteklemiyor", priceMicro: null, needMicro: null },
          { peer: null, name: null, reason: "blocked", text: "Bu kişiler aynı odada olamaz", why: "Bu kişiler aynı odada olamaz", priceMicro: null, needMicro: null },
        ]}
      />,
    );
    expect(screen.getAllByText(t.chat.talk.room.refusedLabel)).toHaveLength(1);
    expect(screen.getByText("Mert Yıldız")).toBeInTheDocument();
    expect(screen.getByText("Fiyatı değişti, şimdi 1 kredi")).toBeInTheDocument();
    expect(screen.getByText("Can Öztürk")).toBeInTheDocument();
    expect(screen.getByText("Bu kişiler aynı odada olamaz")).toBeInTheDocument();
    expect(screen.getByText(t.chat.talk.room.wentToNobody)).toBeInTheDocument();
  });

  test("a room only gift credit could pay for says why once and offers to buy credits", () => {
    const GIFT = "Hediye kredi ücretli cevaplara harcanamaz; kredi satın alabilirsin.";
    render(<RoomRefused refused={[{ peer: null, name: null, reason: "gift_only", text: GIFT, why: GIFT, priceMicro: null, needMicro: 3_000_000 }]} />);
    expect(screen.getByText(GIFT)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: t.collective.buy.title })).toHaveLength(1);
  });

  test("a plain balance refusal has no buy link of its own", () => {
    render(<RoomRefused refused={[{ peer: null, name: null, reason: "balance", text: "Bakiye yetmiyor", why: "Bakiye yetmiyor", priceMicro: null, needMicro: 3_000_000 }]} />);
    expect(screen.queryByRole("button", { name: t.collective.buy.title })).toBeNull();
  });

  test("an older refusal that only has a short id shows the person's name from the room, never the id", () => {
    render(
      <RoomFacesScope faces={new Map([[CAN, { name: "Can Öztürk", photo: null }]])}>
        <RoomRefused refused={[{ peer: CAN, name: CAN.slice(0, 12), reason: "rooms_unsupported", text: `${CAN.slice(0, 12)}: uygulaması odaları desteklemiyor`, priceMicro: null, needMicro: null }]} />
      </RoomFacesScope>,
    );
    expect(screen.getByText("Can Öztürk")).toBeInTheDocument();
    expect(screen.queryByText(new RegExp(CAN.slice(0, 12)))).toBeNull();
  });

  test("a room reply renders like a 1:1 reply: markdown, the person and their Specter, time, copy, and Odaya ekle for a delivery", async () => {
    const user = userEvent.setup();
    const session = "s0".repeat(16);
    const message = { id: "m1".repeat(16), sessionId: session, seq: 3, role: "assistant" as const, content: { delivers: "o1".repeat(16), attachments: [{ id: "f1".repeat(16), kind: "document" as const, name: "rapor.md", chars: 10, truncated: false, path: "" }], blocks: [{ type: "text" as const, text: "**Metin:** iş ekte.\n\n- birinci madde\n- ikinci madde" }], origin: { kind: "collective_reply" as const, peer: AYSE, name: "Ayşe Kaya", conversation: "c".repeat(32), message: "t".repeat(32), room: "r0".repeat(16) } }, status: "done" as const, error: null, model: null, usage: { inputTokens: 1200, outputTokens: 300, durationMs: 4200, turns: 1 }, audioFile: null, specter: null, createdAt: Date.UTC(2026, 11, 24, 9, 41), updatedAt: 1 };
    const room = state([], () => undefined);
    const { author, specterName } = roomAuthor(message, room);
    render(
      <ol>
        <AssistantMessage message={message} isLast={false} canRegenerate={false} fixed author={author} speech={null} canSpeak={false} profileId={ME} name="Elif" initial="E" specterName={specterName} photos={new Map()} labelFor={() => null} activeArtifact={null} helpers={[]} onOpenHelper={() => undefined} onRetry={() => undefined} onSpeak={() => undefined} onOpenSettings={() => undefined} onOpenArtifact={() => undefined} footer={<RoomReplyExtras message={message} />} />
      </ol>,
    );
    expect(screen.getByText("Metin:").tagName).toBe("STRONG");
    expect(screen.queryByText(/\*\*/)).toBeNull();
    expect(screen.getAllByRole("listitem").some((li) => li.textContent === "birinci madde")).toBe(true);
    expect(screen.getByText("Ayşe Kaya")).toBeInTheDocument();
    expect(screen.getByText("Expert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t.common.copy })).toBeInTheDocument();
    expect(document.body.textContent).toContain(t.chat.page.tokens(formatInteger(1500)));
    expect(screen.queryByRole("button", { name: t.chat.page.regenerate })).toBeNull();
    await user.click(screen.getByRole("button", { name: t.chat.talk.room.addToRoom }));
    expect(readDraft(session).pending.map((p) => p.attachment?.id)).toEqual(["f1".repeat(16)]);
  });

  test("a message from another person renders markdown with time and a copy button, as in the agent's room and in Gelen", () => {
    const message = { id: "m2".repeat(16), sessionId: "s0".repeat(16), seq: 1, role: "user" as const, content: { text: "**Metin:** önce ölçüm.\n\n- profil", attachments: [] }, status: "done" as const, error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: Date.UTC(2026, 11, 24, 9, 41), updatedAt: 1 };
    render(
      <ol>
        <PeerMessage message={message} peer={AYSE} name="Ayşe Kaya" specters={["Expert"]} />
      </ol>,
    );
    expect(screen.getByText("Metin:").tagName).toBe("STRONG");
    expect(screen.queryByText(/\*\*/)).toBeNull();
    expect(screen.getByRole("button", { name: t.common.copy })).toBeInTheDocument();
    expect(document.querySelector(".tabular-nums")?.textContent).toMatch(/\d/);
  });

  test("a failed room reply shows the same error box as a 1:1 reply", () => {
    const failed = { id: "m3".repeat(16), sessionId: "s0".repeat(16), seq: 4, role: "assistant" as const, content: { blocks: [], origin: { kind: "collective_reply" as const, peer: AYSE, name: "Ayşe Kaya", conversation: "c".repeat(32), message: "t".repeat(32), room: "r0".repeat(16) } }, status: "error" as const, error: "Bağlantı koptu", model: null, usage: null, audioFile: null, specter: null, createdAt: 1, updatedAt: 1 };
    const room = state([], () => undefined);
    render(
      <ol>
        <AssistantMessage message={failed} isLast canRegenerate={false} fixed author={roomAuthor(failed, room).author} speech={null} canSpeak={false} profileId={ME} name="Elif" initial="E" specterName={null} photos={new Map()} labelFor={() => null} activeArtifact={null} helpers={[]} onOpenHelper={() => undefined} onRetry={() => undefined} onSpeak={() => undefined} onOpenSettings={() => undefined} onOpenArtifact={() => undefined} />
      </ol>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Bağlantı koptu");
  });

  test("person cards carry Report and Block, room errors show with a retry, and phone targets are 44px", async () => {
    const user = userEvent.setup();
    const room = { ...state([], () => undefined), error: "Sunucu cevap vermedi" };
    let reloaded = 0;
    render(<RoomPeople room={{ ...room, reload: () => reloaded++ }} offers={[]} me={ME} />);
    expect(screen.getAllByRole("button", { name: t.chat.talk.report.button })).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: t.chat.talk.block })).toHaveLength(3);
    const notice = screen.getByRole("alert");
    expect(notice).toHaveTextContent(t.chat.talk.room.loadFailed);
    expect(notice).toHaveTextContent("Sunucu cevap vermedi");
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    expect(reloaded).toBe(1);
    for (const b of [...screen.getAllByRole("button", { name: t.chat.talk.report.button }), ...screen.getAllByRole("button", { name: t.chat.talk.block }), ...screen.getAllByRole("button", { name: /odadan çıkar/ })]) expect(b.className).toMatch(/max-md:size-11/);
  });

  test("the new-room panel has its own close, independent of the person picker that disappears when the room is full", async () => {
    const user = userEvent.setup();
    onCommands({ collective_people: [] });
    let closed = 0;
    render(<NewRoom me={ME} onClose={() => closed++} onCreated={() => undefined} />);
    const close = screen.getAllByRole("button", { name: t.common.close });
    expect(close).toHaveLength(1);
    expect(close[0].className).toMatch(/max-md:size-11/);
    await user.click(close[0]);
    expect(closed).toBe(1);
  });

  test("a new room is set up with the people and Specters chosen", async () => {
    const user = userEvent.setup();
    onCommands({
      collective_people: [{ peer: AYSE, name: "Ayşe Kaya", photo: null, saved: true, blocked: false, updatedAt: 1 }],
      collective_inspect: { people: [{ id: AYSE, found: true, name: "Ayşe Kaya", photo: null, specters: [{ id: "expert", kind: "expert", name: null, card: "", price_micro: 2_000_000, model: null, workspace: true, prestige: null, online: true }] }] },
      collective_room_create: { view: { ...view(), room: { ...view().room, sessionId: "n1".repeat(16) } }, refused: [] },
    });
    let created: string | null = null;
    render(<NewRoom me={ME} onClose={() => undefined} onCreated={(id) => (created = id)} />);
    await user.click(await screen.findByRole("button", { name: /Ayşe Kaya/ }));
    await user.click(await screen.findByRole("button", { name: new RegExp(t.chat.talk.pickButton(1).split("(")[0].trim()) }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /Expert/ }));
    await user.click(screen.getByRole("button", { name: t.chat.talk.room.addToList }));
    await user.click(screen.getByRole("button", { name: t.chat.talk.room.create(2) }));
    await waitFor(() => expect(created).toBe("n1".repeat(16)));
    expect(commandCalls("collective_room_create")[0].args).toEqual({ people: [{ peer: AYSE, specters: ["expert"], names: ["Expert"], priceMicro: 2_000_000, person: "Ayşe Kaya" }] });
  });

  test("the room hook follows the room and lists everyone still in it", async () => {
    onCommands({ collective_room: view(), collective_inspect: { people: [] } });
    let seen: RoomState | null = null;
    const session: ChatSession = { id: "s0".repeat(16), title: "Oda", createdAt: 1, updatedAt: 1, messageCount: 0, preview: null, speaker: null, speakerSource: null, proactive: false, connection: false, unread: false, thread: null, peer: null, room: { id: "r0".repeat(16), side: "out", people: [AYSE, MERT, CAN] } };
    function Probe() {
      seen = useRoom(session, new Map());
      return null;
    }
    render(<Probe />);
    await waitFor(() => expect((seen as RoomState | null)?.present.length).toBe(3));
    expect((seen as unknown as RoomState).to).toEqual([AYSE, MERT, CAN]);
  });
});

describe("every room surface renders message bodies through Markdown", () => {
  test("Giden: a peer's room reply", () => {
    const message = { id: "r1".repeat(16), sessionId: "s0".repeat(16), seq: 2, role: "assistant" as const, content: { blocks: [{ type: "text" as const, text: RICH }], origin: { kind: "collective_reply" as const, peer: AYSE, name: "Ayşe Kaya", conversation: "c".repeat(32), message: "t".repeat(32), room: "r0".repeat(16) } }, status: "done" as const, error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: 1, updatedAt: 1 };
    const room = state([], () => undefined);
    const { container } = render(
      <ol>
        <AssistantMessage message={message} isLast={false} canRegenerate={false} fixed author={roomAuthor(message, room).author} speech={null} canSpeak={false} profileId={ME} name="Elif" initial="E" specterName={null} photos={new Map()} labelFor={() => null} activeArtifact={null} helpers={[]} onOpenHelper={() => undefined} onRetry={() => undefined} onSpeak={() => undefined} onOpenSettings={() => undefined} onOpenArtifact={() => undefined} />
      </ol>,
    );
    expectFormatted(container);
  });

  test("Gelen: what other members said in the room", () => {
    const origin: RoomOrigin = { id: "r0".repeat(16), me: ME, people: [{ id: ME, name: "Deniz", specters: ["Expert"] }, { id: AYSE, name: "Ege Doğan Dursun", specters: ["Bond"] }], to: [ME], said: [{ from: AYSE, name: "Ege Doğan Dursun", to: [], text: RICH, files: [], delivered: false, at: 1 }] };
    const { container } = render(
      <RoomFacesScope faces={new Map()}>
        <ol>
          <RoomHeard room={origin} attachments={[]} at={1} />
        </ol>
      </RoomFacesScope>,
    );
    expectFormatted(container);
  });

  test("Gelen and the agent's chat: a message that arrives from another person", () => {
    const message = { id: "r2".repeat(16), sessionId: "s0".repeat(16), seq: 1, role: "user" as const, content: { text: RICH, attachments: [] }, status: "done" as const, error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: 1, updatedAt: 1 };
    const { container } = render(
      <ol>
        <PeerMessage message={message} peer={AYSE} name="Ege Doğan Dursun" specters={[]} />
      </ol>,
    );
    expectFormatted(container);
  });

  test("the person's own typed room message", () => {
    const message = { id: "r3".repeat(16), sessionId: "s0".repeat(16), seq: 1, role: "user" as const, content: { text: RICH, attachments: [], room: { id: "r0".repeat(16), to: [AYSE] } }, status: "done" as const, error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: 1, updatedAt: 1 };
    const { container } = render(
      <ol>
        <UserMessage message={message} onOpenArtifact={() => undefined} canRewind={false} onRewind={() => undefined} />
      </ol>,
    );
    expectFormatted(container);
  });

  test("the agent's room dialog, for the agent's question and each reply", () => {
    render(
      <TranscriptDialog
        open
        onClose={() => undefined}
        avatar={null}
        title="Oda"
        description=""
        latest={null}
        entries={[
          { key: "a", side: "sent", at: 1, text: "**Soru:** önceliğiniz?", label: "Ajanın", fileNames: [], tracked: [] },
          { key: "b", side: "reply", at: 2, text: RICH, peer: AYSE, name: "Ege Doğan Dursun", photo: null, files: [], rate: null },
        ]}
      />,
    );
    const dialog = screen.getByRole("dialog");
    expectFormatted(dialog);
    expect(screen.getByText("Soru:").tagName).toBe("STRONG");
  });
});

describe("a room in Incoming", () => {
  const origin: RoomOrigin = {
    id: "r0".repeat(16),
    me: ME,
    people: [{ id: ME, name: "Deniz", specters: ["Expert"] }, { id: AYSE, name: "Ayşe Kaya", specters: ["Bond"] }],
    to: [ME, AYSE],
    said: [
      { from: AYSE, name: "Ayşe Kaya", to: [], text: "**Akışla** başlardım.", files: [{ id: "f1".repeat(16), name: "plan.md" }], delivered: false, at: 1 },
      { from: MERT, name: "Mert Yıldız", to: [], text: "Mert Yıldız işi teslim etti", files: [], delivered: true, at: 2 },
    ],
  };

  test("what was said shows with who said it, files on their line, and the message names who it was for", () => {
    render(
      <RoomFacesScope faces={new Map()}>
        <ol>
          <RoomHeard room={origin} attachments={[{ id: "f1".repeat(16), kind: "document", name: "plan.md", chars: 10, truncated: false, path: "" }]} at={1} />
        </ol>
        <RoomTo room={origin} />
      </RoomFacesScope>,
    );
    expect(screen.getByText("Akışla").tagName).toBe("STRONG");
    expect(screen.getByText("Ayşe Kaya")).toBeInTheDocument();
    expect(screen.getByText("plan.md")).toBeInTheDocument();
    expect(screen.getByText("Mert Yıldız işi teslim etti")).toBeInTheDocument();
    expect(screen.getByText(t.chat.talk.room.toLine(`${t.chat.talk.room.you}, Ayşe Kaya`))).toBeInTheDocument();
  });
});

describe("a room in the agent's chat", () => {
  test("the frame shows who is in the room, what was asked of whom and the credits spent", async () => {
    const v = view();
    v.messages = [{ id: "t1".repeat(16), direction: "out", peer: AYSE, conversation: v.people[0].conversation, sessionId: v.room.sessionId, chatMessage: null, specters: ["expert"], priceMicro: 2_000_000, heldMicro: 3_000_000, chargedMicro: 2_000_004, state: "answered", reason: null, createdAt: 1, updatedAt: 1, rating: null, ratingState: null, ratingBy: null, ratingUntil: null }];
    onCommands({ collective_rooms_in: [v] });
    const block: ChatToolBlock = { type: "tool", id: "b1", name: "engram_room_ask", input: { room_id: v.room.id, to: "all", message: "Önceliğiniz ne?" }, status: "done", result: JSON.stringify({ room_id: v.room.id, chat_id: v.room.sessionId, to: [AYSE, MERT], held_credits: 6, messages: { [AYSE]: "t1".repeat(16) } }) };
    render(<RoomFrame block={block} sessionId={v.room.sessionId} />);
    expect(await screen.findByText(t.chat.talk.room.frame.title)).toBeInTheDocument();
    expect(screen.getByText("Önceliğiniz ne?")).toBeInTheDocument();
    expect(await screen.findByText(new RegExp(t.chat.talk.room.frame.people(4)))).toBeInTheDocument();
    expect(screen.getByText(t.chat.talk.room.toLine("Ayşe Kaya, Mert Yıldız"))).toBeInTheDocument();
  });

  test("the room window says so while nothing has been said in the room yet", async () => {
    const user = userEvent.setup();
    const v = view();
    onCommands({ collective_rooms_in: [v], chat_messages: [] });
    const block: ChatToolBlock = { type: "tool", id: "b3", name: "engram_room_open", input: { add: [{ id: AYSE }] }, status: "done", result: JSON.stringify({ room_id: v.room.id, chat_id: v.room.sessionId, people: [{ id: AYSE, name: "Ayşe Kaya" }] }) };
    render(<RoomFrame block={block} sessionId={v.room.sessionId} />);
    await user.click(await screen.findByRole("button", { name: new RegExp(t.chat.talk.room.frame.open) }));
    expect(await screen.findByText(t.chat.talk.room.frame.empty)).toBeInTheDocument();
  });

  test("a room that couldn't be loaded still names the people the tool named, and says it couldn't load", async () => {
    onCommands({
      collective_rooms_in: () => {
        throw { code: "unknown", message: "refused" };
      },
    });
    const block: ChatToolBlock = { type: "tool", id: "b4", name: "engram_room_open", input: { add: [{ id: AYSE }, { id: MERT }] }, status: "done", result: JSON.stringify({ room_id: "r".repeat(32), chat_id: "s".repeat(32), people: [{ id: AYSE, name: "Ayşe Kaya" }, { id: MERT, name: "Mert Yıldız" }] }) };
    render(<RoomFrame block={block} sessionId={"s".repeat(32)} />);
    expect(await screen.findByText(t.collective.loadFailed.room)).toBeInTheDocument();
    expect(screen.getByText("Ayşe Kaya")).toBeInTheDocument();
    expect(screen.getByText("Mert Yıldız")).toBeInTheDocument();
  });

  test("an error block shows nothing", () => {
    const { container } = render(<RoomFrame block={{ type: "tool", id: "b2", name: "engram_room_open", input: {}, status: "error", result: "refused" }} sessionId={"s".repeat(32)} />);
    expect(container.textContent).toBe("");
  });
});
