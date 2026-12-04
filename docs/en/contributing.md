# Contributing

Thank you for wanting to make BlackShard better. Bug reports, ideas, translations, documentation and code are all welcome.

## Reporting bugs and ideas

Open an issue on GitHub with:

- what you did, what you expected and what happened instead,
- your operating system and its version, and the BlackShard version (click the logo at the top of the sidebar, then open the About tab),
- screenshots or logs if they help. Never paste passwords, API keys or private content.

For security problems, do not open an issue; follow [Reporting a vulnerability](security.md#reporting-a-vulnerability).

## Before you write code

For anything larger than a small fix, open an issue first to agree on the approach. BlackShard has a strong point of view on privacy, design and quality, and it is better to discuss early than to rework a finished pull request.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your change, following the [conventions](development.md#conventions).
3. Add or update translations for every language (see [Internationalization](internationalization.md)).
4. If you changed a command, run `npm run docs:api`.
5. Make sure these pass:

   ```bash
   npm run typecheck
   npx vite build
   cd src-tauri && cargo clippy --all-targets && cargo test --lib
   ```

6. Describe what changed and why, and add screenshots for visible changes (both languages if the text changed).

## Translations

New languages are especially welcome. Follow [Adding a language](internationalization.md#adding-a-language). Translations should read as if written by a native speaker; the question set should be localized, keeping each question's intent.

## Code of conduct

Be kind, assume good faith, and keep discussions about the work. Harassment or discrimination of any kind is not tolerated.

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](../../LICENSE), the same license as the project.
