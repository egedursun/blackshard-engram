import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { resetComposerDrafts } from "@/components/chat/composer-drafts";
import { ChatPage } from "@/pages/chat-page";
import { PROFILE_ID, inLanguages, installBackend } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import talk from "@/test/fixtures/talk.json";

const data = talk as unknown as Record<string, unknown> & { out: { items: { id: string; title: string }[] }; in: { items: { id: string; title: string; peer: string }[] } };
const user = userEvent.setup({ delay: null });
const T = () => t.chat.talk;

function open(tab: "out" | "in", id: string, extra: Record<string, unknown> = {}) {
  installBackend({
    chat_sessions_page: (a: { tab: string }) => (a.tab === "out" || a.tab === "in" ? data[a.tab] : { items: [], nextOffset: null, total: 0 }),
    chat_messages: (a: { sessionId: string }) => data[`messages:${a.sessionId}`] ?? [],
    collective_thread: (a: { sessionId: string }) => data[`thread:${a.sessionId}`] ?? null,
    collective_thread_specters: null,
    ...extra,
  });
  localStorage.setItem(`blackshard.chat.${PROFILE_ID}`, JSON.stringify(id));
  localStorage.setItem(`blackshard.chat.tab.${PROFILE_ID}`, JSON.stringify(tab));
  return render(<ChatPage profileId={PROFILE_ID} name="Elif" photos={[]} voiceClone={null} faceStatus={null} onOpenTasks={() => undefined} />);
}

const outgoing = data.out.items[0];
const incoming = data.in.items[0];

beforeEach(() => {
  localStorage.clear();
  setDeviceLanguage("tr");
});

afterEach(() => resetComposerDrafts());

