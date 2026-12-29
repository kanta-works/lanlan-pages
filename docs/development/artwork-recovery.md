# 作品發布追蹤、有限恢復與版本防護

本頁描述本機已實作的契約與維運方法，**不代表正式 GAS 或 Actions 已更新**。發布設定與原檔保存界線仍依[作品服務](artwork-service.md)及[公開資料規範](publication.md)。

## 判讀同一工作

作品工作留在私人 `ArtworkJobs`；既有管理權限 API `admin.artworks.list` 與簽章 worker 回應新增可選的 `trace`。它不寫入作品清單、Git 提交內容、網站公開資料或 Actions 摘要。管理作品編輯視窗提供預設收合的「唯讀發布紀錄」，僅顯示白名單事件、階段、錯誤碼、領取次數、時間與版本；缺值顯示未記錄，授權失效清除。沒有增加登入、儲存或公開查詢入口。

`trace.version=1`，`observedSince` 是開始記錄的時間，`attempts` 是從該時間起觀察到的實際領取次數，不是歷史總重試數；上限一百萬。`events` 最多保留最近 24 筆，每筆只有固定事件名稱、時間、觀察到的嘗試序號，以及選用的白名單 phase／code。`commitSha` 是作品保存提交；`deploymentSha` 是讓該工作達到 published／superseded 的核驗部署版本，可能包含多件作品。`deploymentConfirmedAt` 是本次確認時間，並非網站首次上線時間。終態後其他部署或晚到重送不覆寫此關聯，舊單未知值留空，不從全域最新 SHA 推測。追蹤應在既有受管理權限保護的工作回應中查看，不把完整回應貼到公開日誌或議題。

| 事件 | 意義 |
| --- | --- |
| queued | 草稿第一次確認送出；不等於 runner 已開始。 |
| dispatch_sent／dispatch_pending | 立即觸發已收到成功回應／尚未確認；不等於作品已完成。 |
| retry_requested | 管理者要求重試原工作；不是實際領取。 |
| claimed | 實際取得新租約，觀察次數加一；同 claim 的傳輸重送不重複計數。 |
| phase | prepare、download、validate、commit、verify、promote；同嘗試的相鄰同階段心跳不重複追加。 |
| stored／promoted | 已核對 Git 保存／production 已包含工作；仍未等於網站已上線。 |
| published／superseded | 部署回報已確認，或該工作已由新版接續。 |
| failed | 已確認失敗，僅保存白名單階段與錯誤碼；不保存例外自由文字。 |

沒有 `trace` 的舊單回傳 null，不補造舊時間。既有 `createdAt` 是草稿建立；`updatedAt` 不是每個階段的開始時間，不可拿兩者推算歷史排隊或重試耗時。有限事件視窗可能已移除早期事件，不是一份完整稽核帳本。

現有管理頁的失敗文字會顯示安全錯誤碼、階段與本次追蹤領取次數。公開 Actions 只印本機固定說明、階段及批次數量；沒有工作識別、nonce、URL、檔名、後端自由訊息或完整例外。未知錯誤維持 UNKNOWN，不因看似具有 code 的任意例外而信任它。

| 錯誤分類 | 判讀與下一步 |
| --- | --- |
| API_RESULT | 回應未確認，先核對原工作及已保存版本；不代表沒有副作用。 |
| BUSY、GITHUB_TRANSIENT | 僅在既有單次請求限額內恢復；耗盡後查看最後確認階段。 |
| FORBIDDEN、CONFIG、VALIDATION、CONFLICT | 先處理權限、設定、資料或版本原因，不自動反覆發布。 |
| LEASE_EXPIRED、DEPLOY_VERSION | 原執行已失去租約或版本不能安全發布，保留狀態並對帳。 |
| 媒體錯誤、PROCESS_*、UNKNOWN | 檢查固定階段及受管理權限保護的狀態；不公開原始工具輸出。 |

