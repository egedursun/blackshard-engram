import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Picker, type PickerOption } from "../../src/ui/picker";
import { fold, SEARCH_FROM } from "../../src/ui/picker-list";
import { Dialog, DialogContent, DialogTitle } from "../../src/ui/dialog";
import { DateField } from "../../src/ui/date-field";
import { LangContext, type Lang } from "../../src/ui/i18n";
import { hostOf } from "../../src/panel/login";
import { close, listOf, optionLabels, pick, rowsOf, valueOf } from "./pick";
import { rig, settle, SETUP } from "./rig";

const CITIES: PickerOption[] = ["Ankara", "İzmir", "Iğdır", "Çanakkale", "Şanlıurfa", "Muğla", "Ordu", "Bursa"].map((c) => ({ value: fold(c), label: c, hint: `${c} ili` }));

function Field({ options = CITIES, start = "bursa", lang = "tr", spy }: { options?: PickerOption[]; start?: string; lang?: Lang; spy?: (v: string) => void }) {
  const [value, setValue] = useState(start);
  return (
    <LangContext.Provider value={lang}>
      <label htmlFor="city">Şehir</label>
      <Picker
        id="city"
        value={value}
        options={options}
        onChange={(v) => {
          spy?.(v);
          setValue(v);
        }}
      />
      <button type="button">sonraki</button>
    </LangContext.Provider>
  );
}

