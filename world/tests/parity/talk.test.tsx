import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { ContactFrame as BlackshardContactFrame } from "@/components/chat/collective/contact-frame";
import { RoomFrame as BlackshardRoomFrame } from "@/components/chat/collective/room-frame";
import { ReplyNotice as BlackshardReplyNotice } from "@/components/chat/collective/reply-notice";
import { BlockButton as BlackshardBlockButton, DeliveryNote as BlackshardDeliveryNote, PeerBubble as BlackshardPeerBubble, ReceivedFiles as BlackshardReceivedFiles } from "@/pages/chat/talk/talk-parts";
import { ChatMediaProvider } from "@/components/chat/chat-media";
import type { MessageView } from "../../src/protocol";
import { CollectiveApiContext, CollectiveError, type CollectiveApi, type CollectiveState, type RoomsPage, type TalkMessage } from "../../src/ui/chat/collective/api";
import { ContactFrame } from "../../src/ui/chat/collective/contact-frame";
import { RoomFrame } from "../../src/ui/chat/collective/room-frame";
import { ReplyNotice } from "../../src/ui/chat/collective/reply-notice";
import { BlockButton } from "../../src/ui/chat/collective/report";
import { DeliveryNote, PeerBubble, ReceivedFiles } from "../../src/ui/chat/collective/talk-parts";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { MediaProvider } from "../../src/ui/chat/media";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { answers, asked, resetAnswers } from "./blackshard-api";
import { shape } from "./side";

const ignore = (name: string, el: Element) =>
  name.startsWith("data-") || name === "id" || name.startsWith("aria-labelledby") || name.startsWith("aria-describedby") || (["IMG", "VIDEO", "AUDIO"].includes(el.tagName) && name === "src") || (["dialog", "alertdialog"].includes(el.getAttribute("role") ?? "") && name === "class");

const PEER = "a".repeat(32);
const PEER2 = "b".repeat(32);
const CHAT = "chat-1";
const CONV = "conv-1";
const T = new Date(2026, 11, 20, 14, 5).getTime();
const T2 = T + 7 * 60_000;

const person = { peer: PEER, name: "Ayşe Yılmaz", photo: null, saved: false, blocked: false, updatedAt: T };

function talk(over: Partial<TalkMessage>): TalkMessage {
  return { id: "m", direction: "out", peer: PEER, conversation: CONV, sessionId: CHAT, chatMessage: null, specters: ["expert"], priceMicro: 2_000_000, heldMicro: 2_000_000, chargedMicro: null, state: "queued", reason: null, createdAt: T, updatedAt: T, rating: null, ratingState: null, ratingBy: null, ratingUntil: null, ...over };
}

const queued = talk({ id: "m1", createdAt: T });
const earlier = talk({ id: "m0", state: "answered", reason: "silent", chargedMicro: 1_500_000, heldMicro: 0, createdAt: T - 60_000 });

const conversations = [{ thread: { direction: "out" as const, peer: PEER, conversation: CONV, kind: "a2a" as const, sessionId: CHAT, specters: ["expert"], createdAt: T }, person, messages: [earlier, queued] }];

const STATE: CollectiveState = { chat_id: CHAT, conversation_id: 1, conversations, offers: [], owner: false, pay_limit_micro: null };

const contactInput = { to: PEER, specters: ["expert"], message: "Merhaba, bir sorum var.", files: ["teklif.pdf"] };

function worldMessage(over: Partial<MessageView> & { collective: Partial<NonNullable<MessageView["collective"]>> }): MessageView {
  const { collective, ...rest } = over;
  return {
    message_id: 7,
    conversation_id: 1,
    seq: 7,
    role: "engram",
    text: "Tabii, sor.",
    status: "done",
    created_at: T2,
    attachments: [],
    files: [],
    error: null,
    job_id: null,
    origin: null,
    usage: null,
    took_ms: null,
    origin_title: null,
    robots: null,
    ...rest,
    collective: { chat_id: CHAT, kind: "reply", blackshard_id: "bs-7", peer: PEER, name: "Ayşe Yılmaz", conversation: CONV, message: "m0", reply: "r1", specters: ["expert"], offer: null, offer_id: null, state: null, cause: null, reason: null, delivers: null, files: [], sent: [], room: null, at: null, ...collective },
  } as MessageView;
}

