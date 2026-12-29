import test from "node:test";
import assert from "node:assert/strict";
import { workerClient } from "../scripts/lib/artwork-client.mjs";
import { artworkFailureSummary } from "../scripts/lib/artwork-errors.mjs";
import { runArtworkBatch } from "../scripts/lib/artwork-batch.mjs";
import {
  artworkBackend,
  artworkPayload,
  artworkPng,
} from "./helpers/artworks.mjs";

const env = {
  ARTWORK_API_URL: "https://script.google.com/macros/s/fixture/exec",
  ARTWORK_SITE_ID: "fixture",
  ARTWORK_WORKER_SECRET: "x".repeat(48),
};

test("舊 GAS 泛用錯誤仍能以完全相符的固定文案保留精確分類", async () => {
  for (const [code, message, expected] of [
    ["ATTACHMENT", "作品區塊下載失敗。", "DRIVE_DOWNLOAD"],
    ["CONFLICT", "工作租約已失效，請由新的工作接續。", "LEASE_EXPIRED"],
    [undefined, "作品區塊大小不符。", "DRIVE_SIZE"],
    [undefined, "作品區塊大小不符。private-canary", "UNKNOWN"],
  ]) {
    await assert.rejects(
      workerClient(
        env,
        async () => Response.json({ ok: false, error: { code, message } }),
        async () => {},
      )("download"),
      (error) =>
        error.code === expected && !error.stack.includes("private-canary"),
    );
  }
});

test("API 白名單錯誤碼跨 client 保留，後端自由訊息不流到例外或摘要", async () => {
  for (const [code, expected] of [
    ["FORBIDDEN", "FORBIDDEN"],
    ["CONFLICT", "CONFLICT"],
    ["DRIVE_DOWNLOAD", "DRIVE_DOWNLOAD"],
    ["made-up", "UNKNOWN"],
  ]) {
    await assert.rejects(
      workerClient(
        env,
        async () =>
          Response.json({
            ok: false,
            error: {
              code,
              message: "private-canary https://invalid.test/?ticket=secret",
            },
          }),
        async () => {},
      )("stored"),
      (error) => {
        assert.equal(error.code, expected);
        assert.match(
          artworkFailureSummary(error),
          new RegExp(`\\[${expected}\\]`),
        );
        assert.doesNotMatch(
          error.stack + artworkFailureSummary(error),
          /private-canary|ticket=secret/,
        );
        return true;
      },
    );
  }
});

test("暫時錯誤最多三次且同 envelope；永久、未知與業務錯誤一次停止", async () => {
  for (const code of [
    "BUSY",
    "GITHUB_TRANSIENT",
    "FORBIDDEN",
    "CONFLICT",
    "UNKNOWN",
  ]) {
    const bodies = [];
    const client = workerClient(
      env,
      async (_, options) => {
        bodies.push(options.body);
        return Response.json({
          ok: false,
          error: { code, message: "private-canary" },
        });
      },
      async () => {},
    );
    await assert.rejects(client("stored"), (error) => error.code === code);
    assert.equal(
      bodies.length,
      ["BUSY", "GITHUB_TRANSIENT"].includes(code) ? 3 : 1,
    );
    assert.equal(new Set(bodies).size, 1);
  }
});

test("實際批次控制：七件、五件、空批、首件失敗、連續失敗、期限及未知回報", async () => {
  for (const count of [0, 5, 7, 15]) {
    let claimed = 0;
    const result = await runArtworkBatch(
      async () => ({ job: claimed++ < count ? {} : null }),
      async () => true,
      "1:1",
    );
    assert.equal(result.processed, Math.min(10, count));
  }
  let processed = 0;
  const partial = await runArtworkBatch(
    async () => ({ job: processed < 7 ? {} : null }),
    async () => ++processed !== 1,
    "1:1",
  );
  assert.deepEqual(partial, { processed: 7, failures: 1 });
  assert.deepEqual(
    await runArtworkBatch(
      async () => ({ job: {} }),
      async () => false,
      "1:1",
    ),
    { processed: 3, failures: 3 },
  );
  let time = 0;
  assert.equal(
    (
      await runArtworkBatch(
        async () => ({ job: {} }),
        async () => {
          time += 31 * 60000;
          return true;
        },
        "1:1",
        () => time,
      )
    ).processed,
    1,
  );
  let calls = 0;
  await assert.rejects(
    runArtworkBatch(
      async () => {
        calls++;
        return { job: {} };
      },
      async () => {
        throw new Error("回報不明");
      },
      "1:1",
    ),
  );
  assert.equal(calls, 1);
});

function queued(service) {
  const input = artworkPayload();
  const saved = service.admin("save", input).data;
  service.admin("upload", {
    operationId: input.operationId,
    data: artworkPng.toString("base64"),
  });
  service.admin("publish", {
    operationId: input.operationId,
    revision: saved.revision,
    publicConfirmed: true,
    backupConfirmed: true,
  });
  return input.operationId;
}

