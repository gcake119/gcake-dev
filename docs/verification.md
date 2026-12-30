# GK v1.0 本機驗證與接手
## 先辨認版本與資料範圍

這是獨立工程保存版。原工程版與營運主線從共同祖先分開，不能把保存版直接合併或部署到營運站。全域 GK 由使用者的開發環境提供。依核准保存提交核對檔案樹、[舊址對照](path-map.json)、[決策](decisions/index.md)與受影響的規格、情境和任務。原 2026 年 12 月 27 日遷移紀錄仍用於原工作區。

| 要查的資料 | 取用方法 | 不符合時 |
|---|---|---|
| 本版 493 筆 | 對照表的值是以專案根目錄起算的新址。先查本版實際檔案。 | 缺檔、重複、對照被改或指錯就停相依工作。 |
| 歷史 40 筆 | 新址不在本版。另取公開主線歷史，從下列固定提交查對照表的舊址。含七組 29 份提案、設計、規格及任務，另含 5 份中繼檔、4 份驗證文件和 2 份搜尋紀錄。 | 只供查證，不能把舊版當工作區同版。取不到就停相關判定。 |
| 庫外 1,052 筆及內部維運原件 | 未列入公開對照。查原工作區管理者持有的完整遷移清冊、原始版本及核准範圍，按版本、用途和摘要逐件核對。 | 既有失敗繼續保留。授權、清冊、同版原件或收據不足即停止該項，不補造、不重送。 |

公開對照共 533 筆。先取得受審提交識別碼，核對工作副本與該提交的對照表完全一致，再分類核實上述數量。不能只看總數。單分支或淺層取回可能缺主線歷史。經允許讀取原公開庫後，另取完整 main 歷史，在不切換工作分支的情況下，用下列唯讀命令確認版本。缺少原提交時請管理者提供受控副本，不用當前 main 取代。

```sh
git cat-file -t 1f2c1f06875ad5781703a9d73e54a34bd0a5e787
git cat-file -t 843e6c1072644c5be03496df8f62677449b8e74c
```

本版不含舊工程分支獨有的提交歷史。下文提到的本機前測、交接用工具、平台紀錄及歷史驗收都不代表本版通過。原始證據保留在各自版本，缺件不妨礙無關的日常開發。舊工具僅供追溯，不重新啟動。

## 必要驗證

公開對照變更時，先以原核准版本核實每筆舊址、新址及歸屬。情境如下。

- 同版取回且本版檔案齊備時，可依現行規格進行日常開發。另需舊版紀錄時，應能從指定主線版本逐筆查回 40 件，不能直接沿用其驗收。
- 對照遺漏、換址錯誤、數量相同但內容被替換，或工作副本缺少本版檔案時，停止相依工作，保留差異。
- 只有保存分支或舊版不可取時，停止依賴舊版的判斷。缺少庫外原件時，即使其他檢查成功也不認列該批驗收。

使用 Node 22、專案鎖定的 pnpm 及原鎖檔。先在隔離副本安裝依賴，依下列工程範圍執行測試、型別檢查、建置及各變更的必跑項。全站及工作區建置入口是 `pnpm build:all`。本機驗證使用替身與合成資料，不連正式服務。整批責任、驗收條件和指定人審不變。
每次變更先查原需求、失敗與邊界情境、任務、必要測試和人審，再比對實際差異與原始結果。保存所有警告、失敗及未完成項。影響整批時查完整範圍，獨立覆核高風險變更。遷移不新增產品驗收或對外授權。
- 內容作業沿用 [發布手冊](distribution-scripted-runbook.md)、AGENTS.md 及 [決策索引](decisions/index.md)。文章、RSS、正式 runtime、排程、通知、D1 與歷史帳本不隨遷移調整。狀態不明不補寄。
- 工程工作依 docs/specs、docs/changes 與各變更原驗收入口。依影響範圍執行原有 `pnpm test`、`pnpm check`、建置及專項驗證，保留 CI、平台及人工責任。[文章探索](article-discovery-runbook.md)的 test/discovery/spec-scenarios.json 是歷史快照，66 筆舊來源依對照表讀取。58 筆摘要與現行版有差異，不能沿用為新版驗收。

