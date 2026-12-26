import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { ChatToolBlock } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";

import { InspectFrame } from "./inspect-frame";
import { SearchFrame } from "./search-frame";
import { describeSpecter, OPEN_THREAD_EVENT, shortId, specterTitle, termsOf } from "./shared";

const ADA = "ad".repeat(16);
const BORA = "b0".repeat(16);

function person(id: string, name: string, extra: Record<string, unknown> = {}) {
  return { id, name, prestige: { score: 8.4, raters: 12 }, specters: [{ id: "expert", kind: "expert", name: null }, "bond"], matched_fields: [{ id: 3, name: "Work and career" }, { id: 9, name: null }], card_quotes: [{ specter: "expert", field: "Work and career", text: "Rust ile dağıtık sistemler yazıyor" }], criteria_met: 2, ...extra };
}

function block(status: ChatToolBlock["status"], input: unknown, result?: unknown): ChatToolBlock {
  return { type: "tool", id: "tool-1", name: "collective_search", input, status, result: result === undefined ? undefined : JSON.stringify(result) };
}

beforeEach(() => {
  setDeviceLanguage("en");
  onCommands({ specters_lookup: (args: unknown) => ({ id: (args as { id: string }).id, name: "Ada", photo: null }) });
});

describe("Collective search in a chat", () => {
  test("results show quotes with the searched words, prestige, specters and more on demand", async () => {
    const view = { total: 5, partial: true, criteria: 3, page: 0, pages: 2, languages: ["tr"], people: [person(ADA, "Ada Yıldız"), person(BORA, " ", { prestige: "new", card_quotes: [] }), person("c1".repeat(16), "Cem"), person("d1".repeat(16), "Duru")] };
    onCommands({ collective_search: { ...view, page: 1, people: [person("e1".repeat(16), "Ece")] } });
    const user = userEvent.setup();
    render(<SearchFrame block={block("done", { criteria: ["Rust", "dağıtık sistemler"], rank: [{ text: "deneyim", weight: 2 }, { bad: true }], online: true }, view)} />);
    expect(await screen.findByText("Ada Yıldız")).toBeInTheDocument();
    expect(screen.getByText(t.chat.collective.partial)).toBeInTheDocument();
    expect(screen.getAllByText(shortId(BORA)).length).toBeGreaterThan(0);
    expect(screen.getByText(t.chat.collective.noQuote)).toBeInTheDocument();
    expect(screen.queryByText("Duru")).toBeNull();
    await user.click(screen.getByRole("button", { name: t.chat.collective.showMore(1) }));
    expect(screen.getByText("Duru")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "2" }));
    expect(await screen.findByText("Ece")).toBeInTheDocument();
    expect(commandCalls("collective_search")[0].args).toEqual({ request: { criteria: ["Rust", "dağıtık sistemler"], rank: [{ text: "deneyim", weight: 2 }], online: true, page: 1 } });
  });

  test("a running search shows its query and an empty one says so; an error result shows nothing", async () => {
    const { rerender, container } = render(<SearchFrame block={block("running", { criteria: ["yoga"] })} />);
    expect(screen.getByText(t.chat.collective.running)).toBeInTheDocument();
    rerender(<SearchFrame block={block("done", { criteria: ["yoga"] }, { total: 0, partial: false, criteria: 1, page: 0, pages: 0, languages: [], people: [] })} />);
    expect(await screen.findByText(t.chat.collective.empty)).toBeInTheDocument();
    rerender(<SearchFrame block={block("error", { criteria: ["yoga"] }, "refused")} />);
    expect(container.textContent).toBe("");
  });
});

