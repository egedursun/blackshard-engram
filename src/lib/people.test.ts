import { afterEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage } from "@/i18n";
import type { Photo, PersonInput } from "@/lib/api";
import {
  EMPTY_PERSON,
  anecdoteText,
  cleanInput,
  compareNames,
  daysUntil,
  digits,
  fold,
  formatPersonDate,
  initialOf,
  matchesQuery,
  monthNames,
  notifyPeopleChanged,
  onPeopleChanged,
  personHaystack,
  photoOf,
  sameInput,
  subtitle,
  toInput,
  validDate,
} from "@/lib/people";

afterEach(() => setDeviceLanguage("tr"));

const person = (over: Partial<PersonInput> = {}): PersonInput => ({ ...EMPTY_PERSON, name: "Ayşe Yılmaz", ...over });

describe("search folding", () => {
  test("folds Turkish letters and accents in both languages", () => {
    for (const lang of ["tr", "en"] as const) {
      setDeviceLanguage(lang);
      expect(fold("IŞIK")).toBe(lang === "tr" ? "isik" : "isik");
      expect(fold("İstanbul")).toBe("istanbul");
      expect(fold("Çağrı Öztürk")).toBe("cagri ozturk");
      expect(fold("José Müller")).toBe("jose muller");
    }
  });

  test("a query matches when every word is somewhere in the record", () => {
    const p = person({ nickname: "Ayşo", relation: "Kuzen", organization: "İTÜ", contacts: [{ kind: "phone", label: null, value: "+90 532 111 22 33" }], dates: [{ label: "Doğum günü", year: null, month: 3, day: 4 }] });
    const hay = personHaystack(p);
    const raw = digits(p.contacts.map((c) => c.value).join(" "));
    expect(matchesQuery(hay, raw, "")).toBe(true);
    expect(matchesQuery(hay, raw, "   ")).toBe(true);
    expect(matchesQuery(hay, raw, "ayse kuzen")).toBe(true);
    expect(matchesQuery(hay, raw, "AYŞE itu")).toBe(true);
    expect(matchesQuery(hay, raw, "dogum")).toBe(true);
    expect(matchesQuery(hay, raw, "ayse mehmet")).toBe(false);
    expect(matchesQuery(hay, raw, "0532 111")).toBe(true);
    expect(matchesQuery(hay, raw, "5321112233")).toBe(true);
    expect(matchesQuery(hay, raw, "999")).toBe(false);
  });

  test("four or more digits match across the spacing of a phone number, fewer only as text", () => {
    const p = person({ contacts: [{ kind: "phone", label: null, value: "555 12 34" }] });
    const raw = digits("555 12 34");
    expect(matchesQuery(personHaystack(p), raw, "5512")).toBe(true);
    expect(matchesQuery(personHaystack(p), raw, "551")).toBe(false);
    expect(matchesQuery(personHaystack(p), raw, "12 34")).toBe(true);
  });
});

describe("display helpers", () => {
  test("initial is the first letter in locale upper case", () => {
    setDeviceLanguage("tr");
    expect(initialOf("  ilker")).toBe("İ");
    setDeviceLanguage("en");
    expect(initialOf("ilker")).toBe("I");
    expect(initialOf("   ")).toBe("?");
    expect(initialOf("😀 Deniz")).toBe("😀");
    expect(initialOf("𝒜da")).toBe("𝒜");
  });

  test("subtitle joins relation, nickname and work", () => {
    expect(subtitle(person())).toBe("");
    expect(subtitle(person({ relation: "Anne", nickname: "Ayşo", title: "Öğretmen", organization: "Lise" }))).toBe("Anne · “Ayşo” · Öğretmen · Lise");
    expect(subtitle(person({ organization: "Lise" }))).toBe("Lise");
  });

  test("names sort without case or accent in the active locale", () => {
    setDeviceLanguage("tr");
    expect(["Zeynep", "çağla", "Can", "ali"].sort(compareNames)).toEqual(["ali", "Can", "çağla", "Zeynep"]);
    expect(compareNames("ayse", "Ayse")).toBe(0);
  });

  test("anecdote text prefers the edit", () => {
    const base = { editedText: null, rawText: null } as unknown as Parameters<typeof anecdoteText>[0];
    expect(anecdoteText(base)).toBe("");
    expect(anecdoteText({ ...base, rawText: "ham" })).toBe("ham");
    expect(anecdoteText({ ...base, rawText: "ham", editedText: "düz" })).toBe("düz");
  });

  test("the first photo of each owner wins", () => {
    const photo = (id: string, ownerKind: Photo["ownerKind"], ownerKey: string) => ({ id, ownerKind, ownerKey }) as Photo;
    const map = photoOf([photo("a", "person", "p1"), photo("b", "person", "p1"), photo("c", "anecdote", "p1"), photo("d", "person", "p2")], "person");
    expect([...map.entries()].map(([k, v]) => [k, v.id])).toEqual([
      ["p1", "a"],
      ["p2", "d"],
    ]);
  });
});

