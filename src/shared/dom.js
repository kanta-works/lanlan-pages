import { setText } from "./i18n.js";

/** 以純文字建立清單，避免把表單輸入或內容設定解讀為 HTML。 */
export function populateList(selector, lines) {
  document.querySelector(selector).replaceChildren(
    ...lines.map((text) => {
      const item = document.createElement("li");
      setText(item, text);
      return item;
    }),
  );
}

export function populateDescription(selector, rows) {
  document.querySelector(selector).replaceChildren(
    ...rows.flatMap(([label, value]) => {
      const term = document.createElement("dt");
      setText(term, label);
      const description = document.createElement("dd");
      // 值預設視為填單者的原文，介面提供的選項與提示才傳入翻譯回呼。
      if (typeof value === "function") setText(description, value);
      else description.textContent = value;
      return [term, description];
    }),
  );
}