function fakeApi(over: Partial<CollectiveApi> = {}): CollectiveApi & { calls: string[] } {
  const calls: string[] = [];
  const api: CollectiveApi = {
    state: async () => STATE,
    accept: async () => {
      throw new Error("unused");
    },
    decline: async () => {
      throw new Error("unused");
    },
    rate: async () => {
      throw new Error("unused");
    },
    cancel: async (_c, m) => ({ ...queued, id: m, state: "cancelled" }),
    letters: async () => [],
    report: async () => ({ reference: "r", verified: 0 }),
    block: async () => undefined,
    rooms: async () => ROOMS,
    ...over,
  };
  return new Proxy(api, {
    get(target, key: string) {
      if (key === "calls") return calls;
      const f = target[key as keyof CollectiveApi] as (...a: unknown[]) => Promise<unknown>;
      return (...args: unknown[]) => {
        calls.push(key);
        return f(...args);
      };
    },
  }) as CollectiveApi & { calls: string[] };
}

let lang: Lang = "en";

function speak(next: Lang) {
  lang = next;
  setDeviceLanguage(next);
  setLanguage(next);
}

beforeEach(() => {
  resetAnswers();
  speak("en");
  answers.collectiveAgentConversations = async () => conversations;
});

afterEach(() => speak("en"));

async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => {});
}

async function breakPhotos(root: ParentNode = document) {
  for (const img of root.querySelectorAll("img")) await act(async () => void img.dispatchEvent(new Event("error")));
}

function inWorld(node: ReactElement, api: CollectiveApi): ReactElement {
  return (
    <LangContext.Provider value={lang}>
      <CollectiveApiContext.Provider value={api}>{node}</CollectiveApiContext.Provider>
    </LangContext.Provider>
  );
}

async function shown(node: ReactElement, then?: () => Promise<void>, pick: () => Element = () => document.body.querySelector("[data-root]")!.firstElementChild!): Promise<Element> {
  const view = render(<div data-root>{node}</div>);
  await settle();
  await breakPhotos();
  if (then) await then();
  await settle();
  await breakPhotos();
  const copy = pick().cloneNode(true) as Element;
  view.unmount();
  return copy;
}

const dialog = () => screen.getByRole("dialog");

function inWorldTerms(text: string): string {
  return text.replace(/\b([Yy]our) agent\b/g, "$1 engram").replace(/\bAjanın\b/g, "Engramın").replace(/\bajanın\b/g, "engramın").replace("tab of the chat settings", "tab of BlackShard's chat settings");
}

function withoutMarkdownFrame(el: Element): Element {
  const copy = el.cloneNode(true) as Element;
  for (const frame of [...copy.querySelectorAll("[data-markdown]")]) frame.replaceWith(...frame.childNodes);
  return copy;
}

function same(world: Element, blackshard: Element) {
  expect(shape(withoutMarkdownFrame(world), ignore).join("\n")).toBe(inWorldTerms(shape(blackshard, ignore).join("\n")));
}

function withoutWorldOnly(el: Element): Element {
  for (const b of el.querySelectorAll("[data-report]")) b.remove();
  return el;
}

const contactBlock = { type: "tool" as const, id: "b1", name: "engram_contact", status: "done" as const, input: contactInput, result: JSON.stringify({ message_id: "m1", conversation: CONV }) };

function contactFrames() {
  return {
    blackshard: <BlackshardContactFrame block={contactBlock as never} sessionId={CHAT} />,
    world: (api: CollectiveApi) => inWorld(<ContactFrame input={JSON.stringify(contactInput)} result={JSON.stringify({ message_id: "m1", conversation: CONV, chat_id: CHAT })} running={false} failed={false} at={T} messages={[worldMessage({ collective: {} })]} />, api),
  };
}