舊情境中 65 段仍可逐字對應。剩餘一段「Provider reset has not been confirmed」以[讀者搜尋規格](changes/build-article-discovery-knowledge/specs/reader-search/spec.md)及 [ADR-001 第四項](decisions/ADR-001-cloudflare-semantic-search.md)為準。保留舊快照。核對換日行為時，在既有搜尋工作區測試中查[跨日案例](../test/discovery/cloud-runtime.acceptance.test.ts)，分別驗證台灣午夜、UTC 換日、同日重試與授權失效時的額度及關鍵字備援。

[早期驗收表](changes/build-article-discovery-knowledge/acceptance-map.md)的 55 項與後來快照的 66 項各有版本範圍。對照 d651cab 至 0b60f766，三份有效規格共 88 項。[文章關聯](changes/build-article-discovery-knowledge/specs/automatic-article-connections/spec.md)維持 8 項，[公開知識庫](changes/build-article-discovery-knowledge/specs/public-article-knowledge/spec.md)由 16 增至 25，[讀者搜尋](changes/build-article-discovery-knowledge/specs/reader-search/spec.md)由 42 增至 55。58 筆引用的差異來自後兩份檔案的整檔摘要，不能當作 58 項行為改變。比對時另查新增的維護與同步 9 項、啟用與額度 3 項、診斷 4 項及來源核對 6 項。沿用舊情境文字時也要核對現行啟用條件和時限。這些是規格數量，不能據此判定測試通過。

[搜尋任務 16.1](changes/build-article-discovery-knowledge/tasks.md)另列查詢途中停用與正常完成兩種情境。讀者搜尋增至 57 項，三份合計 90 項。跨日額度與兩種情境須依同版程式和測試核對，舊快照及含在途差異的結果不可替代。

### 從 Git 找回七組變更

從本分支取回後，若 [路徑對照](path-map.json) 列出新址但 Git 未包含該檔，先按工作版本核對。下列七組的提案、設計、規格及任務共 29 件，可從另行取得的主線交接版 `1f2c1f06875ad5781703a9d73e54a34bd0a5e787` 讀取。這是另一條提交歷史，不能把它的功能、勾選或核准直接套到本分支。

在專案根目錄將下例的目錄名換成表中名稱。先用 `git ls-tree -r --name-only 1f2c1f0 -- openspec/changes/add-admin-readonly-agent/` 查檔名，再用 `git show 1f2c1f0:openspec/changes/add-admin-readonly-agent/tasks.md` 讀取對應檔。決策另查同版 `docs/decisions/index.md`。舊址只供查證。

| 變更目錄 | 與原遷移工作區的差異及停止條件 |
|---|---|
| add-admin-readonly-agent | 交接版設計多一段主線整合與驗證結果。不得外推到本機在途後台。 |
| add-cloud-index-alerts | 交接版 4.2～4.4 未勾，工作區已勾。查當時部署及兩輪自然執行證據再判讀。 |
| add-readonly-index-status | 提案差空行。交接版 4.2、4.3 未勾，工作區已勾。保留自然監測、新文與人工驗收的個別限制。 |
| automate-substack-confirmed-first-schedules | 兩版 3.2 未勾。設計與規格差異見下方首次排程段落，必須保留交接版多出的兩個情境。 |
| fix-draft-round-timeout-classification | 交接版 1.1、1.2、2.1 未勾，工作區已勾。分別查逾時責任、完整驗證與合併紀錄。 |
| fix-editorial-search-endpoint | 交接版 2.1、2.2 未勾，工作區已勾。分開核對合併及公開端點結果。 |
| repair-immediate-substack-notifications | 四件相同。五項勾選僅供歷史追溯，不得重送通知或沿用單次授權。 |

