import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { CoverageMosaic } from "./icons";

const cells = [
  { id: "a", label: "Soru 1", status: "none" as const },
  { id: "b", label: "Soru 2", status: "recorded" as const },
];

function phone(on: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) => ({ matches: on && query.includes("max-width: 767px"), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList,
  );
}

beforeEach(() => setDeviceLanguage("tr"));
afterEach(() => vi.restoreAllMocks());

describe("question map", () => {
  test("on a desktop every cell opens its question", async () => {
    phone(false);
    const onSelect = vi.fn();
    render(<CoverageMosaic cells={cells} selectedId="a" onSelect={onSelect} />);
    expect(screen.getByRole("group", { name: t.ui.mosaic.label })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: new RegExp("Soru 2") }));
    expect(onSelect).toHaveBeenCalledWith("b");
  });

  test("on a phone it is a picture, not two thousand tiny buttons", () => {
    phone(true);
    render(<CoverageMosaic cells={cells} selectedId="a" onSelect={() => undefined} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