部署確認成功會清除目前的失敗提示，先前失敗事件仍保留在有界追蹤視窗中。

## 有限恢復

GAS 立即 dispatch 只對明確 502／503／504 補送一次，中間等待一秒；403、429、未知例外、回應遺失不盲目補送。平台可能先接受請求再回錯誤，故即使這個有限重送也可能產生多次 run；Sheet 佇列與持久租約仍是工作去重依據。

worker HTTP 每次操作至多三次 POST，同 timestamp、nonce、body 與簽章；每次 Google 結果網址最多三次無負載 GET，整段有四分鐘 signal。只有明確 BUSY 或 GITHUB_TRANSIENT 業務回應才在此限額內重送；其他業務錯誤立刻停止，未知訊息只作安全降級。下載沿用每區塊最多三次 API_RESULT 恢復，因此單一區塊最壞可有九次 POST；沒有增加無限重試。心跳、nonce 有效期限與租約驗證不變。

單次 runner 最多處理十件；開始三十分鐘後不再領新工作，連續三件已確認失敗即停止。這是領取預算，正在執行的工作仍受原有子程序逾時與 workflow 的 45 分鐘上限約束，不是三十分鐘準時結束或排隊時間保證。沒有自我 dispatch、連鎖 run 或新排程。

每次 claim 之前先核對環境。尚未開始提交的單項失敗，只有 GAS 確認 failed、起始 checkout 乾淨且指定受管檔案還原後仍乾淨，才接續其他工作；整個 run 仍回傳失敗。commit／push 開始後的錯誤可能已在遠端生效，直接停止、不清理、不把下一件領為失敗。起始髒目錄不 claim。原工作保留 processing／stored，待租約到期由乾淨的新執行核對 Git：已接受則沿原提交接續，確定未保存才重新建立原工作內容，不建立新工作或刪原檔。

failed 與 promoted 不會因新排程就重新處理，除非管理者對原工作要求重試；processing／stored 在租約到期後可由後續 run 接續。十分鐘 lease 到期不會自己建立 run。這些差異不能被「自動補跑」一詞掩蓋。

## 安全對帳與人工恢復

1. 確認同一工作現在的狀態、最近事件、目前執行是否結束及 main／production／網站版本。不要只看 GitHub run success／failure。
2. API_RESULT 是結果未確認，不代表伺服器沒執行。先保留工作；新 runner 從已存 `commitSha` 或 main 的既有工作提交標記接續，不重新建立作品或要求重傳。
3. failed 且已排除永久原因時，從現有管理入口重試**原工作**。FORBIDDEN、CONFIG、VALIDATION、CONFLICT、原檔雜湊錯誤、Git 分歧等先修正原因，不連續盲點重試。
4. promoted 或部署回報遺失時先核對網站 release。相同版本已上線時，新 Pages 核對流程會略過實際部署並重做回報；仍須確認目前 main／production 一致。終態工作收到晚到 stored／failed／promoted 不會倒退，也不因殘留重試旗標被再次領取。
5. 清理必須等遠端保存及原檔核對成功；未確認 stored 的回應不得進入清理。Git 中的原檔與歷史不刪除。清理失敗仍可使用既有獨立清理重試。

三十分鐘可以是人員開始唯讀檢查的門檻，不能稱為服務保證。排程設定仍是每十五分鐘，但平台可能延遲；實際狀態與租約比停留很久的畫面或舊 `updatedAt` 更可靠。

## 部署版本關係與復原

main 是版本權威。事件 SHA 必須同時是事件分支與目前 main 的 tip；production 及目前網站 `release.json` 的版本必須等於或是候選版本的祖先。前後各讀一次分支；期間改變則不部署。落後事件會明確記錄略過；分歧、無法讀取、非有效版本或無法判斷祖先關係會失敗關閉，不提供 bypass 開關。

