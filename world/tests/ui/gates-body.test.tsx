import { act, fireEvent } from "@testing-library/react";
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
    for (const [lang, hint] of [
      ["tr", "Buradan, BlackShard'dan ya da telefonundan cevap verebilirsin."],
      ["en", "Answer here, in BlackShard or on your phone."],
    ] as const) {
      const r = await rig({ deps: { lang } });
      r.push(snapshot());
      r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
      const box = r.$("[data-approval]")!;
      expect(box, lang).not.toBeNull();
      expect(box.textContent, lang).toContain(hint);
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
