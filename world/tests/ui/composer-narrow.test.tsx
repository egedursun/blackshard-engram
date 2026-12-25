import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { t } from "../../src/panel/strings";
import { placeholderOf } from "../../src/ui/chat/composer";
import { msg, rig, settle, snapshot } from "./rig";

const win = document.defaultView as unknown as { ResizeObserver: unknown };
const real = win.ResizeObserver;
let width = 0;

class Measured {
  constructor(private readonly cb: (entries: { contentRect: { width: number } }[]) => void) {}
  observe(): void {
    this.cb([{ contentRect: { width } }]);
  }
  unobserve(): void {}
  disconnect(): void {}
}

afterEach(() => {
  win.ResizeObserver = real;
});

async function answering(at: number) {
  width = at;
  win.ResizeObserver = Measured;
  const r = await rig({ messages: [msg({ message_id: 1, text: "", status: "streaming" })] });
  r.push(snapshot({ chat: { answering: { conversation_id: 1, message_id: 1, stopping: false }, queued: [] } }));
  await act(() => r.c.select(1));
  await settle();
  return r;
}

describe("the composer placeholder while an answer runs", () => {
  it("is the short one only when answering in a narrow composer", () => {
    const labels = { placeholder: "uzun…", placeholderNarrow: "kısa" };
    expect(placeholderOf(labels, true, true)).toBe("kısa");
    expect(placeholderOf(labels, true, false)).toBe("uzun…");
    expect(placeholderOf(labels, false, true)).toBe("uzun…");
    expect(placeholderOf({ placeholder: "uzun…" }, true, true)).toBe("uzun…");
  });

  it("a narrow answering composer keeps the paperclip and shows the short placeholder, and the label stays whole", async () => {
    const r = await answering(351);
    const area = r.$("[data-composer] textarea") as HTMLTextAreaElement;
    expect(r.$("[data-composer]")!.hasAttribute("data-narrow")).toBe(true);
    expect(area.placeholder).toBe(t("tr", "placeholderNarrow"));
    expect(area.getAttribute("aria-label")).toBe(t("tr", "placeholder"));
    expect(r.$('[data-composer] button[aria-label="' + t("tr", "attach") + '"]')).not.toBeNull();
    await act(() => r.c.select(null));
    await settle();
    expect(area.placeholder).toBe(t("tr", "placeholder"));
  });

  it("a wide answering composer keeps the full placeholder", async () => {
    const r = await answering(560);
    expect(r.$("[data-composer]")!.hasAttribute("data-narrow")).toBe(false);
    expect((r.$("[data-composer] textarea") as HTMLTextAreaElement).placeholder).toBe(t("tr", "placeholder"));
  });

  it("the short placeholder is whole words in both languages, with no cut", () => {
    for (const lang of ["tr", "en"] as const) {
      const short = t(lang, "placeholderNarrow");
      expect(short.length).toBeLessThan(t(lang, "placeholder").length);
      expect(short).not.toMatch(/…|\.\.\.$/);
    }
  });
});
