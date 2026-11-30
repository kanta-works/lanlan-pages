# GitHub 組織改名與網站相依核對

使用者購買 `kanta.works` 後，要求將 GitHub 組織由 KT Productions 改為 KT Works，並確保 LanLan Pages 不因改名失效。因 `kt-works` 已被使用，使用者確認組織網址採 `kanta-works`，本站倉庫為 [kanta-works/lanlan-pages](https://github.com/kanta-works/lanlan-pages)。正式網站維持 [lanlan.kanta.works](https://lanlan.kanta.works/)。

組織、DNS 與後端相依設定已完成並讀回確認；本次 Pages 部署、HTTP 與瀏覽器驗證結果如下。實際 Telegram 登入、作品發布及附件通知未在本次重測，不將設定核對視為完整流程驗收。前次自訂網域切換的結果保留於[網域紀錄](custom-domain-2026-12-01.md)，不能代替本次改名後的驗證。

## 相依與處理範圍

| 項目 | 改名後設定或核對方式 | 實際結果 |
| --- | --- | --- |
| GitHub 組織 | 顯示名稱由「乾太工作室」設為 `KT Works`、組織網址由 `kt-productions` 改為 `kanta-works`；保留原組織與倉庫識別。 | 已讀回新顯示名稱與網址，組織及倉庫均為原識別；倉庫 homepage 已更新為 `https://lanlan.kanta.works/`。 |
| GitHub Pages | 保留 `cname=lanlan.kanta.works`、Enforce HTTPS、GitHub Actions 發布來源與 main／production 流程。 | 已讀回自訂網域、HTTPS 及 `protected_domain_state=verified`；憑證為 approved，到期日 `2027-03-01`。 |
| Cloudflare DNS | `lanlan.kanta.works` CNAME 目標改為 `kanta-works.github.io`，維持 DNS only、自動 TTL。 | 已更新，Cloudflare API 讀回目標及 DNS only／自動 TTL，並以公開 DNS `1.1.1.1` 核對。 |
| 網域所有權 | 新名稱使用 `_github-pages-challenge-kanta-works.lanlan.kanta.works` TXT，暫時保留舊名稱 TXT。 | 已新增新 TXT，Cloudflare API 與 `1.1.1.1` 核對成功；GitHub 顯示相同 challenge 並維持 Verified。驗證碼不記於公開文件。 |
| GAS 作品倉庫 | `ARTWORK_GITHUB_REPO=kanta-works/lanlan-pages`，保存後重新讀回。 | 已更新，重新載入設定頁後讀回一致。 |
| GitHub App | 保留原 App、installation ID、私鑰、權限與倉庫安裝；核對新倉庫可被存取。 | App 與 installation 識別未變，安裝帳號已為 `kanta-works`，未遭停用；本次未建立真實作品工作，未驗收完整作品發布流程。 |
| 網站與後端網址 | `ARTWORK_SITE_URL=https://lanlan.kanta.works/`、`ADMIN_URL=https://lanlan.kanta.works/admin/`；前端 API、GAS `/exec` 與 Telegram 回呼維持不變。 | `ARTWORK_SITE_URL` 與 GAS `ADMIN_URL` 均已讀回確認；公開進度及表單的實測結果見下表。 |
| 作品服務開關 | 保留現有作品服務與排程。 | `ARTWORKS_ENABLED` 仍為 `true`，`artworks.yml` 狀態為 active；未以更改服務開關驗證改名。 |
| 本機 git | 共用 origin 更新為 `https://github.com/kanta-works/lanlan-pages.git`，保留各工作樹既有分支及未提交修改。 | 已更新共用 origin；文件修改使用獨立工作樹，保留其他工作樹既有修改。 |
| 正式發布 | 執行既有 Pages workflow，核對測試、建置、產物檢查、部署結果及線上 `release.json`。 | [Pages run 46490147629](https://github.com/kanta-works/lanlan-pages/actions/runs/46490147629) 成功，台灣時間 2026-12-01 02:59:54 完成。線上 `release.json` 與 run 的 SHA 均為 `a5de05662aeb2305542b4afbe3a99fcecb2a147f`。 |

GAS `ArtworkGitHub.gs` 以 `ARTWORK_GITHUB_REPO` 組合 API 網址，設定 `followRedirects: false` 並只接受 2xx；組織改名後必須更新此值，否則作品清單、工作觸發及提交核對可能失敗。Actions 腳本使用 `GITHUB_REPOSITORY`，Pages 建置從 `actions/configure-pages` 取得網址，不需改寫前端或 workflow 的組織名稱。

GAS 通訊頁從 `ADMIN_URL` 取得允許來源，通知連結也使用此設定；Telegram 回呼則使用 `WEB_APP_URL`。正式自訂網域不變，本次不需更換登入回呼、重新建立後端或搬移資料。

## 驗證結果

| 範圍 | 實際結果 |
| --- | --- |
| DNS、HTTPS 與憑證 | 使用一般 DNS 解析連線，未指定 IP 或略過 TLS；五頁及 `admin/?view=revenue` 均回應 HTTP 200，`ssl_verify_result=0`。 |
| 五個頁面與資源 | 首頁、委託表單、公開進度、委託管理、作品管理及收益檢視的 canonical 正確；代表性 CSS、JavaScript、海報圖片、sitemap 與 robots 均回應 200。 |
| 桌機首頁 | Chrome 1920 × 855：三支影片均為 `readyState=4`、`error=null` 並播放中，沒有載入失敗圖片或橫向溢出。 |
| 公開 API | 同一桌機瀏覽器成功載入七件未交稿資料；切至貼圖包分類後顯示無符合項目，沒有錯誤遮罩。未將實際客戶名稱寫入本紀錄。 |
| 手機表單 | Chrome 390 × 844：由角色動畫切換小動圖，選擇插圖加動畫、單人、非急件及轉帳，預估 NT$ 1,200 ~ 1,600；使用虛構資料走完三步至確認畫面，未送出、上傳或通知，重新整理後資料清除。頁面無橫向溢出，驗收截圖已於對話呈現。 |
| 作品相依 | GitHub App 安裝及 GAS 新倉庫設定已核對；作品管理頁在未登入時顯示登入入口。本次未實際 Telegram 登入，也未建立真實作品工作或驗證完整作品發布、附件通知。 |
| Pages 部署 | 本次 run 成功，完成時間與線上 SHA 如上；正式網站內容對應 `a5de05662aeb2305542b4afbe3a99fcecb2a147f`。 |
| 舊／新 Pages 網址 | `kt-productions.github.io` 與 `kanta-works.github.io` 各六個測試路徑均以一次 301 轉向自訂網域對應頁面，保留 query，最終回應 200。舊網址回應含 `X-Cache: HIT`，本次可用不保證舊網址的轉址會長期保留。 |
| 舊倉庫網址 | 舊倉庫 HTTPS 實測回應 301，`Location` 指向 `https://github.com/kanta-works/lanlan-pages`。GAS 仍須使用新倉庫值，不能依賴此轉址。 |
| 瀏覽器主控台 | 仍出現與前次網域驗收相同的 `message channel closed`／`asynchronous response` 錯誤，來源尚未定位；上述頁面與表單流程成功，但不宣稱主控台零錯誤。 |
| 文件檢查 | 已審閱差異、工作樹及暫存區；`git diff --check`、六份變更文件的 UTF-8／LF／檔尾換行與相對連結檢查通過。純文件修改未另啟動本機預覽或重跑建置。 |

## 保存界線

本次只整理 GitHub 組織改名與網站相依。舊部署紀錄、原始作品、訂單、Google Drive 父子資料夾與私人權限均保留；`乾太工作室 KT Productions/LanLan Pages` 的既有資料夾名稱不因 GitHub 改名而變更。歷史文件的舊網址與舊組織名稱保留時間背景，不全域取代。

不以真實送件、傳送 Telegram 通知或改動收件開關作為改名驗證；未實測的登入或作品寫入流程須在完成回報中明列限制。

## 同日後續：舊 Pages 網址轉為 404

上述舊網址 301 的觀察含 `X-Cache: HIT`，其後 `kt-productions.github.io/lanlan-pages/` 已出現 404，不能將前次快取回應視為持續轉址保證。這項後續結果不改寫原驗收當時的 HTTP 觀察；新 `kanta-works` 組織與正式 `lanlan.kanta.works` 仍保留。

使用者另行授權以舊組織的 `kt-productions.github.io` 根站恢復 HTML／JavaScript 轉址，且不建立 `kt-productions/lanlan-pages` 倉庫，避免覆蓋舊 GitHub 倉庫轉址。新機制是瀏覽器端導向，不是恢復原先的伺服器 301；來源、部署狀態、query／hash 與無 JavaScript 的實際驗證見[舊 Pages 入口恢復紀錄](legacy-pages-redirect-2026-12-01.md)。
