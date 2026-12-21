import { afterEach, describe, expect, test, vi } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { person, writing } from "@/test/engram-fixtures";
import { onCommand } from "@/test/ipc";

import {
  EMPTY_FORM,
  cleanLinks,
  countWords,
  draftKey,
  formFromWriting,
  isBlank,
  isValidLink,
  loadFormats,
  localToday,
  ownerStyle,
  parseDraft,
  recipientsMatter,
  sameForm,
  sameRecipients,
  shownStyle,
  styleChanged,
  sourceLabel,
  suggestCategory,
  titleFromFile,
  toInput,
  writtenOn,
} from "./form";

afterEach(() => {
  vi.useRealTimers();
  setDeviceLanguage("tr");
});

describe("writing form", () => {
  test("a saved writing round-trips through the form", () => {
    const w = writing("w1", { writtenOn: "1999", sourceName: "mektup.docx", sourceKind: "document", sourceFormat: "Word", links: ["https://a.org"] });
    const form = formFromWriting(w);
    expect(form).toMatchObject({ category: "mektup", dateMode: "year", year: "1999", date: "", source: { name: "mektup.docx", kind: "document", format: "Word" } });
    expect(toInput({ ...form, category: "mektup" })).toEqual({ category: "mektup", title: "Anneme mektup", platform: null, writtenOn: "1999", body: w.body, sourceName: "mektup.docx", sourceKind: "document", sourceFormat: "Word", links: ["https://a.org"] });
    expect(formFromWriting(writing("w2", { writtenOn: "1999-04-02" }))).toMatchObject({ dateMode: "date", year: "1999", date: "1999-04-02" });
    expect(formFromWriting(writing("w3", { writtenOn: null, sourceKind: null }))).toMatchObject({ dateMode: "none", source: null });
    expect(formFromWriting(undefined)).toBe(EMPTY_FORM);
  });

  test("drafts parse defensively", () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft("{broken")).toBeNull();
    const parsed = parseDraft(JSON.stringify({ category: "fake", title: 3, dateMode: "weird", links: ["a", 2, ...Array(20).fill("x")], source: { name: "a", kind: "exe" } }));
    expect(parsed).toMatchObject({ category: null, title: "", dateMode: "none", source: null });
    expect(parsed?.links).toHaveLength(10);
    expect(parseDraft(JSON.stringify({ category: "not", source: { name: "a.py", kind: "code" } }))?.source).toEqual({ name: "a.py", kind: "code", format: "" });
  });

  test("forms compare by meaning, not whitespace", () => {
    const a = { ...EMPTY_FORM, category: "not" as const, body: "metin", title: " Başlık ", links: [" https://a.org ", ""] };
    expect(sameForm(a, { ...a, title: "Başlık", body: "metin  ", links: ["https://a.org"] })).toBe(true);
    expect(sameForm(a, { ...a, body: "başka" })).toBe(false);
    expect(sameForm({ ...a, dateMode: "year", year: "1999" }, { ...a, dateMode: "year", year: "2000" })).toBe(false);
    expect(sameForm({ ...a, dateMode: "none", year: "1999" }, { ...a, dateMode: "none", year: "2000" })).toBe(true);
    expect(isBlank(EMPTY_FORM)).toBe(true);
    expect(isBlank({ ...EMPTY_FORM, links: ["  "] })).toBe(true);
    expect(isBlank({ ...EMPTY_FORM, body: "x" })).toBe(false);
    expect(cleanLinks([" a ", "", "  "])).toEqual(["a"]);
  });

  test.each([
    ["", true],
    ["https://example.com/a?b", true],
    ["http://localhost:3000", true],
    ["https://192.168.1.1", true],
    ["ftp://example.com", false],
    ["https://example", false],
    ["https://ex ample.com", false],
    ["example.com", false],
    [`https://a.com/${"x".repeat(2000)}`, false],
  ])("link %j valid: %s", (link, ok) => {
    expect(isValidLink(link)).toBe(ok);
  });

  test("written-on, words and file-based suggestions", () => {
    expect(writtenOn({ ...EMPTY_FORM, dateMode: "year", year: "" })).toBeNull();
    expect(writtenOn({ ...EMPTY_FORM, dateMode: "date", date: "2001-02-03" })).toBe("2001-02-03");
    expect(writtenOn({ ...EMPTY_FORM, dateMode: "none", date: "2001-02-03" })).toBeNull();
    expect([countWords(""), countWords("  bir  iki\nüç ")]).toEqual([0, 3]);
    expect(suggestCategory({ name: "a.py", kind: "code", format: "Python" })).toBe("eser");
    expect(suggestCategory({ name: "a.eml", kind: "document", format: "E-posta" })).toBe("mektup");
    expect(suggestCategory({ name: "a.msg", kind: "document", format: "Outlook message" })).toBe("mektup");
    expect(suggestCategory({ name: "a.xlsx", kind: "document", format: "Spreadsheet" })).toBe("belge");
    expect(suggestCategory({ name: "a.txt", kind: "text", format: "Text" })).toBeNull();
    expect(titleFromFile({ name: "eski_mektup-2.docx", kind: "document", format: "Word" })).toBe("eski mektup 2");
    expect(titleFromFile({ name: ".env", kind: "text", format: "" })).toBe(".env");
    expect(titleFromFile({ name: "main.rs", kind: "code", format: "Rust" })).toBe("main.rs");
    setDeviceLanguage("en");
    expect(sourceLabel({ name: "main.rs", kind: "code", format: "Rust" })).toBe(t.writings.codeOf("Rust"));
    expect(sourceLabel({ name: "a.pdf", kind: "document", format: "PDF" })).toBe("PDF");
    expect(draftKey("p", "w")).toBe("blackshard.writings.draft.p.w");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 1, 3, 23, 30));
    expect(localToday()).toBe("2026-02-03");
  });

  test("format lists load once and a failure is retried later", async () => {
    let fail = true;
    onCommand("import_formats", () => (fail ? Promise.reject({ message: "x" }) : [{ label: "Text", extensions: ["txt"] }]));
    expect(await loadFormats()).toEqual([]);
    fail = false;
    expect(await loadFormats()).toEqual([{ label: "Text", extensions: ["txt"] }]);
    fail = true;
    expect(await loadFormats()).toEqual([{ label: "Text", extensions: ["txt"] }]);
  });

  test("recipients and the Diğer route survive drafts and only count where they matter", () => {
    const a = person("p1");
    const b = person("p2", { name: "Nermin Aksoy" });
    const draft = parseDraft(JSON.stringify({ category: "diger", recipients: [a, { id: 3 }, null, b], style: { channel: "chat", target: "nowhere" } }));
    expect(draft?.recipients?.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(draft?.style).toEqual({ channel: "chat", target: null });
    expect(parseDraft(JSON.stringify({ recipients: "x", style: 4 }))).toMatchObject({ recipients: null, style: null });
    expect(isBlank({ ...EMPTY_FORM, recipients: [a] })).toBe(false);
    expect(isBlank({ ...EMPTY_FORM, recipients: [] })).toBe(true);

    expect(recipientsMatter("mesaj", null)).toBe(true);
    expect(recipientsMatter("mektup", null)).toBe(true);
    expect(recipientsMatter("diger", "recipient")).toBe(true);
    expect(recipientsMatter("diger", "self")).toBe(false);
    expect(recipientsMatter("eser", "recipient")).toBe(false);
    expect(sameRecipients([a, b], [a, b])).toBe(true);
    expect(sameRecipients([a, b], [b, a])).toBe(false);
    expect(sameRecipients([a], [a, b])).toBe(false);

    const byEngrave = writing("w1", { category: "diger", styleChannel: "long", styleTarget: "public", styleBy: "engrave" });
    const byOwner = writing("w2", { category: "diger", styleChannel: "chat", styleTarget: "recipient", styleBy: "owner" });
    expect(ownerStyle(byEngrave)).toEqual({ channel: null, target: null });
    expect(ownerStyle(byOwner)).toEqual({ channel: "chat", target: "recipient" });
    expect(ownerStyle(undefined)).toEqual({ channel: null, target: null });
    const form = formFromWriting(byEngrave);
    expect(shownStyle(form, byEngrave)).toEqual({ channel: "long", target: "public" });
    expect(shownStyle(form, undefined)).toEqual({ channel: null, target: null });
    expect(styleChanged(form, byEngrave)).toBe(false);
    expect(styleChanged({ ...form, style: { channel: "chat", target: "public" } }, byEngrave)).toBe(true);
    expect(styleChanged({ ...form, style: { channel: null, target: null } }, byEngrave)).toBe(false);
    expect(styleChanged({ ...form, style: { channel: null, target: null } }, byOwner)).toBe(true);
    expect(styleChanged({ ...form, category: "mesaj", style: { channel: "chat", target: "self" } }, byEngrave)).toBe(false);
  });
});
