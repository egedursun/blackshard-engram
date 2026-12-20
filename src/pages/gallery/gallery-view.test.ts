import { afterEach, describe, expect, test } from "vitest";

import { setDeviceLanguage, t } from "@/i18n";
import { ALL_QUESTIONS, questionNumber } from "@/lib/questions";
import { formatMemoryDate } from "@/lib/format";
import { prefs } from "@/lib/utils";
import { media, photo } from "@/test/engram-fixtures";

import {
  DEFAULT_VIEW,
  MEMORY_FILTER,
  NO_DATE,
  STANDALONE_FILTER,
  WRITING_FILTER,
  effectivePart,
  filterPhotos,
  filtersActive,
  galleryViewKey,
  hasPartFilter,
  isYearTab,
  itemsFor,
  loadView,
  openGalleryTab,
  ownerLabel,
  showInGallery,
  yearsOf,
  type OwnerTitles,
} from "./gallery-view";

afterEach(() => {
  setDeviceLanguage("tr");
  window.localStorage.clear();
});

const q = () => ALL_QUESTIONS[0];
const titles: OwnerTitles = {
  writings: { w1: "Anneme mektup" },
  experiences: { e1: "Toplantı" },
  memories: { m1: { from: "2001-06-01", to: "2003-08-31", label: "2001–2003 yazları" } },
  people: { p1: "Ayşe" },
  anecdotes: { a1: "Köy hikâyesi" },
};

const photos = () => [
  photo("s1", { ownerKind: "standalone", takenOn: "2010-08-01", caption: "Sahilde", createdAt: 5 }),
  photo("s2", { ownerKind: "standalone", takenOn: null, caption: null, createdAt: 1 }),
  photo("m", { ownerKind: "memory", ownerKey: "m1", caption: "Yaz", createdAt: 3 }),
  photo("q", { ownerKind: "answer", ownerKey: q().id, questionId: q().id, caption: null, createdAt: 4 }),
  photo("w", { ownerKind: "writing", ownerKey: "w1", caption: "Zarf", createdAt: 2 }),
  photo("e", { ownerKind: "experience", ownerKey: "e1", caption: null, createdAt: 6 }),
  photo("p", { ownerKind: "person", ownerKey: "p1", caption: null, createdAt: 7 }),
  photo("a", { ownerKind: "anecdote", ownerKey: "a1", caption: null, createdAt: 8 }),
];

const ids = (list: { id: string }[]) => list.map((p) => p.id);

describe("gallery view state", () => {
  test("loads defensively and keeps valid saved choices", () => {
    const key = galleryViewKey("p");
    expect(loadView(key)).toBe(DEFAULT_VIEW);
    prefs.set(key, "{broken");
    expect(loadView(key)).toBe(DEFAULT_VIEW);
    prefs.set(key, JSON.stringify({ media: "videos", tab: "nope", sort: "caption", pageSize: 13, page: 0, captionFilter: "with", year: "2010", query: 5 }));
    expect(loadView(key)).toEqual({ ...DEFAULT_VIEW, media: "videos", sort: "caption", captionFilter: "with", year: "2010" });
    openGalleryTab("p", "audio");
    expect(loadView(key)).toMatchObject({ media: "audio", page: 1, sort: "caption" });
    showInGallery("p", "photos");
    expect(loadView(key)).toMatchObject({ media: "photos", tab: "standalone", year: "", captionFilter: "any" });
  });

  test("tab capabilities and active filters", () => {
    expect([isYearTab("memories"), isYearTab("standalone"), isYearTab("all")]).toEqual([true, true, false]);
    expect([hasPartFilter("all"), hasPartFilter("answers"), hasPartFilter("memories")]).toEqual([true, true, false]);
    expect(effectivePart({ tab: "answers", partFilter: MEMORY_FILTER })).toBe("");
    expect(effectivePart({ tab: "all", partFilter: MEMORY_FILTER })).toBe(MEMORY_FILTER);
    expect(effectivePart({ tab: "memories", partFilter: "P1" })).toBe("");
    expect(filtersActive(DEFAULT_VIEW)).toBe(false);
    expect(filtersActive({ ...DEFAULT_VIEW, year: "2010" })).toBe(false);
    expect(filtersActive({ ...DEFAULT_VIEW, tab: "standalone", year: "2010" })).toBe(true);
    expect(filtersActive({ ...DEFAULT_VIEW, query: " x " })).toBe(true);
  });
});