作品保存後 main 若出現一般提交，可在既有後台重試原工作。runner 重新取得 main，確認作品保存提交及 production 均為候選的祖先，checkout 該精確版本；候選不同於作品提交時重新跑 test／build／check，再核對遠端 main 未變，才以既有 App 權限快轉 production。同步後再次核對 main，Pages 再以事件 SHA／實際 release／分支 gate 驗證；尚未上線只能維持待確認，不能直接宣告 published。若工作已被新版內容取代，GAS 依已核驗部署的 manifest 記 superseded。此路徑不用下一件新作品或人工直接操作 Git，不擴大 token 權限。

同版已上線時 workflow 的 `deploy=false`，只核對／回報，避免重送同 SHA 再次部署。部署後最多八次確認網站版本，再重核對分支；只有 production 路徑會回報作品服務。GAS 亦要求回報版本同時等於 main 與 production，避免晚到舊回報誤標已上線。

保留有意復原：在 main 建立正常的還原提交並驗證，再沿正常發布流程前進。還原提交的內容可以恢復舊畫面，但歷史仍包含目前版本。不要 force push、把 production 降回舊 SHA，或直接重跑舊事件繞過保護。main／production 分歧時先合併歷史、驗證，再正常快轉。

跨 GitHub 分支、Pages 與 GAS 沒有共同交易：檢查完成到部署開始仍有很短的競態窗口；外部或舊 workflow 的部署也不受新檢查保護。既有 `github-pages` concurrency 串行化新流程，部署後檢查會偵測失配並拒絕回報成功，但無法宣稱全平台 exactly-once 或原子部署。正式啟用前須檢查尚在排隊的舊版本流程，必要時由有權限的人明確停止；本次本機開發未做此操作。

## 相容、分階段發布與回復

- 新 GAS 保留既有 action、簽章、租約、收據與兩欄工作表；不改訂單資料。舊 worker 不傳 phase／code 時記錄 UNKNOWN，不編造階段；舊前端忽略新增 trace。
- 新 runner 可呼叫舊 GAS：heartbeat 的額外欄位被忽略、原 action 不變，安全 client 也接受沒有 code 的回應，但只有完全相符的舊固定文案能分類。此時不能宣稱已具備新追蹤、終態防倒退或新的 GAS 部署核對。
- 正式發布需另行授權。先備份既有 GAS 版本與設定並部署新 GAS，使用合成案例確認舊／新 worker 相容；再發布已驗證 main 的 runner、Pages 腳本與 workflow。不要只替換 workflow 而漏掉相依模組。確認正式登入、權限、分支保護、Pages 網址及 release 可讀後，才驗收核可的作品流程。
- 程式回復採 main 上的可追溯還原提交；GAS 可回到先前部署版本，未知 trace 欄位仍保存在原 JSON，不刪工作資料。回到舊 GAS 會失去新追蹤與終態保護，回到舊 Pages workflow 亦會失去跨分支防護，須由維護者明確衡量，不應當成安全性等價。
- 離線測試不證明正式 GitHub 排程頻率、App 授權、Google 配額、真實網路回程或 GAS 部署版本。上線前仍須分別核對，不能用本頁當作已部署聲明。

## 重現與驗收

`tests/artwork-reliability.test.mjs` 覆蓋 client 分類、傳輸限額、批次與追蹤／終態；`tests/artwork-deployment.test.mjs` 使用實際本機 Git 歷史與外部服務替身。`tests/artwork-runner.test.mjs` 在獨立 VM 子程序執行真正 runner／部署入口，檔案、Git、npm、計時與網路邊界全部隔離，沒有正式存取。

完整驗收依[驗證指南](validation.md)：先打包後端，再以單一併發執行全部既有及新增測試，最後建置及產物檢查。Git 恢復案例使用真實隔離 Git 與本機合成遠端；對帳案例串接真正 runner、Pages 入口與 GAS。管理唯讀紀錄另以合成授權資料驗證桌機、手機、鍵盤、舊單及失效清除，不連正式服務。
