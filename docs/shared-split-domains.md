# Split weapon and blessing domains

## 正式站的 Source-Data 武器系列

正式站的新 Source-Data 修訂使用 manifest `3.1.0`。每次發布包含一份 `domains/weapons-index.json` 和每個系列一份 `weapon-family`。系列 ID 只移除既有型號 ID 尾端的 `_p<數字>`。索引保留所有型號、mark 識別碼及列表分類，並將每個 mark 指向所屬系列檔。列表請求武器索引和圖示資料。型號與 mark 頁另外請求所屬系列檔及祝福索引。

原始 `/source-data/` 傳輸與 W01 預覽契約沿用現行格式。正式外掛透過原始傳輸讀取武器，並以 `3.1.0` manifest 讀取技能。回復時以同一份 Source-Data commit 重新部署先前驗證過的網站版本。

## W-era shared releases

Shared releases may use either the historical four-core-domain layout or the split layout. A manifest must never mix the two layouts.

The split layout declares the `split-weapon-blessing-domains-v1` compatibility feature and contains:

- `domains/weapons-index.json` (`weapons-index`), with no dependencies.
- `domains/weapons/<familyId>.json` (`weapon-family`), depending only on `domains/weapons-index.json`.
- `domains/blessings-index.json` (`blessings-index`), with no dependencies.
- `domains/blessings/<slug>.json` (`blessing`), depending only on `domains/blessings-index.json`.
- The unchanged `skills` and `terms` domains and any existing optional domains.

`familyId` is the Source weapon payload's exact family ID. A blessing slug removes a leading `darktide:blessing:` and replaces every character outside `[A-Za-z0-9._-]` with `-`; slug collisions fail the build. Manifest rows are sorted by UTF-8 path.

List indexes contain the main Source records, release-compatibility records, and the minimum reviewed Web presentation needed for the list. Detail shards contain the complete typed Source and Web closure for that family or blessing.

## Browser loading

| Route | Files |
| --- | --- |
| Weapon list | weapons index |
| Weapon family or mark | weapons index, one family shard, blessings index |
| Blessing list | blessings index |
| Blessing detail | blessings index, one blessing shard, weapons index |
| Skills (W-era shared release) | skills and terms |
| Skills list or tree (Source-Data) | skills index, terms, term-rules, skill-presentation |
| Skill detail (Source-Data) | skills index, terms, term-rules, skill-presentation, one skill shard |

Every domain file remains limited to 16 MiB. W-era shared releases also limit each selected route to 24 MiB, including its manifest bytes. Historical legacy manifests keep their existing loading and rendering behavior.

The blessing index keeps every tier option in its original position but projects non-list tiers to their tier number. For each list tier it retains only the full zh-TW official reference, keeping other locale entries as positional projections; detail shards retain the full presentations.

Index files carry presentation review rows only for projected fields.