原遷移清冊的工作區版本與交接版有 21 件相同、8 件不同。若缺固定提交，或需要工作區特有的證據，請向技術部落格工作區管理者取得同版來源及清冊，依新址逐件核對摘要與存取範圍。缺原件或版本不符，停止相依操作。不可整批還原、補勾、重啟排程或將驗收回執、通知截圖與舊工具中繼檔當成日常開發輸入。

### 本機系列的公開完結判定

[系列完結規格](specs/series-public-completion/spec.md)依原遷移清冊收錄，供新工作區判讀完稿、公開時間、暫停及各閱讀頁的一致性。兩項需求與九個情境逐段對應 `843e6c1072644c5be03496df8f62677449b8e74c` 的 `openspec/changes/derive-series-public-completion/specs/series-public-completion/spec.md`。該版是另一條提交歷史，收錄規格不代表目前分支已整合實作。規格內的追溯註記包含同時期其他工作，不按清單整批併入。

- 在持有原提交的本機庫以 `git show 843e6c1:openspec/changes/derive-series-public-completion/verification.md` 查原驗證，再查同目錄的提案、設計與任務。原提交任務 5.1 未勾，封存時才記錄十項完成。保留未公開篇目誤判、舊工作區 ready 篇目造成的 content:validate 失敗、發布演練資料及首次 npm 啟動失敗。原版的後續結果不代替目前版本驗收。
- 本版不含系列完結畫面測試。該測試可從上述系列版或主線交接版查閱，須在具有相應實作的同版副本驗證。核對 `src/lib/content/publication.test.ts` 與 `test/series-completion.rendered.test.ts` 時，先比對受測版本與六篇測試資料，依實際公開狀態明確設定 `SERIES_EXPECT_COMPLETED=true` 或 `false`。原提交未指定時預期完結，遷移工作區未提交的畫面測試則預期未完結。不得用預設值推論發布狀態。此處不適用下方的外部匯入系列快照。
- 需要封存後的任務、匿名頁面核對及原始紀錄時，向技術部落格工作區管理者核對同版 `docs/archive/2026-11-03-derive-series-public-completion/`，依對照表和原遷移清冊確認版本。缺原件即停止相依判定。匿名頁面結果不證明人工視覺或訂閱者實收，亦不授權發布或通知。

### 舊文章改期後如何確認儲存結果

「套用到文章」只會改動編輯中的草稿。依[交接手冊](personal-site-handoff.md)核對時區，再依[編輯規格](specs/focused-admin-workflows/spec.md)分開確認儲存與公開結果。

- 儲存成功後，核對同一篇文章讀回的版本、正文及完整的 `publishedAt`。日期與時間欄位只顯示到分鐘，無法看出秒數是否改變。若版本或時刻不符，保留原排程，先查明差異。
- 若儲存時發現已有新版，確認編輯中的內容仍在，畫面提供處理選項，且沒有顯示儲存成功。先保留草稿，再與新版比對，避免覆蓋他人的修改。

第 432、439 輪以合成稿和模擬回應核對三版隔離候選的儲存請求、讀回與衝突提示。依[跨日案例](personal-site-handoff.md)分別核對原樣套用與明確改期，避免只看分鐘而漏掉秒數變動。實際寫入、排程及公開狀態仍須各自查證。

### 技術刊草稿的身分核對

移交前依[草稿同步規格](specs/unattended-substack-drafts/spec.md)核對刊物、原文章編號與網址。缺少編號，又發現同名稿的網址不同時，先保留原稿，交由本人確認對應關係。不能只靠標題認領，也不能因找不到原網址就另建一篇。

