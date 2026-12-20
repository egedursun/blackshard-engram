import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { ChoiceCombobox, type Choice } from "./choice-combobox";

const many: Choice[] = Array.from({ length: 1000 }, (_, i) => ({ key: `k${i}`, label: i === 500 ? "Şebnem Ilıcalı" : `Kişi ${i}`, count: i }));

function Harness({ choices = many, initial = "" }: { choices?: Choice[]; initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <ChoiceCombobox label="Kişi" value={value} onChange={setValue} choices={choices} allLabel="Herkes" pinned={[{ key: "__none", label: "Kimse" }]} noun={t.common.nouns.person} />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe.each(["tr", "en"] as const)("choice combobox (%s)", (lang) => {
  test("searches a thousand choices without accents mattering, picks one and clears back to all", async () => {
    setDeviceLanguage(lang);
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Kişi" }));
    const list = await screen.findByRole("listbox", { name: "Kişi" });
    await userEvent.type(screen.getByRole("combobox", { name: t.ui.combobox.search }), "sebnem ilica");
    await userEvent.click(await within(list).findByRole("option", { name: /Şebnem Ilıcalı/ }));
    expect(screen.getByTestId("value")).toHaveTextContent("k500");
    expect(screen.getByRole("button", { name: "Kişi" })).toHaveTextContent("Şebnem Ilıcalı");
    await userEvent.click(screen.getByRole("button", { name: t.ui.combobox.clear }));
    expect(screen.getByTestId("value")).toBeEmptyDOMElement();
  });

  test("pinned choices are offered first and a remembered value outside the list still shows", async () => {
    setDeviceLanguage(lang);
    render(<Harness choices={[]} initial="Eski" />);
    expect(screen.getByRole("button", { name: "Kişi" })).toHaveTextContent("Eski");
    await userEvent.click(screen.getByRole("button", { name: "Kişi" }));
    const list = await screen.findByRole("listbox", { name: "Kişi" });
    expect(await within(list).findByText(t.ui.choice.empty(t.common.nouns.person))).toBeInTheDocument();
    await userEvent.click(within(list).getByRole("option", { name: "Kimse" }));
    expect(screen.getByTestId("value")).toHaveTextContent("__none");
  });
});
