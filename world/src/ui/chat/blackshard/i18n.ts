import { UI, type Lang } from "../../i18n";
import { formatCount, TOOL_WORDS, locale as localeOf } from "../tool-words";

function messagesFor(lang: Lang) {
  const ui = UI[lang];
  const tools = TOOL_WORDS[lang];
  return {
    common: ui.common,
    ui: { loadError: ui.loadError },
    body: { directions: tools.toolCard.directions },
    questions: { player: ui.player },
    people: { anecdote: { caption: tools.toolCard.toldBy } },
    chat: {
      linkFailed: ui.links.failed,
      markdown: { image: ui.markdown.image },
      page: { ...ui.page, recalling: tools.trace.recalling },
      settings: { voice: ui.voice },
      trace: { ...tools.trace, live: tools.live },
      toolCard: { ...tools.toolCard, chars: (n: number) => tools.toolCard.chars(n, formatCount(n, lang)), kinds: tools.kinds, errors: tools.errors, work: tools.work },
      toolTitles: tools.toolTitles,
      computerLive: { actions: tools.actions },
      artifacts: ui.artifacts,
    },
    archive: ui.archive,
    format: { justNow: ui.sessions.justNow, secondsAgo: ui.sessions.secondsAgo, minutesAgo: ui.sessions.minutesAgo, hoursAgo: ui.sessions.hoursAgo },
  };
}

export type Messages = ReturnType<typeof messagesFor>;

const DICTIONARIES: Record<Lang, Messages> = { en: messagesFor("en"), tr: messagesFor("tr") };

let current: Lang = "en";

export let t: Messages = DICTIONARIES.en;

export function setLanguage(next: Lang): void {
  current = next;
  t = DICTIONARIES[next];
}

export function locale(): string {
  return localeOf(current);
}
