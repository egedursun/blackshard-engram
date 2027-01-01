import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Star } from "lucide-react";
import { describe, expect, it } from "vitest";

import { RowMenu } from "../../src/ui/row-menu";
import { HeaderMenu } from "../../src/ui/header-button";
import { LanguageSelect } from "../../src/ui/language-select";
import { settle } from "./rig";
import { EXEMPT, posixRelative, underSrc } from "../posix-path";

const SRC = join(__dirname, "..", "..", "src");
const SCROLL = ["max-h-[var(--radix-dropdown-menu-content-available-height)]", "overflow-y-auto", "scrollbar-thin"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) ? [full] : [];
  });
}

async function openMenu(trigger: HTMLElement): Promise<HTMLElement> {
  act(() => {
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
  });
  await settle();
  const menu = document.querySelector<HTMLElement>("[data-menu-scroll][data-state=open]");
  expect(menu).not.toBeNull();
  return menu!;
}

function expectScrolls(menu: HTMLElement) {
  for (const name of SCROLL) expect(menu.classList.contains(name)).toBe(true);
  expect(menu.getAttribute("style") ?? "").toContain("--radix-dropdown-menu-content-available-height");
}

describe("World menus cap their height and scroll", () => {
  it("every dropdown menu in World goes through the shared MenuContent", () => {
    const direct = files(SRC)
      .filter((f) => posixRelative(SRC, f) !== underSrc(EXEMPT.menuContent))
      .filter((f) => /<(Menu|DropdownMenu|DropdownMenuPrimitive)\.(Sub)?Content\b/.test(readFileSync(f, "utf8")))
      .map((f) => posixRelative(SRC, f));
    expect(direct).toEqual([]);
  });

  it("a row menu with many items scrolls inside the window", async () => {
    render(<RowMenu label="Satır" items={Array.from({ length: 40 }, (_, i) => ({ icon: Star, label: `Satır ${i + 1}`, onSelect: () => undefined }))} />);
    const menu = await openMenu(screen.getByRole("button", { name: "Satır" }));
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(40);
    expectScrolls(menu);
  });

  it("the header menu and the language menu scroll the same way", async () => {
    const header = render(<HeaderMenu items={[{ icon: Star, label: "Kısayollar", action: "keys", onSelect: () => undefined }]} onLang={() => undefined} />);
    expectScrolls(await openMenu(document.querySelector<HTMLElement>('[data-action="more"]')!));
    header.unmount();
    render(<LanguageSelect onChange={() => undefined} />);
    expectScrolls(await openMenu(screen.getByRole("button", { name: /Language/ })));
  });
});
