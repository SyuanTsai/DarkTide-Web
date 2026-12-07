# 2026-12-07 official announcement batch (auto)

This batch captures official Fatshark forum first posts and their generated Traditional Chinese translations.

| Date | Topic | Record |
|---|---|---|
| 2026-12-07 | Free Update! Patch 1.14.0 out now! Sisters Novitiate later today (128400) | `2026-12-07-free-update-patch-1-14-0-out-now-sisters-novitiate-later-tod` |

- `source-snapshots/` holds the first-post HTML (`cooked`) and `source-manifest.json` with its SHA-256 hashes. Replies are excluded.
- `translations/*.md` holds the generated Traditional Chinese texts. The build writes `announcements.json` with typed blocks and `source-intake.json` with snapshot, translation hash and image provenance.
- The build pins external image URLs by HTTPS GET, SHA-256 and size. YouTube embeds and Steam store cards are plain links.
- Terminology follows `term-rules.json` and the Mods repository glossary at `origin/main:Referneces/Translation.md`, using unmodded in-game wording and official weapon names.
- Each article credits its forum author and carries a translation notice. CC BY-NC-SA 3.0 applies to the forum contribution text only.

Produced by `.github/workflows/announcements-intake.yml` or `scripts/content/announcements-daily.ps1`.