本機修正後，[草稿同步](../scripts/publishing/substack-draft-sync.ts)在沒有原編號、查無相同網址末段，且完整查詢結果中有標題完全相同的稿件時，會先停下來請本人確認，避免換址後重建一篇。[合成測試](../scripts/publishing/distribution-draft-sync.test.ts)涵蓋同名同文、同名異文及標題不同的情況。確認前即使原文改了標題，後續自動同步也會保留待核狀態。若首次查詢結果未列出舊稿，這項檢查就無法辨識。

修正前的歷史工程版 與交接版 `1f2c1f0` 的合成測試中，模擬允許新建時，兩版即使找到同名同文的舊稿，仍會另建並把新稿標為驗證通過。關閉新建時，兩版都停下待核。請保留[原有的新建限制](substack-draft-sync-api.md)。錯誤刊物網址會在查稿前遭拒，公開頁也會核對刊物編號。這兩項都無法證明登入後已選對刊物。

### 技術刊首次排程已送出但未收到回覆

核對交接版時，請用 `git show 1f2c1f0:openspec/changes/automate-substack-confirmed-first-schedules/specs/automatic-substack-first-schedules/spec.md` 讀取該版原件。[舊址對照](path-map.json)指向的本機檔案在本次核對時與 `b01a7f7` 相同，缺少交接版末尾兩個情境。只看本機檔會漏查逾時或無法讀取協調紀錄時，是否等到舊程序結束才交出寫入權。另一項是平台改寫圖片網址後，仍須核對原圖位元組、替代文字與其餘內容，圖片遭修改或證據不足就要阻擋操作。原件缺失或版本不符時停止該項核對。這兩項規格不代表已驗收或已啟用排程。

看到 `not_armed` 時，先查同一筆紀錄是否仍有排程意圖（`intent.action = arm`）或待對帳狀態（`reconciliation_required`）。本機可能還沒收到確認，平台卻已排定。保留原紀錄，依[交接手冊](personal-site-handoff.md)核對原刊、文章編號、定稿版本、時段及時區。結果不明就停止，不重排、不補寄。另有前景操作授權時，才可按原編號對帳。

第 392 輪合成驗證中，交接版 `1f2c1f0` 重啟後要求人工對帳，沒有再呼叫平台。歷史工程版 只驗證能讀回同一筆未決紀錄。另在交接版副本模擬平台已排定且內容與時段相符，查詢一次即結清，沒有重送。未驗正式資料庫、實際寄送或收件。

**紀錄版號增加，仍可能要對帳。** 第 394 輪在同一交接版分別模擬時段不符、正文不符，兩次都收到 `SUBSTACK_SCHEDULE_RECONCILIATION_REQUIRED`，紀錄都從第 9 版變成第 10 版，和上一段成功對帳時的版號相同。請按原文章編號，把平台讀回的時段、時區和正文分別與核准資料比對，記下差異及去識別證據。無法判斷時，原因列為未知，保留未決紀錄。

### 搜尋同步的三個版本

核對 `fix-discovery-corpus-identity` 時，先選定受測版本。以下三組都保留原始結果。第一組從本庫讀取，第二組依原遷移清冊查工作區，第三組依上方的 Git 取回方式讀舊址。

| 來源 | 規格情境 | 已勾／未勾任務 |
|---|---:|---:|
| 保存版所依據的工程規格 | 32 | 11／3 |
| 原遷移工作區 | 39 | 16／2 |
| 交接版 `1f2c1f0` | 39 | 21／2 |

工作區的提案、設計與規格與交接版相同，任務及 production-handoff.md 不同。後兩版都保留 4.2 自然排程及 4.3 人工相關性等驗收。本分支另有 4.1 未勾。核對差異同步時須查交接版的 5.2 及後續任務，不能只看相同情境數。查架構時同時比對該版的 `docs/decisions/ADR-001-cloudflare-semantic-search.md` 和決策索引，不覆寫工作區版本。

此組涉及的架構、診斷、部署與復原證據分別保留在原工作區及舊版。交接版即使有同名檔案也須核對內容。特定批次缺清冊、原件、授權或驗證紀錄時停止，不能借用其他批次或呼叫服務補證。

