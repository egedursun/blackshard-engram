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

  it("shows a waiting approval with only a hint to approve in BlackShard, never a control to approve here", async () => {
    for (const [lang, hint] of [
      ["tr", "Onayı BlackShard'dan ya da telefonundan ver."],
      ["en", "Approve it in BlackShard or on your phone."],
    ] as const) {
      const r = await rig({ deps: { lang } });
      r.push(snapshot());
      r.push({ type: "approval", actor: "agent", job_id: "j", call_id: "c", tool: "shell_run", state: "waiting", item: null });
      const box = r.$("[data-approval]")!;
      expect(box, lang).not.toBeNull();
      expect(box.textContent, lang).toContain(hint);
      expect(box.querySelectorAll("button, a, input, select, textarea, [role=button], [tabindex], [onclick]"), lang).toHaveLength(0);
      const before = r.sent.length;
      fireEvent.click(box);
      for (const el of box.querySelectorAll("*")) fireEvent.click(el);
      expect(r.sent.slice(before), lang).toEqual([]);
      const words = /onayla|izin ver|reddet|approve$|^allow|^deny/i;
      expect(r.$$("button").filter((b) => words.test((b.textContent ?? "").trim()) || words.test(b.getAttribute("aria-label") ?? "")), lang).toEqual([]);
      act(() => r.mounted.controller.dispose());
      act(() => r.mounted.root.unmount());
      document.body.replaceChildren();
    }
  });
});
