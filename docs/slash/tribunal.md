# /tribunal — Review a changeset with an independent verifier

Tribunal reviews one **changeset** — the files this session wrote, the staged
index, a commit, a range or a branch — and lists only the defects an
independent verifier upheld. It runs in the foreground and returns its report
in chat. It sits beside [Chimera](chimera.md), which keeps reviewing in the
background; Tribunal is the deeper, on-demand pass.

Tribunal runs in the CLI and TUI, in one-shot runs, and in the WebUI and
desktop app. In the WebUI and desktop app the engine runs it as a command,
never as a model turn. The chat says when the request has been submitted,
and the report appears when the verifier finishes. The WebUI renders the
report as Markdown; the desktop app shows it as plain text under the
composer. There are no progress lines and no Stop control for a running
review. One review per repository runs at a time; a second request is
refused while the first one is running.

## Usage

| Command | Reviews |
|---|---|
| `/tribunal` | Files whose latest recorded author is this session, working tree vs `HEAD` (untracked files included). |
| `/tribunal staged` | The index vs `HEAD`: what `git commit` would record. |
| `/tribunal <rev>` | One commit against its first parent, e.g. `/tribunal HEAD`. |
| `/tribunal <a>..<b>` | A commit range; `<a>...<b>` starts from their merge base. |
| `/tribunal branch <base>` | Everything `HEAD` adds over `<base>`, e.g. `/tribunal branch origin/main`. |

| Flag | Effect |
|---|---|
| `--plausible` | Also list claims the verifier could not refute but could not confirm either. |
| `--max <n>` | Show at most `n` findings (default 10). |
| `--no-save` | Do not write the report and findings to the project store. |

## How a review runs

1. **Changeset.** Per-file diffs between the base and the head. Lockfiles,
   build output, binaries and paths marked `linguist-generated` **in the base
   revision's** `.gitattributes` are skipped. A change cannot hide its own
   files by marking them generated.
2. **Blast radius.** Symbols the change declares or edits, where the head
   revision still uses them outside the changed files (`git grep`), and the
   tests that pair with the changed sources.
3. **Head snapshot.** When the head is a commit or the index, it is exported
   to `~/.wrongstack/projects/<slug>/tribunal/snapshots/` through a private git
   index. This is never a worktree, and your real index is never touched.
   Large trees export only the changed packages. The reviewer reads files
   exactly as the change leaves them, unaffected by uncommitted edits in the
   working tree.
4. **Reviewer.** A read-only subagent (`read`, `grep`, `glob`) files
   *candidates*. Each one must name a concrete failure scenario, the input and
   the wrong result it produces. A candidate without one is rejected.
5. **Verifier.** A second read-only subagent, on a different provider when
   one is configured, receives the claims but not the reviewer's reply. It
   rules each claim `confirmed`, `plausible` or `refuted`.
6. **Anchor check.** A surviving claim whose cited file or line does not
   exist in the head is dropped.

Findings are stored with `source: "tribunal"` next to Chimera's
(`/review findings` lists them) and carry the verifier's verdict as
`evidence`. A failed review says why. It is never reported as clean.

Tribunal never emits `chimera.*` events, so auto-review's fix cascade does not
act on its findings.

## Configuration

`extensions.tribunal` in config:

| Key | Default | Meaning |
|---|---|---|
| `reviewerModel` | session model | `provider/model` for the reviewer. |
| `verifierModel` | first fallback model from another provider, else session model | `provider/model` for the verifier. |
| `fallbackModels` | `[]` | Extra `provider/model` refs tried when a model fails. |
| `maxFiles` | `40` | Files per review; the rest are listed as skipped. |
| `maxFindings` | `10` | Findings shown per run. |
| `showPlausible` | `false` | Same as `--plausible` on every run. |

Project review rules can live in `.wrongstack/tribunal.md`. They are read
from the **base** revision, so a change cannot rewrite the rules it is judged
by. The file must be committed; it is ignored while it is only in the working
tree.

## Scripting

A one-shot run whose prompt's first line is `/tribunal …` runs Tribunal
instead of a model turn, so it works from scripts and CI. Only allow-listed
commands run this way, and today that list is `/tribunal` alone. Any other
`/command` in a one-shot prompt is still sent to the model as text, and
piped stdin is never passed to the command:

```
wstack "/tribunal main..HEAD --no-save"
wstack --output-json "/tribunal staged"   # {"type":"slash","command":"tribunal","ok":true,"message":"…"}
```

## Example

```
/tribunal main..HEAD
## ⚖️ Tribunal — 1a2b3c4d5e..6f7a8b9c0d
4 file(s) reviewed · 214s · 96,410 tokens
reviewer anthropic/claude-opus-5-5 · verifier openai/gpt-6.1-sol

Claims: 3 filed → 1 confirmed, 0 plausible, 2 refuted

### 1. [CONFIRMED] high · contract — zero guard removed
`src/divide.ts:2`
**Failure:** divide(1, 0) now returns Infinity where callers expect the "zero" error
**Verifier:** no guard remains before a / b; src/use.ts never checks b
```