test("管理追蹤有界、階段碼白名單、claim 重送不多計一次、舊記錄不補造", () => {
  const s = artworkBackend();
  const id = queued(s);
  const first = s.machine("claim", { owner: "1:1" });
  const auth = { operationId: id, leaseId: first.data.leaseId };
  assert.equal(first.data.job.trace.attempts, 1);
  for (let i = 0; i < 40; i++)
    s.machine("heartbeat", { ...auth, phase: i % 2 ? "download" : "verify" });
  const failed = s.machine("failed", {
    ...auth,
    phase: "private-canary",
    code: "https://invalid.test/?secret=private-canary",
  }).data;
  assert.equal(failed.trace.events.length, 24);
  assert.equal(failed.trace.events.at(-1).code, "UNKNOWN");
  assert.doesNotMatch(JSON.stringify(failed), /private-canary/);
  assert.equal(s.invoke("admin.artworks.list").ok, false);
  const job = s.context.artworkJob_(id);
  delete job.trace;
  s.context.writeArtworkJob_(job);
  assert.equal(s.context.artworkPublicJob_(job).trace, null);
  s.admin("publish", { operationId: id });
  const retried = s.machine("claim", { owner: "2:1" }).data;
  assert.equal(retried.job.trace.attempts, 1); // 自升級觀察起算，不宣稱歷史總次數。
  assert.ok(
    retried.job.trace.events.some((e) => e.event === "retry_requested"),
  );
});

test("部署確認與舊失敗回報交錯不倒退終態，舊 production 不能確認發布", () => {
  for (const final of ["published", "superseded"]) {
    const s = artworkBackend();
    const id = queued(s);
    const c = s.machine("claim", { owner: "1:1" }).data;
    const auth = { operationId: id, leaseId: c.leaseId };
    const sha = s.commit(c.job);
    s.machine("stored", { ...auth, commitSha: sha });
    s.remote.production = sha;
    if (final === "superseded") s.remote.commits.get(sha).manifest.items = [];
    assert.equal(s.machine("deployed", { commitSha: sha }).ok, true);
    assert.equal(
      s.machine("failed", { ...auth, code: "API_RESULT" }).data.state,
      final,
    );
    assert.equal(s.machine("claim", { owner: "2:1" }).data.job, null);
  }
  const s = artworkBackend();
  const id = queued(s);
  const c = s.machine("claim", { owner: "1:1" }).data;
  const sha = s.commit(c.job);
  s.remote.production = sha;
  s.remote.main = "e".repeat(40);
  assert.equal(
    s.machine("deployed", { commitSha: sha }).error.code,
    "CONFLICT",
  );
});

test("dispatch 暫時 503 只補送一次，永久錯誤及回應不明不盲目重送", () => {
  for (const status of [503, 403, 429, "lost"]) {
    const s = artworkBackend();
    let attempts = 0;
    const original = s.context.UrlFetchApp.fetch;
    s.context.Utilities.sleep = (ms) => assert.equal(ms, 1000);
    s.context.UrlFetchApp.fetch = (url, options) => {
      if (!url.endsWith("/dispatches")) return original(url, options);
      attempts++;
      if (status === "lost") throw new Error("private-canary");
      return { getResponseCode: () => status, getContentText: () => "" };
    };
    const id = queued(s);
    assert.equal(attempts, status === 503 ? 2 : 1);
    assert.equal(s.context.artworkJob_(id).state, "queued");
    assert.equal(
      s.context.artworkJob_(id).trace.events.at(-1).event,
      "dispatch_pending",
    );
  }
});

test("部署比對期間 main 前進，在寫入狀態前拒絕舊回報", () => {
  const s = artworkBackend();
  const id = queued(s);
  const c = s.machine("claim", { owner: "1:1" }).data;
  const auth = { operationId: id, leaseId: c.leaseId };
  const sha = s.commit(c.job);
  s.machine("stored", { ...auth, commitSha: sha });
  s.remote.production = sha;
  const original = s.context.UrlFetchApp.fetch;
  s.context.UrlFetchApp.fetch = (url, options) => {
    const response = original(url, options);
    if (url.includes("/compare/")) s.remote.main = "e".repeat(40);
    return response;
  };
  assert.equal(
    s.machine("deployed", { commitSha: sha }).error.code,
    "CONFLICT",
  );
  assert.equal(s.context.artworkJob_(id).state, "stored");
  assert.equal(s.properties.has("ARTWORK_LAST_DEPLOYED_SHA"), false);
});

test("stored 重送不重記已確認事件；舊 worker 未提供 phase/code 可正常完成失敗回報", () => {
  const s = artworkBackend();
  const id = queued(s);
  const c = s.machine("claim", { owner: "1:1" }).data;
  const auth = { operationId: id, leaseId: c.leaseId };
  const sha = s.commit(c.job);
  const first = s.machine("stored", { ...auth, commitSha: sha }).data;
  const second = s.machine("stored", { ...auth, commitSha: sha }).data;
  assert.deepEqual(second.trace, first.trace);
  const failed = s.machine("failed", auth).data;
  assert.equal(failed.state, "failed");
  assert.equal(failed.trace.events.at(-1).code, "UNKNOWN");
  s.remote.production = sha;
  s.machine("deployed", { commitSha: sha });
  const published = s.context.artworkJob_(id);
  assert.equal(published.state, "published");
  assert.equal(published.error, "");
  assert.equal(published.trace.events.at(-1).event, "published");
});
