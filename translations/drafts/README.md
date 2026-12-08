# Unshipped localization drafts

These translations for Japanese (`ja`), Korean (`ko`), Indonesian (`id`), and Vietnamese (`vi`) are not loaded by either app.

- `webui/common.json` translates the complete shared English `common` namespace, including the tool approval dialog.
- `webui/toasts.json` translates the complete notifications namespace.
- `webui/commandPalette.json` translates the complete command palette namespace.
- `webui/chat.json` translates the complete chat namespace, including the composer’s approval-mode descriptions.
- `webui/setup.json` translates the complete welcome and setup namespace, including provider selection and API key handling notices.
- `webui/settings.json` is partial: it covers the title, navigation, security, logs, execution, OAuth, model allowlist, and the complete `agent`, `brain`, `features`, and `mcp` sections.
- `desktop-v2/approval.json` and `desktop-v2/session-permissions.json` translate the `approval` and `sessionPermissions` groups from the English Desktop catalog. They are not a full Desktop catalog.

Keep these drafts outside the app locale directories until the remaining namespaces and Desktop copy are translated. Compare permission copy against English for one-time vs. remembered decisions, project vs. session scope, deny precedence, and exceptions for destructive operations or credential reads. Before enabling a locale in the shared picker, verify both apps load and render its catalogs when the display language changes without a restart.
