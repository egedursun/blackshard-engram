import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";

import vectors from "../../../crates/collective-protocol/vectors/gift-codes.json";
import { setDeviceLanguage, t } from "@/i18n";
import type { CollectiveGift } from "@/lib/api";
import { BackendError } from "@/lib/api/core";
import { GiftCodeRedeem } from "./gift-code";

const micro = 1_000_000;
const CODE = vectors[4].code;
const BARE = CODE.replace(/^BSG/, "").replace(/-/g, "");

function gift(credits: number): CollectiveGift {
  return { creditsMicro: credits * micro, balance: { balanceMicro: 0, reservedMicro: 0, availableMicro: credits * micro, copies: 0, bytes: 0, indexBytes: 0, purchasedMicro: 0, withdrawableMicro: 0, blockedMicro: 0, nextReleaseAt: null, nextReleaseMicro: 0, giftMicro: credits * micro, giftReservedMicro: 0 } };
}

function show(redeem = vi.fn(async () => gift(25))) {
  const user = userEvent.setup({ delay: null });
  const onRedeemed = vi.fn();
  render(<GiftCodeRedeem redeem={redeem} onRedeemed={onRedeemed} />);
  return { user, redeem, onRedeemed };
}

const G = () => t.collective.buy.gift;
const field = () => screen.getByLabelText(G().label) as HTMLInputElement;
const redeemButton = () => screen.getByRole("button", { name: G().redeem });

for (const lang of ["tr", "en"] as const) {
  describe(`the gift code field (${lang})`, () => {
    test("stays a quiet link until asked for, then opens one field", async () => {
      setDeviceLanguage(lang);
      const { user } = show();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: G().link }));
      expect(field()).toBeInTheDocument();
      await waitFor(() => expect(field()).toHaveFocus());
      expect(screen.getByText(G().hint)).toBeInTheDocument();
      expect(redeemButton()).toBeDisabled();
      await user.click(screen.getByRole("button", { name: t.common.cancel }));
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    });

    test("formats the code while it is typed and only lets a code that passes its check go", async () => {
      setDeviceLanguage(lang);
      const { user, redeem } = show();
      await user.click(screen.getByRole("button", { name: G().link }));
      await user.type(field(), BARE.slice(0, 7).toLowerCase());
      expect(field().value).toBe(`BSG-${BARE.slice(0, 5)}-${BARE.slice(5, 7)}`);
      expect(redeemButton()).toBeDisabled();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await user.type(field(), BARE.slice(7));
      expect(field().value).toBe(CODE);
      expect(screen.getByText(G().ready)).toBeInTheDocument();
      expect(redeemButton()).toBeEnabled();
      await user.clear(field());
      await user.type(field(), vectors[4].wrong[1]);
      expect(screen.getByRole("alert")).toHaveTextContent(G().checkFailed);
      expect(field()).toHaveAttribute("aria-invalid", "true");
      expect(redeemButton()).toBeDisabled();
      await user.clear(field());
      await user.type(field(), "BSG-UUU");
      expect(screen.getByRole("alert")).toHaveTextContent(G().badCharacter);
      await user.clear(field());
      await user.type(field(), `${BARE}Q`);
      expect(screen.getByRole("alert")).toHaveTextContent(G().tooLong);
      await user.keyboard("{Enter}");
      expect(redeem).not.toHaveBeenCalled();
    });

    test("takes a pasted code in any shape and redeems it in its one written form", async () => {
      setDeviceLanguage(lang);
      const { user, redeem, onRedeemed } = show();
      await user.click(screen.getByRole("button", { name: G().link }));
      field().focus();
      await user.paste(`  ${CODE.toLowerCase().replace(/-/g, " ")} `);
      expect(field().value).toBe(CODE);
      await user.click(redeemButton());
      await waitFor(() => expect(redeem).toHaveBeenCalledWith(CODE));
      expect(redeem).toHaveBeenCalledTimes(1);
      expect(await screen.findByRole("status")).toHaveTextContent(G().added("25"));
      expect(onRedeemed).toHaveBeenCalledWith(gift(25));
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    });

    test("a double submit sends one request", async () => {
      setDeviceLanguage(lang);
      let finish: (value: CollectiveGift) => void = () => undefined;
      const redeem = vi.fn(() => new Promise<CollectiveGift>((resolve) => (finish = resolve)));
      const { user } = show(redeem);
      await user.click(screen.getByRole("button", { name: G().link }));
      await user.type(field(), CODE);
      await user.click(redeemButton());
      await user.keyboard("{Enter}");
      await user.click(redeemButton());
      expect(redeem).toHaveBeenCalledTimes(1);
      finish(gift(10));
      expect(await screen.findByRole("status")).toHaveTextContent(G().added("10"));
    });

    test("says what Collective refused in plain words and keeps the code to fix", async () => {
      setDeviceLanguage(lang);
      const redeem = vi.fn(async () => {
        throw new BackendError("validation", "Bu hediye kodunun süresi doldu.");
      });
      const { user, onRedeemed } = show(redeem);
      await user.click(screen.getByRole("button", { name: G().link }));
      await user.type(field(), CODE);
      await user.click(redeemButton());
      expect(await screen.findByRole("alert")).toHaveTextContent("Bu hediye kodunun süresi doldu.");
      expect(field().value).toBe(CODE);
      expect(onRedeemed).not.toHaveBeenCalled();
      await user.type(field(), "{Backspace}");
      expect(screen.queryByText("Bu hediye kodunun süresi doldu.")).not.toBeInTheDocument();
    });
  });
}
