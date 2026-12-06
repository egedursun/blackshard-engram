import { bundledLanguages, bundledLanguagesAlias, createHighlighter, createJavaScriptRegexEngine, type BundledLanguage, type Highlighter } from "shiki";

import { THEME, type HighlightReply, type HighlightRequest } from "./protocol";

let highlighter: Promise<Highlighter> | null = null;

function load(): Promise<Highlighter> {
  highlighter ??= createHighlighter({ themes: [THEME], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }) });
  return highlighter;
}

function resolve(lang: string): BundledLanguage | null {
  const name = lang.trim().toLowerCase();
  if (!name) return null;
  if (name in bundledLanguages || name in bundledLanguagesAlias) return name as BundledLanguage;
  return null;
}

self.onmessage = async (event: MessageEvent<HighlightRequest>) => {
  const { id, lang, code } = event.data;
  const reply = (lines: HighlightReply["lines"]) => (self as unknown as Worker).postMessage({ id, lines } satisfies HighlightReply);
  const name = resolve(lang);
  if (!name) return reply(null);
  try {
    const shiki = await load();
    if (!shiki.getLoadedLanguages().includes(name)) await shiki.loadLanguage(name);
    const { tokens } = shiki.codeToTokens(code, { lang: name, theme: THEME });
    reply(tokens.map((line) => line.map((t) => [t.content, t.color ?? null, t.fontStyle ?? 0])));
  } catch {
    reply(null);
  }
};
