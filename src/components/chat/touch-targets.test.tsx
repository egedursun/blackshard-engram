import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { Toggle } from "@/components/chat/toggle";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

beforeEach(() => setDeviceLanguage("tr"));

describe("touch targets on a phone", () => {
  test("a switch keeps its look but answers to a 44 px touch", () => {
    render(<Toggle checked={false} onChange={() => undefined} label="Çalışma alanı" />);
    expect(screen.getByRole("switch", { name: "Çalışma alanı" })).toHaveClass("h-5", "w-9", "max-md:after:absolute", "max-md:after:-inset-y-3", "max-md:after:-inset-x-1");
  });

  test("a sheet's close button answers to a 44 px touch", () => {
    render(
      <Dialog open>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Ayarlar</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const phone = screen.getAllByRole("button", { name: t.common.close }).find((b) => b.className.includes("size-9"));
    expect(phone).toHaveClass("after:absolute", "after:-inset-1");
  });
});
