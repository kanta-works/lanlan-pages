# 舊 GitHub Pages 入口恢復

組織改名後，舊 `https://kt-productions.github.io/lanlan-pages/` 曾回傳含 `X-Cache: HIT` 的 301，後續觀察為 404。原始結果保留於[組織改名紀錄](github-org-rename-2026-12-01.md)；本次以獨立靜態入口恢復瀏覽器導向，不延伸舊快取回應的有效期間。

使用者明確要求同時保留新、舊 GitHub Pages 入口，並授權建立及發布舊網址轉址方案。兩個入口的最終目的地均為 `https://lanlan.kanta.works/`；「保留入口」不代表地址列持續顯示 `github.io` 網址。使用者已確認建立組織所需的 GitHub 條款。

## 架構與保存界線

| 項目 | 設定與界線 |
| --- | --- |
| 正式網站 | `kanta-works/lanlan-pages`、自訂網域 `lanlan.kanta.works`、原 GitHub App、GAS、資料與 main／production 流程維持原位。 |
| 新 Pages 入口 | `https://kanta-works.github.io/lanlan-pages/` 沿用原站設定，導向正式自訂網域。 |
| 舊入口來源 | 獨立根站倉庫 [kt-productions/kt-productions.github.io](https://github.com/kt-productions/kt-productions.github.io)，原生 HTML／CSS／JavaScript，沒有相依套件。 |
| 舊根站發布 | GitHub Pages 使用 `main` 的 `/ (root)`，保留 `.nojekyll`，不綁 Custom domain、不新增 `CNAME`。現有 Cloudflare DNS 不因此變更。 |
| 舊倉庫轉址 | 不得建立 `kt-productions/lanlan-pages`，以免覆蓋原倉庫導向 `kanta-works/lanlan-pages` 的轉址。 |
| 內容與資料 | 不複製原作品、表單或後端，不加入 GA、第三方服務、憑證或私人資料。 |

來源由 `scripts/build.mjs` 產生根目錄 `index.html`、`404.html`，以及 `/lanlan-pages/`、`commission/`、`progress/`、`admin/`、`artworks/` 的五個實際 HTML 入口。建置只覆寫明列檔案，不清空其他目錄。

`redirect.js` 僅處理 `/lanlan-pages` 或 `/lanlan-pages/` 開頭的路徑，移除前綴後保留原 query 與 hash。目的 URL 先固定為 `https://lanlan.kanta.works/`，再分別設定 pathname、search、hash，最後核對 origin；雙斜線、反斜線及編碼內容不會成為新的目的主機。

正常瀏覽器使用 `location.replace()`，手動連結同步至完整目的網址。無 JavaScript 時，已知頁面保留對應正式頁的連結，但不自動帶入 query／hash。其他 LanLan 子路徑由 `404.html` 接續，初始 HTTP 仍為 404；不屬於 LanLan 前綴的未知根路徑只顯示手動入口。這些是 HTML／JavaScript 轉址，不宣稱 HTTP 301，命令列或不執行 JavaScript 的爬蟲不會自動跟隨。

## 建立、發布與驗證結果

根站已建立並完成首次 Pages 部署。以下 HTTP 核對於台灣時間 2026-12-01 06:44 執行，並已完成實際 Chrome 轉址驗證；本次驗證聚焦網址與入口，沒有重測表單送件或管理業務流程。

| 範圍 | 實際結果 |
| --- | --- |
| 舊組織 | 已確認 `kt-productions` 組織存在、使用免費方案，既有操作帳號具有管理權限。未在公開文件記錄組織識別或私人資訊。 |
| 根站倉庫與 Pages | 已建立根站倉庫，Pages 讀回 `legacy` 發布方式、`main` 根目錄來源、`cname=null`、`https_enforced=true`。 |
| 首次部署 | 提交 `f964fc5a786714094934ee33a02799a8b34ef0ef` 的 [Pages run 46529774992](https://github.com/kt-productions/kt-productions.github.io/actions/runs/46529774992) 成功；deploy job 於台灣時間 2026-12-01 06:43:12 完成，run 於 06:43:13 更新為完成狀態。 |
| 離線建置 | `npm run build` 成功，產生七份 HTML 與 `.nojekyll`。 |
| 離線測試 | `npm test` 七項通過，涵蓋五頁、舊 `.html`、前綴判斷、query／hash、dot segments、編碼、固定 origin、無 JavaScript 連結，以及模擬瀏覽器入口的 `replace()` 接線。 |
| 語法與檔案 | `redirect.js`、生成器與測試均通過 `node --check`；來源與產物的 UTF-8／LF／檔尾換行及尾隨空白檢查通過。 |
| 舊入口 HTTP | 舊首頁及四個子頁的尾斜線網址均回應 200；無尾斜線網址以 301 補上尾斜線後回應 200，收益 `view=revenue` query 保留。這個補斜線 301 不等於導向正式網域的轉址。 |
| 舊入口資源 | `redirect.js` 與 `style.css` 均回應 200、MIME 正確，線上 SHA-256 與提交 `f964fc5` 的檔案一致。 |
| 實際 Chrome 轉址 | 舊首頁、`commission/`、`progress/`、`admin/`、`artworks/` 均到達正式對應頁面，query 與 hash 完整保留；無尾斜線首頁亦正常。根頁備援畫面可讀，未觀察到 `redirect.js` 錯誤。 |
| 舊 `.html` 入口 | Chrome 開啟舊 `admin.html?view=revenue#summary`，經舊根站 404 fallback 與正式站既有舊頁轉址後，到達正式 `/admin/?view=revenue#summary`。 |
| 未知路徑 | `/lanlan-pages/foo` 與非 LanLan 的未知根路徑均回應自訂 404，沒有 HTTP `Location`。Chrome 對非 LanLan 未知路徑保留原網址並顯示手動入口，不自動導向正式站。 |
| 無 JavaScript 入口 | 已核對產出的已知頁面具有對應正式頁的手動連結；本次沒有在實機 Chrome 停用 JavaScript 驗證，不宣稱已完成該瀏覽器情境。 |
| 新入口與正式網站 | 原正式倉庫 Pages 的 `cname` 仍為 `lanlan.kanta.works`；新 Pages 五頁均以 301 導向正式對應頁並回應 200。Chrome 新首頁到達正式根目錄，新管理頁的收益 query 與 hash 保留。 |
| 舊 GitHub 倉庫 | 舊 `github.com/kt-productions/lanlan-pages` 仍回應 301，導向 `kanta-works/lanlan-pages`；新建根站未覆蓋倉庫轉址。 |
| 本倉庫文件 | 本次僅補充維運及歷史紀錄，不修改 LanLan 網站程式、素材、GA、GAS 或收件設定。已檢查差異、相對連結、文字格式與 `git diff --check`；未因文件變更啟動預覽或重跑網站建置。 |

本次未測真實下單、登入、上傳或通知，也未觸發作品發布。轉址入口的驗收範圍不等同於重新驗收 Telegram 登入、作品發布或後端業務功能；無 JavaScript 的手動入口僅完成產物檢查。
