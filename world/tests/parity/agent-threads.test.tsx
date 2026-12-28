import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import type { ChatMessage, ChatSession, OfferView as BlackshardOffer } from "@/lib/api";
import { DeliveredStamp as BlackshardStamp, OfferCard as BlackshardCard } from "@/components/chat/collective/offers";
import { ChatTabs as BlackshardTabs, PeerMessage as BlackshardPeer, ReadOnlyNote as BlackshardReadOnly, ThreadTitle as BlackshardTitle } from "@/pages/chat/talk/talk-parts";
import { SessionList as BlackshardList } from "@/pages/chat/session-list";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { ChatTabs } from "../../src/panel/agent-tabs";
import { CollectiveApiContext, CollectiveError, type CollectiveApi, type OfferView } from "../../src/ui/chat/collective/api";
import { AgentThreads, AgentThreadsApiContext, PeerMessage, ReadOnlyNote, ThreadTitle, type AgentThread, type AgentThreadsApi } from "../../src/ui/chat/collective/agent-threads";
import { DeliveredStamp, OfferCard } from "../../src/ui/chat/collective/offers";
import { answers, asked, resetAnswers } from "./blackshard-api";
import { shape } from "./side";
import { inWorld } from "../collective-terms";

const ignore = (name: string, el: Element) =>
  name.startsWith("data-") || name === "id" || name === "aria-controls" || name.startsWith("aria-labelledby") || name.startsWith("aria-describedby") || (el.tagName === "IMG" && name === "src") || (["dialog", "alertdialog"].includes(el.getAttribute("role") ?? "") && name === "class");

const PEER = "a".repeat(32);
const SESSION = "s".repeat(32);
const OFFER = "e".repeat(32);
const T = new Date(2026, 11, 20, 14, 5).getTime();
const person = { peer: PEER, name: "Mert Arayan", photo: null, saved: false, blocked: false, updatedAt: T };
let lang: Lang = "en";

function speak(next: Lang) {
  lang = next;
  setDeviceLanguage(next);
  setLanguage(next);
}

beforeEach(() => {
  resetAnswers();
  speak("en");
});

afterEach(() => {
  cleanup();
  speak("en");
});

function offer(over: Partial<OfferView> = {}): OfferView {
  return { id: OFFER, conversation: "c".repeat(32), direction: "in", peer: PEER, peerName: "Mert Arayan", specters: ["expert"], priceMicro: 120_000_000, deliveryHours: 36, state: "open", createdAt: T, expiresAt: T + 6 * 86_400_000, acceptedAt: null, deadlineAt: null, closedAt: null, acceptedBy: null, declinedBy: null, spec: "## Yapılacak\nÜç döngüyü vektörleştir.", sessionId: SESSION, deliveryChat: null, earnedMicro: null, refundedMicro: null, cause: null, updatedAt: T, ...over };
}

const noApi = new Proxy({}, { get: () => async () => { throw new Error("unused"); } }) as CollectiveApi;

function world(node: ReactElement, threads?: AgentThreadsApi): ReactElement {
  const inner = <CollectiveApiContext.Provider value={noApi}>{node}</CollectiveApiContext.Provider>;
  return <LangContext.Provider value={lang}>{threads ? <AgentThreadsApiContext.Provider value={threads}>{inner}</AgentThreadsApiContext.Provider> : inner}</LangContext.Provider>;
}

async function breakPhotos() {
  for (const img of document.querySelectorAll("img")) await act(async () => void img.dispatchEvent(new Event("error")));
}

async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => {});
}

async function shown(node: ReactElement, then?: () => Promise<void>, pick: () => Element = () => document.body.querySelector("[data-root]")!.firstElementChild!): Promise<Element> {
  render(<div data-root>{node}</div>);
  await settle();
  if (then) await then();
  await settle();
  const el = pick().cloneNode(true) as Element;
  cleanup();
  return el;
}

function same(ours: Element, theirs: Element) {
  const unwrap = (el: Element) => {
    const copy = el.cloneNode(true) as Element;
    for (const md of [...copy.querySelectorAll("[data-markdown]")]) md.replaceWith(...md.childNodes);
    return copy;
  };
  expect(shape(unwrap(ours), ignore).join("\n")).toBe(inWorld(shape(theirs, ignore).join("\n"), lang));
}

describe("the Incoming tab, as in BlackShard's chat tabs without the Outgoing one (World shows engram-to-engram traffic only)", () => {
  for (const which of ["en", "tr"] as const)
    for (const tab of ["own", "in"] as const)
      it(`${tab}, in ${which === "en" ? "English" : "Turkish"}`, async () => {
        speak(which);
        const theirs = await shown(<BlackshardTabs value={tab} onChange={() => undefined} />);
        for (const b of theirs.querySelectorAll('[role="radio"]')) if (/Outgoing|Giden/.test(b.textContent ?? "")) (b.closest("span.relative, .contents") ?? b).remove();
        const ours = await shown(world(<ChatTabs value={tab} onChange={() => undefined} />));
        expect(ours.querySelectorAll('[role="radio"]').length).toBe(2);
        expect([...ours.querySelectorAll('[role="radio"]')].map((r) => r.textContent)).toEqual([...theirs.querySelectorAll('[role="radio"]')].map((r) => r.textContent));
        expect(ours.querySelector('[aria-checked="true"]')!.textContent).toBe(theirs.querySelector('[aria-checked="true"]')!.textContent);
      });
});

