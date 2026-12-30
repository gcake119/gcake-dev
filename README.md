# gcake-dev

個人技術內容站。以 Markdown/Git 為內容來源，Astro 負責靜態網站，Vue 僅用於需要互動的 islands。

## 核心原則

- Git 是文章編輯歷史與主要內容來源。
- 本站原創文章以該版站址的文章頁作為搜尋引擎使用的正式網址（canonical）。匯入的 iThome 2026 文章保留來源站的正式網址，分享連結指向本站閱讀頁。見[分享規格](docs/specs/article-sharing/spec.md)。
- 雙站交接先查[版本與 RSS 核對紀錄](docs/personal-site-handoff.md)。舊版 GitHub Pages 路徑與新網域須依各自版本驗收，不可將舊建置直接當成新站證據。
- Series manifest 是連載企劃、章節編排、進度與網站導覽的單一來源。
- 舊的 2026 iThome 鐵人賽正文仍由 `gcake119/ithome-2026` 維護；本 repo 只在 build 時載入並渲染。

## 技術

- Astro
- Vue 3 islands
- pnpm
- Markdown
- GitHub Pages

完整架構請見 [架構說明](docs/architecture.md)。

網站視覺與響應式規則請見 [設計規範](docs/design-system.md)。
