// 不自行 dispatch；以同一次執行接續有限數量，避免五件後只剩稀疏 cron。
export async function runArtworkBatch(
  rpc,
  processJob,
  owner,
  now = Date.now,
  prepare = async () => {},
) {
  const deadline = now() + 30 * 60 * 1000;
  let processed = 0;
  let failures = 0;
  let consecutiveFailures = 0;
  while (processed < 10 && now() < deadline && consecutiveFailures < 3) {
    await prepare();
    if (now() >= deadline) break;
    const { job, leaseId } = await rpc("claim", { owner });
    if (!job) break;
    // processJob 只有在失敗已被 GAS 確認、工作目錄已安全還原後才回 false。
    // 回應不明或失去租約必須 throw，停止這批，不盲目接著領取。
    const completed = await processJob(job, leaseId);
    processed++;
    if (completed) consecutiveFailures = 0;
    else {
      failures++;
      consecutiveFailures++;
    }
  }
  return { processed, failures };
}