describe("an incoming thread another engram started reads as in BlackShard (in Turkish, where both write times alike)", () => {
  beforeEach(() => speak("tr"));

  it("the head: the other engram, incoming and read-only, and the Specter", async () => {
    const sub = "Gelen · salt okunur · Expert";
    const theirs = await shown(<BlackshardTitle kind="in" person={person} peer={PEER} sub={sub} />);
    const ours = await shown(
      world(
        <DialogPrimitive.Root open>
          <DialogPrimitive.Content aria-describedby={undefined}>
            <ThreadTitle person={person} peer={PEER} sub={sub} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Root>,
      ),
      breakPhotos,
      () => document.querySelector('[role="dialog"]')!.firstElementChild!,
    );
    same(ours, theirs);
  });

  it("what the other engram asked", async () => {
    const message = { id: "m1", sessionId: SESSION, seq: 1, role: "user", content: { text: "Bu kodu hızlandırır mısın?\nİki gün içinde lazım.", origin: { kind: "collective" } }, status: "done", error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: T, updatedAt: T } as unknown as ChatMessage;
    const theirs = await shown(<ul><BlackshardPeer message={message} peer={PEER} name="Mert Arayan" person={person} specters={["Expert"]} /></ul>);
    const ours = await shown(world(<ul><PeerMessage message={{ id: "m1", role: "user", content: { text: "Bu kodu hızlandırır mısın?\nİki gün içinde lazım." }, status: "done", createdAt: T }} peer={PEER} name="Mert Arayan" person={person} specters={["Expert"]} /></ul>), breakPhotos);
    same(ours, theirs);
  });

  it("the read-only note", async () => {
    same(await shown(world(<ReadOnlyNote />)), await shown(<BlackshardReadOnly />));
  });

  it("a delivery our engram made", async () => {
    same(await shown(world(<DeliveredStamp offerId={OFFER} earnedMicro={96_000_000} />)), await shown(<BlackshardStamp offerId={OFFER} earnedCredits={96} />));
    same(await shown(world(<DeliveredStamp offerId={OFFER} earnedMicro={null} />)), await shown(<BlackshardStamp offerId={OFFER} earnedCredits={null} />));
  });
});

describe("our engram's own offer in that thread can be withdrawn as in BlackShard", () => {
  for (const which of ["en", "tr"] as const)
    it(`the card with its Withdraw button, in ${which === "en" ? "English" : "Turkish"}`, async () => {
      speak(which);
      const theirs = await shown(<BlackshardCard offer={offer() as unknown as BlackshardOffer} />);
      const ours = await shown(world(<OfferCard chat={SESSION} offer={offer()} withdraw={async () => offer({ state: "withdrawn" })} />));
      same(ours, theirs);
      expect(ours.textContent).toContain(which === "en" ? "Withdraw" : "Geri çek");
    });

  it("asks first, withdraws once, and the card reads withdrawn", async () => {
    let theirs = 0;
    answers.collectiveOfferWithdraw = async () => {
      theirs += 1;
      return offer({ state: "withdrawn" });
    };
    const ask = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /Withdraw/ })));
    };
    const theirDialog = await shown(<BlackshardCard offer={offer() as unknown as BlackshardOffer} />, ask, () => screen.getByRole("alertdialog"));
    const calls: string[] = [];
    const withdraw = async (id: string) => {
      calls.push(id);
      return offer({ state: "withdrawn", closedAt: T + 1 });
    };
    const ourDialog = await shown(world(<OfferCard chat={SESSION} offer={offer()} withdraw={withdraw} />), ask, () => screen.getByRole("alertdialog"));
    same(ourDialog, theirDialog);
    const confirm = async () => {
      const dialog = screen.getByRole("alertdialog");
      await act(async () => fireEvent.click([...dialog.querySelectorAll("button")].find((b) => /Withdraw/.test(b.textContent ?? "") && !/Cancel/.test(b.textContent ?? ""))!));
    };
    render(<div data-root><BlackshardCard offer={offer() as unknown as BlackshardOffer} /></div>);
    await ask();
    await confirm();
    await settle();
    expect(theirs).toBe(1);
    expect(asked.filter((a) => a.name === "collectiveOfferWithdraw").map((a) => a.args[0])).toEqual([OFFER]);
    cleanup();
    render(<div data-root>{world(<OfferCard chat={SESSION} offer={offer()} withdraw={withdraw} />)}</div>);
    await ask();
    await confirm();
    await settle();
    expect(calls).toEqual([OFFER]);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.querySelector("section")!.getAttribute("aria-label")).toBe("Offer · Withdrawn");
    expect(screen.queryByRole("button", { name: /Withdraw/ })).toBeNull();
  });

  it("a failed withdrawal keeps the dialog open with the reason, as in BlackShard", async () => {
    answers.collectiveOfferWithdraw = async () => {
      throw new Error("This offer isn't open.");
    };
    const steps = async () => {
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /Withdraw/ })));
      const dialog = screen.getByRole("alertdialog");
      await act(async () => fireEvent.click([...dialog.querySelectorAll("button")].find((b) => /Withdraw/.test(b.textContent ?? "") && !/Cancel/.test(b.textContent ?? ""))!));
      await settle();
    };
    const theirs = await shown(<BlackshardCard offer={offer() as unknown as BlackshardOffer} />, steps, () => screen.getByRole("alertdialog"));
    const ours = await shown(
      world(
        <OfferCard
          chat={SESSION}
          offer={offer()}
          withdraw={async () => {
            throw new CollectiveError(409, null, "This offer isn't open.");
          }}
        />,
      ),
      steps,
      () => screen.getByRole("alertdialog"),
    );
    same(ours, theirs);
    expect(ours.textContent).toContain("This offer isn't open.");
  });
});

