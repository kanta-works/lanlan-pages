// 繁中原文也是訊息鍵。網站設定、計價明細和訂單保留原值，只在呈現時取譯文。
export const languages = {
  "zh-Hant": "繁體中文",
  "zh-Hans": "简体中文",
  ja: "日本語",
  ko: "한국어",
  en: "English",
};

export function preferredLanguage(preferences) {
  for (const tag of preferences) {
    if (typeof tag !== "string") continue;
    let locale;
    try {
      locale = new Intl.Locale(tag.replaceAll("_", "-"));
    } catch {
      continue;
    }
    if (locale.language === "zh") {
      if (locale.script === "Hans" || locale.script === "Hant") return "zh-" + locale.script;
      return ["CN", "SG", "MY"].includes(locale.region) ? "zh-Hans" : "zh-Hant";
    }
    if (Object.hasOwn(languages, locale.language)) return locale.language;
  }
  return "zh-Hant";
}

export function languageOverride(search) {
  const value = new URLSearchParams(search).get("lang");
  return Object.hasOwn(languages, value) ? value : "";
}

/** 只有操作頁首選單才改寫偏好，開啟別人分享的指定語言連結仍保留原設定。 */
export function createLanguagePreference(storage = () => window.localStorage) {
  const key = "lanlan-language";

  function read(search) {
    const requested = languageOverride(search);
    if (requested) return requested;
    try {
      const saved = storage().getItem(key);
      return Object.hasOwn(languages, saved) ? saved : "";
    } catch {
      // 瀏覽器可能連取得 localStorage 都會拒絕，此時仍可跟隨瀏覽器語言。
      return "";
    }
  }

  function save(language) {
    if (typeof language !== "string" || (language !== "" && !Object.hasOwn(languages, language))) {
      return false;
    }
    try {
      if (language) storage().setItem(key, language);
      else storage().removeItem(key);
      return true;
    } catch {
      // 儲存受限時，仍由目前頁面及站內連結的 lang 保留這次選擇。
      return false;
    }
  }

  return { read, save };
}

export function languageUrl(href, language) {
  const url = new URL(href);
  if (Object.hasOwn(languages, language)) url.searchParams.set("lang", language);
  else url.searchParams.delete("lang");
  return url.href;
}

export function translate(catalog, language, source, values = {}) {
  if (language === "zh-Hant") return format(source, values);
  const exact = catalog[source]?.[language];
  if (exact) return format(exact, values);
  // 後端與草稿契約已內含數字（如「角色 2 複雜費」）。只在有對應完整句型時插回數值。
  const numbers = [];
  const key = source.replace(/\d+(?:\.\d+)?/g, (number) => `{${numbers.push(number) - 1}}`);
  const numeric = catalog[key]?.[language];
  if (numeric) return format(numeric, numbers);

  // 契約的驗證錯誤會在句首加欄名，有些欄名也帶明細編號。只拆已收錄的完整句尾。
  if (source.endsWith("。")) {
    const prefix = "{field}";
    const limit = source.match(/不可超過 (\d+) 字元。$/);
    const text = limit ? source.replace(limit[1] + " 字元。", "{max} 字元。") : source;
    const template = Object.keys(catalog).find(
      (entry) => entry.startsWith(prefix) && text.endsWith(entry.slice(prefix.length)),
    );
    if (template) {
      const label = text.slice(0, text.length - template.length + prefix.length);
      const field = translate(catalog, language, label);
      return format(catalog[template][language], { field, max: limit?.[1] });
    }
  }
  return format(source, values);
}

function format(pattern, values) {
  return pattern.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(values, name) ? values[name] : match,
  );
}

let messages = {};
export let locale = "zh-Hant";
export const t = (source, values) => translate(messages, locale, source, values);

