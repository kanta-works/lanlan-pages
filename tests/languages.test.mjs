import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readCommission, readContent } from "../scripts/lib/content.mjs";
import { pageMessages } from "../scripts/lib/languages.mjs";
import {
  createLanguagePreference,
  languages,
  languageOverride,
  languageUrl,
  preferredLanguage,
  translate,
} from "../src/shared/i18n.js";
import { estimateCommission } from "../src/features/commission/pricing.js";
import { ORDER_STATUSES, quoteCents, textField } from "../src/features/orders/contract.js";

const config = await readCommission();
const site = await readContent("site.json");
const locales = Object.keys(languages);
const catalogs = {};
for (const page of ["home", "commission", "progress", "admin", "artworks", "missing"]) {
  catalogs[page] = await pageMessages(page);
}

test("依偏好順序比對，略過無效標籤；中文書寫系統優先於地區，未指定時採繁中", () => {
  for (const [preferences, expected] of [
    [[], "zh-Hant"],
    [["bad locale", "fr", "ja-JP", "en-US"], "ja"],
    [["ko_KR", "ja"], "ko"],
    [["en-GB", "zh-TW"], "en"],
    [["zh-TW"], "zh-Hant"],
    [["zh-HK"], "zh-Hant"],
    [["zh-MO"], "zh-Hant"],
    [["zh"], "zh-Hant"],
    [["ZH-cn"], "zh-Hans"],
    [["zh-SG"], "zh-Hans"],
    [["zh-MY"], "zh-Hans"],
    [["zh-Hant-CN"], "zh-Hant"],
    [["zh-Hans-TW"], "zh-Hans"],
    [["fr-CA", "de"], "zh-Hant"],
  ])
    assert.equal(preferredLanguage(preferences), expected);
});

test("手動選擇只更新語言，保留子目錄、管理檢視與錨點；自動模式移除語言", () => {
  const url = "https://example.com/lanlan-pages/admin/?view=revenue#details";
  const selected = languageUrl(url, "ja");
  assert.equal(languageOverride(new URL(selected).search), "ja");
  assert.equal(selected, url.replace("#", "&lang=ja#"));
  assert.equal(languageUrl(selected, "ko"), selected.replace("lang=ja", "lang=ko"));
  for (const value of ["", "fr", "__proto__", "constructor"]) {
    assert.equal(languageUrl(selected, value), url);
    assert.equal(languageOverride("?lang=" + value), "");
  }
});

function languageStorage(data) {
  return () => ({
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  });
}

test("手動選擇跨次造訪保留，分享連結優先顯示且不覆寫偏好，跟隨瀏覽器只清除語言", () => {
  const data = new Map([["other", "keep"]]);
  const storage = languageStorage(data);
  const first = createLanguagePreference(storage);
  assert.equal(first.read(""), "");
  assert.equal(first.read("?lang=ja"), "ja");
  assert.equal(data.size, 1);

  for (const language of locales) {
    assert.equal(first.save(language), true);
    assert.equal(data.get("lanlan-language"), language);
    const next = createLanguagePreference(storage);
    assert.equal(next.read("?view=revenue"), language);
    assert.equal(next.read("?lang=invalid"), language);
    assert.equal(next.read("?lang=ko"), "ko");
    assert.equal(next.read(""), language);
  }
  assert.equal(first.save(""), true);
  assert.deepEqual([...data], [["other", "keep"]]);
  assert.equal(createLanguagePreference(storage).read(""), "");
});

test("忽略損壞或不支援的語言代碼，避免把無效值寫入偏好", () => {
  for (const value of ["zh-TW", "de", "constructor", "__proto__", '{"lang":"ja"}']) {
    const data = new Map([["lanlan-language", value]]);
    const preference = createLanguagePreference(languageStorage(data));
    assert.equal(preference.read(""), "");
    assert.equal(preference.save("ja"), true);
    assert.equal(preference.save(value), false);
    assert.equal(preference.read(""), "ja");
  }
});

test("瀏覽器封鎖本機儲存或寫入失敗時仍能指定網址語言或跟隨瀏覽器", () => {
  const blocked = () => {
    throw new Error("無法存取");
  };
  const unavailable = () => ({ getItem: blocked, setItem: blocked, removeItem: blocked });
  for (const storage of [blocked, unavailable]) {
    const preference = createLanguagePreference(storage);
    assert.equal(preference.read(""), "");
    assert.equal(preference.save("en"), false);
    assert.equal(preference.read("?lang=en"), "en");
    assert.equal(preference.save(""), false);
  }
});

