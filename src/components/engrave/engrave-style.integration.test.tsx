import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { EngraveStatus, StyleProgress } from "@/lib/api";
import { formatInteger, formatPercent } from "@/lib/format";
import { useEngrave } from "@/lib/use-engrave";
import { EngraveControl } from "@/components/chat/engrave-control";
import { EngraveOverviewCard } from "@/pages/overview/engrave-card";
import { fixture, installBackend } from "@/test/backend";
import { commandCalls } from "@/test/ipc";

const CARD = { version: 3, lang: "tr", createdAt: 1_797_000_000_000, startedAt: 1_796_990_000_000, provider: "claude", model: "claude-haiku-5-5", records: 2968, sections: 45, fields: 202, filled: 195 };

function status(over: Partial<EngraveStatus> = {}, style: Partial<StyleProgress> | null = {}): EngraveStatus {
  const base = fixture("engrave_status") as unknown as EngraveStatus;
  return { ...base, ...over, style: style === null ? null : { labelled: 1_920, total: 4_826, skipped: 14, pending: 2_892, calls: 579, needed: 4_826, sampled: 0, forms: 1, ...style } };
}

function Control() {
  const engrave = useEngrave();
  return <EngraveControl engrave={engrave} disabledReason={null} />;
}

function hoverable() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) => ({ matches: query.includes("hover: hover"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
  );
}

const n = (value: number) => formatInteger(value);

afterEach(() => setDeviceLanguage("tr"));

describe.each(["tr", "en"] as const)("Engrave and the Style section (%s)", (lang) => {
  beforeEach(() => {
    setDeviceLanguage(lang);
    hoverable();
  });

  test("the start confirm says how many paragraphs get labelled and about how many model calls", async () => {
    installBackend({ engrave_status: status(), specters_get: { specters: [], paused: false } });
    const user = userEvent.setup();
    render(<Control />);
    await user.click(await screen.findByRole("button", { name: t.chat.engrave.start }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(t.chat.engrave.cards.style(n(2_892), n(579)))).toBeInTheDocument();
  });

  test("with nothing new to label the confirm says so", async () => {
    installBackend({ engrave_status: status({}, { labelled: 4_812, pending: 0, calls: 0 }), specters_get: { specters: [], paused: false } });
    const user = userEvent.setup();
    render(<Control />);
    await user.click(await screen.findByRole("button", { name: t.chat.engrave.start }));
    expect(await screen.findByText(t.chat.engrave.cards.styleNone)).toBeInTheDocument();
  });

  test("while card sections run, the tooltip carries the Style line; the cancel dialog keeps the labels", async () => {
    installBackend({ engrave_status: status({ phase: "running", done: 12, total: 45, startedAt: 1 }) });
    const user = userEvent.setup();
    render(<Control />);
    const E = t.chat.engrave;
    const bar = await screen.findByRole("progressbar");
    expect(bar).toHaveTextContent(E.progress(n(12), n(45)));
    expect(bar).toHaveAccessibleName(expect.stringContaining(E.styleLine(n(1_920), n(4_826))));
    fireEvent.mouseEnter(bar.parentElement!);
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent(E.styleLine(n(1_920), n(4_826)));
    expect(tip).toHaveTextContent(E.styleSkipped(n(14)));
    fireEvent.mouseLeave(bar.parentElement!);

    await user.click(screen.getByRole("button", { name: E.stop }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent(E.cancel.body(n(12)));
    await user.click(within(dialog).getByRole("button", { name: E.cancel.action }));
    await waitFor(() => expect(commandCalls("engrave_cancel")).toHaveLength(1));
  });

  test("once the cards are published, the pill follows the Style labelling", async () => {
    installBackend({ engrave_status: status({ phase: "done", done: 45, total: 45, card: CARD, missingCards: [], styling: true }, { labelled: 2_413 }) });
    render(<Control />);
    const E = t.chat.engrave;
    const bar = await screen.findByRole("progressbar");
    expect(bar).toHaveTextContent(E.styleStage);
    expect(bar).toHaveTextContent(E.progress(n(2_413), n(4_826)));
    expect(bar).toHaveAttribute("aria-valuenow", "50");
    expect(bar).toHaveAccessibleName(E.styleLabel(n(2_413), n(4_826), formatPercent(50)));
  });

  test("a pause is never a Style stage, a finished run lists the Style line", async () => {
    installBackend({ engrave_status: status({ phase: "paused", done: 45, total: 45, startedAt: 1, error: "limit" }) });
    const { unmount } = render(<Control />);
    const E = t.chat.engrave;
    const resume = await screen.findByRole("button", { name: E.resumeLabel(n(45), n(45)) });
    expect(resume).not.toHaveTextContent(E.styleStage);
    unmount();

    installBackend({ engrave_status: status({ phase: "done", done: 45, total: 45, card: CARD, missingCards: [] }, { labelled: 4_812, pending: 0, calls: 0 }) });
    render(<Control />);
    const done = await screen.findByRole("button", { name: new RegExp(E.done) });
    expect(done).toHaveAccessibleName(expect.stringContaining(E.styleLine(n(4_812), n(4_826))));
    expect(done).toHaveAccessibleName(expect.stringContaining(E.styleSkipped(n(14))));
  });

  test("a Style failure leaves Engrave done and says the labelling continues next run", async () => {
    installBackend({ engrave_status: status({ phase: "done", done: 45, total: 45, card: CARD, missingCards: [], styleError: "limit" }), specters_get: { specters: [], paused: false } });
    render(
      <>
        <Control />
        <EngraveOverviewCard onOpen={() => undefined} />
      </>,
    );
    const E = t.chat.engrave;
    const done = await screen.findByRole("button", { name: new RegExp(E.done) });
    expect(done).toHaveAccessibleName(expect.stringContaining(E.styleFailed("limit")));
    expect(screen.queryByRole("button", { name: new RegExp(E.resume) })).not.toBeInTheDocument();
    expect(await screen.findByTestId("engrave-style")).toHaveTextContent(E.styleFailed("limit"));
  });

  test("the identity card shows labelled of total paragraphs and the skipped count", async () => {
    installBackend({ engrave_status: status({ phase: "done", done: 45, total: 45, card: CARD }, { labelled: 4_812 }), specters_get: { specters: [], paused: false } });
    render(<EngraveOverviewCard onOpen={() => undefined} />);
    const L = t.overview.engrave;
    const row = await screen.findByTestId("engrave-style");
    expect(row).toHaveTextContent(L.style);
    expect(row).toHaveTextContent(L.styleProgress(n(4_812), n(4_826)));
    expect(row).toHaveTextContent(L.styleSkipped(n(14)));
    expect(within(row).getByRole("progressbar")).toHaveAccessibleName(`${L.style}: ${L.styleProgress(n(4_812), n(4_826))}`);
    const skipped = within(row).getByText(new RegExp(L.styleSkipped(n(14))));
    fireEvent.mouseEnter(skipped.parentElement!);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(L.styleSkippedHint);
  });

  test("a sampled Style section counts what is needed, never every paragraph", async () => {
    const sample = { labelled: 895, needed: 895, total: 30_412, skipped: 0, pending: 0, calls: 0, sampled: 1 };
    installBackend({ engrave_status: status({ phase: "done", done: 45, total: 45, card: CARD, missingCards: [] }, sample), specters_get: { specters: [], paused: false } });
    const { unmount } = render(
      <>
        <Control />
        <EngraveOverviewCard onOpen={() => undefined} />
      </>,
    );
    const E = t.chat.engrave;
    const done = await screen.findByRole("button", { name: new RegExp(E.done) });
    expect(done).toHaveAccessibleName(expect.stringContaining(E.styleSampleLine(n(895), n(895), n(30_412))));
    expect(done).not.toHaveAccessibleName(expect.stringContaining(E.styleLine(n(895), n(30_412))));
    const L = t.overview.engrave;
    const row = await screen.findByTestId("engrave-style");
    expect(row).toHaveTextContent(L.styleSample(n(895), n(895)));
    expect(row).toHaveTextContent(L.styleSampleOf(n(30_412)));
    expect(row).not.toHaveTextContent("·");
    expect(within(row).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    unmount();

    installBackend({ engrave_status: status({ phase: "done", done: 45, total: 45, card: CARD, missingCards: [], styling: true }, { ...sample, labelled: 400, pending: 495, calls: 99 }) });
    render(<Control />);
    const bar = await screen.findByRole("progressbar");
    expect(bar).toHaveTextContent(E.progress(n(400), n(895)));
    expect(bar).toHaveAttribute("aria-valuenow", "44");
  });

  test("the identity card hides the Style row when there is nothing to label", async () => {
    installBackend({ engrave_status: status({}, { labelled: 0, total: 0, skipped: 0, pending: 0, calls: 0 }), specters_get: { specters: [], paused: false } });
    render(<EngraveOverviewCard onOpen={() => undefined} />);
    expect(await screen.findByText(t.overview.engrave.idle)).toBeInTheDocument();
    expect(screen.queryByTestId("engrave-style")).not.toBeInTheDocument();
  });
});

test("an older backend without Style progress still renders every Engrave state", async () => {
  installBackend({ engrave_status: status({ phase: "running", done: 45, total: 45, startedAt: 1 }, null), specters_get: { specters: [], paused: false } });
  render(
    <>
      <Control />
      <EngraveOverviewCard onOpen={() => undefined} />
    </>,
  );
  const bar = await screen.findByRole("progressbar", { name: new RegExp(t.chat.engrave.progressLabel(n(45), n(45), formatPercent(100))) });
  expect(bar).not.toHaveTextContent(t.chat.engrave.styleStage);
  expect(screen.queryByTestId("engrave-style")).not.toBeInTheDocument();
});
