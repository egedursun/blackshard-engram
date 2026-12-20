import trRaw from "@/data/question_set.json";
import enRaw from "@/data/question_set.en.json";
import { language, type Language, t } from "@/i18n";

interface RawQuestion {
  id: string;
  part: string;
  part_title: string;
  group: string;
  text: string;
  sources: string[];
  action: string;
  generalized?: boolean;
}

interface RawGroupNote {
  part: string;
  group: string;
  notes: string[];
}

interface RawQuestionSet {
  total_final: number;
  questions: RawQuestion[];
  group_notes: RawGroupNote[];
}

export interface Question {
  id: string;
  index: number;
  partId: string;
  partTitle: string;
  group: string;
  text: string;
}

interface QuestionGroup {
  key: string;
  name: string;
  notes: string[];
  questions: Question[];
}

export interface QuestionPart {
  id: string;
  title: string;
  groups: QuestionGroup[];
  questionCount: number;
}

interface QuestionSet {
  all: Question[];
  byId: Map<string, Question>;
  tree: QuestionPart[];
}

const RAW: Record<Language, RawQuestionSet> = {
  tr: trRaw as RawQuestionSet,
  en: enRaw as RawQuestionSet,
};

const cache = new Map<Language, QuestionSet>();

function build(data: RawQuestionSet): QuestionSet {
  const all: Question[] = data.questions.map((q, index) => ({
    id: q.id,
    index,
    partId: q.part,
    partTitle: q.part_title,
    group: q.group,
    text: q.text,
  }));
  const notesByGroup = new Map<string, string[]>(data.group_notes.map((n) => [`${n.part}::${n.group}`, n.notes]));
  const parts = new Map<string, QuestionPart>();
  for (const q of all) {
    let part = parts.get(q.partId);
    if (!part) {
      part = { id: q.partId, title: q.partTitle, groups: [], questionCount: 0 };
      parts.set(q.partId, part);
    }
    let group = part.groups.find((g) => g.name === q.group);
    if (!group) {
      group = {
        key: `${q.partId}::${q.group}`,
        name: q.group,
        notes: notesByGroup.get(`${q.partId}::${q.group}`) ?? [],
        questions: [],
      };
      part.groups.push(group);
    }
    group.questions.push(q);
    part.questionCount += 1;
  }
  return { all, byId: new Map(all.map((q) => [q.id, q])), tree: [...parts.values()] };
}

function questionSet(): QuestionSet {
  const lang = language();
  let set = cache.get(lang);
  if (!set) {
    set = build(RAW[lang]);
    cache.set(lang, set);
  }
  return set;
}

function follow<T extends object>(pick: () => T, shape: T): T {
  return new Proxy(shape, {
    get(_, key) {
      const target = pick();
      const value: unknown = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
    has: (_, key) => Reflect.has(pick(), key),
  });
}

export const ALL_QUESTIONS: Question[] = follow(() => questionSet().all, []);
export const QUESTION_BY_ID: ReadonlyMap<string, Question> = follow(() => questionSet().byId, new Map<string, Question>());
export const QUESTION_TREE: QuestionPart[] = follow(() => questionSet().tree, []);
export const TOTAL_QUESTIONS = RAW.tr.questions.length;

export function questionNumber(id: string): string {
  const q = QUESTION_BY_ID.get(id);
  return q ? t.questions.number(q.index + 1) : id;
}