const trigger = () => screen.getByRole("combobox", { name: "Şehir" });
const key = (target: Element, k: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(target, { key: k, ...init });
const active = () => document.querySelector('[role="option"][data-active]')?.getAttribute("data-value");

describe("the kit's picker", () => {
  it("is a combobox tied to its label that opens a dark listbox with the chosen row checked", async () => {
    render(<Field />);
    const t = trigger();
    expect(t.tagName).toBe("BUTTON");
    expect(t.getAttribute("aria-haspopup")).toBe("listbox");
    expect(t.getAttribute("aria-expanded")).toBe("false");
    expect(t.textContent).toBe("Bursa");
    expect(document.querySelector("select, option")).toBeNull();
    const list = await listOf(t);
    expect(t.getAttribute("aria-expanded")).toBe("true");
    expect(list.getAttribute("role")).toBe("listbox");
    expect(list.getAttribute("aria-label")).toBe("Şehir");
    const pop = list.closest("[data-picker-list]")!;
    expect(pop.className).toContain("bg-popover");
    expect(pop.className).toContain("ring-border/70");
    const chosen = within(list).getByRole("option", { selected: true });
    expect(chosen.getAttribute("data-value")).toBe("bursa");
    expect(chosen.querySelector("svg")).not.toBeNull();
    expect(within(list).getAllByRole("option").filter((o) => o.querySelector("svg"))).toHaveLength(1);
    expect(chosen.textContent).toContain("Bursa ili");
    expect(active()).toBe("bursa");
  });

  it("searches as you type, blind to case and Turkish letters, and says when nothing matches", async () => {
    render(<Field />);
    await listOf(trigger());
    const search = screen.getByRole("combobox", { name: "Ara…" });
    expect(document.activeElement).toBe(search);
    expect(search.getAttribute("aria-controls")).toBe(trigger().getAttribute("aria-controls"));
    const labels = () => [...document.querySelectorAll('[role="option"]')].map((o) => o.getAttribute("data-value"));
    fireEvent.change(search, { target: { value: "IZMIR" } });
    expect(labels()).toEqual(["izmir"]);
    fireEvent.change(search, { target: { value: "igdir" } });
    expect(labels()).toEqual(["igdir"]);
    fireEvent.change(search, { target: { value: "sanli" } });
    expect(labels()).toEqual(["sanliurfa"]);
    fireEvent.change(search, { target: { value: "canakkale ili" } });
    expect(labels()).toEqual(["canakkale"]);
    expect(search.getAttribute("aria-activedescendant")).toBe(document.querySelector('[role="option"]')!.id);
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(labels()).toEqual([]);
    expect(document.querySelector("[data-picker-empty]")!.textContent).toBe("“zzz” ile eşleşen bir şey yok");
    expect(fold("İĞDIR")).toBe(fold("igdir"));
  });

  it("speaks English when the panel does", async () => {
    render(<Field lang="en" />);
    await listOf(trigger());
    fireEvent.change(screen.getByRole("combobox", { name: "Search…" }), { target: { value: "nope" } });
    expect(document.querySelector("[data-picker-empty]")!.textContent).toBe("Nothing matches “nope”");
  });

  it("moves with the arrows, Home and End, picks with Enter and gives focus back to the field", async () => {
    const spy = vi.fn();
    render(<Field spy={spy} />);
    const t = trigger();
    t.focus();
    key(t, "ArrowDown");
    const list = await listOf(t);
    const search = screen.getByRole("combobox", { name: "Ara…" });
    key(search, "Home");
    expect(active()).toBe("ankara");
    key(search, "ArrowDown");
    expect(active()).toBe("izmir");
    key(search, "End");
    expect(active()).toBe("bursa");
    key(search, "ArrowUp");
    expect(active()).toBe("ordu");
    key(search, "Enter");
    expect(spy).toHaveBeenCalledWith("ordu");
    expect(valueOf(t)).toBe("ordu");
    expect(t.getAttribute("aria-expanded")).toBe("false");
    expect(list.isConnected).toBe(false);
    expect(document.activeElement).toBe(t);
  });

  it("closes on Escape without choosing and on a click outside without taking focus", async () => {
    const spy = vi.fn();
    render(<Field spy={spy} />);
    const t = trigger();
    await listOf(t);
    key(screen.getByRole("combobox", { name: "Ara…" }), "ArrowDown");
    close(t);
    expect(t.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(t);
    await listOf(t);
    const other = screen.getByRole("button", { name: "sonraki" });
    fireEvent.mouseDown(other);
    expect(t.getAttribute("aria-expanded")).toBe("false");
    expect(spy).not.toHaveBeenCalled();
  });

  it("opens with a letter typed on the field, in the search", async () => {
    render(<Field />);
    const t = trigger();
    t.focus();
    key(t, "k");
    await listOf(t);
    expect((screen.getByRole("combobox", { name: "Ara…" }) as HTMLInputElement).value).toBe("k");
    expect([...document.querySelectorAll('[role="option"]')].map((o) => o.getAttribute("data-value"))).toEqual(["ankara", "canakkale"]);
  });

  it("hides the search for short lists, keeps focus on the field and jumps by the letters typed", async () => {
    const short: PickerOption[] = [
      { value: "min", label: "dakika" },
      { value: "hour", label: "saat" },
      { value: "day", label: "gün" },
    ];
    expect(short.length).toBeLessThan(SEARCH_FROM);
    const spy = vi.fn();
    render(<Field options={short} start="min" spy={spy} />);
    const t = trigger();
    t.focus();
    key(t, "Enter");
    await listOf(t);
    expect(document.querySelector("[data-picker-search]")).toBeNull();
    expect(document.activeElement).toBe(t);
    expect(t.getAttribute("aria-activedescendant")).toBe(document.querySelector('[data-value="min"][role="option"]')!.id);
    key(t, "g");
    expect(active()).toBe("day");
    expect(t.getAttribute("aria-activedescendant")).toBe(document.querySelector('[data-value="day"][role="option"]')!.id);
    key(t, "Enter");
    expect(spy).toHaveBeenCalledWith("day");
    expect(t.hasAttribute("aria-activedescendant")).toBe(false);
  });

  it("does not open when disabled", () => {
    render(
      <LangContext.Provider value="tr">
        <Picker aria-label="Birim" value="a" options={[{ value: "a", label: "A" }]} onChange={() => undefined} disabled />
      </LangContext.Provider>,
    );
    const t = screen.getByRole("combobox", { name: "Birim" }) as HTMLButtonElement;
    expect(t.disabled).toBe(true);
    fireEvent.click(t);
    expect(t.getAttribute("aria-expanded")).toBe("false");
  });

  it("opens inside a dialog's layer, and Escape closes only the list", async () => {
    const onOpenChange = vi.fn();
    render(
      <LangContext.Provider value="tr">
        <Dialog open onOpenChange={onOpenChange}>
          <DialogContent>
            <DialogTitle>Ayarlar</DialogTitle>
            <Picker aria-label="Saat" value="1" options={Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${h}:00` }))} onChange={() => undefined} />
          </DialogContent>
        </Dialog>
      </LangContext.Provider>,
    );
    const dialog = screen.getByRole("dialog");
    const t = within(dialog).getByRole("combobox", { name: "Saat" });
    const list = await listOf(t);
    expect(dialog.contains(list)).toBe(true);
    act(() => void fireEvent.keyDown(screen.getByRole("combobox", { name: "Ara…" }), { key: "Escape" }));
    expect(t.getAttribute("aria-expanded")).toBe("false");
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  it("picks the month and year in the date panel without closing it", async () => {
    const onChange = vi.fn();
    render(
      <LangContext.Provider value="tr">
        <DateField label="Tarih" value="2026-03-10" onChange={onChange} />
      </LangContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Tarih/ }));
    const panel = await screen.findByRole("dialog", { name: "Tarih" });
    const month = within(panel).getByRole("combobox", { name: "Ay" });
    expect(month.textContent).toBe("Mart");
    const rows = await rowsOf(month);
    expect(rows).toHaveLength(12);
    fireEvent.mouseDown(rows[5]);
    fireEvent.click(rows[5]);
    expect(panel.isConnected).toBe(true);
    await waitFor(() => expect(within(panel).getByRole("combobox", { name: "Ay" }).textContent).toBe("Haziran"));
    const year = within(panel).getByRole("combobox", { name: "Yıl" });
    await pick(year, "2024");
    expect(panel.isConnected).toBe(true);
    expect(year.textContent).toBe("2024");
    expect(await optionLabels(month)).toContain("Ocak");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("lists the sign-in connections with the engram's photo and the server they reach, and signs in with the one picked", async () => {
    const engram = { name: "Aylin", age: 29, photo: "data:image/png;base64,AAAA", body: "female" } as never;
    const setup = { ...SETUP, connections: [{ connection_id: 3, name: "İş", base_url: "http://10.0.0.8:7731", created_at: 0, worlds: 1, engram }, { connection_id: 7, name: "Ev", base_url: "http://127.0.0.1:7731", created_at: 0, worlds: 1, engram: null }] };
    const r = await rig({ signed: false, setup, connections: [{ connection_id: 3, name: "İş", engram }, { connection_id: 7, name: "Ev" }] });
    await settle();
    const t = screen.getByRole("combobox", { name: "Bağlantı" });
    expect(t.id).toBe("login-connection");
    expect(t.getAttribute("aria-required")).toBe("true");
    const rows = await rowsOf(t);
    expect(rows.map((row) => [...row.querySelectorAll("[data-label], [data-hint]")].map((s) => s.textContent))).toEqual([["İş", "10.0.0.8:7731"], ["Ev", "127.0.0.1:7731"]]);
    expect(rows[0].querySelector("[data-engram-photo] img")!.getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(rows[1].querySelector("[data-engram-photo]")).toBeNull();
    fireEvent.click(rows[1]);
    expect(valueOf(t)).toBe("7");
    expect(t.querySelector("[data-picker-value]")!.textContent).toBe("Ev");
    expect(t.querySelector("[data-engram-photo], [aria-hidden]")).not.toBeNull();
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_anahtar" } });
    fireEvent.submit(r.$("[data-login]")!);
    await settle();
    expect(r.api.login).toHaveBeenCalledWith(expect.objectContaining({ connection_id: 7, api_key: "bsk_anahtar" }));
  });

  it("reads the server's host from a connection address", () => {
    expect(hostOf("http://127.0.0.1:7731")).toBe("127.0.0.1:7731");
    expect(hostOf("https://engram.example/api")).toBe("engram.example");
    expect(hostOf(undefined)).toBeUndefined();
  });
});
