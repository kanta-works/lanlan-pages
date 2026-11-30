# 開發指南

使用 Node.js 22 以上；CI 固定使用 Node.js 24。在專案根目錄先執行 `npm ci`，安裝鎖定的後端打包依賴。前端沒有第三方執行期套件；協作及外部操作規則見 [AGENTS.md](../../AGENTS.md)。

## 本機預覽

```sh
npm run dev
```

指令先建置再提供 <http://127.0.0.1:4173/lanlan-pages/>，也支援網域根路徑。伺服器只監聽 `127.0.0.1`，沒有熱更新；修改來源後另執行 `npm run build` 並重新整理。

只提供既有產物時使用 `npm run preview`，它不會重新建置。代理啟動任何預覽服務前須依 AGENTS 確認授權；一般文件維護不需啟動。

五個頁面目錄及收益檢視見[README 入口表](../../README.md#功能與入口)。`dist/` 可重建，不直接修改。

## 指令與環境變數

| 指令 | 用途 |
| --- | --- |
| `npm test` | 先打包 GAS，再跑離線單元／契約測試。 |
| `npm run build` → `npm run check` | 產生網站後核對素材、資源、模組與產物。 |
| `npm run build:backend` | 產生 `build/apps-script/`，不連線或部署。 |
| `npm run test:media` | 作品媒體整合測試，需要 ffmpeg／ffprobe。 |
| `npm run optimize:videos`、`npm run optimize:hero` | 重建影片衍生素材；規則見[影片壓縮](video-optimization.md)。 |

| 環境變數 | 使用時機與用途 |
| --- | --- |
| `PORT` | 預覽埠，預設 4173。 |
| `SITE_URL` | 建置 canonical、sitemap 與 404；預設 `http://127.0.0.1:4173/lanlan-pages/`。 |
| `FFMPEG_PATH`、`FFPROBE_PATH` | 媒體工具的執行檔；未設定時由 PATH 尋找。 |

更換 PORT 不會自動更換 SITE_URL；需要一致時在建置前設定。專案不要求 `.env`。作品 workflow 使用的其他變數與 Secrets 見[作品服務](artwork-service.md)，不得放入公開 JSON。

本機網站若沿用正式 `content/integration.json`，操作 API 仍可能連到正式資料。互動驗收使用虛構資料與攔截 API 的測試環境；「localhost」本身不代表訂單或通知是測試資料。

## 後端建置與部署

`build/apps-script/` 與網站 dist 分開；共用計價、契約及收益規則會打包到 GAS。原始碼位於 `backend/apps-script/` 與共用前端模組，不在雲端另改費率。設定、clasp 白名單、授權及版本更新見[委託服務](order-service.md)。

Pages 不會部署 GAS 或修改 Script Properties。前後端契約有變更時，先部署向後相容的 GAS，再發布前端；收益報表無須遷移 Sheets。

## GitHub Pages 發布

倉庫為 [kanta-works/lanlan-pages](https://github.com/kanta-works/lanlan-pages)，組織顯示名稱為 KT Works，正式網站使用 [lanlan.kanta.works](https://lanlan.kanta.works/)。2026-12-01 準備期間曾暫時回復舊站，使用者在 DNS、所有權驗證及 HTTPS 就緒後已明確確認正式切換；設定與實際驗證結果見[自訂網域切換紀錄](../records/custom-domain-2026-12-01.md)。同日使用者確認將組織網址由 `kt-productions` 改為 `kanta-works`，正式網站網址維持不變，處理狀態另見[組織改名紀錄](../records/github-org-rename-2026-12-01.md)。目前 workflow 的責任如下：

| workflow | 觸發與責任 |
| --- | --- |
| `validate.yml` | main push／指向 main 的 PR；測試、建置及產物檢查。 |
| `artworks.yml` | 手動或排程；僅 main 且作品服務啟用時執行。處理已授權作品工作、核對保存並推進 production。 |
| `pages.yml` | main／production push，或在對應分支手動執行；測試、建置、部署及發布版本核對。 |

main 是開發與來源保存分支，production 是作品流程核准後的同步分支；兩者推送都會觸發 Pages。一般程式碼推送 main 後直接發布，作品更新則由 worker 先保存 main，再快轉 production，由 production 的部署回報作品已上線。推送前仍須完成必要檢查；分支分歧時停止釐清，不 force push，也不直接修改發布產物。

Pages 來源設定為 GitHub Actions，`github-pages` environment 允許 main 與 production。workflow 固定 checkout 事件 SHA，以 `actions/configure-pages` 提供的網址建置；只有 dist 上傳為網站產物，後端、文件及私人設定不在其中。部署前排除已被同一分支較新的提交取代的版本，完成後核對 `release.json`；只有 production 部署會回報作品狀態。

自訂網域使用 Cloudflare DNS：`kanta.works` 的 `lanlan` CNAME 指向 `kanta-works.github.io`，使用 **DNS only** 與自動 TTL；GitHub Pages 的 Custom domain 維持 `lanlan.kanta.works`，啟用 Enforce HTTPS。組織改名後已新增 `_github-pages-challenge-kanta-works.lanlan.kanta.works` TXT，並核對 Cloudflare API、公開 DNS 與 GitHub Pages 的 Verified 狀態；改名前的 `_github-pages-challenge-kt-productions.lanlan.kanta.works` TXT 暫時保留，公開文件不記驗證碼。網站繼續由 GitHub Pages 託管，不新增 Cloudflare 網站部署或轉址規則。本站使用 Actions 發布，不需在來源或產物另加 `CNAME` 檔；設定依 [GitHub 自訂網域說明](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)及 [HTTPS 說明](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)。

更換網域前先確認預期使用環境能正常解析新網域；綁定 Custom domain 後，GitHub Pages 會使舊網址轉向新網域。Repository Variable `ARTWORK_SITE_URL` 須為 `https://lanlan.kanta.works/`，GAS `ADMIN_URL` 須為 `https://lanlan.kanta.works/admin/`，設定後執行既有 Pages workflow，讓 canonical、sitemap、OG 圖片與 404 返回路徑採用新網址。GAS 的來源限制與登入回程見[委託服務](order-service.md#部署與登入設定)。驗收需確認舊網址及其子頁轉至新網域對應路徑，並檢查新網域的憑證、五個頁面、靜態資源與公開 API。指定 IP 的 HTTP 測試可核對服務與憑證，但不能代替一般 DNS、瀏覽器與功能驗收。

作品工作使用 GitHub App token 更新 production；一般程式碼由 main push 觸發網站部署，作品同步至 production 後再觸發網站部署並回報 GAS。相同 SHA 的重試可由現有工具明確 dispatch Pages。組織改名時須同步 GAS `ARTWORK_GITHUB_REPO=kanta-works/lanlan-pages` 及本機 origin，並核對原 GitHub App 安裝仍可存取該倉庫；不能只靠舊倉庫網址的轉址。設定及故障復原見[作品服務](artwork-service.md)。需回復程式時建立可追蹤的還原提交，保留作品來源與資料歷史，不手改 dist 或清空雲端資料。

以上描述目前工作樹設定；過去正式驗收及未確認項目見[現況對照](current-state.md)，不因文件列出步驟就構成部署或真實資料操作的授權。
