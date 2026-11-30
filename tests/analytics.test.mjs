import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { renderAnalytics } from "../scripts/lib/analytics.mjs";

const template = await readFile(new URL("../src/templates/analytics.html", import.meta.url), "utf8");
const analytics = { measurementId: "G-TEST123456", hostname: "lanlan.example.test" };
const publicPages = [
  { source: "home", path: "/", title: "作品集" },
  { source: "commission", path: "/commission/", title: "委託表單" },
  { source: "progress", path: "/progress/", title: "委託進度" },
];

function preparePage({ page = publicPages[0], url, referrer = "", dataLayer } = {}) {
  const html = renderAnalytics(template, analytics, page);
  const script = html.match(/<script id="site-analytics">([\s\S]*?)<\/script>/)[1];
  const loadedScripts = [];
  const commandsAtLoad = [];
  const window = dataLayer ? { dataLayer } : {};
  const context = vm.createContext({
    window,
    location: new URL(url || `https://${analytics.hostname}${page.path}`),
    document: {
      referrer,
      createElement: (name) => {
        assert.equal(name, "script");
        return {};
      },
      head: {
        append: (tag) => {
          commandsAtLoad.push(Array.from(window.dataLayer || [], (command) => Array.from(command)));
          loadedScripts.push(tag);
        },
      },
    },
    URL,
  });
  return {
    window,
    loadedScripts,
    commandsAtLoad,
    run: () => vm.runInContext(script, context),
    commands: () => Array.from(window.dataLayer || [], (command) => Array.from(command)),
  };
}

test("GA 只產生三個公開頁片段，停用設定與管理頁不注入", () => {
  for (const page of publicPages) {
    assert.match(renderAnalytics(template, analytics, page), /id="site-analytics"/);
  }
  for (const source of ["admin", "artworks", "revenue", "redirect", "404", "__proto__"]) {
    assert.equal(renderAnalytics(template, analytics, { source }), "");
  }
  for (const disabled of [undefined, null]) {
    assert.equal(renderAnalytics(template, disabled, publicPages[0]), "");
  }
  for (const invalid of [
    { ...analytics, measurementId: "" },
    { ...analytics, measurementId: "G-TEST<script>" },
    { ...analytics, measurementId: [analytics.measurementId] },
    { ...analytics, hostname: "https://lanlan.example.test/" },
    { ...analytics, hostname: "lanlan.example.test:443" },
    { ...analytics, hostname: "lanlan.example.test/path" },
  ]) {
    assert.throws(() => renderAnalytics(template, invalid, publicPages[0]), /analytics/);
  }
});

test("正式公開頁在 Google 標籤初始化前先套用不含 query 或 fragment 的全域設定", () => {
  for (const page of publicPages) {
    const runtime = preparePage({
      page,
      url: `https://${analytics.hostname}${page.path}?email=fixture%40example.test#ticket=fixture`,
      referrer: "https://source.example/private/order?token=fixture#details",
    });
    runtime.run();
    assert.equal(runtime.loadedScripts.length, 1);
    assert.deepEqual(runtime.loadedScripts[0], {
      async: true,
      src: "https://www.googletagmanager.com/gtag/js?id=G-TEST123456",
    });
    const commands = runtime.commands();
    assert.deepEqual(commands.map(([name]) => name), ["set", "js", "config"]);
    assert.deepEqual(runtime.commandsAtLoad[0].map(([name]) => name), ["set", "js", "config"]);
    assert.equal(commands[2][1], analytics.measurementId);
    const expectedParameters = {
      page_title: page.title,
      page_location: `https://${analytics.hostname}${page.path}`,
      page_referrer: "https://source.example",
      cookie_domain: analytics.hostname,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
      send_page_view: true,
    };
    assert.deepEqual(JSON.parse(JSON.stringify(commands[0][1])), expectedParameters);
    assert.deepEqual(JSON.parse(JSON.stringify(commands[2][2])), expectedParameters);
  }
});

test("非正式協定、主機、連接埠或路徑不載入 Google 程式與分析狀態", () => {
  const rejected = [
    "http://lanlan.example.test/",
    "https://lanlan.example.test:444/",
    "http://127.0.0.1:4173/lanlan-pages/",
    "https://preview.example.test/",
    "https://lanlan.example.test.other.example/",
    "https://lanlan.example.test/lanlan-pages/",
    "https://lanlan.example.test/admin/?view=revenue",
    "https://lanlan.example.test/artworks/",
    "https://lanlan.example.test/commission/",
    "https://lanlan.example.test/private/fixture/",
    "https://lanlan.example.test/index.html",
    "file:///preview/index.html",
  ];
  for (const url of rejected) {
    const runtime = preparePage({ url });
    runtime.run();
    assert.equal(runtime.loadedScripts.length, 0, url);
    assert.equal(runtime.window.dataLayer, undefined, url);
    assert.equal(runtime.window.gtag, undefined, url);
    assert.equal(runtime.window.__lanlanAnalyticsInitialized, undefined, url);
  }
  for (const page of publicPages) {
    const runtime = preparePage({ page, url: `https://${analytics.hostname}${page.path}index.html` });
    runtime.run();
    assert.equal(runtime.loadedScripts.length, 0);
  }
});

test("來源網址只保留 HTTP(S) origin，管理路徑與無效來源不外傳", () => {
  for (const [referrer, expected] of [
    ["", ""],
    ["invalid-url", ""],
    ["file:///private/fixture.html", ""],
    ["data:text/plain,fixture", ""],
    ["https://lanlan.example.test/admin/?view=revenue#ticket=fixture", "https://lanlan.example.test"],
    ["https://fixture:password@source.example/private?token=fixture", "https://source.example"],
    ["http://source.example:8080/private?token=fixture", "http://source.example:8080"],
  ]) {
    const runtime = preparePage({ referrer });
    runtime.run();
    assert.equal(runtime.commands()[0][1].page_referrer, expected);
    assert.equal(runtime.commands()[2][2].page_referrer, expected);
  }
});

test("重複執行不重複載入或送出 page_view，保留既有 dataLayer", () => {
  const existing = ["fixture", "保留既有佇列"];
  const runtime = preparePage({ dataLayer: [existing] });
  runtime.run();
  runtime.run();
  assert.equal(runtime.loadedScripts.length, 1);
  assert.equal(runtime.window.dataLayer[0], existing);
  assert.equal(runtime.commands().filter(([command]) => command === "set").length, 1);
  assert.equal(runtime.commands().filter(([command]) => command === "config").length, 1);
  assert.equal(runtime.commands().filter(([command]) => command === "event").length, 0);
});

test("分析標題保留文字語意，不讓內嵌資料提早關閉 script", () => {
  const page = { ...publicPages[0], title: "</script><img src=x onerror=alert(1)>" };
  const html = renderAnalytics(template, analytics, page);
  assert.equal([...html.matchAll(/<\/script>/g)].length, 1);
  const runtime = preparePage({ page });
  runtime.run();
  assert.equal(runtime.commands()[0][1].page_title, page.title);
  assert.equal(runtime.commands()[2][2].page_title, page.title);
});
