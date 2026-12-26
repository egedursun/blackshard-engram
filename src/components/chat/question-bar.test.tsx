import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";

import { t } from "@/i18n";
import type { ChatQuestion } from "@/lib/api";

import { QuestionBar } from "./question-bar";

const question: ChatQuestion = {
  id: "q2".padEnd(32, "0"),
  sessionId: "s".repeat(32),
  createdAt: 0,
  status: "pending",
  questions: [
    { question: "Ne zaman?", header: "Tarih", multiSelect: false, options: [{ label: "Haziran", description: null, preview: null }, { label: "Eylül", description: null, preview: null }] },
    { question: "Kimler gelsin?", header: null, multiSelect: true, options: [{ label: "Deniz", description: null, preview: null }, { label: "Mert", description: null, preview: null }] },
  ],
};

describe("QuestionBar", () => {
  test("the question steps are one tab stop that the arrow keys, Home and End move through, skipping a review that isn't ready", async () => {
    const user = userEvent.setup();
    render(<QuestionBar question={question} waiting={1} name="Elif" onAnswer={async () => true} />);
    const list = screen.getByRole("tablist", { name: t.chat.questions.title("Elif") });
    const tabs = within(list).getAllByRole("tab");
    const selected = () => within(list).getByRole("tab", { selected: true });
    expect(tabs.filter((tab) => tab.tabIndex === 0)).toEqual([tabs[0]]);
    tabs[0].focus();
    await user.keyboard("{ArrowRight}");
    expect(selected()).toBe(tabs[1]);
    expect(tabs[1]).toHaveFocus();
    expect(tabs[1].tabIndex).toBe(0);
    expect(tabs[0].tabIndex).toBe(-1);
    await user.keyboard("{ArrowRight}");
    expect(selected()).toBe(tabs[0]);
    await user.keyboard("{End}");
    expect(selected()).toBe(tabs[1]);
    await user.keyboard("{Home}");
    expect(selected()).toBe(tabs[0]);
    expect(tabs[0]).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(selected()).toBe(tabs[1]);
  });
});
