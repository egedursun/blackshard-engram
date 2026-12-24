import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { rig, settle, snapshot, text } from "./rig";

const masked = () => [...document.querySelectorAll('input[type="password"]')].map((i) => i.id);

describe("the chat panel's gates", () => {
  it("asks only for a connection and the BlackShard key, never for a profile password", async () => {
    const r = await rig({ signed: false });
    const form = r.$("[data-login]")!;
    const fields = [...form.querySelectorAll("input, select, textarea")].map((i) => i.id);
    expect(fields.filter((id) => id !== "login-connection")).toEqual(["login-key"]);
    expect(masked()).toEqual(["login-key"]);
    expect(form.textContent).toContain("BlackShard anahtarı");
    fireEvent.change(r.$("#login-key")!, { target: { value: "bsk_anahtar" } });
    fireEvent.submit(form);
    await settle();
    expect(r.api.login).toHaveBeenCalledTimes(1);
    expect(Object.keys(r.api.login.mock.calls[0][0]).sort()).toEqual(["api_key", "connection_id"]);
    r.push(snapshot());
    expect(masked()).toEqual([]);
    fireEvent.click(r.$('[data-action="settings"]')!);
    await settle();
    const dialog = await screen.findByRole("dialog");
    const tabs = within(dialog).getAllByRole("tab");
    expect(tabs.length).toBeGreaterThan(0);
    for (const tab of tabs) {
      fireEvent.click(tab);
      await settle();
      expect(masked()).toEqual([]);
      for (const label of dialog.querySelectorAll("label")) expect(label.textContent ?? "").not.toMatch(/parola|password/i);
    }
  });

  it("shows the storage refusal when a message can't be written", async () => {
    const r = await rig();
    r.push(snapshot());
    r.push({ type: "refused", error: { code: "storage", tr: "Veritabanına yazılamıyor.", en: "The database can't be written." } });
    expect(document.body.textContent).toContain("Veritabanına yazılamıyor.");
    fireEvent.click(screen.getByRole("button", { name: "Kapat" }));
    expect(document.body.textContent).not.toContain("Veritabanına yazılamıyor.");
    r.push({ type: "refused", error: text("storage", "Veritabanına yazılamıyor.") });
    expect(document.body.textContent).toContain("Veritabanına yazılamıyor.");
  });
});