const assistant = { id: "a1", sessionId: CHAT, seq: 1, role: "assistant" as const, content: { blocks: [contactBlock] }, status: "done" as const, error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: T, updatedAt: T };
const replied = { id: "u1", sessionId: CHAT, seq: 2, role: "user" as const, content: { text: "Tabii, sor.", origin: { kind: "collective_reply" as const, peer: PEER, name: "Ayşe Yılmaz", conversation: CONV, message: "m0", pane: "contact" as const } }, status: "done" as const, error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: T2, updatedAt: T2 };

describe("the contact frame looks and works the same in World's chat as in BlackShard's", () => {
  it("shows the person, the Specter, the money spent, the message, its files and the queued delivery", async () => {
    const f = contactFrames();
    same(await shown(f.world(fakeApi())), await shown(f.blackshard));
  });

  it("in Turkish too", async () => {
    speak("tr");
    const f = contactFrames();
    same(await shown(f.world(fakeApi())), await shown(f.blackshard));
  });

  it("cancels a queued message and shows BlackShard's words when the cancel fails", async () => {
    const f = contactFrames();
    answers.collectiveCancel = async () => {
      throw new Error("gone");
    };
    const cancel = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Cancel" })));
    };
    const theirs = await shown(f.blackshard, cancel);
    expect(asked.filter((c) => c.name === "collectiveCancel").map((c) => c.args[0])).toEqual(["m1"]);
    const api = fakeApi({
      cancel: async () => {
        throw new CollectiveError(409, null, null);
      },
    });
    const ours = await shown(f.world(api), cancel);
    expect(api.calls).toContain("cancel");
    expect(ours.textContent).toContain("Couldn't cancel the message.");
    same(ours, theirs);
  });

  it("a failed load shows BlackShard's words with a retry that loads again", async () => {
    const f = contactFrames();
    answers.collectiveAgentConversations = async () => {
      throw new Error("down");
    };
    const retry = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    };
    const theirs = await shown(f.blackshard, retry);
    expect(asked.filter((c) => c.name === "collectiveAgentConversations").length).toBeGreaterThan(1);
    const api = fakeApi({
      state: async () => {
        throw new CollectiveError(404, null, null);
      },
    });
    const ours = await shown(f.world(api), retry);
    expect(api.calls.filter((c) => c === "state").length).toBeGreaterThan(1);
    expect(ours.textContent).toContain("Couldn't load this conversation from Collective.");
    same(ours, theirs);
  });

  it("an answered message is rated from the frame's footer", async () => {
    const answered = talk({ id: "m1", state: "answered", chargedMicro: 2_000_000, heldMicro: 0, createdAt: T });
    const rated = [{ ...conversations[0], messages: [earlier, answered] }];
    answers.collectiveAgentConversations = async () => rated;
    const f = contactFrames();
    same(await shown(f.world(fakeApi({ state: async () => ({ ...STATE, conversations: rated }) }))), await shown(f.blackshard));
  });

  it("opens the whole exchange in a dialog (compared in Turkish, where both write times alike)", async () => {
    speak("tr");
    answers.chatMessages = async () => [assistant, replied];
    const f = contactFrames();
    const open = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /Ayşe Yılmaz/ })));
    };
    const theirs = await shown(f.blackshard, open, dialog);
    const ours = withoutWorldOnly(await shown(f.world(fakeApi()), open, dialog));
    expect(ours.textContent).toContain("Tabii, sor.");
    same(ours, theirs);
  });
});

