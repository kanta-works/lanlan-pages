import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { deploymentService } from "../../scripts/lib/artwork-deployment.mjs";
import * as errors from "../../scripts/lib/artwork-errors.mjs";

async function execute({
  mode = "report",
  branch = "production",
  live = "new",
  lost = false,
  stale = false,
} = {}) {
  const sha = "2".repeat(40);
  let reports = 0,
    writes = "",
    releaseReads = 0;
  const env = {
    GITHUB_REPOSITORY: "fixture/site",
    GITHUB_SHA: sha,
    GITHUB_REF: `refs/heads/${branch}`,
    DEPLOY_BRANCH: branch,
    PAGE_URL: "https://example.invalid/",
    ARTWORKS_ENABLED: "true",
  };
  const fetcher = async (url) => {
    if (String(url).includes("release.json")) {
      releaseReads++;
      return Response.json({
        commitSha: live === "new" ? sha : "1".repeat(40),
      });
    }
    if (String(url).includes("/compare/"))
      return Response.json({ status: "ahead" });
    return Response.json({
      object: {
        sha: stale && String(url).endsWith("heads/main") ? "3".repeat(40) : sha,
      },
    });
  };
  const logs = [];
  const context = vm.createContext({
    process: { env, argv: ["node", "fixture", mode] },
    console: {
      log: (text) => logs.push(text),
      error: (text) => logs.push(text),
    },
  });
  const bindings = {
    "node:fs/promises": {
      appendFile: async (_, value) => {
        writes += value;
      },
    },
    "node:timers/promises": { setTimeout: async () => {} },
    "./lib/artwork-client.mjs": {
      workerClient: () => async () => {
        reports++;
        if (lost) throw new errors.ArtworkWorkerError("API_RESULT");
      },
    },
    "./lib/artwork-deployment.mjs": {
      deploymentService: (config) => deploymentService(config, fetcher),
    },
    "./lib/artwork-errors.mjs": errors,
  };
  const module = new vm.SourceTextModule(
    await readFile(
      new URL("../../scripts/artwork-deployment.mjs", import.meta.url),
      "utf8",
    ),
    { context },
  );
  await module.link((name) => {
    const values = bindings[name];
    assert.ok(values);
    return new vm.SyntheticModule(
      Object.keys(values),
      function () {
        for (const [key, value] of Object.entries(values))
          this.setExport(key, value);
      },
      { context },
    );
  });
  await module.evaluate();
  return {
    reports,
    writes,
    releaseReads,
    failed: context.process.exitCode === 1,
    logs,
  };
}
test("真正部署入口：同版只回報、舊 production 略過、正常版本准許部署", async () => {
  assert.match(
    (await execute({ mode: "check" })).writes,
    /current=true\ndeploy=false/,
  );
  assert.match(
    (await execute({ mode: "check", live: "old" })).writes,
    /current=true\ndeploy=true/,
  );
  assert.match(
    (await execute({ mode: "check", stale: true })).writes,
    /current=false\ndeploy=false/,
  );
});
test("真正部署入口：main 不回報、production 回報、遺失後可對帳重報", async () => {
  assert.equal((await execute({ branch: "main" })).reports, 0);
  assert.equal((await execute()).reports, 1);
  const lost = await execute({ lost: true });
  assert.equal(lost.failed, true);
  assert.match(lost.logs.join("\n"), /API_RESULT/);
  assert.equal(
    (await execute({ mode: "check" })).writes,
    "current=true\ndeploy=false\n",
  );
  assert.equal((await execute()).failed, false);
});
test("真正部署入口：網站不符八次停止、新主線搶先出現不回報成功", async () => {
  const failed = await execute({ live: "old" });
  assert.equal(failed.failed, true);
  assert.equal(failed.releaseReads, 8);
  assert.equal(failed.reports, 0);
  const stale = await execute({ stale: true });
  assert.equal(stale.failed, true);
  assert.equal(stale.reports, 0);
});
