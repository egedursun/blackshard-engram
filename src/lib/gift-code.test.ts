import { describe, expect, it } from "vitest";

import vectors from "../../crates/collective-protocol/vectors/gift-codes.json";
import { caretAfterFormat, checkSymbol, formatGiftInput, giftShape, normalizeGiftCode } from "./gift-code";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function symbols(code: string) {
  return code.replace(/^BSG/, "").replace(/-/g, "");
}

describe("gift codes read the same here as in the protocol crate", () => {
  it("accepts every way the shared vectors type a code and rejects every typo they list", () => {
    expect(vectors.length).toBeGreaterThan(3);
    for (const v of vectors) {
      expect(normalizeGiftCode(v.code)).toBe(v.code);
      for (const typed of v.typed) expect(normalizeGiftCode(typed), JSON.stringify(typed)).toBe(v.code);
      for (const wrong of v.wrong) expect(giftShape(wrong), wrong).toEqual({ kind: "wrongCheck" });
    }
  });

  it("catches every single wrong symbol and every swap of two symbols", () => {
    const good = symbols(vectors[4].code);
    for (let at = 0; at < good.length; at++) {
      for (const other of ALPHABET) {
        if (other === good[at]) continue;
        const typo = good.slice(0, at) + other + good.slice(at + 1);
        expect(giftShape(`BSG${typo}`).kind, `${at} ${other}`).toBe("wrongCheck");
      }
      for (let later = at + 1; later < good.length; later++) {
        if (good[at] === good[later]) continue;
        const chars = good.split("");
        [chars[at], chars[later]] = [chars[later], chars[at]];
        expect(giftShape(`BSG${chars.join("")}`).kind, `${at}<->${later}`).toBe("wrongCheck");
      }
    }
  });

  it("tells half-typed, foreign and overlong input apart", () => {
    const code = vectors[3].code;
    expect(giftShape("")).toEqual({ kind: "empty" });
    expect(giftShape(" - ")).toEqual({ kind: "empty" });
    expect(giftShape("b")).toEqual({ kind: "partial" });
    expect(giftShape("BSG-")).toEqual({ kind: "partial" });
    expect(giftShape(code.slice(0, 12))).toEqual({ kind: "partial" });
    expect(giftShape(code.slice(0, -1))).toEqual({ kind: "partial" });
    expect(giftShape(`${code}X`)).toEqual({ kind: "tooLong" });
    expect(giftShape("BSG-UUUUU")).toEqual({ kind: "badCharacter" });
    expect(giftShape("BSG-1234ı")).toEqual({ kind: "badCharacter" });
    expect(giftShape("BSG-1234İ")).toEqual({ kind: "badCharacter" });
    expect(giftShape("BSC-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA")).toEqual({ kind: "tooLong" });
  });

  it("computes the same check symbol as the crate", () => {
    for (const v of vectors) {
      const data = symbols(v.code).slice(0, 20).split("").map((c) => ALPHABET.indexOf(c));
      expect(checkSymbol(data)).toBe(v.code.at(-1));
    }
  });
});

describe("typing a gift code", () => {
  it("groups, upper-cases and adds the prefix as it is typed or pasted", () => {
    const code = vectors[4].code;
    const bare = symbols(code);
    expect(formatGiftInput("")).toBe("");
    expect(formatGiftInput("b")).toBe("B");
    expect(formatGiftInput("bsg")).toBe("BSG");
    expect(formatGiftInput("k7")).toBe("BSG-K7");
    expect(formatGiftInput(bare.slice(0, 5).toLowerCase())).toBe(`BSG-${bare.slice(0, 5)}`);
    expect(formatGiftInput(bare.slice(0, 6))).toBe(`BSG-${bare.slice(0, 5)}-${bare[5]}`);
    expect(formatGiftInput(bare.toLowerCase())).toBe(code);
    expect(formatGiftInput(`bsg ${bare}`)).toBe(code);
    expect(formatGiftInput(code.replace(/-/g, " – "))).toBe(code);
    expect(formatGiftInput(`${bare}ZZ`)).toBe(`${code}ZZ`);
    expect(formatGiftInput("BSG-1234ı")).toBe("BSG-1234ı");
  });

  it("keeps the caret where the person was typing", () => {
    const code = vectors[4].code;
    const bare = symbols(code);
    const typed = bare.slice(0, 7);
    expect(caretAfterFormat(typed, typed.length, formatGiftInput(typed))).toBe(formatGiftInput(typed).length);
    const shown = formatGiftInput(bare.slice(0, 12));
    const edited = `${shown.slice(0, 6)}Q${shown.slice(6)}`;
    const next = formatGiftInput(edited);
    expect(next[caretAfterFormat(edited, 7, next) - 1]).toBe("Q");
    expect(caretAfterFormat("bs", 1, formatGiftInput("bs"))).toBe(1);
    const prefixed = `bsg${bare.slice(0, 8)}`;
    const out = formatGiftInput(prefixed);
    expect(out[caretAfterFormat(prefixed, 5, out) - 1]).toBe(bare[1]);
  });
});
