import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { LanguageSelect } from "./language-select";

describe.each(["tr", "en"] as const)("language select (%s)", (lang) => {
  test("opens the app's own menu, marks the current language and only reports a real change", async () => {
    setDeviceLanguage(lang);
    const onChange = vi.fn();
    render(<LanguageSelect onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: new RegExp(t.common.language) });
    expect(document.querySelector("select")).toBeNull();
    await userEvent.click(trigger);
    const current = await screen.findByRole("menuitemradio", { name: lang === "tr" ? "Türkçe" : "English" });
    expect(current).toHaveAttribute("aria-checked", "true");
    await userEvent.click(current);
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("menuitemradio", { name: lang === "tr" ? "English" : "Türkçe" }));
    expect(onChange).toHaveBeenCalledWith(lang === "tr" ? "en" : "tr");
  });
});
