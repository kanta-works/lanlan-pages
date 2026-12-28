import test from "node:test";
import assert from "node:assert/strict";
import { service, runWorker, advance } from "./artwork-runner-fixture.mjs";

test("執行真正 runner：七件同批、五件無派送、空批", async () => {
  for (const count of [0, 5, 7]) {
    const s = service(count);
    const r = await runWorker(s);
    assert.equal(r.exitCode, 0, r.logs.join("\n"));
    assert.equal(s.jobs().filter((j) => j.state === "promoted").length, count);
    assert.equal(s.remote.dispatches, 0);
    assert.equal(s.remote.mainPushes, count);
  }
});
test("真正 runner 首件建置失敗後還原受管產物，其餘六件接續", async () => {
  const s = service(7);
  const r = await runWorker(s, { failFirstNpm: true });
  assert.equal(r.exitCode, 1);
  assert.equal(s.jobs().filter((j) => j.state === "failed").length, 1);
  assert.equal(
    s.jobs().filter((j) => j.state === "promoted").length,
    6,
    r.logs.join("\n"),
  );
  assert.equal(s.jobs()[0].trace.events.at(-1).phase, "validate");
});
test("真正 runner 連續三件失敗停止；原始 dirty checkout 不清理或接續", async () => {
  const s = service(7);
  await runWorker(s, { failNpm: true });
  assert.equal(s.jobs().filter((j) => j.state === "failed").length, 3);
  assert.equal(s.jobs().filter((j) => j.state === "queued").length, 4);
  const dirty = service(2);
  const r = await runWorker(dirty, { dirty: true });
  assert.equal(r.exitCode, 1);
  assert.equal(dirty.jobs()[1].state, "queued");
});
test("保存後回報中斷：未知 failed 結果停止，過期後從 Git 接續無重複提交", async () => {
  const s = service();
  const first = await runWorker(s, {
    storedLostBeforeMutation: true,
    failedReportLost: true,
  });
  assert.equal(first.exitCode, 1);
  assert.equal(s.remote.mainPushes, 1);
  advance(600001);
  const next = await runWorker(s, { owner: 2 });
  assert.equal(next.exitCode, 0, next.logs.join("\n"));
  assert.equal(s.remote.mainPushes, 1);
  assert.equal(next.npmCalls, 0);
});
test("promoted 回報遺失不盲目重部署；明確重試同一工作才接續", async () => {
  const s = service();
  const r = await runWorker(s, { promotedLostAfterMutation: true });
  assert.equal(r.exitCode, 1);
  assert.equal(s.jobs()[0].state, "promoted");
  assert.equal(s.claim().job, null);
  s.publish(s.jobs()[0]);
  const next = await runWorker(s, { owner: 2 });
  assert.equal(next.exitCode, 0);
  assert.equal(s.remote.mainPushes, 1);
  assert.equal(s.remote.deploymentDispatches, 1);
});
test("並行、續期、跨請求重送、過期及舊回報受到租約與終態保護", () => {
  const s = service(2);
  const e = s.envelope("claim", { owner: "1:1" });
  const c = s.deliver(e);
  assert.deepEqual(s.deliver(e), c);
  assert.equal(s.jobs()[0].trace.attempts, 1);
  assert.equal(s.claim("2:1").busy, true);
  advance(590000);
  s.call(c, "heartbeat");
  advance(10001);
  assert.equal(s.claim("2:1").busy, true);
  advance(590000);
  const next = s.claim("2:1");
  assert.equal(next.job.trace.attempts, 2);
  assert.throws(
    () => s.call(c, "failed"),
    (e) => e.code === "CONFLICT",
  );
  const failed = s.envelope("failed", {
    operationId: next.job.operationId,
    leaseId: next.leaseId,
  });
  s.deliver(failed);
  const other = s.claim("3:1");
  const lease = s.props.get("ARTWORK_LEASE");
  s.deliver(failed);
  assert.equal(s.props.get("ARTWORK_LEASE"), lease);
  assert.equal(s.call(other, "heartbeat").active, true);
});
