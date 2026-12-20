import { render } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { BadgeAnchor, NavBadge, NavDot, badgeCount } from "./nav-badge";

describe("navigation badges", () => {
  test("counts read 1, 27 and 99+, and nothing shows at zero", () => {
    expect(badgeCount(1)).toBe("1");
    expect(badgeCount(27)).toBe("27");
    expect(badgeCount(99)).toBe("99");
    expect(badgeCount(100)).toBe("99+");
    const { container, rerender } = render(
      <BadgeAnchor className="size-5">
        <svg />
        <NavBadge count={0} />
      </BadgeAnchor>,
    );
    expect(container.querySelector("[data-nav-badge]")).toBeNull();
    rerender(
      <BadgeAnchor className="size-5">
        <svg />
        <NavBadge count={3} label="3 unread" />
      </BadgeAnchor>,
    );
    const badge = container.querySelector("[data-nav-badge]")!;
    expect(badge).toHaveTextContent("3");
    expect(badge).toHaveAttribute("aria-label", "3 unread");
    expect(badge.className).toContain("left-[calc(100%-8px)]");
    expect(badge.parentElement?.className).toContain("relative");
  });

  test("a dot sits on the same corner, pulsing when something runs", () => {
    const { container } = render(
      <BadgeAnchor>
        <NavDot tone="cyan" pulse />
        <NavDot label="failed" />
      </BadgeAnchor>,
    );
    const dots = container.querySelectorAll("[data-nav-dot]");
    expect(dots).toHaveLength(2);
    expect(dots[0].querySelector(".animate-ping")).not.toBeNull();
    expect(dots[1]).toHaveAttribute("aria-label", "failed");
    expect(dots[1].querySelector(".bg-destructive")).not.toBeNull();
  });
});
