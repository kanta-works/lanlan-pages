// 僅使用目前來源原碼、合成列、記憶體 Git/Sheets 與固定時鐘。沒有真實 fetch 或子程序。
import assert from "node:assert/strict";
import vm from "node:vm";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createHash, createHmac } from "node:crypto";
import * as contract from "../../src/features/artworks/contract.js";
import * as artworks from "../../scripts/lib/artworks.mjs";
import { promoteArtwork } from "../../scripts/lib/artwork-promotion.mjs";
import { runArtworkBatch } from "../../scripts/lib/artwork-batch.mjs";
import * as errors from "../../scripts/lib/artwork-errors.mjs";

const dir = path.resolve(import.meta.dirname, "../..");
const source = (f) => readFileSync(path.join(dir, f), "utf8");
const NativeDate = Date;
let now = NativeDate.parse("2026-12-28T00:00:00Z");
class FixedDate extends NativeDate {
  constructor(...args) {
    super(...(args.length ? args : [now]));
  }
  static now() {
    return now;
  }
}
globalThis.Date = FixedDate;
let serial = 0;
const uuid = () =>
  `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`;
const sha = (n) => n.toString(16).padStart(40, "0");
const clone = (x) => JSON.parse(JSON.stringify(x));
const secret = "synthetic-worker-secret-only-000000000000000000000000";
export function service(count = 1, initial = "queued") {
  const rows = [["operationId", "recordJson"]];
  let locked = false;
  const props = new Map(
    Object.entries({
      ARTWORKS_ENABLED: "true",
      ARTWORK_SITE_ID: "fixture",
      ARTWORK_GITHUB_REPO: "fixture/site",
      ARTWORK_GITHUB_APP_ID: "1",
      ARTWORK_GITHUB_INSTALLATION_ID: "2",
      ARTWORK_WORKER_SECRET: secret,
      SESSION_SECRET: secret,
      SPREADSHEET_ID: "fixture",
    }),
  );
  const base = Array.from({ length: count }, (_, i) => ({
    id: `chibi-${i + 1}`,
    category: "chibi",
    title: "合成原作",
    type: "image",
    src: "synthetic.png",
    poster: "synthetic.png",
    width: 1,
    height: 1,
    revision: 0,
  }));
  const remote = {
    manifest: { version: 1, items: [] },
    main: sha(1),
    production: sha(1),
    commits: new Map([[sha(1), { version: 1, items: [] }]]),
    history: new Map(),
    dispatches: 0,
    failDispatch: false,
    localSha: null,
    localManifest: null,
    mainPushes: 0,
    productionPushes: 0,
    deploymentDispatches: 0,
  };
  const stats = { writes: 0, lockCalls: 0, heartbeats: 0, api: [] };
  const sheet = {
    getLastRow: () => rows.length,
    getMaxRows: () => 10000,
    getRange(row, col, height, width) {
      return {
        getValues: () =>
          Array.from({ length: height }, (_, i) =>
            Array.from(
              { length: width },
              (_, j) => rows[row - 1 + i]?.[col - 1 + j] ?? "",
            ),
          ),
        setValues(values) {
          stats.writes++;
          values.forEach((v, i) => (rows[row - 1 + i] = [...v]));
        },
      };
    },
  };
  class OrderError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }
  const properties = {
    getProperty: (k) => props.get(k) || null,
    setProperty(k, v) {
      props.set(k, v);
    },
    deleteProperty: (k) => props.delete(k),
  };
  const blob = (bytes) => ({
    getDataAsString: () => Buffer.from(bytes).toString("utf8"),
  });
  const ctx = vm.createContext({
    Date: FixedDate,
    JSON,
    Math,
    Number,
    Object,
    String,
    Array,
    Boolean,
    RegExp,
    Error,
    console: { log() {}, error() {} },
    Core_: {
      OrderError,
      requireValue(v, m, c = "VALIDATION") {
        if (!v) throw new OrderError(c, m);
      },
    },
    ArtworkCore_: contract,
    ARTWORK_BASE_: base,
    PropertiesService: { getScriptProperties: () => properties },
    SpreadsheetApp: {
      openById: () => ({
        getSheetByName: (name) => {
          assert.equal(name, "ArtworkJobs");
          return sheet;
        },
      }),
      flush() {},
    },
    LockService: {
      getScriptLock: () => ({
        tryLock(ms) {
          assert.equal(ms, 10000);
          stats.lockCalls++;
          if (locked) return false;
          locked = true;
          return true;
        },
        releaseLock() {
          locked = false;
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({ get: () => "synthetic-cached-token", put() {} }),
    },
    Utilities: {
      getUuid: uuid,
      computeHmacSha256Signature: (s, k) => [
        ...createHmac("sha256", k).update(s).digest(),
      ],
      computeDigest: (alg, s) => [...createHash("sha256").update(s).digest()],
      DigestAlgorithm: { SHA_256: "sha256" },
      Charset: { UTF_8: "utf8" },
      base64EncodeWebSafe: (b) => Buffer.from(b).toString("base64url"),
      base64Decode: (s) => [...Buffer.from(s, "base64")],
      newBlob: blob,
    },
    UrlFetchApp: {
      fetch(url, options) {
        assert.ok(
          url.startsWith("https://api.github.com/repos/fixture/site/"),
          "只允許合成 GitHub 替身路由",
        );
        const route = url.split("/repos/fixture/site/")[1];
        let code = 200;
        let body;
        if (route.endsWith("/dispatches")) {
          remote.dispatches++;
          code = remote.failDispatch ? 500 : 204;
          body = null;
        } else if (route.startsWith("git/ref/heads/"))
          body = { object: { sha: remote[route.split("/").at(-1)] } };
        else if (route.startsWith("compare/")) {
          const [a, b] = route.slice(8).split("...");
          const target = b === "main" ? remote.main : b;
          body = {
            status:
              remote.commits.has(a) &&
              remote.commits.has(target) &&
              Number.parseInt(a, 16) <= Number.parseInt(target, 16)
                ? a === target
                  ? "identical"
                  : "ahead"
                : "diverged",
          };
        } else if (route.startsWith("contents/content/artworks.json?ref=")) {
          const ref = route.split("=")[1];
          const manifest =
            ref === "main" ? remote.manifest : remote.commits.get(ref);
          assert.ok(manifest);
          const text = JSON.stringify(manifest);
          body = {
            content: Buffer.from(text).toString("base64"),
            encoding: "base64",
            size: Buffer.byteLength(text),
          };
        } else throw new Error("未核可的合成路由");
        return {
          getResponseCode: () => code,
          getContentText: () => (body === null ? "" : JSON.stringify(body)),
        };
      },
    },
  });
  for (const f of [
    "Auth.gs",
    "Artworks.gs",
    "ArtworkGitHub.gs",
    "ArtworkWorker.gs",
  ])
    vm.runInContext(source("backend/apps-script/" + f), ctx, { filename: f });
  for (let i = 0; i < count; i++)
    ctx.writeArtworkJob_({
      operationId: uuid(),
      siteId: "fixture",
      state: initial,
      revision: 1,
      action: "upsert",
      work: {
        id: base[i].id,
        category: "chibi",
        title: "合成作品",
        alt: "合成",
        description: "離線",
      },
      expectedRevision: 0,
      file: null,
      cleanup: "not_needed",
      createdAt: new FixedDate().toISOString(),
      updatedAt: new FixedDate().toISOString(),
      publicConfirmed: true,
      backupConfirmed: true,
      retryRequested: false,
    });
  const jobs = () => rows.slice(1).map((row) => JSON.parse(row[1]));
  const envelope = (action, payload = {}) => {
    const body = JSON.stringify({ siteId: "fixture", action, ...payload });
    const timestamp = now;
    const nonce = uuid();
    return {
      body,
      timestamp,
      nonce,
      signature: createHmac("sha256", secret)
        .update(`${timestamp}.${nonce}.${body}`)
        .digest("hex"),
    };
  };
  const deliver = (e) => clone(ctx.artworkWorker_(e));
  const machine = (a, p) => deliver(envelope(a, p));
  const claim = (owner = "1:1") => machine("claim", { owner });
  const call = (c, a, p = {}) =>
    machine(a, { operationId: c.job.operationId, leaseId: c.leaseId, ...p });
  const publish = (job) =>
    ctx.publishArtwork_({
      operationId: job.operationId,
      revision: job.revision,
      publicConfirmed: true,
      backupConfirmed: true,
    });
  const commit = (job) => {
    remote.manifest = artworks.applyArtworkJob(
      remote.manifest,
      base,
      job,
      null,
    );
    const id = sha(remote.commits.size + 1);
    remote.main = id;
    remote.commits.set(id, clone(remote.manifest));
    remote.history.set(job.operationId, id);
    return id;
  };
  const finish = (c) => {
    const id = c.job.commitSha || commit(c.job);
    call(c, "stored", { commitSha: id });
    remote.production = id;
    call(c, "promoted");
    return id;
  };
  return {
    ctx,
    props,
    rows,
    jobs,
    base,
    stats,
    remote,
    envelope,
    deliver,
    machine,
    claim,
    call,
    publish,
    commit,
    finish,
  };
}

export async function runWorker(s, options = {}) {
  const root = "/isolated-fixture";
  let currentManifest = clone(s.remote.manifest);
  let rpcCount = 0;
  let failedCalls = 0;
  let npmCalls = 0;
  const logs = [];
  const requests = [];
  const git = async (cmd, args) => {
    if (cmd === "npm") {
      npmCalls++;
      options.onNpm?.();
      if (options.failNpm || (options.failFirstNpm && npmCalls === 1))
        throw new Error("合成建置失敗");
      return "";
    }
    assert.equal(cmd, "git");
    if (args[0] === "status") return options.dirty ? "unexpected.txt" : "";
    if (args[0] === "checkout") {
      currentManifest = clone(s.remote.manifest);
      return "";
    }
    if (args[0] === "log")
      return s.remote.history.get(args.at(-1).split(": ")[1]) || "";
    if (args[0] === "diff") return "content/artworks.json";
    if (args.includes("commit")) {
      s.remote.localSha = sha(s.remote.commits.size + 1);
      s.remote.localManifest = clone(currentManifest);
      return "";
    }
    if (args[0] === "rev-parse")
      return args[1] === "origin/main" ? s.remote.main : s.remote.localSha;
    if (args[0] === "push") {
      const [id, ref] = args[2].split(":");
      if (ref.endsWith("/main")) {
        s.remote.mainPushes++;
        s.remote.main = id;
        s.remote.manifest = clone(s.remote.localManifest);
        s.remote.commits.set(id, clone(s.remote.manifest));
        for (const item of currentManifest.items)
          s.remote.history.set(item.operationId, id);
      } else {
        s.remote.productionPushes++;
        s.remote.production = id;
      }
      return "";
    }
    if (args[0] === "ls-remote")
      return (
        (args[2].endsWith("/main") ? s.remote.main : s.remote.production) +
        "\t" +
        args[2]
      );
    if (args[0] === "merge-base") {
      if (args[1] === "--is-ancestor") {
        if (
          Number.parseInt(
            args[2] === "origin/production" ? s.remote.production : args[2],
            16,
          ) > Number.parseInt(args[3], 16)
        )
          throw new Error("不是祖先");
        return "";
      }
      return Number.parseInt(args[1], 16) <= Number.parseInt(args[2], 16)
        ? args[1]
        : args[2];
    }
    if (args[0] === "restore") {
      currentManifest = clone(s.remote.manifest);
      return "";
    }
    if (["fetch", "add", "clean"].includes(args[0])) return "";
    throw new Error("未核可的 Git 替身指令");
  };
  const rpc = async (action, payload) => {
    rpcCount++;
    requests.push(action);
    if (action === "failed") {
      failedCalls++;
      if (options.failedReportLost) throw new Error("合成回報未送達");
    }
    if (action === "stored" && options.storedLostBeforeMutation)
      throw new Error("合成 stored 未送達");
    const result = s.machine(action, payload);
    if (action === "promoted" && options.promotedLostAfterMutation)
      throw new Error("合成 promoted 結果遺失");
    return result;
  };
  const fs = {
    async readFile(file) {
      if (file.endsWith("content/artworks.json"))
        return JSON.stringify(currentManifest);
      if (file.endsWith("content/works.json")) return JSON.stringify(s.base);
      throw new Error("未核可的虛擬檔案讀取");
    },
    async writeFile(file, data) {
      if (file.endsWith("content/artworks.json"))
        currentManifest = JSON.parse(data);
      else assert.ok(file.endsWith("askpass.sh"));
    },
    async mkdir() {},
    async mkdtemp() {
      return "/isolated-auth";
    },
    async chmod() {},
    async readdir() {
      return [];
    },
    async rm(file) {
      assert.ok(file === "/isolated-auth/askpass.sh");
    },
  };
  const ctx = vm.createContext({
    Date: FixedDate,
    console: { log: (x) => logs.push(x), error: (x) => logs.push(x) },
    process: {
      env: {
        GITHUB_ACTIONS: "true",
        GITHUB_RUN_ID: String(options.owner || 1),
        GITHUB_RUN_ATTEMPT: "1",
        GITHUB_TOKEN: "synthetic",
        GITHUB_REPOSITORY: "fixture/site",
      },
    },
    setInterval(fn, delay) {
      assert.equal(delay, 60000);
      return 1;
    },
    clearInterval() {},
    AbortSignal,
    fetch: async (url, opt) => {
      if (url.endsWith("/pages.yml/dispatches")) {
        s.remote.deploymentDispatches++;
        return { ok: true };
      }
      assert.equal(url, "https://api.github.com/installation/token");
      assert.equal(opt.method, "DELETE");
      return { ok: true };
    },
  });
  const modules = {
    "node:fs/promises": fs,
    "node:path": { default: path.posix },
    "node:os": { default: { tmpdir: () => "/isolated-tmp" } },
    "./lib/paths.mjs": { root },
    "../src/features/artworks/contract.js": contract,
    "./lib/artworks.mjs": artworks,
    "./lib/artwork-media.mjs": {
      run: git,
      processArtwork() {
        throw new Error("不允許真實媒體處理");
      },
    },
    "./lib/artwork-client.mjs": {
      workerClient: () => rpc,
      installationToken: async () => "synthetic",
    },
    "./lib/artwork-promotion.mjs": { promoteArtwork },
    "./lib/artwork-download.mjs": {
      downloadArtwork() {
        throw new Error("不允許真實下載");
      },
    },
    "./lib/artwork-errors.mjs": errors,
    "./lib/artwork-batch.mjs": { runArtworkBatch },
  };
  const module = new vm.SourceTextModule(source("scripts/artwork-worker.mjs"), {
    context: ctx,
    identifier: "fixed-artwork-worker",
  });
  await module.link((spec) => {
    assert.ok(modules[spec], `未核可的模組 ${spec}`);
    const exports = modules[spec];
    return new vm.SyntheticModule(
      Object.keys(exports),
      function () {
        for (const [key, value] of Object.entries(exports))
          this.setExport(key, value);
      },
      { context: ctx },
    );
  });
  let error = null;
  try {
    await module.evaluate();
  } catch (e) {
    error = e.message;
  }
  return {
    error,
    exitCode: ctx.process.exitCode || 0,
    rpcCount,
    failedCalls,
    npmCalls,
    requests,
    logs,
  };
}

export function advance(ms) {
  now += ms;
}
