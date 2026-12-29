import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { service, runWorker, advance } from "./artwork-runner-fixture.mjs";
import { deploymentService } from "../../scripts/lib/artwork-deployment.mjs";
import { workerClient } from "../../scripts/lib/artwork-client.mjs";
import * as errors from "../../scripts/lib/artwork-errors.mjs";
import { artworkDiagnosticLines } from "../../src/features/artworks/diagnostics.js";

async function pages(s, live, mode = "report", event = s.remote.production, lost = false) {
  const env = {
    GITHUB_REPOSITORY: "fixture/site",
    GITHUB_SHA: event,
    GITHUB_REF: "refs/heads/production",
    DEPLOY_BRANCH: "production",
    PAGE_URL: "https://example.invalid/",
    ARTWORKS_ENABLED: "true",
  };
  let reports = 0,
    output = "";
  const fetcher = async (url) => {
    const route = String(url);
    if (route.includes("release.json")) return Response.json({ commitSha: live });
    if (route.endsWith("heads/main")) return Response.json({ object: { sha: s.remote.main } });
    if (route.endsWith("heads/production"))
      return Response.json({ object: { sha: s.remote.production } });
    const [a, b] = route.split("/compare/")[1].split("...");
    return Response.json({
      status: Number.parseInt(a, 16) <= Number.parseInt(b, 16) ? "ahead" : "diverged",
    });
  };
  const context = vm.createContext({
    process: { env, argv: ["node", "fixture", mode] },
    console: { log() {}, error() {} },
  });
  const bindings = {
    "node:fs/promises": {
      appendFile: async (_, value) => {
        output += value;
      },
    },
    "node:timers/promises": { setTimeout: async () => {} },
    "./lib/artwork-client.mjs": {
      workerClient: () => async (action, payload) => {
        reports++;
        const result = s.machine(action, payload);
        if (lost) throw new errors.ArtworkWorkerError("API_RESULT");
        return result;
      },
    },
    "./lib/artwork-deployment.mjs": {
      deploymentService: (config) => deploymentService(config, fetcher),
    },
    "./lib/artwork-errors.mjs": errors,
  };
  const mod = new vm.SourceTextModule(
    await readFile(new URL("../../scripts/artwork-deployment.mjs", import.meta.url), "utf8"),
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
  return { reports, output, exit: context.process.exitCode || 0 };
}
function ordinaryMain(s, replaced = false) {
  const sha = "e".repeat(40);
  s.remote.manifest = structuredClone(s.remote.manifest);
  if (replaced) s.remote.manifest.items = [];
  s.remote.commits.set(sha, structuredClone(s.remote.manifest));
  s.remote.main = sha;
  return sha;
}

test("一、二、七件只部署末版，保存與部署版本分開且終態回報不改寫", async () => {
  for (const count of [1, 2, 7]) {
    const s = service(count);
    await runWorker(s);
    const sha = s.remote.production;
    assert.equal((await pages(s, sha)).exit, 0);
    for (const job of s.jobs()) {
      const projected = s.ctx.artworkPublicJob_(job);
      assert.equal(projected.deploymentSha, sha);
      assert.match(projected.deploymentConfirmedAt, /^2026-/);
      assert.equal(projected.state, "published");
    }
    if (count > 1) assert.notEqual(s.jobs()[0].commitSha, sha);
    const saved = structuredClone(s.jobs());
    advance(1000);
    await pages(s, sha);
    const next = ordinaryMain(s);
    s.remote.production = next;
    await pages(s, next);
    assert.deepEqual(s.jobs(), saved);
    assert.equal(s.ctx.artworkPublicJob_({}).deploymentSha, "");
    assert.equal(s.ctx.artworkPublicJob_({}).deploymentConfirmedAt, "");
  }
});

test("既有後台重試驗證目前 main：舊事件略過、已上線或尚未上線、已取代與回報遺失", async () => {
  for (const replaced of [false, true])
    for (const alreadyLive of [false, true]) {
      const s = service();
      await runWorker(s);
      const original = s.remote.production;
      const latest = ordinaryMain(s, replaced);
      const live = alreadyLive ? latest : original;
      assert.match((await pages(s, live, "check", original)).output, /current=false/);
      s.publish(s.jobs()[0]);
      const retry = await runWorker(s, { owner: 2 });
      assert.equal(retry.exitCode, 0, retry.logs.join("\n"));
      assert.equal(retry.npmCalls, 3);
      assert.equal(s.remote.production, latest);
      assert.equal(s.remote.mainPushes, 1);
      assert.equal(s.jobs()[0].state, "promoted");
      const check = await pages(s, live, "check");
      assert.match(check.output, alreadyLive ? /deploy=false/ : /deploy=true/);
      if (!alreadyLive) {
        assert.equal((await pages(s, live)).exit, 1);
        assert.equal(s.jobs()[0].state, "promoted");
      }
      assert.equal((await pages(s, latest, "report", latest, true)).exit, 1);
      const confirmed = structuredClone(s.jobs()[0]);
      assert.equal((await pages(s, latest)).exit, 0);
      assert.deepEqual(s.jobs()[0], confirmed);
      assert.equal(confirmed.state, replaced ? "superseded" : "published");
      assert.equal(confirmed.deploymentSha, latest);
      assert.equal(confirmed.commitSha, original);
      assert.equal((await pages(s, original, "report", original)).exit, 1);
    }
});

test("stored 中斷接續及 LAST_DEPLOYED_SHA 補終態逐件驗證，不借用不同部署或不同作品", async () => {
  const s = service();
  const c = s.claim();
  const sha = s.commit(c.job);
  s.call(c, "stored", { commitSha: sha });
  const latest = ordinaryMain(s);
  advance(600001);
  assert.equal((await runWorker(s, { owner: 2 })).exitCode, 0);
  assert.equal(s.jobs()[0].deploymentSha, undefined);
  await pages(s, latest);
  assert.equal(s.jobs()[0].deploymentSha, latest);
  for (const replaced of [false, true]) {
    const b = service();
    const claim = b.claim();
    const saved = b.commit(claim.job);
    b.call(claim, "stored", { commitSha: saved });
    const target = ordinaryMain(b, replaced);
    b.remote.production = target;
    b.props.set("ARTWORK_LAST_DEPLOYED_SHA", "1".repeat(40));
    assert.equal(b.call(claim, "promoted").state, "promoted");
    b.publish(b.jobs()[0]);
    const again = b.claim("2:1");
    b.props.set("ARTWORK_LAST_DEPLOYED_SHA", target);
    const done = b.call(again, "promoted");
    assert.equal(done.state, replaced ? "superseded" : "published");
    assert.equal(done.deploymentSha, target);
    assert.match(done.deploymentConfirmedAt, /^2026-/);
  }
});

test("重試對帳建置失敗、分歧或主線變版不推送、不誤報成功", async () => {
  for (const fault of ["build", "diverged", "changed", "lease"]) {
    const s = service();
    await runWorker(s);
    ordinaryMain(s);
    if (fault === "diverged") s.remote.production = "f".repeat(40);
    const before = s.remote.productionPushes;
    s.publish(s.jobs()[0]);
    const result = await runWorker(s, {
      owner: 2,
      failNpm: fault === "build",
      onNpm: () => {
        if (fault === "changed") s.remote.main = "f".repeat(40);
        if (fault === "lease") advance(600001);
      },
    });
    assert.equal(result.exitCode, 1);
    assert.equal(s.remote.productionPushes, before);
    assert.equal(s.jobs()[0].deploymentSha, undefined);
    assert.equal(s.jobs()[0].state, "stored");
  }
});

test("所有白名單錯誤穿過 client、GAS failed、授權投影與唯讀介面，未知內容不外洩", async () => {
  const source = await readFile(
    new URL("../../scripts/lib/artwork-errors.mjs", import.meta.url),
    "utf8",
  );
  const codes = [...source.matchAll(/^  ([A-Z_]+): "/gm)].map((match) => match[1]);
  const env = {
    ARTWORK_API_URL: "https://script.google.com/macros/s/fixture/exec",
    ARTWORK_SITE_ID: "fixture",
    ARTWORK_WORKER_SECRET: "x".repeat(48),
  };
  for (const code of codes) {
    let failure;
    try {
      await workerClient(
        env,
        async () => Response.json({ ok: false, error: { code, message: "private-canary" } }),
        async () => {},
      )("stored");
    } catch (error) {
      failure = error;
    }
    assert.equal(failure.code, code);
    const s = service();
    const c = s.claim();
    const job = s.call(c, "failed", { code: failure.code, phase: "verify" });
    assert.equal(job.trace.events.at(-1).code, code);
    const lines = artworkDiagnosticLines(job).join("\n");
    assert.ok(lines.includes(code));
    assert.ok(!lines.includes("private-canary"));
  }
  assert.ok(
    artworkDiagnosticLines({
      trace: {
        events: [
          {
            event: "failed",
            code: "private-canary",
            phase: "private-canary",
            at: "private-canary",
          },
        ],
      },
      commitSha: "private-canary",
      deploymentSha: "private-canary",
    }).every((line) => !line.includes("private-canary")),
  );
});
