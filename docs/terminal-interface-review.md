# CLI and TUI review — WrongStack 1.8.21

Baseline: `47bc81155c`. Scope: terminal startup, help and version dispatch, provider/model/project selection, masked input, picker filters and transcript search. The table counts distinct user-visible problems, not test failures. Repeated occurrences of the same editing error across panels are grouped. File names refer to `packages/cli/src` or `packages/tui/src` unless noted.

## Findings and changes

| ID | Impact | Location and failure | Change |
| --- | --- | --- | --- |
| 01 | High | CLI `picker-key-state.ts`: paste followed immediately by Enter could submit the old query and row, even when the new filter had no matches. | Process edits before submission and check the updated result count. |
| 02 | Medium | CLI `picker-key-state.ts`: Backspace could leave a broken emoji or a partial accented character. | Delete the last grapheme in live filters. |
| 03 | Medium | TUI `transcript-search.ts`: clipping or highlighting at a UTF-16 offset could split an emoji. | Expand hit boundaries to whole graphemes. |
| 04 | Medium | TUI `transcript-search.ts`: wide characters could overflow a snippet even when its character count fit. | Budget the hit and both sides of context by display cells. |
| 05 | High | CLI `project-picker.ts`: returning from a selection could leave a previously cooked terminal in raw mode. | Restore the saved mode, including `false`. |
| 06 | Medium | CLI `project-picker.ts`: a close listener remained after exit and could affect later prompts. | Remove data, end and close listeners and release the decoder on exit. |
| 07 | High | CLI `project-picker.ts`: coalesced arrows and Enter could be lost, leaving the picker open. | Decode complete keys in order and preserve split UTF-8 input. |
| 08 | High | CLI `picker-key-state.ts`: an arrow could swallow a following Enter or Ctrl+C in the same read. | Consume one sequence at a time, then continue processing. |
| 09 | High | CLI `picker-model-picker.ts`: with 18 models, accepting the saved 18th model selected the 15th. | Keep an absolute selection and scroll the window over it. |
| 10 | Medium | CLI `picker-model-picker.ts`, `picker-provider-list.ts`: fixed list lengths plus headers and hints could exceed the terminal height. | Reserve rows for controls and omit group headings when needed. |
| 11 | Medium | CLI live provider and model prompts could stay pending when stdin ended. | Cancel on end or close and restore terminal state. |
| 12 | Medium | CLI `picker-ui.ts`: a minimum box width and long headings forced wrapping in narrow panes. | Fit boxes and titles to the available width; use compact shortcut hints. |
| 13 | Medium | CLI `picker-ui.ts`: padding used string length, misaligning CJK and splitting composed glyphs. | Measure cells with the same `string-width` 8.3.0 already used in the TUI and clip on grapheme boundaries. |
| 14 | Medium | CLI live filters hid the last characters or caret in long queries. | Preserve the suffix and measure the provider cursor position in cells. |
| 15 | Low | CLI live lists provided no explanation when Enter could not select anything. | Show an empty-result message and Escape recovery hint. |
| 16 | Medium | CLI `input-reader.ts`: masked Backspace damaged Unicode; Ctrl+U and Ctrl+W erased more cells than the mask printed. | Delete whole graphemes and erase exactly the corresponding mask bullets. |
| 17 | Medium | CLI `input-reader.ts`: closing stdin could leave a secret prompt unresolved. | End the prompt without returning partial input. |
| 18 | Medium | CLI `subcommands/handlers/version-help.ts`: `version --json` could ignore the parsed switch. | Honor the parsed flag and preserve the existing supervisor JSON contract. |
| 19 | Low | CLI `version-help.ts`: `help models add` ignored its topic. | Share focused and nested renderers with `models add --help`. |
| 20 | Medium | TUI `components/chat-search-bar.tsx`: a long query hid the end being edited. | Clip from the left and keep the caret visible. |
| 21 | Medium | TUI chat search: the full label could crowd out the counter at 16 columns. | Shorten or omit the label before sacrificing the counter. |
| 22 | Medium | TUI `hooks/use-picker-keys-*`: Backspace split pasted characters in auth, model, theme, resources, tools, help, memory, statusline and project filters. Kanban, refine and plugin prompts used the same unsafe deletion. | Reuse `pickerBackspace` for these fields. |
| 23 | Medium | TUI picker routes rejected typed characters they accepted via paste, including CJK in ASCII-only branches. | Recognize printable single graphemes separately from bulk paste. |
| 24 | Medium | CLI `cli-entry-main.ts`, `boot/short-circuit-flags.ts`: positional help and version commands did not take the same early path as flags. | Answer both spellings before profile boot; retain Desktop's install-version exception. |
| 25 | Medium | CLI `picker-key-state.ts`: splitting a cursor key immediately after Escape could clear a filter or cancel the picker. | Allow 50 ms for continuation. Emit a distinct Escape before a fast Return; cancel the timer on teardown. |
| 26 | High | CLI `project-picker.ts`: typing a nonexistent project and pressing Enter invoked Start new session. | Show a non-selectable no-match row; Down deliberately moves to the first action. |
| 27 | Medium | CLI `project-picker.ts`: multiple path rows and double-counted filter overhead made the rendered window disagree with keyboard navigation. | Share a row budget and show the path for the focused row only. |
| 28 | Medium | CLI `project-picker.ts`: long paths, filters and footers wrapped, and a divider could request a negative length in a tiny window. | Sanitize display text, bound lines by cells and preserve path and filter suffixes. |
| 29 | Medium | CLI `picker-model-picker.ts`: application-mode left/right arrows could not adjust effort. | Recognize both CSI and SS3 forms. |
| 30 | Low | TUI `terminal-width.ts`: a non-finite tab width could collapse `one\ttwo` into `onetwo`. | Fall back to the default two spaces. |

