import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import "@/test/heavy-page";
import { messagesFor, setDeviceLanguage, t } from "@/i18n";
import { prefs } from "@/lib/utils";

import { AboutPage, AboutScreen, aboutSeenKey } from "./about-page";
import type { GuideTarget } from "./shared";

afterEach(() => setDeviceLanguage("tr"));

const FAQ_CATEGORIES = ["general", "privacy", "engram", "collective", "mobile", "voiceFace", "dna", "chat", "brain", "legal"];
const TARGETS: GuideTarget[] = ["overview", "chat", "automation", "archive", "questions", "memories", "experiences", "people", "writings", "gallery", "voice", "face", "body", "dna", "account", "collective", "mobile"];

describe("about content", () => {
  test.each(["tr", "en"] as const)("every FAQ item has a known category and both languages have the same number of items (%s)", (lang) => {
    const items = messagesFor(lang).about.faq.items;
    expect(items.length).toBe(messagesFor("tr").about.faq.items.length);
    for (const item of items) {
      expect(FAQ_CATEGORIES).toContain(item.category);
      expect(item.q.trim().length).toBeGreaterThan(0);
      expect(item.a.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(items.map((i) => i.q)).size).toBe(items.length);
  });
});

describe.each(["tr", "en"] as const)("about page (%s)", (lang) => {
  beforeEach(() => {
    setDeviceLanguage(lang);
    window.localStorage.clear();
  });

  test("marks itself seen, switches tabs by click and keyboard, and the guide navigates", async () => {
    const onNavigate = vi.fn();
    const onSeen = vi.fn();
    const user = userEvent.setup();
    render(<AboutPage profileId="p1" onNavigate={onNavigate} onSeen={onSeen} />);
    expect(prefs.get(aboutSeenKey("p1"))).toBe("1");
    expect(onSeen).toHaveBeenCalled();
    const tabs = screen.getByRole("tablist", { name: t.about.tabsLabel });
    expect(within(tabs).getByRole("tab", { name: t.about.tabs.intro })).toHaveAttribute("aria-selected", "true");
    await user.click(within(tabs).getByRole("tab", { name: t.about.tabs.guide }));
    const panel = screen.getByRole("tabpanel");
    const goButtons = within(panel).getAllByRole("button");
    expect(goButtons.length).toBeGreaterThan(5);
    await user.click(goButtons[0]);
    expect(TARGETS).toContain(onNavigate.mock.calls[0][0]);
    within(tabs).getByRole("tab", { name: t.about.tabs.guide }).focus();
    await user.keyboard("{ArrowRight}");
    expect(within(tabs).getByRole("tab", { name: t.about.tabs.faq })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(within(tabs).getByRole("tab", { name: t.about.tabs.about })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowRight}");
    expect(within(tabs).getByRole("tab", { name: t.about.tabs.intro })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}");
    expect(within(tabs).getByRole("tab", { name: t.about.tabs.about })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{Home}");
    expect(within(tabs).getByRole("tab", { name: t.about.tabs.intro })).toHaveAttribute("aria-selected", "true");
  });

  test("the version card's facts wrap instead of being cut off", async () => {
    const user = userEvent.setup();
    render(<AboutPage profileId="p1" onNavigate={vi.fn()} onSeen={vi.fn()} />);
    await user.click(within(screen.getByRole("tablist", { name: t.about.tabsLabel })).getByRole("tab", { name: t.about.tabs.about }));
    const price = await screen.findByText(t.about.info.release.free);
    expect(price).toHaveAttribute("data-version-fact");
    expect(price.className).not.toMatch(/\btruncate\b|whitespace-nowrap/);
  });

  test("the FAQ searches with folded words, filters by category and reports no results", async () => {
    const user = userEvent.setup();
    render(<AboutPage profileId="p1" onNavigate={vi.fn()} onSeen={vi.fn()} />);
    await user.click(screen.getByRole("tab", { name: t.about.tabs.faq }));
    const items = t.about.faq.items;
    expect(screen.getByText(t.about.faq.count(items.length))).toBeInTheDocument();
    const box = screen.getByLabelText(t.about.faq.searchLabel);
    await user.type(box, lang === "tr" ? "DNA dosyalari" : "DNA files");
    await waitFor(() => expect(screen.getByText(t.about.faq.topMatch)).toBeInTheDocument());
    const top = screen.getByText(t.about.faq.topMatch).closest("li")!;
    expect(top.textContent?.toLowerCase()).toContain("dna");
    expect(top.querySelector("mark")).not.toBeNull();
    await user.click(screen.getByRole("button", { name: t.ui.search.clear }));
    await user.type(box, "qqqqzzzz");
    expect(await screen.findByText(t.about.faq.noResults)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.ui.search.clear }));
    const nav = screen.getByRole("navigation", { name: t.about.faq.categoriesLabel });
    await user.click(within(nav).getByRole("button", { name: new RegExp(t.about.faq.categories.dna) }));
    const dnaCount = items.filter((i) => i.category === "dna").length;
    expect(screen.getByText(t.about.faq.count(dnaCount))).toBeInTheDocument();
    const first = screen.getAllByRole("button", { expanded: false })[0];
    await user.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
  });
});

describe("about screen before sign-in", () => {
  test("has no navigation from the guide and Escape goes back", async () => {
    setDeviceLanguage("en");
    const onBack = vi.fn();
    const user = userEvent.setup();
    render(<AboutScreen onBack={onBack} />);
    await user.click(screen.getByRole("tab", { name: t.about.tabs.guide }));
    await user.click(screen.getByRole("tab", { name: t.about.tabs.about }));
    expect(screen.getByRole("tabpanel").textContent?.length).toBeGreaterThan(100);
    await user.keyboard("{Escape}");
    expect(onBack).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: new RegExp(t.about.page.backToUsers) }));
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});
