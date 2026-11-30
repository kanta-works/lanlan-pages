# 2026-12-01 自訂網域切換與驗證

使用者已明確確認正式切換至 [lanlan.kanta.works](https://lanlan.kanta.works/)，並要求驗證新站、委託表單及舊網址轉址。這項確認取代本日稍早「先保留舊站、等確認再切換」的狀態；正式設定與驗證結果須以下表為準，不沿用準備期間的測試結論。

新網域最初通過指定 IP 的 HTTPS 與靜態資源驗證時，工作環境的 DNS 仍回應 NXDOMAIN。GitHub Pages 綁定 Custom domain 會讓舊網址轉向新網域，因此當時依使用者要求暫時撤回綁定及相關網址設定。台灣時間 2026-12-01 02:07–02:08，本機預設 DNS 已正常解析，未指定 IP 的 HTTPS 連線亦通過憑證驗證；準備完成後才依使用者後續明確確認進行正式切換。

## 使用者確認後的正式切換

| 項目 | 執行及驗證狀態 |
| --- | --- |
| GitHub Pages | 已讀回 `cname=lanlan.kanta.works`、`html_url=https://lanlan.kanta.works/`、`https_enforced=true`、`protected_domain_state=verified`。憑證為 approved，到期日 `2027-03-01`。 |
| 作品 workflow | `ARTWORK_SITE_URL` 已改為 `https://lanlan.kanta.works/`，保存並讀回確認。 |
| GAS | `ADMIN_URL` 已改為 `https://lanlan.kanta.works/admin/`，保存後重新載入設定頁確認。 |
| 正式部署 | [Pages run 46484893328](https://github.com/kt-productions/lanlan-pages/actions/runs/46484893328) 的建置、驗證與部署成功，台灣時間 2026-12-01 02:31:15 完成；線上 `release.json` 與 run 的 SHA 均為 `6f87e11bb9777276d215aad93bae23a63e24f5d7`。 |
| 一般 DNS、HTTPS 與五頁 | 本次 HTTP 驗證使用正常 DNS，未加 `--resolve` 或 `-k`。首頁、`commission/`、`progress/`、`admin/`、`artworks/` 均為 200，TLS 的 `ssl_verify_result` 均為 0。 |
| 代表資源 | `/assets/site/efc7b7d044ac3180/shared/styles.css`、同版本 `/pages/home/index.js` 與 `/assets/posters/animation-01.webp` 均為 200，MIME 分別為 `text/css`、`application/javascript`、`image/webp`。 |
| SEO 與 404 | 五頁 canonical 均為新網域對應路徑，OG 圖片使用新網域；sitemap 與 robots 皆為 200 且指向新網域。不存在路徑為 404，返回首頁連結為 `/`。 |
| 舊址轉址 | 舊首頁及四個子頁的無 query URL 均回應 301，直接指向新網域的 HTTPS 對應路徑。帶 `domain-check=final` 的五頁亦皆一跳 301 後為 200，query 保留；管理頁額外的 `view=revenue` 同樣保留。 |
| 強制 HTTPS | 新網域的 HTTP 管理頁回應 301 至 HTTPS，路徑與 query 保留。準備期間舊管理頁的兩跳快取現象未在本次驗證重現。 |
| 瀏覽器與功能 | Chrome 使用正常 DNS，於 1920 × 855 驗證新首頁、公開進度、三類委託與三步表單；舊委託頁轉址保留 query／hash。實際範圍與限制如下。 |

### 正式切換後的瀏覽器驗收

- 新首頁標題與網址正確，無水平溢出；已載入圖片未見破圖，首頁截圖已保留。此次尺寸為 1920 × 855，沒有另行宣稱完成手機驗收。
- 從新首頁前往公開進度，透過 GAS Bridge 正常載入 7 件未交稿；切換貼圖包後顯示「無符合條件」的空結果狀態。
- 委託頁三種類型可切換：角色動畫單人預估 4,500～6,500 元，改雙人後為 7,500～11,500 元；小動圖單人、插圖加動畫、非急件及轉帳條件下為 1,200～1,600 元；貼圖選取 No.1 後為 200～320 元。未填完整時按下一步會提示「請選擇是否加購轉場」。
- 使用虛構資料走完小動圖的三個步驟至確認頁，預估與明細一致；未按送出，未上傳檔案或傳送通知，之後重新載入以清除測試資料。GAS `ACCEPTING_ORDERS` 僅唯讀核對為 true，未修改收件狀態。
- 瀏覽器開啟舊 `/lanlan-pages/commission/?domain-check=final#commission`，實際到達 `https://lanlan.kanta.works/commission/?domain-check=final#commission`，query 與 hash 均保留。

Chrome 主控台曾出現 `message channel closed`／`listener indicated an asynchronous response` 類錯誤；來源尚未定位，擴充套件通訊僅為推測，未觀察到上述功能因此失敗，不記為「主控台零錯誤」。本次完成無副作用的前台驗收，未驗證真實提交、私人附件上傳、通知及 Telegram 實際登入。

## 本日曾暫時回復舊站

以下為使用者正式確認切換前的回復與準備紀錄，保留時間背景，不代表切換完成後仍使用舊站設定。

| 項目 | 實際結果 |
| --- | --- |
| GitHub Pages | `cname=null`、`html_url=https://kt-productions.github.io/lanlan-pages/`、`https_enforced=true`；維持 GitHub Actions 發布。 |
| 作品 workflow | Repository Variable `ARTWORK_SITE_URL` 已回復 `https://kt-productions.github.io/lanlan-pages/`，並讀回確認。 |
| GAS | `ADMIN_URL` 已回復 `https://kt-productions.github.io/lanlan-pages/admin/`，保存後重新載入設定頁核對。 |
| 回復部署 | [Pages run 46478724892](https://github.com/kt-productions/lanlan-pages/actions/runs/46478724892) 成功，提交為 `6f87e11bb9777276d215aad93bae23a63e24f5d7`。 |
| 舊站 HTTP 驗證 | `curl -L` 檢查首頁、`commission/`、`progress/`、`admin/`、`artworks/`，五頁最終 URL 均留在 `kt-productions.github.io/lanlan-pages/` 對應路徑且回應 200。 |
| 舊站瀏覽器驗證 | Chrome 直接開啟無 query 的舊首頁成功；從首頁前往公開進度，正常載入 7 件未交稿，再返回舊首頁成功，未出現 API 錯誤。首頁截圖保留於本次驗收過程。 |
| Cloudflare DNS | 當時保留 `kanta.works` 的 `lanlan` CNAME → `kt-productions.github.io`，DNS only、自動 TTL，供後續 DNS 傳播與新網域準備；當時 GitHub Pages 已解除新網域綁定。 |
| 本機 DNS 與 HTTPS | 台灣時間 2026-12-01 02:07–02:08，預設 DNS 的 `Resolve-DnsName lanlan.kanta.works` 成功取得 CNAME；curl 未加 `--resolve` 即正常完成 HTTPS 連線，`ssl_verify_result=0`、HTTP 404。 |
| 新網址瀏覽器狀態 | Chrome 當時重新載入後顯示 GitHub Pages `Site not found` 404，不再出現 DNS 錯誤或憑證警告。這是當時 `cname=null`、尚未綁定站點的預期結果，不是本次正式切換後的狀態。 |
| 網域所有權驗證 | Cloudflare 已加入 `_github-pages-challenge-kt-productions.lanlan.kanta.works` TXT；`1.1.1.1` 查得紀錄後，GitHub 組織 Pages 顯示 `lanlan.kanta.works` 為 Verified。只驗證此子網域，未啟用網站轉址；需保留 TXT，公開文件不記驗證碼。 |

此次未更換 GAS `WEB_APP_URL` 或 Telegram OIDC 回呼，也未修改後端程式、訂單、收件開關、通知對象及雲端分享權限。

## 暫時切換期間的驗證證據

以下均為撤回前的結果，只供後續切換參考，不代表目前新網域的服務狀態。

- Cloudflare 帳號與 zone 已確認；`1.1.1.1`、`8.8.8.8` 皆解析出正確的 CNAME。GitHub Pages 顯示 DNS check successful，API 的 `dns_resolves`、`is_valid`、`is_https_eligible` 均為 true。
- GitHub 憑證狀態曾為 approved，網域為 `lanlan.kanta.works`，到期日為 `2027-03-01`；Enforce HTTPS 已勾選且 API 讀回 true。
- [Pages run 46478215664](https://github.com/kt-productions/lanlan-pages/actions/runs/46478215664) 的建置、離線測試、產物檢查與部署成功；新網域的 `release.json` 回傳 `6f87e11bb9777276d215aad93bae23a63e24f5d7`，與該 run 一致。
- HTTP 驗證使用 `curl --resolve lanlan.kanta.works:443:185.199.108.153`，保留主機名稱與正常 TLS 憑證驗證，未使用 `-k`，也未更改系統 DNS；所有 HTTPS 測試的 `ssl_verify_result` 為 0。

| HTTP 檢查 | 撤回前結果 |
| --- | --- |
| 五個頁面 | `/`、`/commission/`、`/progress/`、`/admin/`、`/artworks/` 均回應 200；各頁 canonical 為新網域對應路徑。 |
| CSS | `/assets/site/efc7b7d044ac3180/shared/styles.css` 回應 200，MIME 為 `text/css`。 |
| JavaScript | `/assets/site/efc7b7d044ac3180/pages/home/index.js` 回應 200，MIME 為 `application/javascript`。 |
| OG 圖片 | 各頁 `og:image` 均為新網域的 `/assets/posters/animation-01.webp`，圖片回應 200、MIME 為 `image/webp`。 |
| Sitemap 與 robots | 均回應 200；sitemap 列出新網域首頁、委託及公開進度，robots 指向新網域 sitemap。 |
| 404 | 不存在路徑回應 404，返回作品集連結為 `/`，未帶舊 `/lanlan-pages/`。 |
| 舊網址與 query | 舊首頁及四個子頁均回應 301，最終到新網域對應 HTTPS 頁面並回應 200；`domain-check=1` 及管理頁 `view=revenue` 等 query 保留。 |
| 轉址快取 | 四頁直接 301 至 HTTPS；舊管理頁當時仍命中 GitHub CDN 快取（`X-Cache: HIT`），先轉新網域 HTTP，再由 HTTP 301 至 HTTPS，共兩跳，query 仍保留。 |

新網域的一般瀏覽器渲染、公開 API 及真實管理登入當時尚未完成驗收。HTTP 檢查未呼叫寫入、登入或通知 API，沒有以真實送件、修改正式訂單或傳送 Telegram 通知作為測試。

## 維護與回復

使用者已明確確認本次正式切換。切換時同步 GitHub Pages Custom domain、`ARTWORK_SITE_URL` 與 GAS `ADMIN_URL`，並重新部署；完成後核對憑證、舊網址轉址、query、部署 SHA、新網址五個頁面及公開 API。先前準備期間的成功測試不能取代正式切換驗收。

若切換後需回復，清除 GitHub Pages 的 Custom domain，將 `ARTWORK_SITE_URL` 與 GAS `ADMIN_URL` 回復舊網址，重新執行既有 Pages workflow，再確認舊首頁、公開進度與站內導覽正常。本日暫時回復時因仍準備新網域，依使用者指示保留 Cloudflare CNAME 與 GitHub 所有權驗證 TXT；正式切換後持續保留兩者。若日後不再使用此網域，應一併移除該 CNAME，避免留下未綁定的 DNS。

README 改為新正式入口；開發與委託服務文件記錄切換相依設定。AGENTS 僅新增附錄，鎖定正文與歷史文件均保留。本次沿用 GitHub 的 [Actions 自訂網域設定](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)與 [HTTPS 流程](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)，不另加 `CNAME` 檔。