describe("Collective inspect in a chat", () => {
  test("each person's specters show price, model, prestige and card outline; unknown ids say so", async () => {
    const result = {
      people: [
        { id: ADA, found: true, name: "Ada Yıldız", specters: [
          { id: "expert", kind: "expert", name: null, price_per_reply_credits: 2.5, model: "claude-opus", workspace: true, prestige: { score: 9.1, raters: 20 }, online: true, card: "## İş\nRust ve Go\n## Eğitim\nODTÜ", card_words: 120 },
          { id: "c".repeat(32), kind: "custom", name: "Kitap kulübü", description: "Okuduğu kitaplar ve yazarlar", price_per_reply_credits: 0, model: null, workspace: false, prestige: "new", online: false },
        ] },
        { id: BORA, found: false, name: null, specters: [] },
      ],
    };
    const user = userEvent.setup();
    render(<InspectFrame block={{ ...block("done", { ids: [ADA, BORA] }, result), name: "collective_inspect" }} />);
    const frame = await screen.findByRole("region", { name: t.chat.collective.inspect.title });
    expect(within(frame).getByText("Ada Yıldız")).toBeInTheDocument();
    expect(within(frame).getByText(t.chat.collective.inspect.people(2))).toBeInTheDocument();
    expect(frame.textContent).toContain("Kitap kulübü");
    expect(frame.textContent).toContain("İş · Eğitim");
    expect(within(frame).getByText("claude-opus")).toBeInTheDocument();
    expect(frame.textContent).toContain("No Specter you can reach");
    await user.click(within(frame).getByText("Kitap kulübü"));
    expect(within(frame).getByText("Okuduğu kitaplar ve yazarlar")).toBeInTheDocument();
    onCommands({ collective_open_thread: { id: "5".repeat(32) } });
    const opened: string[] = [];
    window.addEventListener(OPEN_THREAD_EVENT, (e) => opened.push((e as CustomEvent).detail));
    await user.click(within(frame).getByRole("button", { name: t.chat.talk.talkInPerson }));
    await waitFor(() => expect(opened).toEqual(["5".repeat(32)]));
    expect(commandCalls("collective_open_thread")[0]?.args).toEqual({ peer: ADA });
    await user.click(within(frame).getByRole("button", { name: "Ada Yıldız" }));
    expect(within(frame).queryByText("claude-opus")).toBeNull();
  });
});

describe("Collective inspect keyboard", () => {
  test("a person's Specters are one tab stop that the arrow keys, Home and End move through", async () => {
    const result = {
      people: [
        { id: ADA, found: true, name: "Ada Yıldız", specters: [
          { id: "expert", kind: "expert", name: null, price_per_reply_credits: 2.5, model: "claude-opus", workspace: true, prestige: "new", online: true },
          { id: "c".repeat(32), kind: "custom", name: "Kitap kulübü", description: "Okuduğu kitaplar", price_per_reply_credits: 0, model: null, workspace: false, prestige: "new", online: false },
          { id: "d".repeat(32), kind: "custom", name: "Koşu", description: "Maratonlar", price_per_reply_credits: 0, model: null, workspace: false, prestige: "new", online: false },
        ] },
      ],
    };
    const user = userEvent.setup();
    render(<InspectFrame block={{ ...block("done", { ids: [ADA] }, result), name: "collective_inspect" }} />);
    const list = await screen.findByRole("tablist", { name: t.chat.collective.inspect.specters });
    const tabs = within(list).getAllByRole("tab");
    const selected = () => within(list).getByRole("tab", { selected: true });
    expect(tabs.filter((tab) => tab.tabIndex === 0)).toEqual([tabs[0]]);
    tabs[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(selected()).toBe(tabs[1]);
    expect(tabs[1]).toHaveFocus();
    await user.keyboard("{End}");
    expect(selected()).toBe(tabs[2]);
    await user.keyboard("{ArrowRight}");
    expect(selected()).toBe(tabs[0]);
    await user.keyboard("{ArrowLeft}");
    expect(selected()).toBe(tabs[2]);
    await user.keyboard("{Home}");
    expect(selected()).toBe(tabs[0]);
    expect(tabs[0]).toHaveFocus();
  });
});

describe("shared helpers", () => {
  test("titles, short ids, search terms and descriptions", () => {
    expect(specterTitle("custom", "Kitap kulübü")).toBe("Kitap kulübü");
    expect(specterTitle("expert")).toBe(t.collective.specters.kinds.expert.name);
    expect(specterTitle("mystery", " ")).toBe("mystery");
    expect(shortId(ADA)).toBe("adadad…adad");
    expect(shortId("short")).toBe("short");
    expect(termsOf(['"dağıtık sistemler" Rust', "-PHP 2010..2020 >5 x 1999"])).toEqual(["dağıtık sistemler", "rust", "php"]);
    expect(describeSpecter("custom", "  ")).toBeNull();
    expect(describeSpecter("custom", " Kitaplar ")).toBe("Kitaplar");
    expect(describeSpecter("bond")).toBe(t.collective.specters.kinds.bond.about);
  });
});
