import { readContent } from "./content.mjs";
import { languages } from "../../src/shared/i18n.js";

const sections = {
  home: ["home", "services"],
  commission: ["commission", "services", "estimate"],
  progress: ["board"],
  admin: ["management", "board", "admin", "estimate"],
  artworks: ["management", "artworks"],
  missing: ["missing"],
};

const fields = (text) => (text.match(/\{\w+\}/g) || []).sort().join();

// 只輸出該頁所需文案。翻譯缺漏或遺失金額、件數等變數時，建置直接指出來源。
export async function pageMessages(page) {
  const messages = {};
  for (const section of ["common", ...sections[page]]) {
    const strings = await readContent("i18n/" + section + ".json");
    for (const [key, translations] of Object.entries(strings)) {
      if (Object.hasOwn(messages, key)) throw new Error(`重複的翻譯：${section}／${key}`);
      for (const lang of Object.keys(languages)) {
        if (lang === "zh-Hant") continue;
        const value = translations[lang];
        if (!value?.trim() || fields(key) !== fields(value)) {
          throw new Error(`譯文或變數不完整：${section}／${lang}／${key}`);
        }
      }
      messages[key] = translations;
    }
  }
  return messages;
}
