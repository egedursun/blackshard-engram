import { render, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { Toggle } from "./toggle";

describe("Toggle", () => {
  test("a labelled switch sits at the end of its row, after the text, like every other setting row", () => {
    render(<Toggle checked onChange={() => undefined} label="Sunucuyu aç" description="Açıkken istekleri dinler." />);
    const control = screen.getByRole("switch", { name: "Sunucuyu aç" });
    const row = control.closest("label")!;
    expect(row.lastElementChild).toBe(control);
    expect(row.firstElementChild).toHaveTextContent("Sunucuyu aç");
    expect(row.className).toMatch(/justify-between/);
  });
});
