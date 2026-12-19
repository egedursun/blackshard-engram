import { render } from "@testing-library/react";
import { describe, expect, test } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import { drugsFor } from "@/pages/dna/insights";
import { Highlighted, foldInPlace, termsOf } from "./shared";

function marks(text: string, terms: string[]): string[] {
  const { container } = render(<Highlighted text={text} terms={terms} />);
  return Array.from(container.querySelectorAll("mark")).map((m) => m.textContent ?? "");
}

describe("search term highlighting", () => {
  test("folding keeps every character in place so highlights land on the right letters", () => {
    for (const lang of ["tr", "en"] as const) {
      setDeviceLanguage(lang);
      expect(foldInPlace("İZMİR ve IŞIK")).toHaveLength("İZMİR ve IŞIK".length);
      expect(marks("İzmir'de derleyici uzmanı", termsOf(["izmir", "Derleyici"]))).toEqual(["İzmir", "derleyici"]);
      expect(marks("Önce İstanbul, sonra İzmir", termsOf(['"istanbul"']))).toEqual(["İstanbul"]);
    }
  });

  test("Turkish dotless and dotted I fold the Turkish way in Turkish", () => {
    setDeviceLanguage("tr");
    expect(foldInPlace("IŞIK")).toBe("ışık");
    setDeviceLanguage("en");
    expect(foldInPlace("IŞIK")).toBe("işik");
  });

  test("operators, numbers, ranges and single letters are not highlighted", () => {
    setDeviceLanguage("tr");
    expect(termsOf(["(derleyici OR compiler) AND NOT -java", "x", "12", "1..5", ">3", "*"])).toEqual(["derleyici", "compiler", "java"]);
  });

  test("drug names are folded without the device's language", () => {
    expect(drugsFor([{ drug: "Ibuprofen" }, { drug: "IBUPROFEN" }, { drug: "Warfarin" }] as Parameters<typeof drugsFor>[0])).toEqual(["ibuprofen", "warfarin"]);
  });
});
