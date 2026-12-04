# Internationalization

BlackShard is fully bilingual (English and Turkish), and adding a language is designed to be a matter of adding files, not changing code. The language affects much more than labels: speech recognition, the memory index, the question set and the instructions the digital clone follows all switch with it.

## Where the language comes from

- **Per user.** Each user has a `language` in `profiles.db`, changed on the Account page.
- **Per device.** The selector on the welcome screen sets the device default, used before anyone signs in and for new users. It is stored in the browser storage of the webview.
- **In the core.** The Rust side keeps one active language: the signed-in user's, or the device default before sign-in. Error messages, model prompts and the memory index follow it.

## Interface

```
src/i18n/
├── languages.ts          The registry: code, native name and locale of every language
├── runtime.ts            The active language, locale() and plural()
├── index.tsx             t, setLanguage, useLanguage, I18nRoot
├── language-select.tsx   The language dropdown
└── locales/
    ├── tr/               The reference dictionary, one file per namespace
    └── en/               Every other language, with exactly the same shape
```

- Text is read as `t.<namespace>.<key>`, for example `t.chat.composer.placeholder`.
- Turkish is the reference. Every other dictionary is typed as `Messages[namespace]`, so TypeScript reports any missing, extra or mistyped key.
- Messages that need values are functions, and plurals use `plural()`:

  ```ts
  count: (n: number) => plural(n, { one: "# question", other: "# questions" }),
  ```

- Dates, numbers, percentages and sizes go through `locale()` and the helpers in `src/lib/format.ts`.

### Rules

1. **Never read `t` at module scope.** The tree remounts when the language changes, but module-level constants are evaluated once. Keep keys in constants and resolve the text during render.
2. **Every visible string goes through the dictionary**, including `aria-label`, `title`, placeholders and error fallbacks.
3. **Grammar belongs to the language.** Build whole phrases in the dictionary instead of concatenating fragments, because word order and suffixes differ between languages.
4. **Dictionaries import only from `@/i18n/runtime`**, never from `@/i18n`, to avoid circular imports.

## Core

```
src-tauri/
├── src/i18n.rs           Lang, the active language, t!() and the catalogs
├── locales/
│   ├── tr/core.json      Errors, validation and status messages shown in the interface
│   ├── tr/ai.json        Text the models and the search engine see: dates, prompt snippets, analyzers
│   ├── en/core.json
│   └── en/ai.json
└── prompts/
    ├── system.tr.md      The digital clone's system prompt
    └── system.en.md
```

- Use `crate::t!("core.profile.not_found")` or `crate::t!("core.fetch.no_space", needed = a, free = b)` with `{name}` placeholders.
- Two fast tests in `i18n.rs` check that every language has the same keys and placeholders, and that every key used in the source exists.
- `ai.json` also defines each language's search analyzer (lowercasing, stop words, stemmer), so a new language gets a proper memory index without code changes.

## Content

| Content | Files |
|---|---|
| Question set | `src/data/question_set.json` (Turkish) and `src/data/question_set.en.json`. Same ids, same order; the English set is localized, not translated word for word. |
| Built-in introduction, guide and FAQ | The `about` namespace in each dictionary. |
| Voice clone reading scripts | The `voice` namespace. |

Users' own content (answers, memories, chats) stays in the language it was written in.

## Adding a language

1. Add the language to `LANGUAGES` in `src/i18n/languages.ts`.
2. Copy `src/i18n/locales/en/` to `src/i18n/locales/<code>/`, translate it, and register it in `src/i18n/index.tsx`.
3. Add the variant to `Lang` in `src-tauri/src/i18n.rs` with its code and native name, and add its catalogs to `SOURCES`.
4. Copy `src-tauri/locales/en/` to `src-tauri/locales/<code>/` and translate it, including the analyzer settings in `ai.json`.
5. Translate `src-tauri/prompts/system.en.md` to `system.<code>.md` and add it to `system_prompt()`.
6. Add `src/data/question_set.<code>.json` and load it in `src/lib/questions.ts` and `question_set()` in `src-tauri/src/i18n.rs`.
7. Check that Whisper supports the language (it supports about a hundred).
8. Run `npm run typecheck` and `cargo test --lib`; both fail until every key exists.

The language then appears in both dropdowns automatically.

## Writing style

- Natural, warm and precise. Sentence case for labels and buttons. Address the user as "you".
- Translate meaning, not words, and keep the same terms everywhere (for example *digital clone*, *engram*, *experiences*).
- Keep the brand line as decided per language: "BlackShard makes your consciousness immortal." / "BlackShard, bilincini ölümsüzleştirir."
