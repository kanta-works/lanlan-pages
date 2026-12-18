import { setText, setAttribute } from "../../shared/i18n.js";
import { QUOTE_MAX_AMOUNT, QUOTE_MAX_ITEMS, QUOTE_MAX_PERCENT, validateQuote } from "./contract.js";
import { element, uiElement } from "./presentation.js";
import { formatPriceRange } from "../commission/pricing.js";

/** 管理報價獨立於系統預估，未設定時不把估價下限當成確定金額。 */
export function setupQuoteEditor(form) {
  const enabled = form.elements.quoteEnabled;
  const controls = form.querySelector("#edit-quote-controls");
  const lines = form.querySelector("#edit-quote-lines");
  const total = form.querySelector("#edit-quote-total");
  const add = form.querySelector("#edit-quote-add");
  const amount = form.elements.quoteAmount;
  const estimate = form.querySelector("#edit-estimate-details");
  const mode = form.elements.quoteMode;
  const stickerControls = form.querySelector("#edit-sticker-pricing");
  const stickerItems = form.querySelector("#edit-sticker-quote-items");
  const manualControls = form.querySelector("#edit-quote-item-editor");
  const complexityInputs = {
    percent: form.elements.quoteComplexityPercent,
    fixed: form.elements.quoteComplexityAmount,
  };
  const complexityFields = {
    percent: form.querySelector("#edit-complexity-percent-field"),
    fixed: form.querySelector("#edit-complexity-amount-field"),
  };
  complexityInputs.percent.max = String(QUOTE_MAX_PERCENT);
  complexityInputs.fixed.max = String(QUOTE_MAX_AMOUNT);
  const stickerFields = {
    baseAmount: form.elements.quoteBaseAmount,
    complexityType: form.elements.quoteComplexityType,
    discountAmount: form.elements.quoteDiscountAmount,
    commercialMultiplier: form.elements.quoteCommercialMultiplier,
    paypalPercent: form.elements.quotePaypalPercent,
  };
  let imported = false;
  let service = "";

  function usesFormula() {
    return !imported && service === "stickers" && mode.value === "formula";
  }

  function showItems(target, items, currency = "TWD") {
    target.replaceChildren(
      ...items.map((item) => {
        const row = element("li");
        row.append(
          uiElement("span", item.label),
          element(
            "strong",
            formatPriceRange(item.min ?? item.amount, item.max ?? item.amount, currency),
          ),
        );
        return row;
      }),
    );
  }

  function collect() {
    if (!enabled.checked) return null;
    if (usesFormula()) {
      return validateQuote(
        {
          currency: "TWD",
          stickerPricing: {
            ...Object.fromEntries(
              Object.entries(stickerFields).map(([key, input]) => [key, input.value]),
            ),
            complexityValue: complexityInputs[stickerFields.complexityType.value]?.value,
          },
        },
        false,
        service,
      );
    }
    return validateQuote(
      {
        currency: "TWD",
        amount: amount.value,
        items: imported
          ? null
          : [...lines.children].map((row) => ({
              label: row.querySelector(".quote-label").value,
              amount: row.querySelector(".quote-amount").value,
            })),
      },
      imported,
    );
  }

  function refresh() {
    controls.hidden = controls.disabled = !enabled.checked;
    const formula = usesFormula();
    mode.disabled = imported || service !== "stickers";
    stickerControls.hidden = stickerControls.disabled = !formula;
    manualControls.hidden = imported || formula;
    for (const input of manualControls.querySelectorAll("input, button")) {
      input.disabled = imported || formula;
    }
    amount.disabled = !imported;
    add.disabled = imported || formula || lines.children.length >= QUOTE_MAX_ITEMS;
    const percent = stickerFields.complexityType.value === "percent";
    for (const [type, input] of Object.entries(complexityInputs)) {
      const selected = type === stickerFields.complexityType.value;
      complexityFields[type].hidden = !selected;
      input.disabled = !formula || !selected;
    }
    setText(
      form.querySelector("#edit-complexity-hint"),
      percent
        ? "輸入 20 表示原價加收 20%（×1.2）；不加收請填 0。"
        : "在原價上加收此金額；不加收請填 0。",
    );
    setText(
      form.querySelector("#edit-sticker-formula"),
      percent
        ? "總額＝（原價 ×（1＋複雜稅 % ÷ 100）－折扣）× 商用倍數 × PayPal 倍數"
        : "總額＝（原價＋複雜稅金額－折扣）× 商用倍數 × PayPal 倍數",
    );
    setText(
      form.querySelector("#edit-quote-hint"),
      imported
        ? "Trello 歷史訂單只記錄總金額，不補建原本沒有的計價明細。"
        : formula
          ? "先確認原價、複雜稅與折扣，再套用商用及 PayPal。原價與折扣預填自系統預估，修改委託內容後請一併確認報價欄位。"
          : service === "stickers"
            ? "自訂明細維持原金額。可切換「貼圖公式」輸入複雜稅；切換後請確認各欄位與總額，再儲存。"
            : "可新增、移除或修改明細，折扣請填負數，總金額自動加總。預估範圍項目須填入確切金額；修改委託內容後，請一併確認此處金額。",
    );
    [...lines.children].forEach((row, index) => {
      setAttribute(row.querySelector(".quote-label"), "aria-label", `第 ${index + 1} 筆項目名稱`);
      setAttribute(row.querySelector(".quote-amount"), "aria-label", `第 ${index + 1} 筆金額`);
      setAttribute(row.querySelector("button"), "aria-label", `移除第 ${index + 1} 筆明細`);
    });
    try {
      const quote = collect();
      setText(total, quote ? "訂單總金額：{price}" : "尚未設定訂單金額", {
        price: quote && formatPriceRange(quote.amount, quote.amount, quote.currency),
      });
      showItems(stickerItems, formula && quote ? quote.items : []);
    } catch (error) {
      stickerItems.replaceChildren();
      setText(total, error.message);
    }
  }

  function changed() {
    refresh();
    // 新增及移除按鈕沒有原生 input 事件，讓既有未儲存提醒也涵蓋明細異動。
    form.dispatchEvent(new Event("input", { bubbles: true }));
  }

  function append(item = { label: "", amount: "" }) {
    const row = element("div", undefined, "quote-line");
    const nameLabel = uiElement("label", "項目名稱");
    const name = element("input", undefined, "quote-label");
    name.type = "text";
    name.value = item.label;
    name.maxLength = 120;
    name.required = true;
    nameLabel.append(name);
    const priceLabel = uiElement("label", "金額（NT$）");
    const price = element("input", undefined, "quote-amount");
    price.type = "number";
    price.inputMode = "decimal";
    price.step = "0.01";
    price.min = String(-QUOTE_MAX_AMOUNT);
    price.max = String(QUOTE_MAX_AMOUNT);
    price.required = true;
    price.value = item.amount;
    priceLabel.append(price);
    const remove = uiElement("button", "移除", "button quote-remove");
    remove.type = "button";
    remove.addEventListener("click", () => {
      const next = row.nextElementSibling || row.previousElementSibling;
      row.remove();
      changed();
      (next?.querySelector("input") || add).focus();
    });
    row.append(nameLabel, priceLabel, remove);
    lines.append(row);
    return name;
  }

  enabled.addEventListener("change", refresh);
  controls.addEventListener("input", refresh);
  controls.addEventListener("change", refresh);
  add.addEventListener("click", () => {
    if (lines.children.length >= QUOTE_MAX_ITEMS) return;
    const input = append();
    changed();
    input.focus();
  });

  function fill(order) {
    imported = order.source?.kind === "trello";
    service = order.service;
    const quote = order.details.quote;
    mode.value = service === "stickers" && (!quote || quote.stickerPricing) ? "formula" : "manual";
    form.querySelector("#edit-quote-mode-label").hidden = imported || service !== "stickers";
    // 舊自訂明細不猜測欄位意義，只有明確切換公式後才使用預填值。
    const estimatedItems = order.details.estimatedPrice?.items || [];
    const pricing = quote?.stickerPricing || {
      baseAmount: estimatedItems[0]?.min ?? "",
      complexityType: "percent",
      complexityValue: "",
      discountAmount: -estimatedItems.reduce(
        (sum, item) => sum + Math.min(0, Math.round(item.min * 100)), 0,
      ) / 100,
      commercialMultiplier: order.details.commercial ? 2 : 1,
      paypalPercent: order.details.payment === "paypal" ? 5 : 0,
    };
    for (const [key, input] of Object.entries(stickerFields)) input.value = pricing[key];
    // 兩種單位各自保留本次輸入，切換時不把百分比直接當成金額；換單後清空未選模式。
    for (const [type, input] of Object.entries(complexityInputs)) {
      input.value = type === pricing.complexityType ? pricing.complexityValue : "";
    }
    enabled.checked = Boolean(quote);
    amount.value = imported && quote ? quote.amount : "";
    form.querySelector("#edit-quote-amount-label").hidden = !imported;
    lines.replaceChildren();
    estimate.hidden = imported;
    estimate.open = !quote;
    const estimateLines = form.querySelector("#edit-estimate-items");
    estimateLines.replaceChildren();
    if (!imported) {
      showItems(estimateLines, estimatedItems, order.details.estimatedPrice.currency);
      const items =
        quote?.items ||
        order.details.estimatedPrice.items.map((item) => ({
          label: item.label,
          amount: item.min === item.max ? item.min : "",
        }));
      items.forEach(append);
    }
    refresh();
  }

  function clear() {
    enabled.checked = false;
    amount.value = "";
    service = "";
    imported = false;
    mode.value = "manual";
    for (const input of Object.values(stickerFields)) input.value = "";
    for (const input of Object.values(complexityInputs)) input.value = "";
    stickerItems.replaceChildren();
    lines.replaceChildren();
    form.querySelector("#edit-estimate-items").replaceChildren();
    refresh();
  }
  return { fill, collect, clear };
}
