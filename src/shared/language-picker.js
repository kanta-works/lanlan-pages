import { languages, setupLanguage } from "./i18n.js";

const picker = document.querySelector(".language-picker");
if (picker) setupPicker(picker);
else setupLanguage(); // 404 頁沒有共用頁首，仍須依偏好翻譯。

function setupPicker(root) {
  const trigger = root.querySelector("#language");
  const name = root.querySelector("#language-name");
  const menu = root.querySelector("#language-menu");
  const items = [...menu.querySelectorAll('[role="menuitemradio"]')];

  const chooseLanguage = setupLanguage((selection, locale) => {
    // 自動模式下，按鈕顯示實際語言，勾號則留在「跟隨瀏覽器」。
    name.lang = locale;
    name.textContent = languages[locale];
    for (const item of items) {
      item.setAttribute("aria-checked", String(item.value === selection));
    }
  });

  function open(item) {
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    item.focus();
  }

  function close() {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
  }

  trigger.addEventListener("click", () => {
    if (menu.hidden) open(menu.querySelector('[aria-checked="true"]'));
    else close();
  });
  trigger.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    open(event.key === "ArrowDown" ? items[0] : items.at(-1));
  });

  // 方向鍵只移動焦點，點選或以 Enter、空白鍵啟動按鈕時才儲存。
  for (const item of items) {
    item.addEventListener("click", () => {
      chooseLanguage(item.value);
      close();
      trigger.focus({ preventScroll: true });
    });
  }
  menu.addEventListener("keydown", (event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      if (event.key === "Escape") event.preventDefault();
      close();
      trigger.focus({ preventScroll: true });
      return;
    }
    const index = items.indexOf(event.target);
    const next = {
      ArrowDown: (index + 1) % items.length,
      ArrowUp: (index + items.length - 1) % items.length,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next].focus();
  });

  function closeOutside(event) {
    if (!menu.hidden && !root.contains(event.target)) close();
  }
  document.addEventListener("click", closeOutside);
  document.addEventListener("focusin", closeOutside);
  root.hidden = false;
}
