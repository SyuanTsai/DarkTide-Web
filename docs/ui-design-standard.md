# Web UI 設計標準（V7）

## 定位
Darktide 社群繁體中文遊戲百科。採 Grimdark Gothic Industrial Game Encyclopedia：灰黑、槍鐵、骨白、少量冷青，環境中的暗紅。不是 Tactical UI、軍事儀表板、復古終端、雷達或遊戲介面的複製品。以使用者核准的 V7 Prototype 為基準；資料清楚、圖片可辨識優先於裝飾。

## 實作契約
- `web/ui-tokens.css` 是語意色彩、共用圓角與內容寬度的來源；頁面不得為相同用途引入新色碼。共用元件使用 `web/style.css`。圖片背景使用 art、art-raised、art-border；文字使用 text、muted；連結與焦點 accent/focus；主要操作使用中性骨白 action/action-text，不用紅色主按鈕。警告、錯誤、天賦類型保留語意色彩，不拿來替代選中狀態。焦點必須可見。
- 原始武器、天賦、祝福素材不得刪除、重畫、換成假圖或修改來源 bytes。依既有資料契約取得圖示；保留署名及明示通用 fallback。武器透明邊緣以 slate 圖片框、1.72:1 顯示區及 CSS brightness(1.5) contrast(1.13) saturate(1.05) 增強；桌面 thumbnail 135px，手機 112px，卡片最大 330px。技能樹節點維持既有幾何與分類色彩。針對不同來源寬高比人工確認沒有裁切有效圖像。不得將金色描邊直接改成新的圖案。
- 使用一致的卡片、按鈕、版本選單、圖示框、清楚的標題階層。手機 390px、平板 768px、桌面 1440px，無橫向頁面溢出；保留必要的可捲動容器。保留鍵盤焦點及 reduced-motion 行為。一般文字 4.5:1、焦點 3:1 最低對比。
- 保留路由、版本 query、搜尋/篩選、資料契約、歷史資料唯讀、既有圖示請求 lazy/loading 流程。禁止 UI PR 改動 Source-Data、翻譯、資料計算或加入假資料。

## 素材來源與審核
- 既有武器與技能圖示：依目前專案核准的 Games Lantern 來源與現有署名契約。
- 首頁環境：V4–V7 Prototype 原創非特定遊戲環境圖（縮小最佳化為 WebP），CSS data URL 自包含以相容現有內容雜湊資產流程。不作遊戲官方素材宣稱。
- 待核對正式公開使用權的原始發行商品牌圖：原始 icon https://shared.fastly.steamstatic.com/community_assets/images/apps/1361210/c4e0990ff034cf6c48fb96649229e6362b866629.jpg （32×32）；原始 logo https://shared.fastly.steamstatic.com/community_assets/images/apps/1361210/c6ad85a382123df028437790eb2a16ae9337e33b.jpg （184×69）。獲得公開展示許可後才納入正式 Web，使用原始、未改動檔案與中性外框，保留來源記錄；不得使用自製仿冒 Logo 或其他遊戲圖示。在確認前使用文字品牌識別。

## 每次 UI 更新流程（含 AI）
1. **Baseline**：固定來源 commit、測試資料、受影響路由，保存 390/768/1440px 變更前畫面。
2. **Frontend Design**：對照 V7 與 tokens，提出必要的元件／版式改動。重大方向改動需 owner 核准。
3. **UI/UX Pro Max**：檢查資料階層、密度、導覽、鍵盤及行動版；逐一列頁面與行為驗收條件。
4. **Implement**：獨立分支；使用共用渲染器與來源圖示；不變動資料契約。不依賴外部技能執行環境；上述流程契約在專案內持續生效。
5. **Impeccable**：實際渲染、逐頁檢視；最多三輪修正，未達標項列為 blocker。
6. **Gate**：npm ci、npm test、npm run build:fixture、npm run smoke:browser。自動檢查 tokens 對比、首頁 responsive 與武器框尺寸；沿用資料完整性與路由煙霧測試。人工補充各頁變更前後截圖、圖片實際載入及有效輪廓、鍵盤操作、窄視窗、歷史路徑；不得用像素差取代美感審查。
7. **Release**：PR 描述附 scope、來源、截圖、測試、已知缺口與回復方式。維持 draft 直到驗收；不得為 UI PR 自動部署 production；使用現有正式部署流程。不需改動資料版本。

## 全站升級追蹤
- 第一階段：共用色彩、主要框架、首頁、武器／技能／祝福圖片框、既有頁面共用樣式、測試與規則。
- 第二階段：逐路由核對武器清單與詳情、天賦樹、技能、祝福、術語、遊戲更新、公告、歷史與錯誤狀態；用既有來源圖片完成首頁分類（僅在不新增不必要的資料請求的條件下）；核對品牌圖權利並整合。逐頁瀏覽器驗收後才能 ready for review。
- 每次 review 對照 V7 視覺基準與功能回歸，不得將通過自動化測試直接視為美感驗收。
