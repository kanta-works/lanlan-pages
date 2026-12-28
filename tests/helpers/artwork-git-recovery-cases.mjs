// 真實隔離 Git／合成本機遠端；只替換 npm、GAS 與 HTTP，絕不連正式服務。
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import * as fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { service, advance } from "./artwork-runner-fixture.mjs";
import * as contract from "../../src/features/artworks/contract.js";
import * as artworks from "../../scripts/lib/artworks.mjs";
import * as errors from "../../scripts/lib/artwork-errors.mjs";
import { promoteArtwork } from "../../scripts/lib/artwork-promotion.mjs";
import { runArtworkBatch } from "../../scripts/lib/artwork-batch.mjs";

for (const mode of ["rejected", "accepted-lost", "build", "dirty"]) {
  test(`真實 Git：${mode} 不把環境或前件失敗轉嫁給後件`, async () => {
    const s = service(3);
    const base = await fs.mkdtemp(path.join(os.tmpdir(), "artwork-git-recovery-"));
    let work = path.join(base, "work");
    const remote = path.join(base, "remote.git");
    await fs.mkdir(work);
    const git = (args, cwd = work) =>
      execFileSync("git", args, {
        cwd,
        encoding: "utf8",
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1" },
      }).trim();
    git(["init", "--bare", remote], base);
    git(["init", "-b", "main"]);
    git(["config", "user.name", "合成測試"]);
    git(["config", "user.email", "fixture@example.invalid"]);
    await fs.mkdir(path.join(work, "content"));
    await fs.mkdir(path.join(work, "public/assets/artworks"), { recursive: true });
    await fs.writeFile(path.join(work, "content/artworks.json"), JSON.stringify(s.remote.manifest));
    await fs.writeFile(path.join(work, "content/works.json"), JSON.stringify(s.base));
    const original = "public/assets/artworks/chibi-99/" + "a".repeat(64) + "/original.png";
    await fs.mkdir(path.dirname(path.join(work, original)), { recursive: true });
    await fs.writeFile(path.join(work, original), "合成原檔");
    await fs.writeFile(path.join(work, "unrelated.txt"), "別人的既有資料");
    git(["add", "."]);
    git(["commit", "-m", "test(artworks): 合成基準"]);
    git(["remote", "add", "origin", remote]);
    git(["push", "-u", "origin", "main"]);
    git(["push", "origin", "HEAD:refs/heads/production"]);
    const baseline = git(["rev-parse", "HEAD"]);
    s.remote.main = s.remote.production = baseline;
    s.remote.commits.set(baseline, structuredClone(s.remote.manifest));
    const originalFetch = s.ctx.UrlFetchApp.fetch;
    s.ctx.UrlFetchApp.fetch = (url, options) => {
      if (!url.includes("/compare/")) return originalFetch(url, options);
      const [a, b] = url.split("/compare/")[1].split("...");
      const target = b === "main" ? s.remote.main : b;
      let status = "diverged";
      try {
        git(["merge-base", "--is-ancestor", a, target]);
        status = a === target ? "identical" : "ahead";
      } catch {}
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ status }) };
    };
    const hook = path.join(remote, "hooks/pre-receive");
    if (mode === "rejected") {
      await fs.writeFile(hook, "#!/bin/sh\nexit 1\n");
      // POSIX Git 只執行有執行權限的 hook，確保拒絕推送的故障確實生效。
      await fs.chmod(hook, 0o700);
    }
    if (mode === "dirty") await fs.writeFile(path.join(work, "unrelated.txt"), "別人的未提交資料");
    let attempts = 0,
      npmCalls = 0,
      inject = true;
    const commands = [];
    const run = async (command, args) => {
      if (command === "npm") {
        npmCalls++;
        if (inject && mode === "build" && npmCalls === 1)
          throw new errors.ArtworkWorkerError("PROCESS_FAILED");
        return "";
      }
      assert.equal(command, "git");
      commands.push(args);
      const result = git(args);
      if (args[0] === "push") {
        const [sha, ref] = args[2].split(":");
        if (ref.endsWith("/main")) {
          attempts++;
          s.remote.main = sha;
          s.remote.manifest = JSON.parse(git(["show", `${sha}:content/artworks.json`]));
          s.remote.commits.set(sha, structuredClone(s.remote.manifest));
          if (inject && mode === "accepted-lost")
            throw new errors.ArtworkWorkerError("PROCESS_FAILED");
        } else s.remote.production = sha;
      }
      return result;
    };
    async function execute(owner) {
      const logs = [];
      const context = vm.createContext({
        process: {
          env: {
            GITHUB_ACTIONS: "true",
            GITHUB_RUN_ID: String(owner),
            GITHUB_RUN_ATTEMPT: "1",
            GITHUB_REPOSITORY: "fixture/site",
          },
        },
        console: { log: (x) => logs.push(x), error: (x) => logs.push(x) },
        setInterval: () => 1,
        clearInterval() {},
        AbortSignal,
        fetch: async (url, options) => {
          assert.ok(url.endsWith("/installation/token") && options.method === "DELETE");
          return { ok: true };
        },
      });
      const bindings = {
        "node:fs/promises": fs,
        "node:path": { default: path },
        "node:os": { default: { tmpdir: () => base } },
        "./lib/paths.mjs": { root: work },
        "../src/features/artworks/contract.js": contract,
        "./lib/artworks.mjs": artworks,
        "./lib/artwork-media.mjs": {
          run,
          processArtwork() {
            throw Error("禁止下載");
          },
        },
        "./lib/artwork-client.mjs": {
          workerClient: () => async (a, p) => s.machine(a, p),
          installationToken: async () => "synthetic",
        },
        "./lib/artwork-promotion.mjs": { promoteArtwork },
        "./lib/artwork-download.mjs": {
          downloadArtwork() {
            throw Error("禁止下載");
          },
        },
        "./lib/artwork-errors.mjs": errors,
        "./lib/artwork-batch.mjs": { runArtworkBatch },
      };
      const mod = new vm.SourceTextModule(
        await fs.readFile(new URL("../../scripts/artwork-worker.mjs", import.meta.url), "utf8"),
        { context },
      );
      await mod.link((name) => {
        const values = bindings[name];
        assert.ok(values);
        return new vm.SyntheticModule(
          Object.keys(values),
          function () {
            for (const [k, v] of Object.entries(values)) this.setExport(k, v);
          },
          { context },
        );
      });
      await mod.evaluate();
      return { exit: context.process.exitCode || 0, logs };
    }
    const result = await execute(1);
    assert.equal(result.exit, 1);
    assert.equal(
      await fs.readFile(path.join(work, "unrelated.txt"), "utf8"),
      mode === "dirty" ? "別人的未提交資料" : "別人的既有資料",
    );
    assert.equal(git(["show", `${baseline}:${original}`]), "合成原檔");
    if (mode === "dirty") {
      assert.deepEqual(
        s.jobs().map((j) => j.state),
        ["queued", "queued", "queued"],
      );
      assert.equal(npmCalls, 0);
    } else if (mode === "build") {
      assert.deepEqual(
        s.jobs().map((j) => j.state),
        ["failed", "promoted", "promoted"],
        result.logs.join("\n"),
      );
      assert.equal(
        s.remote.manifest.items.some((item) => item.operationId === s.jobs()[0].operationId),
        false,
      );
      assert.equal(git(["status", "--porcelain"]), "");
    } else {
      assert.deepEqual(
        s.jobs().map((j) => j.state),
        ["processing", "queued", "queued"],
      );
      assert.equal(
        commands.some((args) => ["restore", "clean", "reset"].includes(args[0])),
        false,
      );
      assert.equal(git(["rev-parse", "origin/main"]) === baseline, mode === "rejected");
      if (mode === "rejected") await fs.unlink(hook);
      const savedWork = work;
      work = path.join(base, "recovery");
      git(["clone", "--branch", "main", remote, work], base);
      inject = false;
      advance(600001);
      const next = await execute(2);
      assert.equal(next.exit, 0, next.logs.join("\n"));
      assert.deepEqual(
        s.jobs().map((j) => j.state),
        ["promoted", "promoted", "promoted"],
      );
      assert.equal(attempts, 3);
      assert.equal(new Set(s.remote.manifest.items.map((item) => item.operationId)).size, 3);
      assert.equal(
        await fs.readFile(path.join(savedWork, "unrelated.txt"), "utf8"),
        "別人的既有資料",
      );
    }
  });
}
