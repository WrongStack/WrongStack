## Catalog comparisons

- For flatten-and-compare parity audits in `packages/webui/src/i18n/locales`, run a read-only `bun -e @'<script>'@` via pwsh, using proper multiline PowerShell here-string syntax, and print only the comparison JSON. Do not parse full catalogs through `tools.call('json')` or `tools.call('read')`: their output may be a truncated preview rather than complete file content. Avoid `node` for stdin scripting on this machine; it is a Bun shim. PowerShell 7 does not support shell-style heredocs.

- When the requested audit covers locale-wide parity in `apps/desktop-v2/src/locales`, flatten and compare all 7 working-tree locales against their `git show HEAD` baselines. Do not treat a supplied file list as exhaustive: siblings such as `en`, `pt-BR`, and `tr` may contain unlisted key restructures. Report parity from the actual working tree; do not expand a narrowly scoped task into an all-locale audit solely because a file list was supplied.