describe("dates", () => {
  test.each([
    [{ label: "", year: null, month: 2, day: 29 }, true],
    [{ label: "", year: 2000, month: 2, day: 29 }, true],
    [{ label: "", year: 1900, month: 2, day: 29 }, false],
    [{ label: "", year: 2023, month: 2, day: 29 }, false],
    [{ label: "", year: 2024, month: 4, day: 31 }, false],
    [{ label: "", year: 2024, month: 12, day: 31 }, true],
    [{ label: "", year: 1799, month: 1, day: 1 }, false],
    [{ label: "", year: 10000, month: 1, day: 1 }, false],
    [{ label: "", year: null, month: 0, day: 1 }, false],
    [{ label: "", year: null, month: 13, day: 1 }, false],
    [{ label: "", year: null, month: 1, day: 0 }, false],
  ])("%o valid: %s", (d, ok) => {
    expect(validDate(d)).toBe(ok);
  });

  test("dates print with and without a year", () => {
    setDeviceLanguage("en");
    expect(formatPersonDate({ label: "", year: null, month: 3, day: 4 })).toBe("March 4");
    expect(formatPersonDate({ label: "", year: 1990, month: 3, day: 4 })).toBe("March 4, 1990");
    setDeviceLanguage("tr");
    expect(formatPersonDate({ label: "", year: 1990, month: 3, day: 4 })).toBe("4 Mart 1990");
    expect(monthNames()[11]).toBe("Aralık");
  });

  test("days until the next yearly occurrence", () => {
    const today = new Date(2026, 11, 19, 15, 30);
    expect(daysUntil({ label: "", year: null, month: 12, day: 19 }, today)).toBe(0);
    expect(daysUntil({ label: "", year: 1980, month: 12, day: 25 }, today)).toBe(6);
    expect(daysUntil({ label: "", year: null, month: 1, day: 1 }, today)).toBe(13);
    expect(daysUntil({ label: "", year: null, month: 12, day: 18 }, today)).toBe(364);
  });

  test("a leap-day birthday is celebrated on 28 February in other years", () => {
    expect(daysUntil({ label: "", year: 2000, month: 2, day: 29 }, new Date(2027, 1, 27))).toBe(1);
    expect(daysUntil({ label: "", year: 2000, month: 2, day: 29 }, new Date(2028, 1, 27))).toBe(2);
  });
});

describe("input cleaning", () => {
  test("collapses whitespace, drops empty fields and contacts", () => {
    const cleaned = cleanInput({
      name: "  Ayşe \n  Yılmaz ",
      nickname: "   ",
      relation: " Kuzen ",
      title: null,
      organization: "  İTÜ   Vakfı ",
      description: "  satır 1\n\n  satır 2  ",
      dates: [{ label: "  Doğum   günü ", year: null, month: 1, day: 1 }],
      contacts: [
        { kind: "phone", label: "  ", value: " +90  532 " },
        { kind: "email", label: "iş", value: "   " },
        { kind: "address", label: null, value: "  Sokak 1 \n\n  Kadıköy  \n" },
      ],
    });
    expect(cleaned).toEqual({
      name: "Ayşe Yılmaz",
      nickname: null,
      relation: "Kuzen",
      title: null,
      organization: "İTÜ Vakfı",
      description: "satır 1\n\n  satır 2",
      rol: null,
      yakinlik: null,
      dates: [{ label: "Doğum günü", year: null, month: 1, day: 1 }],
      contacts: [
        { kind: "phone", label: null, value: "+90 532" },
        { kind: "address", label: null, value: "Sokak 1\nKadıköy" },
      ],
    });
    expect(cleanInput(person({ description: "   " })).description).toBeNull();
  });

  test("toInput strips record fields and sameInput compares content", () => {
    const record = { ...person(), id: "x", source: "manual", hasVoice: false, experiences: 0, lastTalked: null, anecdotes: 0, createdAt: 1, updatedAt: 2 } as const;
    expect(toInput(record)).toEqual(person());
    expect(sameInput(toInput(record), person())).toBe(true);
    expect(sameInput(person(), person({ nickname: "x" }))).toBe(false);
  });
});

test("people-changed notifications reach listeners until they unsubscribe", () => {
  const handler = vi.fn();
  const off = onPeopleChanged(handler);
  notifyPeopleChanged();
  off();
  notifyPeopleChanged();
  expect(handler).toHaveBeenCalledTimes(1);
});
