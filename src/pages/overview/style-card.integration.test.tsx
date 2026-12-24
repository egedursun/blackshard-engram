import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { StyleOverview } from "@/lib/api";
import { fire, fixture } from "@/test/backend";
import { commandCalls, onCommand } from "@/test/ipc";

import { StyleCard } from "./style-card";

function media({ hover = true, phone = false }: { hover?: boolean; phone?: boolean } = {}) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({ matches: (hover && query.includes("hover: hover")) || (phone && query.includes("max-width")), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
  );
}

const overview = () => fixture("style_overview") as StyleOverview;

const cell = (key: string) => document.querySelector<HTMLElement>(`[data-cell="${key}"]`)!;

afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe.each(["tr", "en"] as const)("style card on the overview (%s)", (lang) => {
  beforeEach(() => {
    setDeviceLanguage(lang);
    media();
  });

  test("shows the twelve split cells and the two single boxes, dims forms under three paragraphs", async () => {
    onCommand("style_overview", overview());
    render(<StyleCard />);
    const L = t.overview.style;
    expect(screen.getByRole("heading", { name: L.title })).toBeInTheDocument();
    const matrix = await screen.findByRole("group", { name: L.matrix });
    expect(matrix.querySelectorAll("[data-cell]")).toHaveLength(14);
    for (const role of Object.values(t.people.roles)) expect(within(matrix).getByText(role)).toBeInTheDocument();
    for (const closeness of Object.values(t.people.closeness)) expect(within(matrix).getByText(closeness)).toBeInTheDocument();

    const partner = cell("partner-yakin");
    const [chat, long] = partner.querySelectorAll("[data-channel]");
    expect(chat).toHaveTextContent(new Intl.NumberFormat(lang === "tr" ? "tr-TR" : "en-US").format(1240));
    expect(chat).toHaveAttribute("data-sends", "true");
    expect(long).toHaveTextContent("86");

    const dim = cell("alt-yakin").querySelector('[data-channel="long"]');
    expect(dim).toHaveTextContent("2");
    expect(dim).toHaveAttribute("data-sends", "false");
    expect(cell("partner-uzak").querySelectorAll('[data-sends="false"]')).toHaveLength(2);

    expect(cell("self")).toHaveTextContent(L.self);
    expect(cell("self")).toHaveAttribute("data-sends", "true");
    expect(cell("public")).toHaveTextContent(L.public);
    expect(cell("public")).toHaveAttribute("data-sends", "false");

    expect(screen.getByText(L.dim)).toBeInTheDocument();
    expect(screen.getByText(L.chat)).toBeInTheDocument();
    expect(screen.getByText(L.long)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/%/);
  });

  test("hovering a cell names it with both channels, the people in it and whether a block goes", async () => {
    onCommand("style_overview", overview());
    render(<StyleCard />);
    await screen.findByRole("group", { name: t.overview.style.matrix });
    const L = t.overview.style;
    const target = cell("alt-yakin");
    fireEvent.mouseEnter(target.parentElement!);
    const tip = await screen.findByRole("tooltip");
    expect(tip).toHaveTextContent(L.cell(t.people.roles.alt, t.people.closeness.yakin));
    expect(tip).toHaveTextContent(`${L.count(L.chat, 96)} · ${L.sends}`);
    expect(tip).toHaveTextContent(`${L.count(L.long, 2)} · ${L.silent}`);
    expect(tip).toHaveTextContent(L.people(3));
    fireEvent.mouseLeave(target.parentElement!);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    fireEvent.mouseEnter(cell("esit-hasim").parentElement!);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(L.people(0));
    fireEvent.mouseLeave(cell("esit-hasim").parentElement!);

    fireEvent.focus(cell("public"));
    const single = await screen.findByRole("tooltip");
    expect(single).toHaveTextContent(L.public);
    expect(single).toHaveTextContent(L.publicHint);
    expect(single).toHaveTextContent(`${L.count(L.long, 2)} · ${L.silent}`);
    expect(cell("esit-uzak")).toHaveAccessibleName(expect.stringContaining(L.people(187)));
    expect(cell("self")).toHaveAccessibleName(expect.stringContaining(L.selfHint));
  });

  test("a sampled form says so and a form still sampling shows how many paragraphs it needs", async () => {
    const sampled = overview();
    sampled.cells = sampled.cells.map((c) => (c.rol === "alt" && c.yakinlik === "yakin" ? { ...c, chat: { paragraphs: 902, sends: true, units: 9_340, needed: 902, sampled: true } } : c));
    sampled.self = { paragraphs: 120, sends: true, units: 3_000, needed: 891, sampled: false };
    onCommand("style_overview", sampled);
    render(<StyleCard />);
    await screen.findByRole("group", { name: t.overview.style.matrix });
    const L = t.overview.style;
    expect(cell("alt-yakin").querySelector('[data-channel="chat"]')).toHaveAttribute("data-sampled", "true");
    expect(cell("alt-yakin")).toHaveAccessibleName(expect.stringContaining(`${L.sampled(L.chat, 902, 9_340)} · ${L.sends}`));
    expect(cell("self")).toHaveAccessibleName(expect.stringContaining(`${L.labelling(L.long, 120, 891)} · ${L.sends}`));
    expect(cell("self")).toHaveAttribute("data-sampled", "false");
    expect(cell("public")).toHaveAccessibleName(expect.stringContaining(`${L.count(L.long, 2)} · ${L.silent}`));
  });

  test("loading shows a matrix skeleton, a failure offers a retry, and the retry fills the card", async () => {
    let fail = true;
    let release: (() => void) | null = null;
    onCommand("style_overview", () =>
      new Promise((resolve, reject) => {
        release = () => (fail ? reject({ code: "io", message: "profil kilitli" }) : resolve(overview()));
      }),
    );
    const user = userEvent.setup();
    render(<StyleCard />);
    expect(screen.getByRole("status", { name: t.common.loading })).toBeInTheDocument();
    await waitFor(() => expect(release).not.toBeNull());
    await act(async () => release!());
    expect(await screen.findByText(t.ui.loadError.section)).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: new RegExp(t.common.retry) }));
    await act(async () => release!());
    expect(await screen.findByRole("group", { name: t.overview.style.matrix })).toBeInTheDocument();
    expect(screen.queryByText(t.ui.loadError.section)).not.toBeInTheDocument();
  });

  test("a failing refresh keeps the matrix and shows a notice", async () => {
    onCommand("style_overview", overview());
    render(<StyleCard />);
    await screen.findByRole("group", { name: t.overview.style.matrix });
    onCommand("style_overview", () => Promise.reject({ code: "io", message: "disk dolu" }));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(await screen.findByText(t.ui.loadError.section)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: t.overview.style.matrix })).toBeInTheDocument();
  });

  test("an empty profile says Engrave fills it", async () => {
    const empty = overview();
    const none = { paragraphs: 0, sends: false, units: 0, needed: 0, sampled: false };
    empty.cells = empty.cells.map((c) => ({ ...c, chat: none, long: none }));
    empty.self = none;
    empty.public = none;
    onCommand("style_overview", empty);
    render(<StyleCard />);
    const L = t.overview.style;
    expect(await screen.findByText(L.emptyTitle)).toBeInTheDocument();
    expect(screen.getByText(L.empty)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: L.matrix })).toBeInTheDocument();
    expect(cell("partner-yakin").querySelector('[data-channel="chat"]')).toHaveTextContent("–");
    expect(cell("partner-yakin").querySelector('[data-channel="long"]')).toHaveTextContent("–");
  });

  test("labels climbing during Engrave refresh the counts", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onCommand("style_overview", overview());
    render(<StyleCard />);
    await screen.findByRole("group", { name: t.overview.style.matrix });
    const before = commandCalls("style_overview").length;
    const status = { ...fixture("engrave_status"), phase: "running", style: { labelled: 10, total: 100, skipped: 0, pending: 90, calls: 18, needed: 100, sampled: 0, forms: 1 } };
    await fire("engrave://status", status);
    await fire("engrave://status", status);
    await fire("engrave://status", { ...status, style: { ...status.style, labelled: 40 } });
    const next = overview();
    next.cells[0] = { ...next.cells[0], chat: { paragraphs: 1300, sends: true, units: 1300, needed: 1300, sampled: false } };
    onCommand("style_overview", next);
    await act(async () => {
      vi.advanceTimersByTime(2_100);
    });
    await waitFor(() => expect(commandCalls("style_overview").length).toBe(before + 1));
    await waitFor(() => expect(cell("partner-yakin").querySelector('[data-channel="chat"]')).toHaveTextContent(new Intl.NumberFormat(lang === "tr" ? "tr-TR" : "en-US").format(1300)));
  });
});

test("on a phone the matrix keeps its fourteen boxes and touch shows no tooltip", async () => {
  media({ hover: false, phone: true });
  onCommand("style_overview", overview());
  render(<StyleCard />);
  const matrix = await screen.findByRole("group", { name: t.overview.style.matrix });
  expect(matrix.querySelectorAll("[data-cell]")).toHaveLength(14);
  expect(matrix.className).toContain("grid-cols-[auto_repeat(6,minmax(0,1fr))]");
  fireEvent.mouseEnter(cell("partner-yakin").parentElement!);
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});
