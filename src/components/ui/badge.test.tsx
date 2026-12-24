import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { Badge } from "./badge";

describe("badge", () => {
  test("an icon sits before the label and the small size keeps the settings pill height", () => {
    render(
      <Badge size="sm" variant="success" icon={<svg data-testid="icon" />} title="hint">
        Ayşe
        <button type="button">x</button>
      </Badge>,
    );
    const badge = screen.getByTitle("hint");
    expect(badge.firstElementChild).toBe(screen.getByTestId("icon"));
    expect(badge).toHaveTextContent("Ayşe");
    expect(badge.className).toContain("h-5");
    expect(badge.className).toContain("text-success");
    expect(screen.getByRole("button", { name: "x" }).parentElement).toBe(badge);
  });

  test("without a size or an icon it renders as before", () => {
    render(<Badge variant="violet">Room</Badge>);
    const badge = screen.getByText("Room");
    expect(badge.className).toContain("px-2.5");
    expect(badge.className).not.toContain("h-5");
    expect(badge.childElementCount).toBe(0);
  });
});