describe("the Incoming list reads as BlackShard's session list for incoming threads", () => {
  const item = (over: Partial<AgentThread> = {}): AgentThread => ({ thread: { direction: "in", peer: PEER, conversation: "c".repeat(32), kind: "in", sessionId: SESSION, specters: ["expert"], createdAt: T }, person, messages: [], offers: [], preview: "Bu kodu hızlandırır mısın?", updatedAt: Date.now() - 5 * 60_000, ...over });
  const session = (over: Partial<ChatSession> = {}): ChatSession => ({ id: SESSION, title: "Mert Arayan", createdAt: T, updatedAt: Date.now() - 5 * 60_000, messageCount: 2, preview: "Bu kodu hızlandırır mısın?", speaker: null, speakerSource: null, proactive: false, connection: false, unread: false, thread: "in", peer: PEER, ...over });
  const blackshard = (sessions: ChatSession[], extra: Partial<Parameters<typeof BlackshardList>[0]> = {}) => (
    <BlackshardList ready searching={false} error={null} onRetry={() => undefined} onClearQuery={() => undefined} people={new Map([[PEER, person]])} sessions={sessions} hasMore={false} onMore={() => undefined} query="" activeId={null} isRunning={() => false} isWaiting={() => false} onSelect={() => undefined} onRename={async () => undefined} onSpeaker={() => undefined} onDelete={() => undefined} {...extra} />
  );
  const fake = (over: Partial<AgentThreadsApi> = {}): AgentThreadsApi => ({ list: async () => ({ threads: [item()], specters: {} }), read: async () => { throw new Error("unused"); }, withdraw: async () => offer(), ...over });
  const me = { name: "Lumen", photo: null, seed: "lumen" };

  for (const which of ["en", "tr"] as const)
    it(`a row grouped by its day, in ${which === "en" ? "English" : "Turkish"}`, async () => {
      speak(which);
      const theirs = await shown(blackshard([session()]), undefined, () => document.querySelector(".space-y-4")!);
      for (const menu of theirs.querySelectorAll("li > div.absolute")) menu.remove();
      const ours = await shown(world(<AgentThreads me={me} />, fake()), async () => {
        for (const img of document.querySelectorAll("img")) await act(async () => void img.dispatchEvent(new Event("error")));
      }, () => document.querySelector("[data-agent-threads] .space-y-4")!);
      same(ours, theirs);
    });

  it("a failed load shows BlackShard's error with a retry that loads again", async () => {
    let tries = 0;
    const api = fake({ list: async () => { tries += 1; throw new CollectiveError(503, null, "BlackShard isn't reachable."); } });
    render(<div data-root>{world(<AgentThreads me={me} />, api)}</div>);
    await settle();
    expect(document.body.textContent).toContain("Couldn't load chats");
    expect(document.body.textContent).toContain("BlackShard isn't reachable.");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Try again|Retry/ })));
    await settle();
    expect(tries).toBe(2);
  });

  it("nothing yet says so, in BlackShard's caption style", async () => {
    const ours = await shown(world(<AgentThreads me={me} />, fake({ list: async () => ({ threads: [], specters: {} }) })), undefined, () => document.querySelector("[data-agent-threads] p")!);
    expect(ours.getAttribute("class")).toBe("text-pretty text-[12px] leading-[1.45] text-muted-foreground px-2 py-6 text-center");
    expect(ours.textContent).toBe("No other engram has written to your Specters yet. When one does, the conversation shows up here, read-only.");
  });
});
