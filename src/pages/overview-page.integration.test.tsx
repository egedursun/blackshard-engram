import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/test/heavy-page";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { BrainProvider } from "@/brain/brain-provider";
import type { DnaState } from "@/lib/use-dna";
import { ALL_QUESTIONS } from "@/lib/questions";
import { commandCalls, onCommand } from "@/test/ipc";
import { DAY, NOW, anecdote, answer, bodyMissing, engramBackend, faceMissing, idleTask, memory, modelReady, person, photo, visionReady, voiceModelMissing, writing } from "@/test/engram-fixtures";

import { OverviewPage } from "./overview-page";

vi.mock("@/components/icons", async (original) => ({
  ...(await original<object>()),
  CoverageMosaic: ({ cells }: { cells: unknown[] }) => <div data-testid="mosaic" data-cells={cells.length} />,
}));
vi.mock("@/brain/engine", () => ({ createBrain: () => null }));
vi.mock("@/brain/data", () => ({ loadBrain: () => Promise.reject(new Error("no webgl")) }));

afterEach(() => setDeviceLanguage("tr"));

const dna: DnaState = { status: null, install: idleTask(), files: [], progress: {}, started: {}, analyzing: false, best: null, revision: 0, refresh: () => undefined };

function setup(over: Partial<Parameters<typeof OverviewPage>[0]> = {}) {
  const q = ALL_QUESTIONS;
  const handlers = { onOpenQuestion: vi.fn(), onOpenMemory: vi.fn(), onOpenWriting: vi.fn(), onOpenExperience: vi.fn(), onOpenPerson: vi.fn(), onOpenAnecdote: vi.fn(), onNavigate: vi.fn() };
  const props: Parameters<typeof OverviewPage>[0] = {
    profileId: "p1",
    answers: { [q[0].id]: answer(q[0].id, { updatedAt: NOW - 1000 }), [q[1].id]: answer(q[1].id, { hasAudio: false, status: "edited", transcriptionMs: null }) },
    memories: [memory("m1", { updatedAt: NOW - 500 }), memory("m2", { dateFrom: "1998-01-01", dateTo: "1998-12-31", when: "1998", precision: "year" })],
    people: [person("p1", { dates: [{ label: "Doğum günü", year: 1990, month: 12, day: 25 }] })],
    anecdotes: [anecdote("a1")],
    peopleTitles: { p1: "Ayşe Yılmaz" },
    anecdoteTitles: {},
    birthDate: "1990-06-15",
    writings: [writing("w1", { updatedAt: NOW - 100 })],
    photos: [photo("ph1"), photo("ph2", { ownerKind: "memory", ownerKey: "m1" })],
    writingTitles: { w1: "Anneme mektup" },
    memoryOwners: {},
    experienceTitles: {},
    voiceModel: voiceModelMissing,
    voiceClone: null,
    voiceSamples: [],
    faceStatus: faceMissing,
    faceClone: null,
    bodyStatus: bodyMissing,
    bodyClone: null,
    bodyInstall: idleTask(),
    dna,
    model: modelReady,
    vision: visionReady,
    visionDownload: idleTask(),
    voiceInstall: idleTask(),
    faceInstall: idleTask(),
    modelDownload: idleTask(),
    ...handlers,
    ...over,
  };
  render(
    <BrainProvider onGoTo={vi.fn()}>
      <OverviewPage {...props} />
    </BrainProvider>,
  );
  return handlers;
}

describe.each(["tr", "en"] as const)("overview page (%s)", (lang) => {
  beforeEach(() => {
    setDeviceLanguage(lang);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  test("summarises every part of the clone and links into each page", async () => {
    engramBackend();
    const h = setup();
    expect(screen.getByRole("heading", { name: t.overview.page.title })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: t.overview.recorded })).toHaveAttribute("aria-valuenow", "2");
    expect(screen.getAllByText("Anneme mektup").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ayşe Yılmaz").length).toBeGreaterThan(0);
    expect(screen.getByText(t.overview.stats.oldest("1998"))).toBeInTheDocument();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await user.click(screen.getAllByText("Anneme mektup")[0]);
    expect(h.onOpenWriting).toHaveBeenCalledWith("w1");
    await user.click(screen.getByRole("button", { name: t.overview.timeline.link }));
    expect(h.onNavigate).toHaveBeenCalledWith("memories");
    await waitFor(() => expect(commandCalls("automation_stats")).toHaveLength(1));
    await screen.findByText(t.overview.automation.empty);
  });

  test("the after-the-snapshot card opens Memories on its After view", async () => {
    window.localStorage.clear();
    engramBackend({ post_counts: { memories: 2, writings: 0, anecdotes: 0, people: 0, experiences: 1, lastAt: NOW } });
    const h = setup();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const section = screen.getByRole("heading", { name: t.post.overview.title }).closest("section")!;
    await within(section).findByText(t.post.kinds.memory.title);
    await user.click(within(section).getByRole("button", { name: new RegExp(t.common.open) }));
    expect(h.onNavigate).toHaveBeenCalledWith("memories");
    expect(window.localStorage.getItem("blackshard.kesit.memories.p1")).toBe(JSON.stringify("after"));
  });

  test("a card that fails to load offers a retry", async () => {
    engramBackend({
      automation_stats: () => Promise.reject({ message: "veritabanı kilitli" }),
    });
    setup({ answers: {}, memories: [], writings: [], photos: [], people: [], anecdotes: [] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const error = await screen.findByText("veritabanı kilitli");
    onCommand("automation_stats", { openTasks: 2, activeTriggers: 1, nextRunAt: null, proactive: true, reached: 3 });
    const retry = within(error.closest("[role=alert]") ?? error.parentElement!.parentElement!).getByRole("button");
    await user.click(retry);
    await screen.findByText(t.overview.automation.reached("3"));
    expect(screen.getByText(t.overview.automation.noRun)).toBeInTheDocument();
  });
});

test("an empty profile shows empty states instead of zeros everywhere", async () => {
  setDeviceLanguage("en");
  engramBackend();
  setup({ answers: {}, memories: [], writings: [], photos: [], people: [], anecdotes: [], model: { ...modelReady, complete: false } });
  expect(screen.getByRole("progressbar", { name: t.overview.recorded })).toHaveAttribute("aria-valuenow", "0");
  expect(screen.getAllByText(t.overview.stats.none).length).toBeGreaterThan(0);
  await screen.findByText(t.overview.automation.empty);
  void DAY;
});