### 搜尋同步中斷後的核對

按[原復原規格](changes/fix-discovery-corpus-identity/specs/stable-discovery-synchronization/spec.md)核對推論結果。若結果不明，保留預留額度，不自動重算。若已保存且確認相容，沿用原結果重送並完整讀回。若還原後待處理清單是空的，不能只靠這一點認定前次沒有執行。請對照同批預留、執行與讀回紀錄。查不清時依[同步手冊](article-discovery-runbook.md)維持關鍵字搜尋，不補回已用額度。

相較於本分支已提交的版本，原遷移工作區與交接版都有差異同步任務 5.2，交接版 1f2c1f0 另有 6.1～6.5（以該版 `openspec/changes/fix-discovery-corpus-identity/tasks.md` 查證）。保存版 的[同名任務表](changes/fix-discovery-corpus-identity/tasks.md)未含這項，工作區另有未提交差異。核對交接版時，請查切換當下的完整清冊。即使段落總數相同，也要逐筆核對段落、文章、修訂、內容摘要、模型設定、儲存區與檢索資料摘要，確認沒有多餘的自有項目或未結工作。隔離前測中，初查後替換一筆，筆數不變仍可能誤切換。證據不足時保留當期關鍵字搜尋。兩版仍須依各自任務 4.2 及 4.3 核對自然排程、全量讀回、實際查詢與人審。

歷史合成演練曾在待處理紀錄缺失且舊結果無法讀取時重算並重送，完整還原後只重送。保留這項風險，未驗證真實平台或扣費。

### 鐵人賽完結快照的還原來源

先確認程式版本，再核對[還原命令](../scripts/external/restore-completed-ithome-2026.ts)與[同版測試](../scripts/external/completed-restoration.test.ts)。`0b60f766` 讀取 `gcake119.github.io/gcake-dev/ithome-snapshot.json`，交接版 `1f2c1f0` 讀取 `blog.gcake119.com/ithome-snapshot.json`。本機連結顯示目前工作區，另一版依[交接手冊](personal-site-handoff.md)的版本說明讀回。兩者都須按獨立清冊核對版本及 30 篇的日次、短名與原文 SHA-256。快照位置和文章原始出處分開核對，不能以清單順序代替日次。

第 79 輪離線測試中，每版各模擬九種失敗。每次取件替身都只收到一次該版預期的網址，合成舊檔未變。這次只驗合成資料與記憶體還原，未驗網址可用性、成功替換或實站復原。

還原失敗時，測試要在捕捉錯誤後另核唯一的取件網址。原本在模擬取件時直接比對，網址錯誤也會被當成預期的還原失敗。第 80 輪交叉配對兩版的七種失敗輸入，修正前漏掉 14 次網址錯配，修正後全數辨識，同版 14 次仍符合。只將對應舊網址的測試修正套用到本機，交接版須另核。當時只驗失敗案例的迴圈，整份測試的補驗見下段。

以 30 篇合成文章在隔離副本執行 `node --import tsx --test scripts/external/completed-restoration.test.ts`，核對取件來源、完整快照取代舊檔、失敗時原檔不變，以及不完整快照的拒絕原因。不可由此推定實站已還原。

**驗收完結快照時，分開核對原文與讀者看到的列表。** 依[還原規格](changes/restore-pages-scheduled-deployment/specs/pages-scheduled-deployment/spec.md)，先用獨立清冊核版本及原文。原文包含首發日期，清冊沒有固定同時發表的兩篇誰排在前面。以舊版提交、本機工作樹、交接提交各做兩次合成還原，沿用改動前已固定的合成清冊，另開程序讀回新檔，30 篇的日期與網址均符合各版預期。只更改一篇日期及隨附摘要時，六次都在寫入前停止。這次未替換舊檔，收尾只確認暫存路徑已不存在。