// 只追蹤模板與介面明確指定的文字。即使暱稱剛好叫「首頁」也不會被翻譯。
// 綁在文字節點上，換單、清空提示或刪除卡片時可一起釋放，不必監聽 DOM 異動。
const bindings = new WeakMap();
export function bindTextNode(node, render) {
  bindings.set(node, render);
  node.nodeValue = render();
}

export function setText(element, source, values) {
  const render = typeof source === "function" ? source : () => t(source, values);
  element.textContent = render();
  if (element.firstChild) bindings.set(element.firstChild, render);
}

export function setAttribute(element, name, source, values) {
  const render = typeof source === "function" ? source : () => t(source, values);
  element.setAttribute(name, render());
  bindings.set(element.getAttributeNode(name), render);
}

function visitText(callback) {
  const walker = document.createTreeWalker(
    document,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) callback(node);
    else {
      for (const name of ["aria-label", "placeholder", "alt", "title", "content"]) {
        const attribute = node.getAttributeNode(name);
        if (attribute) callback(attribute);
      }
    }
  }
}

export function setupLanguage() {
  messages = JSON.parse(document.getElementById("language-data").textContent);
  const picker = document.getElementById("language");
  const preference = createLanguagePreference();
  let selection = preference.read(location.search);
  const links = [...document.querySelectorAll("a[data-page-link]")];
  const languageName = document.getElementById("language-name");

  function applyLanguage() {
    locale = selection || preferredLanguage([...(navigator.languages || []), navigator.language]);
    document.documentElement.lang = locale === "zh-Hant" ? "zh-Hant-TW" : locale;
    const og = document.querySelector('meta[property="og:locale"]');
    if (og)
      og.content = {
        "zh-Hant": "zh_TW",
        "zh-Hans": "zh_CN",
        ja: "ja_JP",
        ko: "ko_KR",
        en: "en_US",
      }[locale];
    if (picker) {
      picker.value = selection;
      languageName.lang = locale;
      languageName.textContent = languages[locale];
    }
    // 僅轉傳網址明確指定的語言，避免將本機偏好加到每個可分享的連結上。
    const requested = languageOverride(location.search);
    for (const link of links) link.href = languageUrl(link.href, requested);
  }

  applyLanguage();
  // 只在各頁初始化前讀取一次靜態文案，略過 JSON、原作、品牌及語言自稱。
  visitText((node) => {
    const parent = node.parentElement || node.ownerElement;
    if (!node.nodeValue.trim() || parent.closest('script, style, noscript, [translate="no"]'))
      return;
    const original = node.nodeValue;
    const key = original.trim().replace(/\s+/g, " ");
    if (!Object.hasOwn(messages, key)) return;
    bindTextNode(node, () => original.replace(original.trim(), () => t(key)));
  });
  for (const link of document.querySelectorAll("a[data-work]")) {
    setAttribute(link, "aria-label", "放大{title}", {
      title: link.querySelector(".art-title").textContent,
    });
  }
  for (const link of document.querySelectorAll(".social-links a")) {
    setAttribute(link, "aria-label", "透過 {name} 聯絡爛爛（另開視窗）", {
      name: link.textContent.trim(),
    });
  }

  function refresh() {
    const previous = locale;
    applyLanguage();
    // 同一語言仍可能在手動與自動模式間切換，選單及連結需更新，文案則可沿用。
    if (previous === locale) return;
    visitText((node) => {
      const render = bindings.get(node);
      if (render) node.nodeValue = render();
    });
  }
  if (picker) {
    picker.closest("label").hidden = false;
    picker.addEventListener("change", () => {
      selection = picker.value;
      preference.save(selection);
      history.replaceState(history.state, "", languageUrl(location.href, selection));
      refresh();
    });
  }
  // 返回舊錨點或從往返快取恢復時，網址與上次選擇都可能已變更。
  function restoreLanguage() {
    selection = preference.read(location.search);
    refresh();
  }
  window.addEventListener("popstate", restoreLanguage);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) restoreLanguage();
  });
  window.addEventListener("languagechange", () => {
    if (!selection) refresh();
  });
}
