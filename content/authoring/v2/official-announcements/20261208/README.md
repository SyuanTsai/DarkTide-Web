# 2026-12-08 official announcement batch (auto)

This batch captures official Fatshark forum first posts and their generated Traditional Chinese translations.

| Date | Topic | Record |
|---|---|---|
| 2026-12-07 | Fire, Faith and Fury: The Sisters Novitiate Are Out Now (128440) | `2026-12-07-fire-faith-and-fury-the-sisters-novitiate-are-out-now` |
| 2026-12-08 | Hotfix 1.14.1 patch notes (128619) | `2026-12-08-hotfix-1-14-1-patch-notes` |

- `source-snapshots/` holds the first-post HTML (`cooked`) and `source-manifest.json` with its SHA-256 hashes. Replies are excluded.
- `translations/*.md` holds the generated Traditional Chinese texts. The build writes `announcements.json` with typed blocks and `source-intake.json` with snapshot, translation hash and image provenance.
- The build pins external image URLs by HTTPS GET, SHA-256 and size. YouTube embeds and Steam store cards are plain links.
- Terminology follows `term-rules.json` and the Mods repository glossary at `origin/main:Referneces/Translation.md`, using unmodded in-game wording and official weapon names.
- Each article credits its forum author and carries a translation notice. CC BY-NC-SA 3.0 applies to the forum contribution text only.

Produced by `.github/workflows/announcements-intake.yml` or `scripts/content/announcements-daily.ps1`.
