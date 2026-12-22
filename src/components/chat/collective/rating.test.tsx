import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { StandingDetail, TalkMessage } from "@/lib/api";
import { commandCalls, onCommand } from "@/test/ipc";

import { formatScore, PrestigeBadgeButton, rateable, RatingPicker, RatingStrip, StandingCard, StandingDialog, StandingPill, useStanding } from "./rating";

function message(extra: Partial<TalkMessage> = {}): TalkMessage {
  return { id: "m".repeat(32), direction: "out", peer: "p".repeat(32), conversation: "c", sessionId: "s".repeat(32), chatMessage: null, specters: ["bond"], priceMicro: 2_000_000, heldMicro: 0, chargedMicro: 2_000_000, state: "answered", reason: null, createdAt: 1, updatedAt: 2, rating: null, ratingState: null, ratingBy: null, ratingUntil: null, ...extra };
}

function months(count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1);
    return { month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, score: 6 + (i % 3), raters: 3 + i };
  });
}

const detail: StandingDetail = { prestige: { score: 7.6, raters: 42 }, spread: [0, 1, 0, 2, 3, 4, 6, 9, 10, 5], history: months(6) };

beforeEach(() => setDeviceLanguage("en"));

describe("rating replies", () => {
  test("only an answered, non-silent reply can be rated and scores read in the user's language", () => {
    expect(rateable(message())).toBe(true);
    expect(rateable(message({ reason: "silent" }))).toBe(false);
    expect(rateable(message({ state: "queued" }))).toBe(false);
    expect(rateable(null)).toBe(false);
    expect(formatScore(7.25)).toBe("7.3");
    setDeviceLanguage("tr");
    expect(formatScore(7.25)).toBe("7,3");
  });

  test("picking a score sends it once and shows what Collective kept; a refusal shows its message", async () => {
    let fail = false;
    onCommand("collective_rate", (args: unknown) => {
      if (fail) throw { code: "validation", message: "Rating window closed" };
      return message({ rating: (args as { score: number }).score, ratingState: "pending", ratingBy: "owner" });
    });
    const user = userEvent.setup();
    render(<RatingPicker message={message()} side="caller" />);
    const star = (n: number) => screen.getByRole("button", { name: t.chat.talk.rating.star(n) });
    await user.hover(star(4));
    await user.click(star(4));
    await waitFor(() => expect(commandCalls("collective_rate")).toHaveLength(1));
    expect(commandCalls("collective_rate")[0].args).toEqual({ messageId: "m".repeat(32), score: 4 });
    await waitFor(() => expect(star(4)).toHaveAttribute("aria-pressed", "true"));
    await user.click(star(4));
    expect(commandCalls("collective_rate")).toHaveLength(1);
    fail = true;
    await user.click(star(2));
    expect(await screen.findByText("Rating window closed")).toBeInTheDocument();
  });

  test("on a phone every star is a 44 px target", () => {
    render(<RatingPicker message={message()} side="caller" />);
    for (const n of [1, 2, 3, 4, 5]) expect(screen.getByRole("button", { name: t.chat.talk.rating.star(n) })).toHaveClass("max-md:size-11");
  });

  test("a closed rating can't be changed and the strip says who rated", async () => {
    render(<RatingStrip message={message({ rating: 9, ratingBy: "agent", ratingState: "sent" })} />);
    expect(screen.getByText(t.chat.talk.rating.stripAgent(9))).toBeInTheDocument();
    const { container } = render(<RatingPicker message={message({ rating: 4, ratingState: "closed", ratingUntil: 1 })} side="caller" />);
    const user = userEvent.setup();
    const closedStar = within(container).queryByRole("button", { name: t.chat.talk.rating.star(2) });
    if (closedStar) await user.click(closedStar);
    expect(commandCalls("collective_rate")).toHaveLength(0);
  });
});

describe("standing", () => {
  test("the card, pill and badge show the average and open the dialog with history and spread", async () => {
    const onOpen = vi.fn();
    const user = userEvent.setup();
    render(<StandingCard detail={detail} onOpen={onOpen} />);
    await user.click(screen.getAllByRole("button")[0]);
    expect(onOpen).toHaveBeenCalled();
    render(<StandingPill standing={{ score: 3.2, raters: 1 }} />);
    render(<StandingPill standing={null} />);
    render(<PrestigeBadgeButton detail={detail} onOpen={onOpen} />);
    render(<PrestigeBadgeButton detail={{ prestige: null, spread: [], history: [] }} onOpen={onOpen} />);
    render(<StandingCard detail={undefined} onOpen={onOpen} />);
    render(<StandingCard detail={null} onOpen={onOpen} />);
    render(<StandingCard detail={{ prestige: null, spread: [], history: [] }} onOpen={onOpen} />);
    render(<StandingDialog open onClose={() => undefined} title="Bond" body="How callers rated it" detail={detail} raters={(n) => `${n} raters`} />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Bond")).toBeInTheDocument();
    expect(dialog.textContent).toContain("7.6");
    for (const tab of within(dialog).queryAllByRole("tab")) await user.click(tab);
    for (const button of within(dialog).queryAllByRole("button").filter((b) => b.getAttribute("aria-label") !== "Close")) await user.click(button);
  });

  test("the standing hook reads once and reads again on demand, and a failure reads as none", async () => {
    let calls = 0;
    onCommand("collective_standing", () => {
      calls += 1;
      if (calls === 2) throw { code: "io", message: "down" };
      return { specters: [], own: detail };
    });
    function Probe() {
      const { standing, reload } = useStanding();
      return <button onClick={reload}>{standing === undefined ? "loading" : standing === null ? "none" : `own ${standing.own.prestige?.score}`}</button>;
    }
    const user = userEvent.setup();
    render(<Probe />);
    expect(await screen.findByText("own 7.6")).toBeInTheDocument();
    await user.click(screen.getByRole("button"));
    expect(await screen.findByText("none")).toBeInTheDocument();
  });
});
