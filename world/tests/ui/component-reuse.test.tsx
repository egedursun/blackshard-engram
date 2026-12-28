import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LangContext } from "../../src/ui/i18n";
import { setLanguage } from "../../src/ui/chat/blackshard/i18n";
import { ArtifactCard } from "../../src/ui/chat/artifact";
import { CopyButton } from "../../src/ui/chat/controls";
import { LinkFailed } from "../../src/ui/chat/open-link";
import { Trace } from "../../src/ui/chat/trace";
import { ValueRow } from "../../src/ui/copy-value";

const tr = (node: React.ReactNode) => {
  setLanguage("tr");
  return render(<LangContext.Provider value="tr">{node}</LangContext.Provider>);
};

describe("World chat reuses the shared primitives", () => {
  it("a link that won't open reads in BlackShard's tone, red and without an icon", () => {
    const { container } = tr(<LinkFailed show />);
    const note = container.querySelector("[data-link-failed]")!;
    expect(note.getAttribute("role")).toBe("alert");
    expect(note.className).toContain("text-destructive");
    expect(note.className).not.toContain("text-warning");
    expect(note.querySelector("svg")).toBeNull();
    expect(note.textContent).toContain("Bağlantı açılamadı");
  });

  it("an artifact still loading shows the block skeleton after the usual delay, not a spinner", async () => {
    const { container } = tr(<ArtifactCard artifact={null} loading />);
    expect(container.querySelector("[data-block-skeleton]")).toBeNull();
    expect(container.querySelector(".animate-spin")).toBeNull();
    await waitFor(() => expect(container.querySelector("[data-block-skeleton]")).not.toBeNull());
    expect(container.querySelector("[data-block-skeleton]")!.getAttribute("aria-busy")).toBe("true");
  });

  it("one copy button serves the icon, the labelled and the fetched copy", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    let give: (text: string) => void = () => undefined;
    const source = () => new Promise<string>((ok) => (give = ok));
    tr(
      <>
        <CopyButton text="bir" />
        <ValueRow label="Adres" value="iki" />
        <CopyButton variant="label" data-fetched text={source} label="Kopyala: Plan" />
      </>,
    );
    const icon = document.querySelector("button.hit-44") as HTMLButtonElement;
    expect(icon.getAttribute("aria-label")).toBe("Kopyala");
    await act(async () => fireEvent.click(icon));
    expect(writeText).toHaveBeenLastCalledWith("bir");
    const labelled = screen.getAllByRole("button", { name: /^Kopyala/ }).find((b) => b.textContent === "Kopyala" && !b.hasAttribute("data-fetched"))!;
    await act(async () => fireEvent.click(labelled));
    expect(writeText).toHaveBeenLastCalledWith("iki");
    expect(labelled.textContent).toBe("Kopyalandı");
    const fetched = document.querySelector("[data-fetched]") as HTMLButtonElement;
    expect(fetched.getAttribute("aria-label")).toBe("Kopyala: Plan");
    await act(async () => fireEvent.click(fetched));
    expect(fetched.disabled).toBe(true);
    await act(async () => give("üç"));
    await waitFor(() => expect(fetched.textContent).toBe("Kopyalandı"));
    expect(writeText).toHaveBeenLastCalledWith("üç");
    expect(fetched.disabled).toBe(false);
  });

  it("a step whose full text won't load says so with the shared inline error and retries", async () => {
    const load = vi.fn(async () => {
      throw new Error("kapalı");
    });
    tr(<Trace live={false} load={load} steps={[{ id: 7, name: "web_search", title: "Web araması", status: "done", took: "3 s", input: '{"query":"ku', result: "kısa", shortened: true }]} />);
    fireEvent.click(screen.getByRole("button", { name: /1 adım/ }));
    fireEvent.click(document.querySelector('[data-tool="web_search"] button') as HTMLElement);
    const failed = await waitFor(() => {
      const el = document.querySelector("[data-step-failed]");
      if (!el) throw new Error("no error yet");
      return el as HTMLElement;
    });
    expect(failed.getAttribute("role")).toBe("alert");
    expect(failed.className).toContain("text-destructive");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Yeniden dene/ })));
    expect(load).toHaveBeenCalledTimes(2);
  });
});