describe("the reply notice looks and works the same in World's chat as in BlackShard's", () => {
  const reply = worldMessage({ collective: {} });

  it("names who replied, when, and opens their conversation (in Turkish, where both write times alike)", async () => {
    speak("tr");
    answers.chatMessages = async () => [assistant, replied];
    const theirs = await shown(<BlackshardReplyNotice id="u1" peer={PEER} name="Ayşe Yılmaz" person={person} at={T2} target={{ kind: "contact", sessionId: CHAT, peer: PEER, conversation: CONV }} />);
    const ours = await shown(inWorld(<ReplyNotice m={reply} messages={[reply]} />, fakeApi()));
    expect(ours.getAttribute("class")).toBe(theirs.getAttribute("class"));
    same(ours.firstElementChild!, theirs.firstElementChild!);
    const open = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /Konuşmayı aç/ })));
    };
    const theirDialog = await shown(<BlackshardReplyNotice id="u1" peer={PEER} name="Ayşe Yılmaz" person={person} at={T2} target={{ kind: "contact", sessionId: CHAT, peer: PEER, conversation: CONV }} />, open, dialog);
    const ourDialog = withoutWorldOnly(await shown(inWorld(<ReplyNotice m={reply} messages={[reply]} />, fakeApi()), open, dialog));
    same(ourDialog, theirDialog);
  });

  it("in a room it says it replied in the room, and opens the room", async () => {
    speak("tr");
    answers.collectiveRoomsIn = async () => views;
    const asking = { ...assistant, id: "a2", content: { blocks: [askBlock] } };
    const answered = { ...replied, id: "u2", content: { text: "Bence iyi.", origin: { kind: "collective_reply" as const, peer: PEER, name: "Ayşe Yılmaz", conversation: "c1", message: "m5", room: "room-1", pane: "room" as const } } };
    answers.chatMessages = async () => [asking, answered];
    const theirs = () => <BlackshardReplyNotice id="u2" peer={PEER} name="Ayşe Yılmaz" person={person} at={T2} target={{ kind: "room", sessionId: CHAT, room: "room-1" }} />;
    const ours = () => inWorld(<ReplyNotice m={roomReply} messages={[roomReply]} />, fakeApi());
    same((await shown(ours())).firstElementChild!, (await shown(theirs())).firstElementChild!);
    const open = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /Konuşmayı aç/ })));
    };
    const ourDialog = await shown(ours(), open, dialog);
    expect(ourDialog.textContent).toContain("Bence iyi.");
    same(ourDialog, await shown(theirs(), open, dialog));
  });
});

const room = { id: "room-1", kind: "room", createdAt: T, updatedAt: T };
const roomPeople = [
  { peer: PEER, name: "Ayşe Yılmaz", conversation: "c1", specters: ["expert"], names: ["Uzman"], priceMicro: 2_000_000, removed: false, joinedAt: T },
  { peer: PEER2, name: "Mehmet Kaya", conversation: "c2", specters: ["bond"], names: ["Dost"], priceMicro: 0, removed: false, joinedAt: T },
];
const askedInRoom = talk({ id: "m5", conversation: "c1", state: "processing", createdAt: T });
const paidInRoom = talk({ id: "m6", conversation: "c1", state: "answered", reason: "silent", chargedMicro: 2_000_000, heldMicro: 0, createdAt: T - 60_000 });
const roomReply = worldMessage({ message_id: 9, text: "Bence iyi.", collective: { message: "m5", room: "room-1", conversation: "c1" } });

const ROOMS: RoomsPage = {
  chat_id: CHAT,
  conversation_id: 1,
  changedAt: T,
  rooms: [
    {
      room,
      people: roomPeople,
      messages: [paidInRoom, askedInRoom],
      said: [
        { seq: 1, speaker: null, to: [PEER], text: "Ne düşünüyorsunuz?", files: 0, kind: "said", message: null, hidden: false, at: T, asked: ["m5"], world: null },
        { seq: 2, speaker: PEER, to: [], text: "Bence iyi.", files: 0, kind: "reply", message: "m5", hidden: false, at: T2, asked: [], world: roomReply },
      ],
      notes: [],
      moreBefore: false,
      moreAfter: false,
      spentMicro: 2_000_000,
    },
  ],
};

const views = [{ room, people: roomPeople.map((p) => ({ ...p, photo: null })), messages: [paidInRoom, askedInRoom], said: [] }];

const openBlock = { type: "tool" as const, id: "b2", name: "engram_room_open", status: "done" as const, input: { room_id: "room-1", add: [PEER2], remove: [] }, result: JSON.stringify({ room_id: "room-1" }) };
const askInput = { room_id: "room-1", to: [PEER], message: "Ne düşünüyorsunuz?" };
const askResult = { room_id: "room-1", to: [PEER], messages: { [PEER]: "m5" } };
const askBlock = { type: "tool" as const, id: "b3", name: "engram_room_ask", status: "done" as const, input: askInput, result: JSON.stringify(askResult) };

