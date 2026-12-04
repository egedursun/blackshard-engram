import type { WritingCategory, WritingDto } from "@/lib/api";
import { formatMemoryDate } from "@/lib/format";
import { t } from "@/i18n";

export interface CategoryInfo {
  key: WritingCategory;
  label: string;
  hint: string;
  platforms: string[];
}

const CATEGORY_KEYS: WritingCategory[] = ["eser", "mesaj", "mektup", "sosyal", "belge", "gorus", "not", "diger"];

function categoryInfo(key: WritingCategory): CategoryInfo {
  return {
    key,
    get label() {
      return t.writings.categories[key].label;
    },
    get hint() {
      return t.writings.categories[key].hint;
    },
    get platforms() {
      return t.writings.categories[key].platforms;
    },
  };
}

export const WRITING_CATEGORIES: CategoryInfo[] = CATEGORY_KEYS.map(categoryInfo);

export const CATEGORY_BY_KEY = new Map(WRITING_CATEGORIES.map((c) => [c.key, c]));

export const OWN_WORDS_CATEGORIES: WritingCategory[] = ["mesaj", "mektup"];

export function isWritingCategory(value: unknown): value is WritingCategory {
  return typeof value === "string" && CATEGORY_BY_KEY.has(value as WritingCategory);
}

export function formatWrittenOn(value: string | null): string | null {
  if (!value) return null;
  return value.length === 4 ? value : formatMemoryDate(value);
}

export function writingHeadline(writing: Pick<WritingDto, "title" | "body">): string {
  if (writing.title) return writing.title;
  const firstLine = writing.body.split("\n").find((line) => line.trim().length > 0) ?? "";
  return firstLine.trim();
}

export function writtenSortKey(value: string | null): string {
  if (!value) return "";
  return value.length === 4 ? `${value}-00-00` : value;
}