**只適用於已完結的 30 篇還原。** 依第 191 輪決定，還原時先核對獨立清冊與原文，再查原稿寫的年月日。日期解析可能把平年 2 月 29 日轉成 3 月 1 日，先換成 UTC 也可能讓合法日期跨日。發現不存在的日期時，整批在替換快照和建置前停止，保留原檔。依錯誤中的文章代號更正來源後，再核版本、逐篇摘要與日期。收集與離線續用維持原行為。

第 387～388 輪以[還原測試](../scripts/external/completed-restoration.test.ts)及同步原測核對合成資料。原版漏判 12 項錯日，獨審另發現明示 YAML 時間型別的錯日仍會進位。保留原始日期文字後，33 項通過，含四位數年份的數字日期、英文月份、引號、明示型別與跨日偏移。交接網址另驗還原 28 項，未操作實站。

第 449 輪後核定，還原固定版 `bad9d573e90b` 時，另依來源同版 `ithome.config.json` 與 `scripts/ithome/prepare.mjs` 逐篇按日次比對。第 1～30 日為 2026-09-09 至 2026-10-08，僅記到日。接受相符的頂層 `publishDate` 日期（YYYY-MM-DD，可加單、雙引號），不推定午夜或時區。即使清冊和文章相符，日期不同或不能確認也須保留舊檔，依文章代號和預期日期交本人確認。清冊雜湊仍須逐篇相符，不改寫原文、日期或順序。其他版本沿用原有日期檢查。換址另依核定規則，雙方都有可比的時間與時區時按實際時刻比較，格式差異不影響判斷。

第 450 輪以合成清冊及 30 篇合成短文重現 4 項漏判，原因是只核對日期是否存在，未對照日次。補上比對後，還原與同步合計 41 項通過，含逆序清單、引號差異及日期無法判定時保留原檔。未執行實際還原或換址。

核對個站首頁的首發日期時，請先看原文中的日期，再比對訂閱摘要（RSS）。獨立清冊能確認原文沒變，不能保證日期存在。第 114 輪合成測試把平年錯日 `2026-02-29` 固定在清冊對應的原文內，收集、離線續用與定版還原都接受了它。第 113 輪另測輸出時，這一天已變成 3 月 1 日，單看 RSS 無法辨認原始錯誤。兩次都未讀取實際文章或操作站點。

[建置順序測試](../test/pages-scheduled-deployment.test.ts)核對一般 Pages 與編輯發布流程中，還原命令排在單行的 `pnpm build` 之前。它沒有檢查每個步驟的執行條件。交接版 `1f2c1f0` 的 `.github/workflows/deploy-pages.yml` 在一次性換址（`republish-blog-domain`）時跳過這個還原步驟，改在 `published-blog` 內建置兩次。兩次建置都在同一段指令內，這項測試無法證明換址產物齊備。

換址用的 RSS 驗證工具只在另存的交接版本，保存版及已核主線不含該工具。先向管理者取得相符的工具與核准清冊。兩站必須使用相同文章版 `843e6c1` 和原發布時點，按[交接手冊](personal-site-handoff.md)逐項驗證。

1. 先用獨立清冊核對兩份快照。合成案例把兩份快照中同一篇的首發時間都改晚一小時，原工具和第 405 輪隔離修訂都沒發現。
2. 再逐篇比對新舊 RSS 的標題、正式連結、文章識別碼（GUID）、首發時間及順序。原工具會漏掉同站錯連、識別碼或時間改動及兩筆對調。第 404 輪只取前 18 天的合成資料，把第 18 篇連結誤填為第 17 篇，個站依同址更正規則合併兩筆。首頁仍有五列，第一列卻顯示第 18 篇的標題，配上第 17 篇的網址和日期。

