import { afterEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";

import { displayName, informativeTitle, isRawId, memoPreview, parseMemo, scrubIds, sourceTag, stripMarkdown, whoLabel, withLabel } from "./human-text";

afterEach(() => setDeviceLanguage("tr"));

const ID = "4d48d8627cc947af98846163ca2eb276";

describe("human text", () => {
  test("raw ids are recognised and never shown", () => {
    expect(isRawId(ID)).toBe(true);
    expect(isRawId("Ege")).toBe(false);
    expect(scrubIds(`Ege (ID: ${ID}) yazdı`)).toBe("Ege yazdı");
    expect(scrubIds(`kimliği yalnızca ${ID}`)).toBe(`kimliği yalnızca ${t.human.someoneViaCollective}`);
    expect(displayName(ID, "")).toBe(t.human.someoneViaCollective);
    expect(displayName(null, "Ayşe")).toBe("Ayşe");
  });

  test("markdown becomes plain text", () => {
    expect(stripMarkdown("**Kalın** ve _eğik_ ve `kod` ve [bağ](http://x)\n- madde\n# Başlık")).toBe("Kalın ve eğik ve kod ve bağ\nmadde\nBaşlık");
  });

  test("memos parse into known sections in either language, and preview what happened", () => {
    const memo = `**Konuştuğum kişi:**\n- Ege (ID: ${ID}).\n\nBekleyen: (kişinin istedikleri)\n- Cevap.\n\nWhat happened:\n- Bir dosya gönderdi.\n- Birlikte baktık.`;
    const sections = parseMemo(memo)!;
    expect(sections.map((s) => s.key)).toEqual(["who", "pending", "happened"]);
    expect(sections[0].items).toEqual(["Ege."]);
    expect(memoPreview(memo)).toBe("Bir dosya gönderdi. Birlikte baktık.");
    expect(memoPreview("Sade bir özet, **vurgulu**.")).toBe("Sade bir özet, vurgulu.");
    expect(memoPreview("Konuştuğum kişi:\n- Bilinmiyor.")).toBeNull();
    expect(memoPreview("  ")).toBeNull();
    expect(parseMemo("Bir paragraf: iki nokta ile")).toBeNull();
  });

  test("who, with whom and where, in both languages", () => {
    for (const lang of ["tr", "en"] as const) {
      setDeviceLanguage(lang);
      expect(whoLabel({ speaker: "Ayşe", source: "chat" })).toBe("Ayşe");
      expect(whoLabel({ speaker: ID, source: "collective" })).toBe(t.human.someoneViaCollective);
      expect(whoLabel({ speaker: null, source: "chat" })).toBe(t.human.you);
      expect(whoLabel({ speaker: null, source: "api" })).toBe(t.human.apiClient);
      expect(whoLabel({ speaker: null, source: "mcp" })).toBe(t.human.mcpClient);
      expect(whoLabel({ speaker: null, source: "collective" })).toBe(t.human.someoneViaCollective);
      expect(withLabel({ speaker: null, source: "chat" })).toBe(t.human.withYou);
      expect(withLabel({ speaker: "Ali", source: "chat" })).toBe(t.human.with("Ali"));
      expect(sourceTag({ speaker: null, source: "chat", actor: "proactive" })).toBe(t.human.sources.proactive);
      expect(sourceTag({ speaker: null, source: "collective" })).toBe(t.human.sources.collective);
    }
  });

  test("a title shows only when it says something the name does not", () => {
    expect(informativeTitle("Ege Dogan Dursun", ["Ege Dogan Dursun"])).toBeNull();
    expect(informativeTitle("Ege Dogan Dursun · MCP", [null])).toBeNull();
    expect(informativeTitle("Kendiliğinden · Ali", ["Ali"])).toBeNull();
    expect(informativeTitle(ID, [])).toBeNull();
    expect(informativeTitle("  ", [])).toBeNull();
    expect(informativeTitle("Bütçe toplantısı", ["Ege"])).toBe("Bütçe toplantısı");
  });
});