## Second pass — input boundaries and compact frames

Locations below refer to `d84e27b642`. These are additional findings, not a recount of the first pass.

| ID | Impact | Location and failure | Change |
| --- | --- | --- | --- |
| 31 | High | CLI `picker-key-state.ts:59`, `project-picker.ts:401`, `input-reader.ts:391`: bracketed paste could submit a partial value on newline, navigate on an arrow or quit on a pasted `q`. | Track paste markers across reads. Treat pasted printable text as data, not shortcuts, and wait for Enter outside the paste. |
| 32 | Medium | CLI `input-reader.ts:435`: an arrow split after Escape added `[D` to the masked value. | Decode partial sequences across reads and release pending timers on exit. |
| 33 | Medium | CLI `input-reader.ts:379`: an incomplete cursor sequence swallowed Ctrl+C, leaving the terminal in raw mode. | Process cancellation even when a sequence is pending. |
| 34 | Medium | CLI `picker-model-picker.ts:169`: Right, Down, Up, Enter in one read retained an effort override that separate reads reset. | Reset effort on each focus or filter change, independently of repaint. |
| 35 | Medium | CLI `picker-model-picker.ts:109`: a narrow pane hid the selected effort near the end of the list. | Show the selected level instead of a clipped list when space is tight. |
| 36 | Medium | CLI `picker-model-picker.ts:73` and `picker-provider-list.ts:121`: eight-row panes could receive eleven model rows or nine provider rows. | Drop decorative and secondary rows first, keeping the query, focus, effort and shortcuts. |
| 37 | Medium | TUI `use-picker-keys-brain-statusline.ts:268`: `12` or `2x` could move a status chip via a clamped invalid line number. | Require exactly one digit from 1 through 4. |
| 38 | Low | TUI `clear-confirm-panel.tsx:51`: Backspace and the 16-unit confirmation limit could split a visible character. | Edit and clip at grapheme boundaries, retaining the exact `YES` requirement. |

The paste distinction requires terminal-provided bracketed paste markers. Unmarked Return still works as Enter. Compact frames target at least six rows. Tests use synthetic input, including for masked fields.

## Issues caught during implementation

- The first version of the decoder re-filtered the model catalog seven times for `item-11`. It now groups contiguous text, filtering once before Enter. The fast Escape/Return case in item 25 also has its own regression test.
- `packages/cli/tests/project-picker-input-chunks.test.ts` could match `be` in a random temporary directory and select alpha instead of beta. The competing project now has a deterministic searchable path. The manifest still lives in an isolated temporary directory.
- `terminal-width.ts` no longer creates a list of every grapheme in a long line just to show its suffix. The suffix walk stops when the available cells are filled.

## Regression coverage and limits

CLI: `picker-bursts`, `picker-width`, `project-picker-input-chunks`, `input-reader-line-secret`, `info-commands`. TUI: `picker-filter-editing`, `chat-search-bar`, `transcript-search`, `terminal-width`. These are Vitest suites under each package's `tests` directory. They exercise typed and pasted text, blank results, cancellation, terminal teardown, command dispatch and narrow rendering. The first eight-suite reproduction failed 47 cases twice; those are not 47 separate defects.

The keyboard tests simulate stdin events and the layout tests inspect rendered text. The 50 ms Escape distinction is a timing tradeoff: a terminal that delivers the rest of a cursor sequence later can still look like a standalone Escape. Tests on Windows do not certify every terminal emulator, font, remote connection or provider. This review does not cover every subcommand or every TUI screen.
