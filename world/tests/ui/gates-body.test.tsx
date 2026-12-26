import { act, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { rig, snapshot } from "./rig";

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
}

describe("the screen's body signals", () => {
  it("reports its visibility to the server on every browser visibility change", async () => {
    const r = await rig();
    r.sent.length = 0;
    try {
      for (const hidden of [true, false, true]) {
        setHidden(hidden);
        act(() => {
          document.dispatchEvent(new Event("visibilitychange"));
        });
        expect(r.sent.at(-1)).toEqual({ type: "visibility", visible: !hidden });
      }
    } finally {
      setHidden(false);
    }
    expect(r.sent.filter((m) => (m as { type: string }).type === "visibility")).toEqual([
      { type: "visibility", visible: false },
      { type: "visibility", visible: true },
      { type: "visibility", visible: false },
    ]);
  });

  it("a waiting approval never travels over the screen socket: its answers go to BlackShard over HTTP and clicking the card sends nothing on the socket", async () => {
    for (const [lang, title, buttons] of [
      ["tr", "Engram bir komut çalıştırmak istiyor", ["Reddet", "Bu sohbette hep izin ver", "İzin ver"]],
      ["en", "Your engram wants to run a command", ["Deny", "Always allow in this chat", "Allow"]],
    ] as const) {
      const r = await rig({ deps: { lang } });
      r.push(snapshot());
      r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
      const box = r.$("[data-approval]")!;
      expect(box, lang).not.toBeNull();
      const bar = within(box as HTMLElement).getByRole("alertdialog", { name: title });
      expect([...bar.querySelectorAll("button")].map((b) => b.textContent!.trim()), lang).toEqual(buttons);
      const before = r.sent.length;
      fireEvent.click(box);
      for (const el of box.querySelectorAll("*")) fireEvent.click(el);
      expect(r.sent.slice(before), lang).toEqual([]);
      act(() => r.mounted.controller.dispose());
      act(() => r.mounted.root.unmount());
      document.body.replaceChildren();
    }
  });
});