第 405 輪的隔離修訂能辨識單側差異。第 428 輪發現它會把同一時刻的不同寫法判成改期。第 457 輪記錄交接版副本的修正結果，第 458 輪記錄獨立審查通過。擴充後 13 項測試與 11 組合成命令列比對均符合預期。核對到秒且時區明確的 RSS 時，換算後同一時刻可接受，差一秒、日期不存在、無法確認時區或秒數、同時發表的文章換序，都須停止換址。實際改期須交本人確認。兩份快照一起改錯仍可能通過，須回到第一步。若原文精確到毫秒，另查原始時間和順序，避免影響個站首頁第五名。

交接手冊另有舊域（`0b60f766` 加當時工作差異）與新域（`1f2c1f0`）本機 RSS 各 38 篇逐篇比對相符的紀錄。這組歷史樣本與下列指定版建置分開留存。

早期雙站離線建置只證明該批文章及工具的結果，未取得同版的驗證材料時不得據此切換、停站或推論實收。

**文末導覽要配對版本。** `843e6c1` 的兩項渲染測試一過一敗。分享測試仍要求第 4 篇沒有下一篇，與已完結的 6 篇清冊不符。後續不同版本曾逐篇驗證兩域的上一篇、下一篇和總覽，不能抵銷原失敗。

### 舊版 GitHub Pages 的文末導覽驗證

限 `https://gcake119.github.io/gcake-dev`。以同一份來源與清冊完成既有建置後，在專案根目錄執行 `node --import tsx --test test/article-sharing.rendered.test.ts`。這是建置後的專項檢查，與建置前的 `test:public` 分開。

原測試把最後兩篇一律視為待發，遇到已完結版會誤判。現在依 [系列清冊](../src/content/series/ithome-2026-extensions.yaml) 的 SHA-256 辨識兩份已核對的舊版，避免用產物猜測預期。未完結版（03b4cfb1）不得在文末導覽連到待發兩篇。完結版（af5d0f2f）應能依序接讀，末篇可回前篇與總覽，且沒有下一篇。兩版都要核對分享、訂閱與原文歸屬。

清冊不明或產物版本不符時先核對發布狀態、[文末導覽規格](specs/article-ending/spec.md)與[分享規格](specs/article-sharing/spec.md)。不可直接換指紋放行。新版網域、線上部署及寄送需各自驗證。

### 封存原件的相對連結
- `docs/archive/2026-10-19-simplify-admin-workflows/verification.md` 原 `../../../../docs/publishing-cms-deployment-20261019.md` → [publishing-cms-deployment-20261019.md](publishing-cms-deployment-20261019.md)
- `docs/archive/2026-10-19-simplify-admin-workflows/verification.md` 原 `../../../../docs/publishing-cms-deployment-20261019.json` → [publishing-cms-deployment-20261019.json](publishing-cms-deployment-20261019.json)
- `docs/archive/2026-10-19-simplify-admin-workflows/verification.md` 原 `../../../specs/focused-admin-workflows/spec.md` → [spec.md](specs/focused-admin-workflows/spec.md)
- `docs/archive/2026-10-19-simplify-admin-workflows/verification.md` 原 `../../../specs/safe-content-editor/spec.md` → [spec.md](specs/safe-content-editor/spec.md)
- `docs/archive/2026-10-20-automate-substack-draft-content-sync/frontend-api-before-production-20261020.md` 原 `../../../../docs/substack-draft-sync-api.md` → [substack-draft-sync-api.md](substack-draft-sync-api.md)
- `docs/archive/2026-10-20-automate-substack-draft-content-sync/implementation-evidence.md` 原 `../../../../docs/substack-draft-sync-api.md` → [substack-draft-sync-api.md](substack-draft-sync-api.md)
- docs/archive/draft-executor-timeout-test-review-20261023.md 的舊規格與紀錄分別改查[無人草稿規格](specs/unattended-substack-drafts/spec.md)與[PR41 紀錄](archive/2026-10-20-automate-substack-draft-content-sync/pr41-review-fixes-20261020.md)。
