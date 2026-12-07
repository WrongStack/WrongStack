## Catalog Scope and Verification

- Treat `apps/desktop-v2/src/locales/<locale>/desktop.json` as a separate catalog tree from `packages/webui/src/i18n/locales`; desktop locales (`de`, `en`, `es`, `fr`, `it`, `pt-BR`, `tr`) are not covered by the web UI’s `tests/i18n/catalog-integrity.test.ts`.
- For catalog audits within the requested scope, flatten nested keys and compare key parity, placeholders, plural shape, and English-identical values; use `git show HEAD:<file>` when a committed baseline is needed. English-identical values are review candidates, not automatically translation errors.

## Plural Semantics

- Verify plural-category claims with runtime `Intl.PluralRules(<locale>)` before declaring variants unreachable; inspect `resolvedOptions().pluralCategories` and representative `select()` results rather than relying on assumptions about a language.
- Turkish supports `one` and `other` in the relevant runtime: `Intl.PluralRules('tr').select(1)` returns `"one"`. Do not flag a Turkish `_one` translation as unused merely because of its locale.

## Audit Execution and Reporting

- Avoid parsing full catalogs from truncated ToolFlow `tools.call('json')` or `tools.call('read')` previews; for local catalog comparisons in PowerShell, use a read-only `bun -e` script with a PowerShell here-string and print only compact comparison results.
- Identify findings by full dotted key path. When providing line references in `apps/desktop-v2/src/locales/<locale>/desktop.json`, verify the matching namespace with a targeted search; repeated leaf names such as `auto` can otherwise produce incorrect citations.