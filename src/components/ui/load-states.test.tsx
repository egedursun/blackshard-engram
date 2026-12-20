import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Ghost } from "lucide-react";

import { setDeviceLanguage, t } from "@/i18n";
import { ErrorValue, LoadError, LoadNotice, PanelError } from "./load-error";
import { NoResults } from "./no-results";
import { BlockSkeleton, Delayed, GridSkeleton, ListSkeleton, PanelSkeleton, TileSkeleton, ValueSkeleton } from "./skeleton";
import { TabTile } from "./tab-tile";

beforeEach(() => setDeviceLanguage("tr"));
afterEach(() => vi.useRealTimers());

describe("LoadError", () => {
  test("names what failed, keeps the raw detail behind a toggle and retries", async () => {
    const retry = vi.fn();
    render(<LoadError title="Görevler yüklenemedi" detail="tasks_list" onRetry={retry} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Görevler yüklenemedi");
    expect(alert).toHaveTextContent(t.ui.loadError.hint);
    expect(screen.getByText("tasks_list").closest("details")).not.toHaveAttribute("open");
    await userEvent.click(screen.getByText(t.ui.loadError.showDetail));
    expect(screen.getByText("tasks_list").closest("details")).toHaveAttribute("open");
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    expect(retry).toHaveBeenCalledOnce();
  });

  test("without a detail or retry it shows only the title and the hint", () => {
    render(<LoadError compact title="X yüklenemedi" />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText(t.ui.loadError.showDetail)).not.toBeInTheDocument();
  });

  test("the panel version frames the same block", () => {
    render(<PanelError title="Ayarlar yüklenemedi" detail="io" onRetry={() => undefined} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Ayarlar yüklenemedi");
  });

  test("the inline notice has a title, a collapsed detail and a retry", async () => {
    const retry = vi.fn();
    render(<LoadNotice title="Bu bölüm yüklenemedi" detail="serve_status" onRetry={retry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Bu bölüm yüklenemedi");
    expect(screen.getByText("serve_status").closest("details")).not.toHaveAttribute("open");
    await userEvent.click(screen.getByRole("button", { name: t.common.retry }));
    expect(retry).toHaveBeenCalledOnce();
  });

  test("an unknown value reads as a dash with a spoken reason", () => {
    render(<ErrorValue />);
    expect(screen.getByText(t.ui.loadError.valueUnknown)).toBeInTheDocument();
  });
});

describe("NoResults", () => {
  test("a search says what it searched and clears the search", async () => {
    const clear = vi.fn();
    render(<NoResults noun={t.common.nouns.task} total={12} filtered={false} onClear={clear} />);
    expect(screen.getByText(t.ui.noResults.searched(t.common.nouns.task))).toBeInTheDocument();
    expect(screen.getByText(t.ui.noResults.total(12, t.common.nouns.task))).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: t.ui.noResults.clearSearch }));
    expect(clear).toHaveBeenCalledOnce();
  });

  test("filters change the title and the action, in both languages", () => {
    setDeviceLanguage("en");
    render(<NoResults noun={t.common.nouns.memory} total={1} filtered onClear={() => undefined} icon={Ghost} compact />);
    expect(screen.getByText("No memories match the selected filters")).toBeInTheDocument();
    expect(screen.getByText("There is 1 memory here.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
  });

  test("with nothing to count it leaves the total out", () => {
    render(<NoResults noun={t.common.nouns.chat} total={0} filtered={false} onClear={() => undefined} />);
    expect(screen.queryByText(/Bu sekmede/)).not.toBeInTheDocument();
  });
});

describe("skeletons", () => {
  test("a delayed skeleton stays out of sight for 150 ms so fast loads do not flash", () => {
    vi.useFakeTimers();
    render(
      <Delayed>
        <ListSkeleton rows={2} />
      </Delayed>,
    );
    expect(screen.getByRole("status", { name: t.common.loading })).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(150));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  test("a zero delay shows at once", () => {
    render(
      <Delayed ms={0}>
        <span>now</span>
      </Delayed>,
    );
    expect(screen.getByText("now")).toBeInTheDocument();
  });

  test("every shape says it is loading", () => {
    render(
      <>
        <ListSkeleton rows={3} lines={1} lead />
        <ListSkeleton rows={1} lines={2} />
        <TileSkeleton count={3} />
        <GridSkeleton count={4} />
        <PanelSkeleton lines={3} />
        <BlockSkeleton blocks={2} />
        <ValueSkeleton />
      </>,
    );
    expect(screen.getAllByRole("status", { name: t.common.loading })).toHaveLength(7);
  });
});

describe("TabTile", () => {
  const base = { group: "g", id: "a", active: false, icon: Ghost, label: "Görevler", value: "0 açık", sub: "Henüz görev yok", onSelect: () => undefined, onKeyDown: () => undefined };

  test("while loading it never claims zero or empty", () => {
    render(<TabTile {...base} state="loading" />);
    expect(screen.getByRole("tab")).toHaveTextContent("Görevler");
    expect(screen.queryByText("0 açık")).not.toBeInTheDocument();
    expect(screen.queryByText("Henüz görev yok")).not.toBeInTheDocument();
    expect(screen.getByRole("status", { name: t.common.loading })).toBeInTheDocument();
  });

  test("on error it shows a dash and says it could not load", () => {
    render(<TabTile {...base} state="error" />);
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText(t.ui.loadError.valueUnknown)).toBeInTheDocument();
    expect(screen.queryByText("0 açık")).not.toBeInTheDocument();
  });

  test("when ready it shows the value", () => {
    render(<TabTile {...base} />);
    expect(screen.getByText("0 açık")).toBeInTheDocument();
  });
});
