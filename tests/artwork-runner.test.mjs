import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

const childEnv = { ...process.env };
delete childEnv.NODE_TEST_CONTEXT;

for (const [file, expected] of [
  ["artwork-git-recovery-cases.mjs", 4],
  ["artwork-reconciliation-cases.mjs", 5],
]) {
  test(`執行隔離恢復回歸：${file}`, async () => {
    const result = await promisify(execFile)(
      process.execPath,
      [
        "--experimental-vm-modules",
        "--test",
        "--test-concurrency=1",
        fileURLToPath(new URL(`./helpers/${file}`, import.meta.url)),
      ],
      { env: childEnv, timeout: 120000, maxBuffer: 1000000, windowsHide: true },
    );
    assert.match(result.stdout, new RegExp(`pass ${expected}\\b`));
  });
}

test("隔離 VM 執行完整 runner 原碼與故障案例（所有外部邊界皆替身）", async () => {
  const result = await promisify(execFile)(
    process.execPath,
    [
      "--experimental-vm-modules",
      "--test",
      "--test-concurrency=1",
      fileURLToPath(
        new URL("./helpers/artwork-runner-cases.mjs", import.meta.url),
      ),
    ],
    { env: childEnv, timeout: 30000, maxBuffer: 1000000, windowsHide: true },
  );
  assert.match(result.stdout, /pass 6/);
});

test("隔離 VM 執行真正部署核對與回報入口", async () => {
  const result = await promisify(execFile)(
    process.execPath,
    [
      "--experimental-vm-modules",
      "--test",
      "--test-concurrency=1",
      fileURLToPath(
        new URL("./helpers/artwork-deployment-cases.mjs", import.meta.url),
      ),
    ],
    { env: childEnv, timeout: 30000, maxBuffer: 1000000, windowsHide: true },
  );
  assert.match(result.stdout, /pass 3/);
});
