# Changelog archival strategy

**Initial rotation applied.** See the [history index](README.md). Use with the [release checklist](../release.md). The active [changelog](../../CHANGELOG.md) should remain the entry point for readers and release tooling. No line-limit exception is needed.

## Layout and retention

- Keep the preamble, one `## [Unreleased]` section, the candidate and the newest contiguous sequence of complete release entries in `CHANGELOG.md`. Put one link to the history index in the preamble. Never trim Unreleased or archive the current release.
- Put the index at `docs/changelog/README.md`. List each volume in reading order with its first and last heading, entry count and link. Use the actual heading order, not an assumed continuous range of published tags. Link back to the active file. If the index approaches 700 lines, delegate older groups to separate era indexes.
- Store immutable Markdown volumes as `docs/changelog/history/volume-NNN.md`, starting at `001` for the **oldest** group. The next rotation adds a higher number at the top of the index; it never renumbers earlier files. When a block moves into a volume, rewrite only the paths of its relative links so they resolve to the same targets from the new folder; the entry text stays unchanged. The index is the browsing surface.
- Give each volume a short title and navigation link, then its unchanged release blocks. Keep navigation outside the payload. Count every physical line including headings, blank lines, comments and navigation. The hard limit is **800 per file**, including the index.

## First rotation: measured baseline

At `272a5a6c7f`, the original Git blob `15c9d7dd3c9c26f58fbb1c90ab55e50fca0bc498` contains 12,739 lines, one Unreleased heading and 237 release headings. A dry run using the rules below produced:

| Destination | Original lines | Release entries |
| --- | ---: | ---: |
| Active, through 1.7.34 | 508 | 17 |
| 17 volumes, starting with 1.7.33 in reading order | 12,231 | 220 |

The largest archive payload is 768 lines. Reserve at most 30 extra lines per volume. The active count excludes the new index link and any new release. Preserve both 0.1.0 sections, including their different bodies. 1.8.11–1.8.16 were later added to the active file as short summaries linking to their notes under `docs/releases/`. Add the candidate as a separate, reviewable change **after** the lossless move.

## Rotation procedure

1. Before editing, capture the actual source bytes and Git blob ID. If the source differs from the measured baseline, recompute boundaries. Do not overwrite concurrent edits or existing archive paths.
2. Split only before top-level `## [x.y.z]` release headings outside code fences. Keep separators and trailing whitespace with the preceding block. Preserve UTF-8 bytes, line endings, duplicates and order. Never key blocks solely by version.
3. For the initial move, keep the longest leading sequence fitting **550 lines** including the original header. Pack the remaining blocks newest first into groups of at most **769 payload lines**, closing a group before the next block would overflow. Assign volume numbers in reverse group order. Do not split releases to fill spare space.
4. On subsequent releases, measure the proposed active file **including** the incoming entry and navigation. At more than **700 lines**, rotate the oldest complete entries until the active file is at most 550 lines. Leave existing volumes untouched. If an indivisible block exceeds its budget, stop for a reviewed exception to the packing rule, never to the 800-line cap. Use a short summary linking to detailed notes for oversized new releases.
5. Update incoming deep links in the same migration. At this baseline, the [0.293.0 migration guide](../migration/v0.293.0.md) must point to `../changelog/history/volume-011.md#02930--2026-07-20`. Check fragment-only links and reference definitions that cross a split. Preserve required definitions outside the payload; stop if resolving a link requires changing anything other than its path. External root-fragment bookmarks cannot redirect automatically; include the version lookup and a link to the pre-migration revision in the index.

## Acceptance and recovery

- Before adding any release, reconstruct the original from the retained bytes (excluding only new navigation) plus the archive payloads in index order. Require byte equality and the original Git blob ID. Compare the ordered list of heading occurrences, not just unique versions. Reject missing, duplicated, reordered or altered blocks.
- Check physical line counts, unique volume names and one index entry per volume. Repeat the rotation calculation with unchanged input: no new volume or edit should result. Check that 700 lines stays put, 701 triggers rotation and 801 cannot pass.
- Run `bun scripts/check-docs.mjs`; it walks `docs/changelog/` and checks every volume's links and anchors. Verify the migration guide's target and both 0.1.0 occurrences. Confirm the candidate matches the package, README and website version before release.
- Prepare all outputs in isolation. If validation fails, leave the original in place. Apply the verified files together only after rechecking the source identity. For rollback, reconstruct and compare the old bytes first; preserve any later release entries or concurrent edits. Reverse only the migration's own changes, never reset the working tree.
