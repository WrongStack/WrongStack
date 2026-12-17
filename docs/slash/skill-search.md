# /skill-search

Search the skill registry (skills.sh by default) for installable agent skills.

## Usage

```
/skill-search <query> [--page N] [--pageSize N]
```

Searches the configured registry for `<query>` and shows the full install
reference for each hit. Install counts and security scores are optional.

## Examples

```
/skill-search react
/skill-search "code review"
/skill-search docker --page 2
```

## Output

Each hit shows:

- **name** and **author** (the GitHub owner)
- a security score only if supplied (`✓` for medium/high, `⚠` for low); the default registry does not provide one
- the install count and a short description when available
- the `→ /skill-install ...` command

Results are grouped by registry adapter. The first adapter wins for identical
install refs. Different skill selectors in the same repository are distinct.

## Installing a hit

Keep the entire ref, including any `@ref` and `#skill-name`. Omitting the
selector can install other skills in the repository. Preview first, then apply:

```
/skill-install octocat/toolkit@v2#review --dry-run
/skill-install octocat/toolkit@v2#review
```

## Registries

The default registry is [skills.sh](https://www.skills.sh/docs). WrongStack
uses its search API and returns skill-specific installation references such as
`owner/repo#skill-name`. The GitHub-direct adapter is always present as the
fallback install path but does not contribute search results.

Point at a compatible custom registry via `config.skills.registryUrl`
(in the active profile config — **not** the repo-committed `.wrongstack/config.json`,
which is stripped because the parsed response flows into the prompt):

```json
{
  "skills": { "registryUrl": "https://skills.internal.company.com" }
}
```

## Private GitHub repos

When installing a hit that resolves to a private repo, set `GITHUB_TOKEN`
(or `GH_TOKEN`) in your environment. Without a token only public repos work,
and the anonymous GitHub API rate limit (60/hour) applies. See `/skill-install`.

## Related

- `/skill-install` — install a skill from a ref
- `/skill` — list or view installed skills
- `/skill-gen` — create new skills
- [docs/skills.md](../skills.md) — the full skill authoring guide