describe("the room card looks and works the same in World's chat as in BlackShard's", () => {
  beforeEach(() => {
    answers.collectiveRoomsIn = async () => views;
  });

  it("opening a room shows its people, the money spent and who joined", async () => {
    const theirs = await shown(<BlackshardRoomFrame block={openBlock as never} sessionId={CHAT} />);
    const ours = await shown(inWorld(<RoomFrame name="engram_room_open" input={JSON.stringify(openBlock.input)} result={JSON.stringify({ room_id: "room-1", chat_id: CHAT })} failed={false} />, fakeApi()));
    expect(ours.textContent).toContain("3 people");
    same(ours, theirs);
  });

  it("asking the room shows who was asked, the message and each delivery", async () => {
    const theirs = await shown(<BlackshardRoomFrame block={askBlock as never} sessionId={CHAT} />);
    const ours = await shown(inWorld(<RoomFrame name="engram_room_ask" input={JSON.stringify(askInput)} result={JSON.stringify({ ...askResult, chat_id: CHAT })} failed={false} />, fakeApi()));
    same(ours, theirs);
  });

  it("a failed load shows BlackShard's words with a retry", async () => {
    answers.collectiveRoomsIn = async () => {
      throw new Error("down");
    };
    const theirs = await shown(<BlackshardRoomFrame block={openBlock as never} sessionId={CHAT} />);
    const ours = await shown(
      inWorld(
        <RoomFrame name="engram_room_open" input={JSON.stringify(openBlock.input)} result={JSON.stringify({ room_id: "room-1", chat_id: CHAT })} failed={false} />,
        fakeApi({
          rooms: async () => {
            throw new CollectiveError(404, null, null);
          },
        }),
      ),
    );
    same(ours, theirs);
  });

  it("opens the room's transcript (in Turkish, where both write times alike)", async () => {
    speak("tr");
    const asking = { ...assistant, id: "a2", content: { blocks: [askBlock] } };
    const answered = { ...replied, id: "u2", content: { text: "Bence iyi.", origin: { kind: "collective_reply" as const, peer: PEER, name: "Ayşe Yılmaz", conversation: "c1", message: "m5", room: "room-1", pane: "room" as const } } };
    answers.chatMessages = async () => [asking, answered];
    const open = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /Collective'de oda/ })));
    };
    const theirs = await shown(<BlackshardRoomFrame block={askBlock as never} sessionId={CHAT} />, open, dialog);
    const ours = await shown(inWorld(<RoomFrame name="engram_room_ask" input={JSON.stringify(askInput)} result={JSON.stringify({ ...askResult, chat_id: CHAT })} failed={false} />, fakeApi()), open, dialog);
    expect(ours.textContent).toContain("Bence iyi.");
    same(ours, theirs);
  });
});

