import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";

import { Combobox } from "./combobox";

interface P {
  id: string;
  name: string;
}

const fold = (s: string) => s.toLocaleLowerCase("tr").replace(/ş/g, "s").replace(/ı/g, "i").replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ö/g, "o").replace(/ü/g, "u");
const everyone: P[] = Array.from({ length: 10_000 }, (_, i) => ({ id: String(i), name: `Kişi ${String(i).padStart(5, "0")}` })).concat([{ id: "s", name: "Şükrü Çağlayan" }]);

function searchFn(fail = { now: false }) {
  return vi.fn(async (query: string, offset: number, limit: number) => {
    if (fail.now) throw { code: "internal", message: "kilitli" };
    const found = everyone.filter((p) => fold(p.name).includes(fold(query)));
    return { items: found.slice(offset, offset + limit), total: found.length };
  });
}

function Harness({ search, onNone }: { search: ReturnType<typeof searchFn>; onNone?: () => void }) {
  return (
    <Combobox<P>
      value={null}
      onChange={() => undefined}
      search={search}
      itemKey={(p) => p.id}
      renderRow={(p) => <span>{p.name}</span>}
      renderValue={(p) => <span>{p.name}</span>}
      label="Kişi"
      placeholder="Kimse seçilmedi"
      pinned={onNone ? [{ key: "none", label: "Yeni tanışılan", onSelect: onNone }] : []}
    />
  );
}

afterEach(() => setDeviceLanguage("tr"));

describe.each(["tr", "en"] as const)("combobox (%s)", (lang) => {
  test("ten thousand people page in, search folds Turkish letters, and keys move and choose", async () => {
    setDeviceLanguage(lang);
    const search = searchFn();
    const chosen = vi.fn();
    const onNone = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<Harness search={search} onNone={onNone} />);
    await user.click(screen.getByRole("button", { name: "Kişi" }));
    const list = await screen.findByRole("listbox", { name: "Kişi" });
    await within(list).findByText("Kişi 00000");
    expect(within(list).getAllByRole("option")).toHaveLength(51);
    expect(within(list).getAllByRole("option")[0]).toHaveTextContent("Yeni tanışılan");
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 400 });
    list.scrollTop = 1700;
    fireEvent.scroll(list);
    await waitFor(() => expect(within(list).getAllByRole("option")).toHaveLength(101));
    expect(search).toHaveBeenLastCalledWith("", 50, 50);
    await user.type(screen.getByRole("combobox"), "sukru");
    expect(await within(list).findByText("Şükrü Çağlayan")).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{ArrowUp}{Enter}");
    expect(onNone).toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    rerender(
      <Combobox<P> value={everyone[3]} onChange={chosen} search={search} itemKey={(p) => p.id} renderRow={(p) => <span>{p.name}</span>} renderValue={(p) => <span>{p.name}</span>} label="Kişi" placeholder="Kimse" />,
    );
    expect(screen.getByRole("button", { name: "Kişi" })).toHaveTextContent("Kişi 00003");
    await user.click(screen.getByRole("button", { name: t.ui.combobox.clear }));
    expect(chosen).toHaveBeenCalledWith(null);
  });
});

describe("combobox states", () => {
  test("no match clears back, an error retries, Escape closes", async () => {
    const fail = { now: false };
    const search = searchFn(fail);
    const user = userEvent.setup();
    render(<Harness search={search} />);
    await user.click(screen.getByRole("button", { name: "Kişi" }));
    await user.type(screen.getByRole("combobox"), "yok böyle");
    expect(await screen.findByText(t.ui.combobox.noMatch)).toBeInTheDocument();
    fail.now = true;
    await user.click(screen.getByRole("button", { name: t.ui.combobox.clearSearch }));
    expect(await screen.findByRole("alert")).toHaveTextContent(t.ui.combobox.error);
    fail.now = false;
    await user.click(screen.getByRole("button", { name: new RegExp(t.ui.combobox.retry) }));
    expect(await screen.findByText("Kişi 00000")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  test("near the bottom of the window the list opens upward, attached to its button", async () => {
    const user = userEvent.setup();
    render(<Harness search={searchFn()} />);
    const trigger = screen.getByRole("button", { name: "Kişi" });
    const height = window.innerHeight;
    trigger.getBoundingClientRect = () => ({ top: height - 60, bottom: height - 24, left: 40, right: 440, width: 400, height: 36, x: 40, y: height - 60, toJSON: () => ({}) }) as DOMRect;
    await user.click(trigger);
    const panel = await screen.findByRole("dialog", { name: "Kişi" });
    expect(panel.style.top).toBe("");
    expect(panel.style.bottom).toBe(`${60 + 6}px`);
  });

  test("on a phone the list opens as a bottom sheet", async () => {
    const original = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query.includes("max-width"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as typeof window.matchMedia;
    try {
      const user = userEvent.setup();
      render(<Harness search={searchFn()} />);
      await user.click(screen.getByRole("button", { name: "Kişi" }));
      const sheet = await screen.findByRole("dialog", { name: "Kişi" });
      expect(sheet.className).toContain("bottom-0");
    } finally {
      window.matchMedia = original;
    }
  });
});
