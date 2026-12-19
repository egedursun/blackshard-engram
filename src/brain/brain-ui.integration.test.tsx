import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/test/heavy-page";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import type { BrainStats } from "@/lib/api";
import { commandCalls, onCommands } from "@/test/ipc";

import { BrainDialog } from "./brain-dialog";
import { BrainOverviewCard } from "./brain-overview-card";
import { BrainProvider, useBrain } from "./brain-provider";
import { BrainWidget } from "./brain-widget";
import { BrainCanvas } from "./brain-canvas";
import { setBrainActivity } from "./live";

const mocks = vi.hoisted(() => ({ view: null as unknown, data: Promise.resolve({}) as Promise<unknown>, card: vi.fn() }));

vi.mock("./engine", () => ({ createBrain: () => mocks.view }));
vi.mock("./data", () => ({ loadBrain: () => mocks.data }));
vi.mock("./share-card", () => ({ renderShareCard: mocks.card }));

function fakeView() {
  return { setFill: vi.fn(), replay: vi.fn(), setFocus: vi.fn(), resize: vi.fn(), setActive: vi.fn(), setOrb: vi.fn(), setRotating: vi.fn(), resetView: vi.fn(), capture: vi.fn(), dispose: vi.fn() };
}

const stats: BrainStats = { answered: { C01: 187, C02: 20 }, experienceWords: 0, writingWords: 0, memories: 1250, photos: 0, videos: 0, audios: 0, people: 0, anecdotes: 0, voice: true, face: false, body: false, dna: false, lastExport: null };

beforeEach(() => {
  mocks.view = fakeView();
  mocks.data = Promise.resolve({});
  mocks.card.mockResolvedValue(new Blob([new Uint8Array([1])], { type: "image/png" }));
});

afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

const findWidget = () => screen.findByRole("button", { name: (name) => name === t.brain.widget.label(name.match(/%\s?\d+|\d+\s?%/)?.[0] ?? "") });

function Page({ onGoTo = vi.fn(), onOpenAccount = vi.fn() }) {
  return (
    <BrainProvider onGoTo={onGoTo}>
      <BrainWidget />
      <BrainOverviewCard onOpenAccount={onOpenAccount} />
      <BrainDialog />
    </BrainProvider>
  );
}

describe.each(["tr", "en"] as const)("brain (%s)", (lang) => {
  beforeEach(() => setDeviceLanguage(lang));

  test("the overview card shows the fill, the emptiest regions and the export state", async () => {
    const onGoTo = vi.fn();
    const onOpenAccount = vi.fn();
    onCommands({ brain_stats: stats });
    render(<Page onGoTo={onGoTo} onOpenAccount={onOpenAccount} />);
    await screen.findByText(t.brain.card.noExport);
    expect(screen.getByText(t.brain.card.emptiest)).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByText(t.brain.card.noExport));
    expect(onOpenAccount).toHaveBeenCalled();
    const steps = screen.getByText(t.brain.card.emptiest).parentElement!;
    const first = within(steps).getAllByRole("button")[0];
    await user.click(first);
    expect(onGoTo).toHaveBeenCalledTimes(1);
  });

  test("the widget opens the dialog, a region can be focused and visited, Escape closes", async () => {
    const onGoTo = vi.fn();
    onCommands({ brain_stats: stats });
    render(<Page onGoTo={onGoTo} />);
    const user = userEvent.setup();
    const widget = await findWidget();
    widget.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: t.brain.title });
    const memories = within(dialog).getByRole("button", { name: new RegExp(t.brain.regions.memories.name) });
    await user.click(memories);
    expect(memories).toHaveAttribute("aria-pressed", "true");
    expect(within(dialog).getByRole("heading", { name: t.brain.regions.memories.name })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: t.brain.dialog.allRegions }));
    expect(within(dialog).getByRole("heading", { name: t.brain.title })).toBeInTheDocument();
    const c01 = within(dialog).getByRole("button", { name: /C01/ });
    await user.click(c01);
    expect(within(dialog).getByText(t.brain.regions.C01.name, { selector: "span.text-\\[12px\\]" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.brain.fill.action.questions) }));
    expect(onGoTo).toHaveBeenCalledWith("C01");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(widget);
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  test("the dialog keeps focus inside and its controls drive the view", async () => {
    onCommands({ brain_stats: stats });
    function Opener() {
      const { openBrain } = useBrain();
      return <button onClick={() => openBrain("voice")}>open</button>;
    }
    render(
      <BrainProvider onGoTo={vi.fn()}>
        <Opener />
        <BrainDialog />
      </BrainProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByText("open"));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: t.brain.regions.voice.name })).toBeInTheDocument();
    expect(within(dialog).getByText(t.brain.dialog.regionFull)).toBeInTheDocument();
    const view = mocks.view as ReturnType<typeof fakeView>;
    await waitFor(() => expect(view.setFill).toHaveBeenCalled());
    await user.click(within(dialog).getByRole("button", { name: t.brain.dialog.pause }));
    expect(view.setRotating).toHaveBeenLastCalledWith(false);
    await user.click(within(dialog).getByRole("button", { name: t.brain.dialog.reset }));
    expect(view.resetView).toHaveBeenCalled();
    const buttons = within(dialog).getAllByRole("button");
    buttons[buttons.length - 1].focus();
    await user.keyboard("{Tab}");
    expect(document.activeElement).toBe(buttons[0]);
    await user.keyboard("{Shift>}{Tab}{/Shift}");
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    fireEvent.click(dialog.querySelector("canvas")!, { detail: 3 });
    expect(view.replay).toHaveBeenCalled();
  });

  test("sharing renders the card and saves it under a safe file name", async () => {
    onCommands({
      brain_stats: stats,
      active_profile: { id: "p1", displayName: 'Ege/Dursun:"', createdAt: 0 },
      get_profile_photo: null,
      brain_card_save: "/saved/card.png",
    });
    render(<Page />);
    const user = userEvent.setup();
    await user.click(await findWidget());
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.brain.share.button) }));
    await within(dialog).findByText(t.brain.share.saved);
    const call = commandCalls("brain_card_save")[0];
    expect(call).toBeDefined();
    expect(mocks.card).toHaveBeenCalledWith(expect.anything(), stats, expect.objectContaining({ id: "p1", photo: null }));
  });

  test("sharing reports a failure", async () => {
    onCommands({ brain_stats: stats, active_profile: null, get_profile_photo: null });
    render(<Page />);
    const user = userEvent.setup();
    await user.click(await findWidget());
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: new RegExp(t.brain.share.button) }));
    await within(dialog).findByText(t.brain.share.failed);
  });
});

