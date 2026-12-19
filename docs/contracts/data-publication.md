# 資料發布契約

狀態：**草稿**（SYP-809）。標示「待定」的段落在 SYP-805 完成後定稿。

範圍：DarkTide-Web 是資料發布方，資料只在 Web 建置時切一次；網站與 GamesLantern 繁中助手擴充功能的目標是按需讀取同一套小檔。資料內容格式以 [DarkTide-Source-Data 的 pipeline/schema/](https://github.com/SyuanTsai/DarkTide-Source-Data/tree/main/pipeline/schema) 為準，本文件不重抄；擴充功能 repo 的文件只引用本文件。

[WP5 來源驗收](wp5-source-data-acceptance.md)及[分片第三輪](syp391-source-shards-round3.md)為歷史紀錄；衝突時以本文件與現行程式為準。前者記載 3.0.0／256 KiB，現行為 3.1.0／524,288 bytes（`docs/contracts/wp5-source-data-acceptance.md:7`、`docs/contracts/wp5-source-data-acceptance.md:12`、`src/build/site-data.mjs:195`、`web/source-client.mjs:3`）。

## 資料流程

- **C1-1** Web 使用指定 Source-Data commit，在 `scripts/build.mjs` 建置時產生 `/data/<dataRevision>/manifest.json` 與 `/data/<dataRevision>/domains/...`。
  - 現況：符合；`scripts/build.mjs:38`、`src/build/build.mjs:19`、`src/build/site-data.mjs:195`、`src/build/site-data.mjs:200`。
  - 檢查：`test/wp5-site-data.test.mjs` `UnitT10_分檔保留完整item且雜湊大小與決定性正確`；`test/wp5-source-data.test.mjs` `InterT10_讀取指定commit與兩版資料並拒絕錯誤輸入`；`test/static-build.test.mjs` `InterT10_build_and_verify_CLIs_work_with_a_temporary_root_containing_spaces`（前兩項分別涵蓋 buildSiteData 與 loadSourceData；CLI 整合以 --fixture 覆蓋，指定 commit 的 CLI 整合未由測試斷言）
- **C1-2** 建置以外的任何程序都不得再切分或重組 `/data/` 資料。
  - 現況：尚未符合目標；現有建置產出與讀取見 `src/build/site-data.mjs:133`、`web/source-client.mjs:59`，尚無全流程自動檢查。
  - 檢查：僅人工檢查（檢視所有發布與使用端流程是否有建置外切分或重組）
- **C1-3** 網站與擴充功能都應讀取 `/data/<dataRevision>/` 下同一套小檔。
  - 現況：尚未符合；網站讀取見 `web/source-client.mjs:59`，README 所述擴充功能仍讀 `/source-data/`（`README.md:97`）。
  - 檢查：待 SYP-805 落地

- **C1-4** 技能與祝福每筆 item 各一檔；武器依 `seriesId` 彙整為 `weapon-family` 分檔，每檔保留其所有完整 Source-Data item。
  - 現況：符合；技能與祝福逐筆分檔，武器依系列彙整原 item（`src/build/site-data.mjs:144`、`src/build/site-data.mjs:178`、`src/build/site-data.mjs:187`）。
  - 檢查：`test/wp5-site-data.test.mjs` `UnitT10_分檔保留完整item且雜湊大小與決定性正確`；`test/syp741-skill-shards.test.mjs` `UnitT10_build_emits_one_index_and_one_verified_shard_per_skill`；`test/wp5-build.test.mjs` `InterT10_完整建置與分檔契約檢查`；`test/wp5-build.test.mjs` `InterT06_長祝福ID完整建置與用戶端讀取`（依序驗完整 item、技能逐筆分檔、經 verifyStaticPackage 驗 weapon seriesId、間接驗兩個長 ID 的祝福索引和讀取；祝福逐筆分檔總則仍需人工核對）
- **C1-5** manifest 的 `source` 包含 `repository`、`commit`、`dataSchemaVersion`、`textBatch`，其中 `repository` 固定為 `SyuanTsai/DarkTide-Source-Data`。
  - 現況：符合；欄位由 Source-Data repository、指定 commit 與技能資料帶入（`src/build/site-data.mjs:195`）；產物驗證會檢查 `repository` 固定值與 `commit` 格式（`src/build/verify.mjs:25`）。
  - 檢查：`test/wp5-build.test.mjs` `InterT10_完整建置與分檔契約檢查`（經 `verifyStaticPackage` 執行上述檢查；`dataSchemaVersion`、`textBatch` 與來源值逐欄一致性仍需人工核對）
- **C1-6** 提供 `termRules` 時，`domains/term-rules.json` 列入該版 manifest `files[]`。
  - 現況：符合；條件成立時經 `add` 加入 rows（`src/build/site-data.mjs:133`、`src/build/site-data.mjs:157`、`src/build/site-data.mjs:195`）；現有測試讀取該發布檔，但未斷言 manifest 列入。
  - 檢查：僅人工檢查（建置時提供 termRules，檢視 manifest 的 files 與該檔）
- **C1-7** 不再發布 `domains/skills.json`；技能清單與天賦樹使用 `domains/skills-index.json`，技能詳情使用 `domains/skills/` 下的單檔。
  - `nameReferences` 用正式在地化鍵索引雙語名稱（`{en, zh}`），供說明模板引用未出現在技能樹或術語表的名稱。建置只採用遊戲版本、遊戲來源提交與文字批次均相符的資料，技能單檔結構不受影響。
  - 現況：符合；建置驗證拒絕 `domains/skills.json` 及 `kind: skills`，技能索引與單檔分別由以下程式產生（`src/build/site-data.mjs:34`、`src/build/site-data.mjs:35`、`src/build/site-data.mjs:36`、`src/build/site-data.mjs:37`、`src/build/site-data.mjs:38`、`src/build/site-data.mjs:147`、`src/build/site-data.mjs:144`）。
  - 檢查：`test/syp741-skill-shards.test.mjs` `UnitT10_build_emits_one_index_and_one_verified_shard_per_skill`；`test/syp741-skill-shards.test.mjs` `UnitT20_client_fetches_a_skill_shard_only_for_the_selected_id`；`test/syp741-skill-shards.test.mjs` `UnitT40_render_uses_the_index_for_compact_lists_and_trees_and_the_shard_for_detail`（UnitT10：建置輸出與 `skills.json` 不存在；UnitT20：只取選中 id 的分檔；UnitT40：清單／天賦樹用索引、詳情用分檔）
- **C1-8** Source-Data schema 1.3.0 的 11 個單一實體分類（perks、stimms、enemies、events、havocModifiers、maelstromModifiers、blightMarks、bossPools、difficulties、encounters、modes）只在該版發布為 `/data/` domain：一個 `domains/entities-index.json`（kind `entities-index`）及每筆 item 一檔 `domains/entities/<category>/…json`（kind `entity`，保留完整 Source-Data item）；每檔不超過 524,288 bytes。較舊 schema 的版本不發布這些 domain；實體分類不發布到 `/source-data/`。
  - 現況：符合；`src/build/source-data.mjs`、`src/build/site-data.mjs`（`validateEntityShardMapping`）、`src/build/verify.mjs`。
  - 檢查：`test/syp945-entities.test.mjs`

## 使用端讀取方式

- **C2-1** 使用端依 `/version.json`、manifest、domain index、按需單一分檔的順序讀取。
  - 現況：尚未符合完整目標；網站由建置注入的版本資訊選 manifest，按路由讀 index 和分檔（`src/build/build.mjs:43`、`web/source-client.mjs:39`、`web/source-client.mjs:75`）；擴充功能待遷移。
  - 檢查：待 SYP-805 落地
- **C2-2** 網站路由只讀取需要的 `/data/` 分檔。
  - 現況：符合；`web/source-client.mjs:75`。
  - 檢查：`test/wp5-client.test.mjs` `UnitT20_路由僅讀取需要的分檔`
- **C2-3** 使用端不得把 `/data/` 分片重組成整包後傳遞、快取或驗證。
  - 現況：尚未符合完整目標；網站逐檔讀取（`web/source-client.mjs:59`），擴充功能待遷移（`README.md:97`）。
  - 檢查：待 SYP-805 落地

## 索引必須包含的欄位

索引以英文名稱與 `path` 定位單檔。技能索引另提供 `sourceNameKey`，供描述中的來源名稱引用定位。SYP-805 的查證確認頁面項目無須新增 GamesLantern 別名欄位。

下表記錄現況欄位。

| 檔案或項目 | 現況欄位 | 出處 |
|---|---|---|
| `domains/skills-index.json` | `gameVersion`、`category`、`schemaVersion`、`items`、可選 `nameReferences`；item：`id`、可選 `key`、`name`、`sourceNameKey`、`official`、`explanation`、`values`、`path` | `src/build/site-data.mjs:43`、`src/build/site-data.mjs:150` |
| `domains/weapons-index.json` | `schemaVersion`、`gameVersion`、`category`、`families`、`items`；item：`id`、`name`、`family`、`mark`、`seriesId`、`path` | `src/build/site-data.mjs:94`、`src/build/site-data.mjs:184` |
| `domains/blessings-index.json` | `gameVersion`、`category`、`items`；item：`id`、`name`、有 family 時的 `family` 與 `mark`、`path` | `src/build/site-data.mjs:191`、`src/build/site-data.mjs:193` |
| `domains/entities-index.json` | `schemaVersion`、`gameVersion`、`category`、`dataSchemaVersion`、`categories`（`category`、`kind`、`count`）、`items`；item：`category`、`id`、`key`、`name`、`effect`（清單摘要：有官方繁中說明 `official.zh` 時使用之，否則為 `explanation.effect`）、`path` | `src/build/site-data.mjs` |
| manifest `files[]` | `kind`、`path`、`sizeBytes`、`sha256`、`dependencies`；文件超過 524,288 bytes 時另有 `partBytes`（見 C4-6） | `src/build/site-data.mjs` |

- **C3-1** 索引包含定位單檔所需的英文名稱與 `path`。技能索引的 `sourceNameKey` 取自 `source.text.keys.name`，逐字保留來源字串，缺值或 `null` 發布為 `null`。重複鍵保留各筆及其 `path`。此欄位用於技能來源名稱引用。英文描述模板與參數資料由單檔提供。
  - 現況：技能索引在 Web 建置時計算 `sourceNameKey` 並逐筆對照明細。既有顯示欄位見上表（`src/build/site-data.mjs:43`、`src/build/site-data.mjs:66`）。
  - 檢查：`test/wp5-site-data.test.mjs` `UnitT11_技能來源名稱鍵保留重複與缺值並逐筆驗證`、`UnitT12_技能來源名稱鍵型別無效時拒絕建置`。
- **C3-2** 索引不含 GamesLantern 別名欄位。
  - 現況：符合；現行 `skills-index`、`weapons-index`、`blessings-index` 均未產生別名欄位，欄位分別見 `src/build/site-data.mjs:43`、`src/build/site-data.mjs:147`、`src/build/site-data.mjs:91`、`src/build/site-data.mjs:181`、`src/build/site-data.mjs:188`、`src/build/site-data.mjs:190`。
  - 檢查：待 SYP-805 落地
- **C3-3** 術語 `domains/terms.json` 位於 `/data/<dataRevision>/domains/`，列在該版 manifest `files[]`，包含 `sha256`；提供規則時另發布 `domains/term-rules.json`。
  - 現況：符合；每個遊戲版本加入 terms，提供 `termRules` 時加入 term-rules（`src/build/site-data.mjs:133`、`src/build/site-data.mjs:140`、`src/build/site-data.mjs:157`、`src/build/site-data.mjs:195`、`src/build/site-data.mjs:200`）。前者測試涵蓋 terms 與既有 rows 的雜湊，後者測試讀取規則檔內容。
  - 檢查：`test/wp5-site-data.test.mjs` `UnitT10_分檔保留完整item且雜湊大小與決定性正確`；`test/wp8b-coverage.test.mjs` `InterT10_離線基準保留公告變更與譯名規則`

## 驗證以單檔為單位

- **C4-1** 每個 `/data/` domain 檔以 manifest 對應的 `sizeBytes` 與 `sha256` 個別驗證。
  - 現況：符合；`web/source-client.mjs:31`、`web/source-client.mjs:34`、`web/source-client.mjs:60`、`web/source-client.mjs:61`。
  - 檢查：`test/wp5-site-data.test.mjs` `UnitT10_分檔保留完整item且雜湊大小與決定性正確`；`test/wp5-client.test.mjs` `UnitT10_用戶端驗證版本與分檔雜湊並拒絕損毀資料`（用戶端僅斷言 sha256 拒絕；sizeBytes 超限與長度不符的拒絕未由測試斷言）
- **C4-2** 網站 `/data/` domain 檔讀取或驗證失敗時，拒絕該次 `load()` 並移除該檔快取；其他已載入分檔快取不因該失敗而移除。
  - 現況：符合；單筆技能或祝福詳情分檔失敗影響讀取該筆的呼叫；索引檔失敗影響需要該索引的呼叫；`weapon-family` 分檔失敗影響讀取該系列的呼叫，該檔可包含多個型號。其他呼叫是否成功仍取決於其所需檔案（`web/source-client.mjs:56`、`web/source-client.mjs:63`、`web/source-client.mjs:74`、`web/source-client.mjs:75`、`web/source-client.mjs:80`、`web/source-client.mjs:82`、`web/source-client.mjs:96`、`web/source-client.mjs:102`）。
  - 檢查：僅人工檢查（分別損毀詳情、索引與武器系列檔，檢查錯誤、快取與其他讀取）
- **C4-3** 擴充功能單一 `/data/` 分檔驗證失敗只影響該筆資料。
  - 現況：尚未符合目標；現有擴充功能路徑見 `README.md:97`。固定 revision 單筆詳情檔 404 依 C5-6；索引、manifest、武器系列檔等其他失敗的隔離標準待 SYP-805 定稿。
  - 檢查：待 SYP-805 落地（注入固定版單筆詳情檔 404，確認只影響該筆、同頁不切換 revision，下一頁才可使用新版；其他檔案失敗的隔離依 SYP-805 定稿）
- **C4-4** 每個 domain 上限 `MAX_DOMAIN_BYTES` 為 16,777,216 bytes，超限時建置失敗。
  - 現況：符合；`src/build/site-data.mjs:11`、`src/build/site-data.mjs:136`。
  - 檢查：`test/wp5-site-data.test.mjs` `UnitT10_分檔保留完整item且雜湊大小與決定性正確`（精確常數及超限建置失敗未由測試斷言）
- **C4-5** 每個網站 manifest 上限 `MAX_SOURCE_MANIFEST_BYTES` 為 524,288 bytes。
  - 現況：符合；`web/source-client.mjs:3`、`web/source-client.mjs:43`、`src/build/site-data.mjs:199`、`src/operations/monitor.mjs:113`。
  - 檢查：`test/syp741-skill-shards.test.mjs` `UnitT58_monitor_rejects_oversized_source_manifests`（僅涵蓋 monitor 拒絕 528,885 bytes；精確常數、邊界及建置／用戶端拒絕未由測試斷言）
- **C4-6** 建置產出的每個檔案不得超過 `MAX_EMITTED_FILE_BYTES`（524,288 bytes，512 KiB），超過即建置失敗並列出所有超限檔；沒有例外，整包原始鏡像 `/source-data/<version>/<category>.json` 與 `.part-NNNN.bin` 也依 C7-3／C7-5 以 512 KiB 分片發布。超過一個 part 的文件只改變傳輸方式，邏輯文件、`path`、`sizeBytes`、`sha256` 與內容不變：
  - `/data/` domain：manifest row 加 `partBytes`，邏輯檔不發布，改發布 `<path 去掉 .json>.part-NNNN.bin`（`application/octet-stream`），每片 `partBytes`、最後一片為餘數；讀取端依 `sizeBytes`／`partBytes` 推導片數，全部取回後串接，再以 row 的 `sizeBytes` 與 `sha256` 驗證後解析。未超過者不得有 `partBytes`。
  - 歷史玩家索引：`history/1.13.1/player-index.json` 以同規則發布為 `player-index.part-NNNN.bin`；固定 manifest 位元組不變，讀取端串接後以固定 manifest 的位元組數與 SHA-256 驗證。
  - `artifact-manifest.json`：超過時改為 schema 2 索引（`size_bytes`、`sha256`、`part_bytes`），schema 1 原文發布為 `artifact-manifest.part-NNNN.bin`；檔案清單不列出自身各片。
  - 現況：符合；`web/byte-parts.mjs`、`src/static/size-guard.mjs`、`src/static/artifact-manifest.mjs`、`src/build/site-data.mjs`、`web/source-client.mjs`、`web/history-page.mjs`、`scripts/content/contract-w14-history.mjs`。
  - 檢查：`test/syp945-byte-parts.test.mjs`；`test/wp5-build.test.mjs` `InterT30_output_limit_preserves_previous_dist`、`InterT40_output_limit_covers_every_directory_and_manifest`
  - 擴充功能影響：擴充功能 reader 自分支 `SYP-945-extension-reader` 起支援 `partBytes` row（取回全部分片、串接後以 row 的 `sizeBytes` 與 `sha256` 驗證），並由 `/source-data/` manifest 推導原始鏡像分片大小。之前的 reader 直接以 row `path` 讀取 `skills-index`、`weapons-index`、技能、祝福與 `weapon-family` 檔，且固定 20 MiB 原始鏡像分片，無法讀取本版產出；新版擴充功能須先發布且使用者已更新，才可部署本版 Web。

## 版本指標與不可變路徑

- **C5-1** `/version.json` 包含 `schema_version` 3、`source_data`、`package_kind`、`game_version`、`data_revision`、`build_id` 與 `game_releases`，分別表示格式、來源資料、套件種類、目前遊戲版、資料 revision、建置身分及各版指標。
  - 現況：符合；產生見 `src/build/build.mjs:43`，版本身分自動驗證見 `src/build/verify.mjs:12`。
  - 檢查：`test/wp5-build.test.mjs` `InterT10_完整建置與分檔契約檢查`
- **C5-2** `game_releases` 每項包含 `game_version`、`data_revision`、`manifest_path`、`manifest_sha256`。
  - 現況：符合；產生見 `src/build/site-data.mjs:203`，指標與 manifest 自動驗證見 `src/build/verify.mjs:13`、`src/build/verify.mjs:19`。
  - 檢查：`test/wp5-build.test.mjs` `InterT10_完整建置與分檔契約檢查`
- **C5-3** `dataRevision` 是按 `path` 的 UTF-8 位元組序排序的 `files` 與 `schemaVersion`、`gameVersion`、`source` 組成物件，以兩格縮排 JSON 加 LF 的 UTF-8 bytes 計算 SHA-256，不含自身。
  - 現況：符合；產生見 `src/build/site-data.mjs:194`、`src/static/common.mjs:70`，自動重算見 `src/build/verify.mjs:23`。
  - 檢查：`test/wp5-build.test.mjs` `InterT10_完整建置與分檔契約檢查`（files 排序未由測試斷言）
- **C5-4** `/version.json` 使用 `Cache-Control: no-cache, must-revalidate`；`/data/*` 使用 `Cache-Control: public, max-age=31536000, immutable`。
  - 現況：符合；規則見 `src/static/header-policy.mjs:7`、`src/static/header-policy.mjs:8`、`src/static/header-policy.mjs:9`、`src/static/header-policy.mjs:41`，完整 `_headers` 自動比對見 `src/build/verify.mjs:59`。
  - 檢查：僅人工檢查（核對產物的兩條實際標頭字串；現有測試未獨立斷言）

**待定：其餘使用端不混版細節以 SYP-805 結果為準**

- **C5-5** 擴充功能以 `/version.json` 為版本指標，經該版 manifest 定位檔案，不再讀 `/source-data/current.json`。
  - 現況：尚未符合；README 所述擴充功能仍讀 `/source-data/`（`README.md:97`）。
  - 檢查：待 SYP-805 落地
- **C5-6** 正式站只保證目前部署的 `/version.json` 所列 `game_releases` 全部 revision；先前部署世代的 revision 不保證保留。部署後舊 revision 的單筆詳情檔可能回 HTTP 404，該錯誤只影響該筆；同頁沿用固定 revision 和已驗證的 manifest，不用新版資料補讀，下一頁才可換版。
  - 現況：建置只從本次來源產生 revisions 並替換 `dist`；部署以新版本接收 100% 流量，但 repo 無法證明雲端舊資產的服務行為。擴充功能現況見 C4-3（`src/build/site-data.mjs:119`、`src/build/build.mjs:32`、`src/build/build.mjs:57`、`scripts/cloudflare-deploy.mjs:50`、`wrangler.json:6`）。
  - 檢查：僅人工檢查（核對部署後正式站 `/version.json` 所列各遊戲版 revision 路徑；不宣稱已驗證舊路徑 404，頁面行為的未來自動檢查見 C4-3）

## 自動部署與相容性把關

- **C6-1** `.github/workflows/deploy.yml` 目前只接受 `workflow_dispatch`，且必須指定 40 碼小寫 Source-Data commit。
  - 現況：保留單一入口，可手動指定完整 commit 回滾；自動通知另帶選填布林 `source_data_handoff=true`。兩者使用同一 production 鎖及完整佇列。
  - 檢查：`test/wp5-workflow.test.mjs` `UnitT10_正式部署可由API或手動workflow_dispatch指定commit並執行前後驗證`
- **C6-2** Cloudflare 部署先驗證 preview，才部署 production；production 失敗時依既有版本資訊嘗試回復。
  - 現況：符合；`src/deploy/cloudflare.mjs:168`、`src/deploy/cloudflare.mjs:181`。
  - 檢查：`test/cloudflare-deploy.test.mjs` `UnitT40_preview_precedes_production`；`test/cloudflare-deploy.test.mjs` `UnitT60_failed_production_restores_previous_version`
- **C6-3** Source-Data 更新後應主動通知 Web 自動建置部署，手動觸發保留給回滾。
  - 現況：Web 接受 Source-Data 傳入的完整 commit；自動候選僅在它是已部署 commit 的嚴格後代時發布，相同或較舊則略過；讀取或歷史無法驗證時停止。來源端通知需另行部署啟用。
  - 檢查：`test/wp5-source-handoff.test.mjs`、`test/wp5-workflow.test.mjs` 與 `npm run verify:deploy-config`
- **C6-4** 部署前應以擴充功能讀取程式讀取建置結果，讀不通即不部署。
  - 現況：建置及既有檢查後、Cloudflare 部署前，固定擴充功能提交 `a6a9f4e414902c4b290df09b724d71eaa6660f21` 的正式 reader，檢查預設及其他版本的索引、術語、規則及每個非空域最多一個明細；核對 manifest 的 Source-Data commit。部署時另以 `--snapshot` 跑完整快照下載，經 `/source-data/` 傳輸 manifest 讀取原始鏡像分片。失敗即停止部署；手動回滾也須通過此檢查。
  - 檢查：`test/wp5-extension-compat.test.mjs`、`test/wp5-workflow.test.mjs`、`npm run verify:deploy-config`；整包重組 0。

## 整包路徑 `/source-data/` 的退場條件

- **C7-1** `/source-data/current.json` 保留來源 `data/current.json` 的原始 bytes；每版四類有 `<category>.manifest.json`；已發布版本的 `/source-data/` 資料應保持凍結。
  - 現況：既有發布規則要求凍結；建置與驗證程式未檢查跨發布版本是否保持凍結（`src/build/site-data.mjs:205`、`src/build/verify.mjs:37`）。
  - 檢查：僅人工檢查（核對 current、各版 manifest，並比較已發布版本歷次部署的資料 bytes）
- **C7-2** `/source-data/<version>/<category>.manifest.json` 包含 `transportSchemaVersion`（值為 `1.0.0`）、`representation`、`gameVersion`、`category`、`totalBytes`、`totalSha256`、`parts`；每個 part 包含 `index`、`path`、`offset`、`sizeBytes`、`sha256`。
  - 現況：符合；`src/build/transport.mjs:18`。
  - 檢查：`test/wp5-build.test.mjs` `InterT60_mixed_versions_preserve_transport_and_reject_corrupt_artifacts`；`test/syp391-transport.test.mjs` `UnitT30_transport_rejects_independent_corruptions`
- **C7-3** `SHARD_THRESHOLD` 為 524,288 bytes（512 KiB，等於 `MAX_EMITTED_FILE_BYTES`）。原始 JSON 不超過此值時，以原 JSON 作為唯一 part；超過此值時改以 `.part-NNNN.bin` 分片，非末片必須恰為 524,288 bytes，只有末片可較小且不得為空。讀取端（擴充功能 SYP-945 起的 loader）由 manifest 推導分片大小與片數，不寫死分片大小。使用端須依序重組原始 bytes 後才以 UTF-8 解碼，以處理跨片字元。此重組僅適用舊 `/source-data/`，不適用 C2-3 的 `/data/`。
  - 現況：符合；`src/build/transport.mjs:2`、`src/build/transport.mjs:13`、`src/build/transport.mjs:24`、`src/build/transport.mjs:28`、`src/build/transport.mjs:43`。（測試以小型注入閾值驗證區間與分片長度，另以預設 512 KiB 閾值驗證邊界與片數。）
  - 檢查：`test/syp391-transport.test.mjs` `UnitT10_transport_boundaries_and_default_constants`；`test/syp391-transport.test.mjs` `UnitT60_default_transport_uses_512KiB_shards`；`test/syp391-transport.test.mjs` `UnitT20_transport_preserves_bytes_and_is_deterministic`；`test/syp391-transport.test.mjs` `UnitT50_transport_rejects_empty_tail_even_when_all_other_checks_match`
- **C7-4** `/source-data/` 分片數最多 9999。
  - 現況：符合；建立時拒絕第 10000 片，驗證 manifest 時拒絕超過 9999 片（`src/build/transport.mjs:14`、`src/build/transport.mjs:24`）；建置、產物驗證、部署驗證與監控均呼叫（`src/build/site-data.mjs:210`、`src/build/verify.mjs:45`、`src/deploy/cloudflare.mjs:97`、`src/operations/monitor.mjs:161`）。
  - 檢查：僅人工檢查（目前沒有測試斷言 9999 邊界；程式於建置／驗證時拒絕）
- **C7-5** `MAX_OUTPUT_FILE_BYTES` 為 524,288 bytes（512 KiB，與 `SHARD_THRESHOLD` 相同），未宣告的檔案回傳 404。原始 JSON 不超過 `SHARD_THRESHOLD` 時，只提供原 JSON 作單一 part；超過時只提供 512 KiB 分片，原 JSON 回傳 404（transport 仍支援注入 `maxBytes` 大於 `threshold` 時同時提供分片與原 JSON，但預設值不使用）。目前技能（約 14 MB）、祝福（約 17 MB）與武器（約 28 MB）的原始 JSON 都只以分片提供。仍直接讀原 JSON 的舊擴充功能，以及寫死 20 MiB 分片的擴充功能 loader（SYP-945 之前的版本：非末片必須恰為 20 MiB、最多 2 片）都無法讀取 512 KiB 分片，必須在 Web 發布前先發布支援 manifest 推導分片大小的擴充功能版本，且使用者已更新。升級順序須人工核對。本條是單一分類大小門檻，與 C5-6 的部署世代保留保證，以及 SYP-808 的整條 `/source-data/` 路徑退場及等待期互相獨立；退場仍須符合 C7-8 至 C7-10 的前提。
  - 現況：符合；`src/build/transport.mjs:3`、`src/build/transport.mjs:11`、`src/static/verify.mjs:403`、`src/deploy/cloudflare.mjs:110`、`src/deploy/cloudflare.mjs:118`。（容量區間以小型注入閾值與預設 512 KiB 閾值驗證。）
  - 檢查：`test/syp391-transport.test.mjs` `UnitT10_transport_boundaries_and_default_constants`；`test/wp5-deploy.test.mjs` `InterT30_deploy_requires_oversized_legacy_URL_to_be_404`；`test/wp5-build.test.mjs` `InterT70_transport_HTTP_GET_and_HEAD_headers_and_missing_files`（測試／驗證對應門檻與 HTTP／檔案行為；擴充功能升級先於 Web 發布須人工核對）
- **C7-6** `MAX_SOURCE_CATEGORY_BYTES` 為 33,554,432 bytes，`MAX_SOURCE_VERSION_BYTES` 為 67,108,864 bytes（四類與 current.json 合計）；任一上限超限時建置失敗。
  - 現況：符合；`src/build/transport.mjs:5`、`src/build/site-data.mjs:123`。
  - 檢查：`test/syp391-transport.test.mjs` `UnitT10_transport_boundaries_and_default_constants`；`test/wp5-site-data.test.mjs` `UnitT08_source_capacity_boundaries`
- **C7-7** `/source-data/` JSON 使用 `application/json; charset=utf-8`，bin 使用 `application/octet-stream`；CORS 允許 `*` 與 `GET, HEAD`；版本路徑為 `public, max-age=31536000, immutable`，current 為 `no-cache, must-revalidate`。
  - 現況：符合；`src/build/headers.mjs:5`、`src/build/headers.mjs:6`、`src/build/headers.mjs:7`、`scripts/serve.mjs:9`、`scripts/serve.mjs:10`。
  - 檢查：`test/wp5-build.test.mjs` `InterT50_source_transport_closure_and_headers`；`test/wp5-build.test.mjs` `InterT70_transport_HTTP_GET_and_HEAD_headers_and_missing_files`；`test/wp5-deploy.test.mjs` `InterT40_deploy_preserves_CORS_and_cache_validation`（current 的 must-revalidate 未由測試斷言）
- **C7-8** 只有 README 所述擴充功能、部署驗證及營運監控等目前所有使用者都不再讀 `/source-data/` 後，才能移除該路徑。
  - 現況：尚未符合；`README.md:97`、`src/deploy/cloudflare.mjs:99`、`src/operations/monitor.mjs:150`。
  - 檢查：待 SYP-808 落地
- **C7-9** `/source-data/` 的退場等待期長度待使用者決定（SYP-808）。
  - 現況：尚未決定；目前仍有使用者（`src/operations/monitor.mjs:150`）。
  - 檢查：待 SYP-808 落地

- **C7-10** `/source-data/current.json` 只為已安裝的舊版擴充功能保留，於等待期後由 SYP-808 移除。
  - 現況：尚未符合；部署驗證與營運監控目前仍讀取該路徑（`src/deploy/cloudflare.mjs:99`、`src/operations/monitor.mjs:150`）。
  - 檢查：待 SYP-808 落地

### 變更紀錄

2026-12-04 SYP-809 草稿

2026-12-04 併入 SYP-805 留言 13859 的決定

2026-12-04 依 SYP-805 查證結果定案索引欄位（不含別名）與術語檔

2026-12-04 處理第二層 review 第 1 輪

2026-12-05 依 SYP-809 #13984 修訂正式站 revision 保證與固定版單筆 404 行為

2026-12-05 依 SYP-809 fix7 補充分檔相容門檻、revision 範圍及檢查覆蓋
