import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { PageFallback, pageHeading } from "./lazy-pages";

beforeEach(() => {
  setDeviceLanguage("tr");
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("page fallback", () => {
  test("a page that is still loading shows its own title and description, then a skeleton", () => {
    render(<PageFallback page="automation" name="Elif" />);
    expect(screen.getByRole("heading", { level: 1, name: t.automation.title })).toBeInTheDocument();
    expect(screen.getByText(t.automation.description("Elif"))).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getAllByRole("status", { name: t.common.loading }).length).toBeGreaterThan(1);
  });

  test("every page has a heading and an unknown one falls back to the brand loader", () => {
    for (const page of ["overview", "chat", "automation", "archive", "collective", "questions", "memories", "experiences", "people", "writings", "gallery", "voice", "face", "body", "dna", "account"]) {
      expect(pageHeading(page, "Elif")?.title).toBeTruthy();
    }
    expect(pageHeading("about", "Elif")).toBeNull();
    render(<PageFallback />);
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.getByText(t.common.loading)).toBeInTheDocument();
  });
});