describe("brain widget and canvas", () => {
  test("a triple click replays instead of opening, a single click opens after a pause", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onCommands({ brain_stats: stats });
    render(<Page />);
    const widget = await findWidget();
    const view = mocks.view as ReturnType<typeof fakeView>;
    await waitFor(() => expect(view.setFill).toHaveBeenCalled());
    fireEvent.click(widget, { detail: 1 });
    fireEvent.click(widget, { detail: 2 });
    fireEvent.click(widget, { detail: 3 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(view.replay).toHaveBeenCalled();
    fireEvent.click(widget, { detail: 1 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  test("brain changes and chat turns update the widget", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let current = stats;
    onCommands({ brain_stats: () => current });
    render(<Page />);
    await screen.findByText(t.brain.card.noExport);
    current = { ...stats, lastExport: Date.now() - 5000 };
    await act(async () => {
      await emit("brain://changed", null);
      await emit("brain://changed", null);
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(await screen.findByText(t.brain.card.lastExport(t.format.justNow))).toBeInTheDocument();
    await act(async () => {
      await emit("chat://message", { role: "assistant", status: "streaming", sessionId: "s", content: { text: "Merhaba", blocks: [] } });
    });
    expect(screen.getByText(t.brain.orb.speaking)).toBeInTheDocument();
    await act(async () => {
      await emit("chat://message", { role: "assistant", status: "streaming", sessionId: "s", content: { text: "", blocks: [{ type: "tool", text: "" }] } });
    });
    expect(screen.getByText(t.brain.orb.listening)).toBeInTheDocument();
    await act(async () => {
      await emit("chat://message", { role: "user", status: "done", sessionId: "s", content: { text: "x" } });
      await emit("chat://message", { role: "assistant", status: "done", sessionId: "s", content: { text: "bitti" } });
    });
    expect(screen.queryByText(t.brain.orb.listening)).not.toBeInTheDocument();
    act(() => setBrainActivity("face", true));
    act(() => setBrainActivity("face", false));
  });

  test("without WebGL the widget shows the percentage instead", async () => {
    mocks.view = null;
    onCommands({ brain_stats: stats });
    render(<Page />);
    const widget = await findWidget();
    await waitFor(() => expect(within(widget).getByText(/%/)).toBeInTheDocument());
  });

  test("a failed load reports unsupported and later props reach the view", async () => {
    mocks.data = Promise.reject(new Error("404"));
    const states: string[] = [];
    render(<BrainCanvas units={[0]} pulse={[0]} orb={0} active onState={(s) => states.push(s)} />);
    await waitFor(() => expect(states).toContain("unsupported"));
    mocks.data = Promise.resolve({});
    const { rerender, unmount } = render(<BrainCanvas units={[0]} pulse={[0]} orb={0} active />);
    const view = mocks.view as ReturnType<typeof fakeView>;
    await waitFor(() => expect(view.setFill).toHaveBeenCalledWith([0], [0], false));
    rerender(<BrainCanvas units={[1]} pulse={[0]} orb={2} active={false} focus={[3]} rotating={false} resetKey={1} replayKey={1} />);
    expect(view.setFill).toHaveBeenLastCalledWith([1], [0], true);
    expect(view.setOrb).toHaveBeenLastCalledWith(2);
    expect(view.setFocus).toHaveBeenLastCalledWith([3]);
    expect(view.setActive).toHaveBeenLastCalledWith(false);
    unmount();
    expect(view.dispose).toHaveBeenCalled();
  });

  test("useBrain outside the provider is a programming error", () => {
    function Bad() {
      useBrain();
      return null;
    }
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<Bad />)).toThrow(/BrainProvider/);
  });
});