describe("talk parts look the same in World's chat as in BlackShard's", () => {
  const states: [string, Partial<TalkMessage>][] = [
    ["queued", {}],
    ["being answered", { state: "processing" }],
    ["answered and charged", { state: "answered", chargedMicro: 1_250_000 }],
    ["dropped", { state: "dropped" }],
    ["cancelled", { state: "cancelled" }],
    ["away", { reason: "away" }],
    ["price changed", { state: "dropped", reason: "price_changed" }],
    ["balance too low", { state: "dropped", reason: "balance" }],
    ["ended silently", { state: "answered", reason: "silent" }],
  ];
  for (const l of ["en", "tr"] as const) {
    for (const [label, over] of states) {
      it(`a delivery note ${label} (${l})`, async () => {
        speak(l);
        const m = talk({ id: "d1", ...over });
        same(await shown(inWorld(<DeliveryNote message={m} onCancel={() => undefined} />, fakeApi())), await shown(<BlackshardDeliveryNote message={m} onCancel={() => undefined} />));
      });
    }
  }

  it("a peer's bubble keeps line breaks", async () => {
    const text = "Birinci satır\nikinci satır **kalın**";
    same(await shown(inWorld(<PeerBubble text={text} />, fakeApi())), await shown(<BlackshardPeerBubble text={text} />));
    same(await shown(inWorld(<PeerBubble text={text} compact />, fakeApi())), await shown(<BlackshardPeerBubble text={text} compact />));
  });

  it("received files: a picture, a document and a video", async () => {
    const items = [
      { id: "1".repeat(32), kind: "image" as const, name: "deniz.jpg", chars: null, truncated: false, path: "/data/deniz.jpg", bytes: 4096 },
      { id: "2".repeat(32), kind: "document" as const, name: "teklif.pdf", chars: null, truncated: false, path: "/data/teklif.pdf", bytes: 2048 },
      { id: "3".repeat(32), kind: "video" as const, name: "dogum-gunu.mp4", chars: null, truncated: false, path: "/data/dogum-gunu.mp4", bytes: 48_200_000 },
    ];
    const files = [
      { id: items[0].id, name: "deniz.jpg", mime: "image/jpeg", size: 4096 },
      { id: items[1].id, name: "teklif.pdf", mime: "application/pdf", size: 2048 },
      { id: items[2].id, name: "dogum-gunu.mp4", mime: "video/mp4", size: 48_200_000 },
    ];
    const loaded = async () => {
      for (const img of document.querySelectorAll("img")) {
        Object.defineProperty(img, "naturalWidth", { value: 800 });
        Object.defineProperty(img, "naturalHeight", { value: 600 });
        Object.defineProperty(img, "complete", { value: true });
        await act(async () => void img.dispatchEvent(new Event("load")));
      }
    };
    const unwrap = () => {
      const root = document.body.querySelector("[data-root]")!.firstElementChild!;
      return root.matches(".contents") ? root.firstElementChild! : root;
    };
    const view = (node: ReactElement) => render(<div data-root>{node}</div>);
    const b = view(
      <ChatMediaProvider>
        <BlackshardReceivedFiles items={items} at={T} />
      </ChatMediaProvider>,
    );
    await settle();
    await loaded();
    const theirs = unwrap().cloneNode(true) as Element;
    for (const el of theirs.querySelectorAll('[aria-label^="Show in folder"]')) (el.parentElement?.matches("span.relative.inline-flex") ? el.parentElement : el).remove();
    b.unmount();
    const w = view(
      inWorld(
        <MediaProvider>
          <ReceivedFiles message={7} files={files} />
        </MediaProvider>,
        fakeApi(),
      ),
    );
    await settle();
    await loaded();
    const ours = unwrap().cloneNode(true) as Element;
    w.unmount();
    same(ours, theirs);
  });

  it("the block button asks first, then blocks", async () => {
    const blocked: boolean[] = [];
    const confirm = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Block" })));
    };
    const theirs = await shown(<BlackshardBlockButton name="Ayşe Yılmaz" blocked={false} onBlock={async (b) => void blocked.push(b)} />);
    const api = fakeApi();
    const ours = await shown(inWorld(<BlockButton chat={CHAT} name="Ayşe Yılmaz" peer={PEER} blocked={false} />, api));
    same(ours, theirs);
    const theirAsk = await shown(<BlackshardBlockButton name="Ayşe Yılmaz" blocked={false} onBlock={async (b) => void blocked.push(b)} />, confirm, () => screen.getByRole("alertdialog"));
    const ourAsk = await shown(inWorld(<BlockButton chat={CHAT} name="Ayşe Yılmaz" peer={PEER} blocked={false} />, api), confirm, () => screen.getByRole("alertdialog"));
    same(ourAsk, theirAsk);
    const sure = async () => {
      await confirm();
      const ask = screen.getByRole("alertdialog");
      await act(async () => fireEvent.click([...ask.querySelectorAll("button")].find((b) => b.textContent === "Block")!));
    };
    await shown(<BlackshardBlockButton name="Ayşe Yılmaz" blocked={false} onBlock={async (b) => void blocked.push(b)} />, sure);
    await shown(inWorld(<BlockButton chat={CHAT} name="Ayşe Yılmaz" peer={PEER} blocked={false} />, api), sure);
    expect(blocked).toEqual([true]);
    expect(api.calls).toContain("block");
  });
});
