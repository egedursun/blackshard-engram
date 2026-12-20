import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { fire, fixture } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { counts, post } from "@/test/post-fixtures";

import { AgentMemoryCard } from "./agent-memory-card";

afterEach(() => setDeviceLanguage("tr"));

const card = () => within(screen.getByRole("heading", { name: t.post.overview.title }).closest("section") ?? document.body);

describe.each(["tr", "en"] as const)("after-the-snapshot card on the overview (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("counts every kind, shows the latest record and opens the After view", async () => {
    onCommands({
      tools_list: fixture("tools_list"),
      post_counts: counts({ memories: 3, writings: 2, experiences: 14, people: 1, anecdotes: 4, lastAt: Date.now() }),
      post_page: { items: [post("memory", 1, { body: "Ayşe'nin kızı tıp kazandı.", speaker: "Ayşe", updatedAt: Date.now() - 60_000 })], total: 24 },
    });
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(<AgentMemoryCard onOpen={onOpen} />);
    expect(await screen.findByText("Ayşe'nin kızı tıp kazandı.")).toBeInTheDocument();
    const K = t.post.kinds;
    for (const [label, value] of [
      [K.memory.title, "3"],
      [K.experience.title, "14"],
      [K.writing.title, "2"],
      [K.person.title, "1"],
      [K.anecdote.title, "4"],
    ]) {
      expect(card().getByText(label).nextElementSibling).toHaveTextContent(value);
    }
    expect(card().getByText(K.memory.one)).toBeInTheDocument();
    expect(card().getByText(t.post.meta.with("Ayşe"))).toBeInTheDocument();
    expect(commandCalls("post_page")[0]?.args).toMatchObject({ kind: null, query: "", offset: 0, limit: 3, sort: "recent" });
    await user.click(card().getByRole("button", { name: new RegExp(t.common.open) }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  test("an empty life after the snapshot says so, and a change reloads the card", async () => {
    onCommands({ tools_list: fixture("tools_list"), post_counts: counts(), post_page: { items: [], total: 0 } });
    render(<AgentMemoryCard onOpen={() => undefined} />);
    expect(await screen.findByText(t.post.overview.empty)).toBeInTheDocument();
    onCommands({ post_counts: counts({ experiences: 1 }), post_page: { items: [post("experience", 2, { title: "Ayşe ile kahve", source: "auto", actor: "auto" })], total: 1 } });
    await fire("post://changed", null);
    expect(await screen.findByText("Ayşe ile kahve")).toBeInTheDocument();
    expect(screen.queryByText(t.post.overview.empty)).not.toBeInTheDocument();
  });

  test("a card that fails to load offers a retry, and a switched-off memory says so", async () => {
    const tools = fixture("tools_list").map((s) => (s.id === "memory" ? { ...s, enabled: false } : s));
    onCommands({ tools_list: tools, post_counts: () => Promise.reject({ code: "internal", message: "veritabanı kilitli" }), post_page: { items: [], total: 0 } });
    const user = userEvent.setup();
    render(<AgentMemoryCard onOpen={() => undefined} />);
    const error = await screen.findByText("veritabanı kilitli");
    onCommand("post_counts", counts({ memories: 1 }));
    await user.click(within(error.closest("[role=alert]") ?? error.parentElement!.parentElement!).getByRole("button"));
    expect(await screen.findByText(t.overview.agentMemory.off)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("veritabanı kilitli")).not.toBeInTheDocument());
  });
});
