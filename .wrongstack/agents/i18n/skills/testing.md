## Desktop-v2 locale checks

- Audit `apps/desktop-v2/src/locales/<locale>/desktop.json` separately for `de`, `en`, `es`, `fr`, `it`, `pt-BR`, and `tr`; the `packages/webui` suite at `tests/i18n/catalog-integrity.test.ts` does not cover this catalog tree.
- Use a read-only `bun -e` flatten-and-compare script via `pwsh`, obtaining baselines with `git show HEAD:<file>`. Check key parity, placeholders, plural shape, and values identical to English.
- Treat translated `_one` variants in `tr` catalogs as locale hazards, not parity gaps: Turkish resolves only the `other` plural category, so `_one` translations are never selected at runtime.
