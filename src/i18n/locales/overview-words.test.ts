import { describe, expect, test } from "vitest";

import { messagesFor } from "@/i18n";

describe("overview words", () => {
  test("the words-in-writings count reads as Turkish and English", () => {
    expect(messagesFor("tr").overview.stats.wordsInWritings(170)).toBe("yazıtlarda 170");
    expect(messagesFor("en").overview.stats.wordsInWritings(170)).toBe("170 in writings");
  });
});
