import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MenuContent, MenuHeader } from "@/components/ui/menu-content";

const SRC = join(__dirname, "..", "..");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("MenuContent", () => {
  it("is the only place in BlackShard that renders Radix dropdown content", () => {
    const direct = files(SRC)
      .filter((f) => !f.endsWith(join("components", "ui", "menu-content.tsx")))
      .filter((f) => /<(Menu|DropdownMenu|DropdownMenuPrimitive)\.(Sub)?Content\b/.test(readFileSync(f, "utf8")))
      .map((f) => relative(SRC, f));
    expect(direct).toEqual([]);
  });

  it("caps its height at the space Radix measured and scrolls with the thin scrollbar", () => {
    const { getByRole, getByText } = render(
      <Menu.Root open modal={false}>
        <Menu.Trigger>open</Menu.Trigger>
        <Menu.Portal>
          <MenuContent className="w-64 p-1.5">
            <MenuHeader>hint</MenuHeader>
            <Menu.Item>one</Menu.Item>
          </MenuContent>
        </Menu.Portal>
      </Menu.Root>,
    );
    const menu = getByRole("menu");
    for (const name of ["max-h-[var(--radix-dropdown-menu-content-available-height)]", "overflow-y-auto", "scrollbar-thin", "w-64", "p-1.5", "z-[150]"]) expect(menu).toHaveClass(name);
    expect(menu.getAttribute("style")).toContain("--radix-dropdown-menu-content-available-height");
    expect(getByText("hint")).toHaveClass("sticky", "top-0", "bg-popover");
  });
});
