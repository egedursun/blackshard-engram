import { UI, type Lang } from "../../i18n";

function messagesFor(lang: Lang) {
  const ui = UI[lang];
  return {
    common: ui.common,
    chat: {
      linkFailed: ui.links.failed,
      markdown: { image: ui.markdown.image },
      page: ui.page,
      settings: { voice: ui.voice },
    },
  };
}

export type Messages = ReturnType<typeof messagesFor>;

const DICTIONARIES: Record<Lang, Messages> = { en: messagesFor("en"), tr: messagesFor("tr") };

export let t: Messages = DICTIONARIES.en;

export function setLanguage(next: Lang): void {
  t = DICTIONARIES[next];
}