test("五語字典限定於頁面所需範圍；保留原文、插值與未知訊息", () => {
  assert.deepEqual(locales, ["zh-Hant", "zh-Hans", "ja", "ko", "en"]);
  const { home, commission, admin } = catalogs;
  assert.ok(!Object.hasOwn(home, "訂單金額"));
  assert.ok(!Object.hasOwn(commission, "訂單金額"));
  assert.ok(Object.hasOwn(admin, "訂單金額"));
  for (const [page, catalog] of Object.entries(catalogs)) {
    for (const [key, values] of Object.entries(catalog)) {
      assert.deepEqual(Object.keys(values).sort(), locales.slice(1).sort(), page + key);
      assert.equal(translate(catalog, "zh-Hant", key), key);
    }
  }
  const title = "首頁 <img> {title} $&";
  assert.equal(translate(home, "en", "放大{title}", { title }), "Enlarge " + title);
  assert.equal(translate(home, "ja", "未收錄的訊息"), "未收錄的訊息");
  assert.equal(translate(home, "zh-Hant", "放大{title}", { title }), "放大" + title);
});

test("靜態模板文字、替代文字、服務條款與階段名稱均有對應譯文", async () => {
  const read = (file) => readFile(new URL("../src/" + file, import.meta.url), "utf8");
  for (const page of ["home", "commission", "progress", "admin", "artworks"]) {
    const catalog = catalogs[page];
    const templates = [
      "templates/header.html",
      "templates/footer.html",
      `pages/${page}/index.html`,
    ];
    if (page === "artworks") templates.push("features/artworks/panel.html");
    for (const file of templates) {
      // 只檢查原生模板內的固定文字，動態插槽、原作名稱與關閉 JS 的說明各自保留原文。
      const html = (await read(file))
        .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/g, "")
        .replace(/<figure translate="no"[\s\S]*?<\/figure>/g, "");
      for (const match of html.matchAll(/>([^<>]+)<|(?:aria-label|alt|placeholder)="([^"]+)"/g)) {
        const key = (match[1] ?? match[2]).trim().replace(/\s+/g, " ").replaceAll("&gt;", ">");
        if (
          !/\p{Script=Han}/u.test(key) ||
          [
            "爛爛",
            "爛爛 and respective rights holders.",
            "Developed and maintained by 乾太.",
          ].includes(key)
        )
          continue;
        assert.ok(Object.hasOwn(catalog, key), file + " 缺少譯文 " + key);
      }
    }
  }
  for (const { name, description } of site.services) {
    for (const page of ["home", "commission"]) {
      assert.ok(catalogs[page][name] && catalogs[page][description]);
    }
  }
  for (const service of Object.values(config.services)) {
    for (const text of [...service.rules, ...service.workflow]) {
      assert.ok(catalogs.commission[text], text);
    }
  }
  for (const stage of Object.values(ORDER_STATUSES)) {
    assert.ok(catalogs.progress[stage] && catalogs.admin[stage]);
  }
});

test("各語言的委託說明保留費率、金額、折扣門檻及檔案規格", () => {
  // 角色人數等小數字在譯文中可能寫成文字，比對固定的百分比及兩位數以上的數值。
  function figures(text) {
    const normalized = text.replace(/(\d),(?=\d{3}\b)/g, "$1");
    return (normalized.match(/\d+%|\d{2,}/g) || []).sort();
  }
  for (const [key, translations] of Object.entries(catalogs.commission)) {
    for (const [language, value] of Object.entries(translations)) {
      assert.deepEqual(figures(value), figures(key), language + "／" + key);
    }
  }
});

test("所有預估項目與說明均可翻譯，數字與原始報價快照不變", () => {
  for (const service of Object.keys(config.services)) {
    const estimate = estimateCommission(config, {
      service,
      characterCount: 2,
      stickerIds: config.stickerOptions.map((option) => option.number),
      chibiPlan: "animated",
      transition: "yes",
      background: "no",
      commercial: "yes",
      rush: "yes",
      payment: "paypal",
    });
    const before = structuredClone(estimate);
    for (const locale of locales.slice(1)) {
      for (const text of [...estimate.items.map((line) => line.label), ...estimate.notes]) {
        const translated = translate(catalogs.commission, locale, text);
        assert.doesNotMatch(translated, /\{\w+\}/);
        assert.equal(translated, translate(catalogs.admin, locale, text));
        if (locale === "en") assert.doesNotMatch(translated, /\p{Script=Han}/u);
      }
      assert.match(translate(catalogs.commission, locale, "PayPal 手續費（5%）"), /5%/);
    }
    assert.deepEqual(estimate, before);
  }
});

test("後端共用的欄位驗證仍回傳原文，介面按明細編號和上限翻譯", () => {
  const localize = (source) => translate(catalogs.admin, "en", source);
  assert.throws(
    () => quoteCents("", "第 2 筆金額", true),
    (error) => {
      assert.match(localize(error.message), /Item 2 amount/);
      return true;
    },
  );
  assert.throws(
    () => textField("", "第 3 筆項目名稱", 120),
    (error) => {
      assert.match(localize(error.message), /Item 3 name.*120/);
      return true;
    },
  );
});