describe("conversations with other people", () => {
  test(
    "an outgoing conversation shows the person, their Specters and the reply price",
    inLanguages(async () => {
      const view = open("out", outgoing.id);
      expect((await screen.findAllByText(outgoing.title)).length).toBeGreaterThan(0);
      expect(screen.getByRole("radio", { name: new RegExp(T().tabs.out) })).toHaveAttribute("aria-checked", "true");
      expect(await screen.findByRole("button", { name: T().report.button })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: new RegExp(T().block) })).toBeInTheDocument();
      view.unmount();
    }),
  );

  test("before the first message the caller is told the clone remembers what they say, in Turkish and in English", async () => {
    const notes = new Set<string>();
    for (const lang of ["tr", "en"] as const) {
      setDeviceLanguage(lang);
      const note = T().memoryNote;
      expect(note.trim().length).toBeGreaterThan(40);
      notes.add(note);
      const view = open("out", outgoing.id);
      expect(await screen.findByText(note)).toBeInTheDocument();
      view.unmount();
      const theirs = open("in", incoming.id);
      expect(await screen.findByText(T().readOnly)).toBeInTheDocument();
      expect(screen.queryByText(note)).toBeNull();
      theirs.unmount();
    }
    expect(notes.size).toBe(2);
  });

  test("on a phone the memory note folds behind an info button next to the Specter picker", async () => {
    open("out", outgoing.id);
    const info = await screen.findByRole("button", { name: T().memoryToggle });
    expect(info).toHaveAttribute("aria-expanded", "false");
    const note = document.getElementById(info.getAttribute("aria-controls") as string) as HTMLElement;
    expect(note).toHaveTextContent(T().memoryNote);
    expect(note).toHaveClass("max-md:hidden");
    await user.click(info);
    expect(info).toHaveAttribute("aria-expanded", "true");
    expect(note).not.toHaveClass("max-md:hidden");
  });

  test("an incoming conversation is read-only", async () => {
    open("in", incoming.id);
    expect(await screen.findByText(T().readOnly)).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: t.chat.composer.placeholder })).not.toBeInTheDocument();
    await waitFor(() => expect(commandCalls("collective_callers_standing").length).toBeGreaterThan(0));
  });

  test("blocking asks first and tells Collective", async () => {
    onCommand("collective_block", null);
    open("out", outgoing.id);
    await user.click(await screen.findByRole("button", { name: new RegExp(T().block) }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent(T().blockTitle(outgoing.title));
    await user.click(within(confirm).getByRole("button", { name: new RegExp(T().block) }));
    await waitFor(() => expect(commandCalls("collective_block")[0]?.args).toMatchObject({ blocked: true }));
  });

  test("a report needs a description and sends the chosen letters", async () => {
    onCommand("collective_report", { reference: "BS-2026-0042", verified: 1 });
    open("out", outgoing.id);
    await user.click(await screen.findByRole("button", { name: T().report.button }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Bu fiyata başka yerde bulamazsın/)).toBeInTheDocument();
    const send = within(dialog).getAllByRole("button").find((b) => b.getAttribute("type") === "submit") ?? within(dialog).getByRole("button", { name: new RegExp(T().report.send(0)) });
    await user.type(within(dialog).getByPlaceholderText(T().report.emailPlaceholder), "elif@example.com");
    await user.type(within(dialog).getByPlaceholderText(T().report.textPlaceholder), "Hesap bilgilerimi istedi.");
    const letters = within(dialog).queryAllByRole("checkbox");
    expect(letters.length).toBeGreaterThan(0);
    await user.click(letters[0]);
    await user.click(send);
    await waitFor(() => expect(commandCalls("collective_report")).toHaveLength(1));
    expect(await within(dialog).findByText(T().report.sent("BS-2026-0042"))).toBeInTheDocument();
  });

  test("sending in an outgoing conversation pays the shown price", async () => {
    onCommands({ collective_send: { id: "m".repeat(32) } });
    open("out", outgoing.id);
    const box = await screen.findByRole("textbox", { name: T().placeholder(outgoing.title) });
    if (box.hasAttribute("disabled")) {
      const choose = screen.queryAllByRole("button", { name: new RegExp(T().pickButton(0).split("(")[0].trim()) });
      if (choose[0]) await user.click(choose[0]);
      const option = screen.queryAllByRole("checkbox")[0] ?? screen.queryAllByRole("option")[0];
      if (option) await user.click(option);
    }
    await waitFor(() => expect(box).toBeEnabled());
    await user.type(box, "Merhaba Deniz{Enter}");
    await waitFor(() => expect(commandCalls("collective_send")[0]?.args).toMatchObject({ text: "Merhaba Deniz" }));
  });

  test("a message only gift credit could pay for gets one short line in the chat's notice and a way to buy credits", async () => {
    const GIFT = "Hediye kredi ücretli cevaplara harcanamaz; kredi satın alabilirsin.";
    onCommands({ collective_send: () => Promise.reject({ code: "gift_only", message: GIFT }), collective_packages: { packages: [], checkout: "simulated", customAmounts: false } });
    open("out", outgoing.id);
    const box = await screen.findByRole("textbox", { name: T().placeholder(outgoing.title) });
    if (box.hasAttribute("disabled")) {
      const choose = screen.queryAllByRole("button", { name: new RegExp(T().pickButton(0).split("(")[0].trim()) });
      if (choose[0]) await user.click(choose[0]);
      const option = screen.queryAllByRole("checkbox")[0] ?? screen.queryAllByRole("option")[0];
      if (option) await user.click(option);
    }
    await waitFor(() => expect(box).toBeEnabled());
    await user.type(box, "Merhaba Deniz{Enter}");
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(GIFT)).toBeInTheDocument();
    expect(within(alert).queryByText(t.chat.page.actionFailed)).toBeNull();
    await user.click(within(alert).getByRole("button", { name: t.collective.buy.title }));
    expect(await screen.findByRole("dialog", { name: t.collective.buy.title })).toBeInTheDocument();
  });

  test(
    "an offer in an outgoing reply shows as a card under it, the header tells it is live and accepting asks first",
    inLanguages(async () => {
      const O = t.chat.offers;
      const messages = (data[`messages:${outgoing.id}`] as { id: string; role: string; content: Record<string, unknown> }[]).map((m) => (m.role === "assistant" ? { ...m, content: { ...m.content, offer: "f9".repeat(16) } } : m));
      const offer = { id: "f9".repeat(16), conversation: "c1".repeat(16), direction: "out", peer: "00".repeat(16), peerName: outgoing.title, specters: ["expert"], priceMicro: 120_000_000, deliveryHours: 36, state: "open", createdAt: 1, expiresAt: Date.now() + 86_400_000, acceptedAt: null, deadlineAt: null, closedAt: null, acceptedBy: null, declinedBy: null, spec: "## İş\nÜç döngü.", sessionId: outgoing.id, deliveryChat: null, earnedMicro: null, refundedMicro: null, cause: null, updatedAt: 1 };
      const view = open("out", outgoing.id, { chat_messages: (a: { sessionId: string }) => (a.sessionId === outgoing.id ? messages : []), collective_offers: [offer], collective_offer_accept: { ...offer, state: "accepted" } });
      const card = await screen.findByRole("region", { name: `${O.title} · ${O.states.open}` });
      expect(await screen.findByRole("button", { name: new RegExp(O.header.show) })).toBeInTheDocument();
      await user.click(within(card).getByRole("button", { name: O.accept(t.collective.credits("120")) }));
      const dialog = await screen.findByRole("alertdialog");
      await user.click(within(dialog).getByRole("button", { name: O.confirm.action(t.collective.credits("120")) }));
      await waitFor(() => expect(commandCalls("collective_offer_accept").at(-1)?.args).toEqual({ offerId: "f9".repeat(16) }));
      view.unmount();
    }),
  );

  test("an incoming conversation shows the clone's offer read-only, the accepted turn as a marker and the delivery", async () => {
    const O = t.chat.offers;
    const at = Date.now() - 60_000;
    const base = { sessionId: incoming.id, status: "done", error: null, model: null, usage: null, audioFile: null, specter: null, createdAt: at, updatedAt: at };
    const messages = [
      { ...base, id: "i1".repeat(16), seq: 1, role: "assistant", content: { blocks: [{ type: "tool", id: "g2", name: "engram_offer_make", input: { spec: "x", price: 120, delivery_hours: 36 }, status: "done", result: JSON.stringify({ status: "made", offer_id: "f8".repeat(16) }) }, { type: "text", text: "Teklifimi gönderdim." }] } },
      { ...base, id: "i2".repeat(16), seq: 2, role: "user", content: { text: "## İş", attachments: [], origin: { kind: "collective", from: incoming.peer, name: "Ayşe Demir", message: "m2".repeat(16), specters: ["expert"], offer: { id: "f8".repeat(16), price_micro: 120_000_000, deadline_at: at, delivery_hours: 36 } } } },
      { ...base, id: "i3".repeat(16), seq: 3, role: "assistant", content: { blocks: [{ type: "tool", id: "g3", name: "engram_offer_deliver", input: { message: "Bitti." }, status: "done", result: JSON.stringify({ status: "delivered", offer_id: "f8".repeat(16), earned_credits: 96 }) }] } },
    ];
    const offer = { id: "f8".repeat(16), conversation: "c1".repeat(16), direction: "in", peer: incoming.peer, peerName: "Ayşe Demir", specters: ["expert"], priceMicro: 120_000_000, deliveryHours: 36, state: "delivered", createdAt: 1, expiresAt: 2, acceptedAt: 1, deadlineAt: 3, closedAt: 2, acceptedBy: "human", declinedBy: null, spec: "## İş", sessionId: incoming.id, deliveryChat: null, earnedMicro: 96_000_000, refundedMicro: null, cause: "delivered", updatedAt: 1 };
    open("in", incoming.id, { chat_messages: (a: { sessionId: string }) => (a.sessionId === incoming.id ? messages : []), collective_offers: [offer] });
    expect(await screen.findByRole("region", { name: `${O.title} · ${O.states.delivered}` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: O.marker.accepted("Ayşe Demir") })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: O.marker.delivered(t.collective.credits("96")) })).toBeInTheDocument();
    expect(screen.getByText(O.earned)).toBeInTheDocument();
  });
});