describe("filterPhotos", () => {
  test("tabs pick owners; people covers persons and anecdotes", () => {
    const list = photos();
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, tab: "people" }, titles))).toEqual(["a", "p"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, tab: "standalone" }, titles))).toEqual(["s1", "s2"]);
    expect(ids(filterPhotos(list, DEFAULT_VIEW, titles))).toEqual(["a", "p", "e", "s1", "q", "m", "w", "s2"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, sort: "oldest" }, titles))[0]).toBe("s2");
  });

  test("captions, parts and years narrow the list", () => {
    const list = photos();
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, captionFilter: "with" }, titles)).sort()).toEqual(["m", "s1", "w"]);
    expect(filterPhotos(list, { ...DEFAULT_VIEW, captionFilter: "without" }, titles)).toHaveLength(5);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, partFilter: q().partId }, titles))).toEqual(["q"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, partFilter: STANDALONE_FILTER }, titles))).toEqual(["s1", "s2"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, partFilter: WRITING_FILTER }, titles))).toEqual(["w"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, tab: "memories", year: "2002" }, titles))).toEqual(["m"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, tab: "memories", year: "2005" }, titles))).toEqual([]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, tab: "standalone", year: NO_DATE }, titles))).toEqual(["s2"]);
    expect(yearsOf(list, "memory", titles)).toEqual(["2003", "2002", "2001"]);
    expect(yearsOf(list, "standalone", titles)).toEqual(["2010"]);
  });

  test.each(["tr", "en"] as const)("search covers captions, owner titles and kind words (%s)", (lang) => {
    setDeviceLanguage(lang);
    const list = photos();
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, query: "SAHİL".toLocaleLowerCase("tr") }, titles))).toEqual(["s1"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, query: "anneme" }, titles))).toEqual(["w"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, query: "ayşe" }, titles))).toEqual(["p"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, query: q().id }, titles))).toEqual(["q"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, query: t.gallery.searchTerms.undated }, titles))).toEqual(["s2"]);
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, query: "2001-06-01" }, titles))).toEqual(["m"]);
  });

  test("source order groups by owner kind and captions sort with empty ones last", () => {
    const list = photos();
    expect(ids(filterPhotos(list, { ...DEFAULT_VIEW, sort: "question" }, titles))).toEqual(["s1", "s2", "m", "q", "w", "e", "p", "a"]);
    const byCaption = filterPhotos(list, { ...DEFAULT_VIEW, sort: "caption" }, titles);
    expect(byCaption.slice(0, 3).map((p) => p.caption)).toEqual(["Sahilde", "Yaz", "Zarf"]);
    expect(byCaption.slice(3).every((p) => p.caption === null)).toBe(true);
  });

  test("owner labels fall back to the kind name", () => {
    setDeviceLanguage("en");
    const list = photos();
    expect(list.map((p) => ownerLabel(p, titles))).toEqual([formatMemoryDate("2010-08-01"), t.gallery.undated, "2001–2003 yazları", questionNumber(q().id), "Anneme mektup", "Toplantı", "Ayşe", "Köy hikâyesi"]);
    const empty: OwnerTitles = { writings: {}, experiences: {}, memories: {}, people: {}, anecdotes: {} };
    expect(list.slice(2).map((p) => ownerLabel(p, empty))).toEqual([t.gallery.searchTerms.memory, questionNumber(q().id), t.gallery.writing, t.gallery.experience, t.gallery.person, t.gallery.anecdote]);
  });

  test("videos and audio come from media items and are searchable by file name", () => {
    const all = [media("v1", { kind: "video", originalName: "dugun.mp4" }), media("a1", { kind: "audio", originalName: "ninni.m4a", ownerKind: "answer", ownerKey: q().id } as never)];
    const videos = itemsFor("videos", [], all);
    expect(ids(videos)).toEqual(["v1"]);
    expect(itemsFor("audio", [], all)[0]).toMatchObject({ id: "a1", questionId: q().id });
    expect(itemsFor("photos", photos(), all)).toHaveLength(8);
    expect(ids(filterPhotos(videos, { ...DEFAULT_VIEW, query: "DUGUN".toLowerCase() }, titles))).toEqual(["v1"]);
  });
});
