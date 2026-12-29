import test from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { run } from "../scripts/lib/artwork-media.mjs";
import {
  deploymentGate,
  deploymentService,
} from "../scripts/lib/artwork-deployment.mjs";

test("實際合成 Git 歷史：新 main 舊 production、正常快轉、重送、分歧及還原提交", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "artwork-deployment-test-"));
  const git = (args) => run("git", args, { cwd: dir });
  await git(["init", "-b", "main"]);
  await git(["config", "user.name", "虛構測試"]);
  await git(["config", "user.email", "fixture@example.invalid"]);
  const commit = async (value) => {
    await writeFile(path.join(dir, "fixture.txt"), value);
    await git(["add", "."]);
    await git(["commit", "-m", "test(artworks): 合成版本"]);
    return git(["rev-parse", "HEAD"]);
  };
  const first = await commit("第一版");
  const next = await commit("第二版");
  const compare = async (a, b) => {
    if (a === b) return "identical";
    try {
      await git(["merge-base", "--is-ancestor", a, b]);
      return "ahead";
    } catch {
      return "diverged";
    }
  };
  const gate = (branch, sha, main, production, liveSha) =>
    deploymentGate({
      branch,
      sha,
      heads: { main, production },
      liveSha,
      compare,
    });
  assert.equal(await gate("production", first, next, first, next), false);
  assert.equal(await gate("production", next, next, next, first), true);
  assert.equal(await gate("main", next, next, first, next), true);
  await git(["checkout", "-b", "divergent", first]);
  const divergent = await commit("分歧");
  await assert.rejects(
    gate("main", next, next, divergent, first),
    (e) => e.code === "DEPLOY_VERSION",
  );
  await assert.rejects(
    gate("main", next, next, first, divergent),
    (e) => e.code === "DEPLOY_VERSION",
  );
  await git(["checkout", "main"]);
  await git(["revert", "--no-edit", next]);
  const restored = await git(["rev-parse", "HEAD"]);
  assert.equal(await gate("main", restored, restored, next, next), true);
  assert.equal(await readFile(path.join(dir, "fixture.txt"), "utf8"), "第一版");
});

test("外部服務替身：兩次讀取間主線改變便停止；未知版本、網路錯誤均安全關閉", async () => {
  const first = "1".repeat(40),
    next = "2".repeat(40);
  const env = {
    GITHUB_REPOSITORY: "fixture/site",
    PAGE_URL: "https://example.invalid/",
    GITHUB_SHA: next,
    DEPLOY_BRANCH: "production",
  };
  for (const mode of ["stable", "race", "unknown", "network"]) {
    let mainReads = 0;
    const fetcher = async (url) => {
      if (mode === "network") throw new Error("private-canary");
      if (String(url).includes("release.json"))
        return Response.json({
          commitSha: mode === "unknown" ? "private-canary" : first,
        });
      if (String(url).endsWith("heads/main")) {
        mainReads++;
        return Response.json({
          object: { sha: mode === "race" && mainReads > 1 ? first : next },
        });
      }
      if (String(url).endsWith("heads/production"))
        return Response.json({ object: { sha: next } });
      return Response.json({ status: "ahead" });
    };
    const service = deploymentService(env, fetcher);
    if (["network", "unknown"].includes(mode))
      await assert.rejects(
        service.gate(),
        (e) =>
          e.code === "DEPLOY_VERSION" && !e.stack.includes("private-canary"),
      );
    else assert.equal(await service.gate(), mode === "stable");
  }
});

test("workflow 保留事件 SHA、單一部署併發組、回報與避免同版重部署的獨立條件", async () => {
  const workflow = await readFile(
    new URL("../.github/workflows/pages.yml", import.meta.url),
    "utf8",
  );
  assert.match(workflow, /group: github-pages\s+cancel-in-progress: false/);
  assert.equal(
    (workflow.match(/ref: \$\{\{ github.sha \}\}/g) || []).length,
    2,
  );
  assert.match(
    workflow,
    /outputs:\s+page_url: \$\{\{ steps.pages.outputs.base_url \}\}/,
  );
  assert.match(workflow, /if: steps.version.outputs.deploy == 'true'/);
  assert.match(workflow, /if: steps.version.outputs.current == 'true'/);
  assert.equal(
    (
      workflow.match(/PAGE_URL: \$\{\{ needs.build.outputs.page_url \}\}/g) ||
      []
    ).length,
    2,
  );
  assert.doesNotMatch(workflow, /contents: write|force|bypass/i);
});
