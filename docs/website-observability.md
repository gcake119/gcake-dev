# 網站流量與搜尋分析

公開站的自訂網址改為 https://blog.gcake119.com/，由 GitHub Actions 部署至 GitHub Pages。換址候選及發布邊界見 `docs/editorial-release-operations.md`。

## Cloudflare Web Analytics

使用 Cloudflare 官方提供的 module Beacon。共用 Layout 引入 WebAnalytics，所有公開閱讀頁面均有相同入口，包含本地 Markdown 文章與匯入的 iThome 系列。

兩支正式 Pages 建置流程設定 WEBSITE_ANALYTICS_ENABLED=true，並讀取 GitHub repository variable CLOUDFLARE_WEB_ANALYTICS_TOKEN。只有明確啟用的 production build 才輸出入口；啟用但缺少有效 Token 時，建置會失敗且不輸出 Token 值。

即使把正式建置產物放在本機預覽，瀏覽器仍需同時符合 https://blog.gcake119.com 及其根路徑範圍，才會載入 Beacon。入口會檢查是否已有相同官方 script，以避免重複載入。一般 pnpm dev、pnpm build、pnpm preview 及 PR 檢查都不啟用正式量測。

Beacon Token 是供公開網頁辨識分析網站的值，不是 Cloudflare API Token。只將它存於 GitHub 建置變數與正式產出的 HTML；本文不列出實際值。帳號憑證與 API Token 不得用於這些設定。

在 Cloudflare Dashboard 選擇 Observability → 分析 → Web Analytics → gcake119.github.io，即可查看造訪與瀏覽次數、熱門路徑、來源、國家、裝置及瀏覽器。在 Page views 的 Hosts 報表確認 blog.gcake119.com 的瀏覽量，並選擇適當時間範圍。廣告阻擋工具會造成部分量測遺漏；資料不是完整伺服器存取紀錄。

官方設定方式：https://developers.cloudflare.com/web-analytics/get-started/

## Google Analytics 4

正式 Pages 建置透過 GitHub repository variable `GA4_MEASUREMENT_ID` 設定「雞蛋糕的開發筆記」網站串流。數值空白可停用。網站頁尾揭露量測用途並提供允許與撤回選項，只有正式網域上主動允許的瀏覽器會載入官方 Google 標記。這可避免測試預覽混入正式報表，並讓讀者自行選擇。GA4 串流啟用加強型評估，帳戶四項選用資料共用維持關閉。標記停用 Google Signals 與廣告個人化。

`pnpm test:observability` 驗證實際建置 HTML 的啟用、撤回、重新造訪、重複載入與站外預覽行為。正式部署後，從 Chrome 開啟部落格，於頁尾允許量測並重開一篇文章，再在 GA4 即時報表核對 `page_view` 與該頁標題。回復時將建置變數清空並重建 Pages。

## Google Search Console

新網域的網址前置字元（URL Prefix）資源使用 https://blog.gcake119.com/。將 Google 提供的 HTML meta content 值放入 GOOGLE_SITE_VERIFICATION repository variable。兩支正式建置流程均讀取此值。需要讓多個 Search Console 資源或帳號持續驗證時，以逗號分隔各個 content 值，並保留原值。共用 Layout 會為每個非空且不重複的值在 HTML head 輸出獨立標記，讓 Google 分別辨識。這些值是公開擁有權驗證證明，驗證後仍需保留。

正式 Sitemap：https://blog.gcake119.com/sitemap.xml。直接在 Search Console 的 Sitemap 頁提交此完整網址。

根目錄的 robots.txt 為 https://blog.gcake119.com/robots.txt，內含新網域的 Sitemap。

首頁、新文章及本地主要頁面的 canonical 指向 gcake-dev。匯入的 iThome 舊文章依既有來源歸屬，canonical 指向 https://gcake119.github.io/ithome-2026/，且不列入 gcake-dev Sitemap。這次不修改既有來源規則；若要遷移 canonical，需另外確認搜尋歸屬與原站處理方式。

在「成效／搜尋結果」查看 Google 搜尋點擊、曝光、點閱率、平均排名、查詢字詞及網頁；在「網址檢查」確認首頁與新文章的索引與 Google 選定 canonical。Sitemap 成功不代表所有網址已索引，流量資料與搜尋索引需要等待累積與處理。

官方驗證說明：https://support.google.com/webmasters/answer/9008080

## 驗證與發布

pnpm test:observability 會建置啟用／停用量測的真實 HTML，檢查全部產出閱讀頁面，並執行實際入口程式驗證正式 origin、路徑邊界、重複執行、Google 標記與無效 Token。測試僅使用固定假 Token，不呼叫第三方分析服務；臨時建置資料由測試 finally 區段清理。

部署前沿用 pnpm test、pnpm check、pnpm build:all、pnpm release:dry-run。正式流程原有 content:sync:ithome 負責還原完整系列快照，不將驗證時取得的 generated snapshot 納入這次修改。

部署後需分別記錄：Pages 成功部署版本、正式頁面實際載入 Beacon 與成功傳送、Cloudflare 收到測試流量、Google 擁有權驗證成功、Sitemap 接受狀態，以及網址索引狀態。不能用本機測試代替第三方驗收。

回復方式：移除正式建置的 WEBSITE_ANALYTICS_ENABLED=true 設定並重新部署，或回復這次隔離修改。維持已使用的 Google 驗證標記，避免意外喪失擁有權驗證。

## 2026-10-13 設定進度

- [PR #22](https://github.com/gcake119/gcake-dev/pull/22) 已合併；[正式 Pages 部署](https://github.com/gcake119/gcake-dev/actions/runs/38289819202) 成功，版本為 ffb058c4c89418b83591ea47634ec03d9fb89033。
- pnpm test、pnpm check、pnpm build:all、pnpm release:dry-run 均通過，兩項必要 PR CI 也通過。
- 正式首頁、新文章與舊系列文章均只載入一個官方 Beacon；腳本回傳 200，量測回傳端點成功回應 204。Cloudflare Dashboard 已觀察到 6 次測試瀏覽，包含首頁（3 次）、新文章（2 次）與舊系列 Day 30（1 次）。這些是設定驗證流量，不代表一般讀者人數。
- Google URL Prefix 資源已透過 HTML 標記完成擁有權驗證；公開驗證值使用 repository variable，本文不記錄實際值。
- Sitemap 已提交，報表仍顯示「無法擷取」。公開 XML 回傳 200、格式有效、含 10 個正式網址；Google 即時測試也已確認允許檢索且擷取成功。依成功擷取證據重提同一網址一次後仍待報表更新，不能宣稱 Sitemap 處理成功。
- 首頁與新文章的 Google 索引查詢目前均為「Google 無法辨識的網址／未編入索引」。兩個網址的即時測試均已確認可編入索引、擷取成功且宣告 canonical 為各自的 gcake-dev 正式網址；Google 所選 canonical 尚待建立索引後判定。
- 搜尋成效與索引報表目前顯示資料處理中。Google 官方說明指出，Sitemap 擷取失敗後會在數日內重試；待狀態改為成功再關閉最後的驗收項目，不持續重複提交。

Sitemap 狀態說明與診斷流程：https://support.google.com/webmasters/answer/7451001

詳細進度以 openspec/changes/add-website-observability/tasks.md 為準；尚未達成的第三方結果保持未完成。
