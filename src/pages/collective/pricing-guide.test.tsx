import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { inLanguages } from "@/test/backend";
import { commandCalls, onCommand, onCommands } from "@/test/ipc";
import { PricingGuideField } from "./pricing-guide";

const user = userEvent.setup({ delay: null });
const P = () => t.collective.specters.pricing;
const TEMPLATE = "## Kurallar\n- Fiyatı rehbere göre ver.\nBir kredi bugün {credit_usd} dolar.";
const ID = "expert";

let stored: string | null = null;

function guide() {
  return { text: stored ?? TEMPLATE, custom: stored !== null, template: TEMPLATE };
}

beforeEach(() => {
  setDeviceLanguage("tr");
  stored = null;
  onCommands({
    import_formats: [{ label: "Belgeler", extensions: ["pdf", "docx"] }],
    specters_pricing_guide: () => guide(),
    specters_set_pricing_guide: (a: { text: string | null }) => {
      stored = a.text === null || a.text.trim() === TEMPLATE.trim() ? null : a.text;
      return guide();
    },
  });
});

describe("the pricing guide", () => {
  test(
    "opens prefilled with the template, saves an edit on blur and marks it as the owner's",
    inLanguages(async () => {
      stored = null;
      const view = render(<PricingGuideField specterId={ID} name="Expert" />);
      const field = await screen.findByRole("textbox", { name: P().label("Expert") });
      expect(field).toHaveValue(TEMPLATE);
      expect(screen.getByText(P().template)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: P().reset })).not.toBeInTheDocument();
      await user.click(field);
      await user.keyboard("{Control>}{End}{/Control}");
      await user.type(field, "\n- Arkadaşlara indirim yok.");
      field.blur();
      await waitFor(() => expect(commandCalls("specters_set_pricing_guide").at(-1)?.args).toEqual({ id: ID, text: `${TEMPLATE}\n- Arkadaşlara indirim yok.` }));
      expect(await screen.findByText(P().saved)).toBeInTheDocument();
      expect(screen.getByText(P().custom)).toBeInTheDocument();
      view.unmount();
    }),
  );

  test("Ctrl+Enter saves, and going back to the default clears the owner's text", async () => {
    stored = "Kendi kurallarım";
    render(<PricingGuideField specterId={ID} name="Expert" />);
    const field = await screen.findByRole("textbox", { name: P().label("Expert") });
    expect(field).toHaveValue("Kendi kurallarım");
    await user.type(field, " ve fazlası{Control>}{Enter}{/Control}");
    await waitFor(() => expect(commandCalls("specters_set_pricing_guide").at(-1)?.args).toEqual({ id: ID, text: "Kendi kurallarım ve fazlası" }));
    await user.click(screen.getByRole("button", { name: P().reset }));
    const dialog = await screen.findByRole("alertdialog", { name: P().resetConfirm.title });
    expect(commandCalls("specters_set_pricing_guide").at(-1)?.args).toEqual({ id: ID, text: "Kendi kurallarım ve fazlası" });
    await user.click(within(dialog).getByRole("button", { name: P().resetConfirm.action }));
    await waitFor(() => expect(commandCalls("specters_set_pricing_guide").at(-1)?.args).toEqual({ id: ID, text: null }));
    expect(field).toHaveValue(TEMPLATE);
    expect(await screen.findByText(P().resetDone)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: P().reset })).not.toBeInTheDocument();
  });

  test("uploading over the owner's own text asks first; over the template it doesn't", async () => {
    stored = "Kendi kurallarım";
    const view = render(<PricingGuideField specterId={ID} name="Expert" />);
    await screen.findByRole("textbox", { name: P().label("Expert") });
    await user.click(screen.getByRole("button", { name: P().upload }));
    const dialog = await screen.findByRole("alertdialog", { name: P().uploadConfirm.title });
    await user.click(within(dialog).getByRole("button", { name: t.common.cancel }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    view.unmount();
    stored = null;
    render(<PricingGuideField specterId={ID} name="Expert" />);
    await screen.findByRole("textbox", { name: P().label("Expert") });
    await user.click(screen.getByRole("button", { name: P().upload }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  test("a pasted text replaces the template and is saved when the field is left", async () => {
    render(<PricingGuideField specterId={ID} name="Expert" />);
    const field = await screen.findByRole("textbox", { name: P().label("Expert") });
    await user.clear(field);
    await user.click(field);
    await user.paste("Saatlik 2 kredi.");
    await user.tab();
    await waitFor(() => expect(commandCalls("specters_set_pricing_guide").at(-1)?.args).toEqual({ id: ID, text: "Saatlik 2 kredi." }));
  });

  test("an uploaded document is read into the field and saved, and a failed read says why", async () => {
    onCommand("extract_file", { text: "  Paketlerim: küçük iş 50 kredi.  ", kind: "document", format: "PDF", fileName: "fiyatlar.pdf" });
    const view = render(<PricingGuideField specterId={ID} name="Expert" />);
    const field = await screen.findByRole("textbox", { name: P().label("Expert") });
    await user.upload(screen.getByTestId("pricing-guide-file"), new File(["x"], "fiyatlar.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(field).toHaveValue("Paketlerim: küçük iş 50 kredi."));
    await waitFor(() => expect(commandCalls("specters_set_pricing_guide").at(-1)?.args).toEqual({ id: ID, text: "Paketlerim: küçük iş 50 kredi." }));
    expect(await screen.findByText(P().uploaded("fiyatlar.pdf"))).toBeInTheDocument();
    view.unmount();
    onCommand("extract_file", () => Promise.reject({ code: "validation", message: "Bu dosya okunamadı." }));
    render(<PricingGuideField specterId={ID} name="Expert" />);
    await screen.findByRole("textbox", { name: P().label("Expert") });
    await user.upload(screen.getByTestId("pricing-guide-file"), new File(["x"], "bozuk.pdf", { type: "application/pdf" }));
    expect(await screen.findByText("Bu dosya okunamadı.")).toBeInTheDocument();
  });

  test("a failed save is shown, a failed load can be retried, and leaving saves what was typed", async () => {
    onCommand("specters_set_pricing_guide", () => Promise.reject({ code: "io", message: "Kaydedilemedi." }));
    const view = render(<PricingGuideField specterId={ID} name="Expert" />);
    const field = await screen.findByRole("textbox", { name: P().label("Expert") });
    await user.type(field, "x");
    await user.tab();
    expect(await screen.findByText("Kaydedilemedi.")).toBeInTheDocument();
    await user.type(field, "y");
    const before = commandCalls("specters_set_pricing_guide").length;
    view.unmount();
    await waitFor(() => expect(commandCalls("specters_set_pricing_guide").length).toBe(before + 1));
    let fail = true;
    onCommand("specters_pricing_guide", () => {
      if (fail) throw { code: "io", message: "Rehber okunamadı." };
      return guide();
    });
    render(<PricingGuideField specterId={ID} name="Expert" />);
    expect(await screen.findByText(/Rehber okunamadı\./)).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole("button", { name: t.common.retry }));
    expect(await screen.findByRole("textbox", { name: P().label("Expert") })).toBeInTheDocument();
  });
});
