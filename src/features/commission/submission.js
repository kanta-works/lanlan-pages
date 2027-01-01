import { setAttribute, setText, t } from "../../shared/i18n.js";
import { pageApi, integrationConfig } from "../orders/api.js";
import { attachmentManifest } from "../orders/contract.js";

function encodedFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
    reader.onerror = () => reject(new Error("無法讀取參考檔案，請保留此頁並重試。"));
    reader.readAsDataURL(file);
  });
}

/** 未確認的送件保留同一份快照與識別碼；逾時後只重試，不讓編輯內容造成第二筆訂單。 */
export function setupSubmission(app, form, getSnapshot, showError, clearError) {
  const { apiUrl } = integrationConfig();
  const request = pageApi(apiUrl);
  const button = document.querySelector("#commission-submit");
  const retry = document.querySelector("#submit-retry");
  const status = document.querySelector("#submit-status");
  const link = document.querySelector("#progress-link");
  const referenceUrl = document.querySelector("#commission-reference-url");
  const states = new Map();
  let pending = null;
  let accepted = false;
  let sending = false;
  let files = [];
  let uploaded = 0;
  referenceUrl.required = false;
  setText(
    document.querySelector("#submission-mode"),
    apiUrl ? "填寫需求・確認後送出" : "服務尚未開放・可先下載草稿",
  );
  setText(
    document.querySelector("#review-notice"),
    apiUrl
      ? "收件不代表確認報價、付款或排定交期，請等候繪師聯絡。"
      : "目前服務尚未開放，可下載草稿；內容不會送出或加入排單。",
  );

  function freeze() {
    if (states.size) return;
    for (const input of app.querySelectorAll("input,select,textarea,button")) {
      if (input === button || input.id === "commission-download") continue;
      states.set(input, input.disabled);
      input.disabled = true;
    }
  }
  function restore() {
    for (const [control, disabled] of states) control.disabled = disabled;
    states.clear();
  }
  // 僅移動被視窗邊緣或固定試算列遮住的部分，保留鍵盤焦點框的空間。
  function keepVisible(first, last = first, origin) {
    const a = first.getBoundingClientRect();
    const b = last.getBoundingClientRect();
    const bar = document.querySelector("#mobile-estimate").getBoundingClientRect();
    // 放大後可視區只是版面的一部分，固定列也可能已在可視區下方。
    const view = globalThis.visualViewport;
    const top = view?.offsetTop ?? 0;
    const edge = top + (view?.height ?? document.documentElement.clientHeight);
    const bottom = bar.height ? Math.min(edge, bar.top) : edge;
    let start = Math.min(a.top, b.top);
    let end = Math.max(a.bottom, b.bottom);
    // 整組放不下時只對齊焦點，避免複核時在兩端來回跳動。
    if (end - start > bottom - top) {
      const focus = document.activeElement === first ? a : b;
      start = focus.top;
      end = focus.bottom;
    }
    const margin = Math.max(0, Math.min(10, (bottom - top - (end - start)) / 2));
    const topGap = start - top - margin;
    const bottomGap = end - bottom + margin;
    let delta = bottomGap > 0 ? Math.ceil(bottomGap) : Math.min(0, Math.floor(topGap));
    if (origin?.height) {
      // 以可視區為基準，先讓出原按鈕，再視空間增加觸控餘量。
      const left = view?.offsetLeft ?? 0;
      const gap = origin.height / 2;
      const extra = Math.min(
        Math.ceil(b.bottom - delta - top - origin.top + gap),
        Math.floor(topGap - delta),
      );
      if (
        extra > 0 &&
        b.right - left + gap > origin.left &&
        b.left - left - gap < origin.right &&
        b.top - delta - top < origin.bottom + gap
      ) {
        link.parentElement.style.paddingBottom = extra + "px";
        delta += extra;
      }
    }
    if (delta) window.scrollBy({ top: delta, behavior: "instant" });
  }

  function revealResult(first, last, origin) {
    const focus = document.activeElement;
    keepVisible(first, last, origin);
    // 只在下一幀複核一次。焦點已移走或又開始送件時，不再更動視窗。
    requestAnimationFrame(() => {
      if (!sending && document.activeElement === focus && !first.hidden)
        keepVisible(first, last, origin);
    });
  }

  // 按鈕停用後，連按的空白鍵會在狀態段落觸發翻頁。只攔截送件中的普通空白鍵。
  status.addEventListener("keydown", (event) => {
    if (
      sending &&
      event.key === " " &&
      !event.shiftKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !event.metaKey
    ) {
      event.preventDefault();
    }
  });

  // 依目前語系最長的按鈕名稱預留寬度，避免文字變短後與下載併行、下次送出又換行。
  setAttribute(button, "data-submit-labels", () =>
    ["送出委託", "送出中…", "重試送出", "已收件"].map((label) => t(label)).join("\n"),
  );
  const actions = button.parentElement;
  const section = button.closest("#commission");
  // client 座標相對版面。放大後自動對齊可能改變可視區原點，兩次按壓各自換算。
  function point(event) {
    const view = globalThis.visualViewport;
    return {
      x: event.clientX - (view?.offsetLeft ?? 0),
      y: event.clientY - (view?.offsetTop ?? 0),
    };
  }
  function inOriginalButton(event, area) {
    const { x, y } = point(event);
    return x >= area.left && x <= area.right && y >= area.top && y <= area.bottom;
  }
  let press;
  let blockedTarget;
  function endPair() {
    press = null;
    blockedTarget = null;
  }
  function isRepeat(event) {
    if (!press || event.timeStamp - press.timeStamp > 200 || !inOriginalButton(event, press.area))
      return false;
    // 仍是可重試按鈕時，保留移動後明確重試的操作。其他位置可能已換成另一個動作。
    const { x, y } = point(event);
    return event.target !== button || !pending || (x === press.x && y === press.y);
  }
  // 僅處理委託區內的一對按壓，含表單外的固定明細。按下就消耗配對，
  // 即使停用按鈕沒有 click，下一次按下也會重新判定。
  function onPointerDown(event) {
    if (event.button !== 0) return;
    // 按到原框內的留白只保留焦點，不取消 click，也不延長任何操作的連按期限。
    if (
      press &&
      (event.target === actions || event.target === link.parentElement || event.target === retry) &&
      (document.activeElement === status || document.activeElement === button) &&
      inOriginalButton(event, press.area)
    ) {
      event.preventDefault();
    }
    const repeat = isRepeat(event);
    blockedTarget = repeat ? event.target.closest("a, button") : null;
    press = null;
    if (repeat || (accepted && event.target === button && document.activeElement === status))
      event.preventDefault();
  }
  section.addEventListener("pointerdown", onPointerDown, true);
  function guardRepeat(event) {
    if (event.button !== 0 || !event.detail) return endPair();
    if (!(blockedTarget && blockedTarget === event.target.closest("a, button")) && !isRepeat(event)) {
      endPair();
      return;
    }
    // mousedown 控制預設移焦，click 控制實際啟動，兩者必須分開取消。
    event.preventDefault();
    event.stopPropagation();
    if (event.type === "click") endPair();
  }
  section.addEventListener("mousedown", guardRepeat, true);
  section.addEventListener("click", guardRepeat, true);
  section.addEventListener("keydown", endPair);
  section.addEventListener("pointercancel", endPair);
  section.addEventListener("wheel", endPair, { passive: true });
  section.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "mouse") endPair();
  });
  section.addEventListener("pointermove", (event) => {
    if (!press) return;
    const { x, y } = point(event);
    if (
      !inOriginalButton(event, press.area) ||
      (!sending && pending && event.target === button && (x !== press.x || y !== press.y))
    )
      endPair();
  });

  button.addEventListener("click", async (event) => {
    if (sending || accepted || !getSnapshot()) return;
    const rect = button.getBoundingClientRect();
    const { x, y } = point({ clientX: rect.left, clientY: rect.top });
    const original = {
      left: x,
      top: y,
      right: x + (rect.right - rect.left),
      bottom: y + (rect.bottom - rect.top),
      height: rect.height,
    };
    press = event?.detail ? { ...point(event), timeStamp: event.timeStamp, area: original } : null;
    clearError();
    if (!pending) {
      files = [...document.querySelector("#commission-reference").files];
      uploaded = 0;
      pending = {
        requestId: crypto.randomUUID(),
        details: getSnapshot(),
        website: new FormData(form).get("website") || "",
      };
    }
    // 讓按鈕停用後的原位按壓保留狀態焦點。
    const avoid = press ? original : null;
    function onRepeatPress(event) {
      if (event.button !== 0) return;
      // 停用期間可能只有 pointerdown 而沒有 click，此次按壓已消耗配對。
      if (event.target === button) blockedTarget = button;
      if (document.activeElement !== status) return;
      if (
        event.target === button ||
        (inOriginalButton(event, original) && !event.target.closest?.("button, a"))
      ) {
        event.preventDefault();
      }
    }
    actions.addEventListener("pointerdown", onRepeatPress);
    freeze();
    sending = true;
    retry.hidden = true;
    retry.textContent = "";
    button.removeAttribute("aria-describedby");
    setText(status, "正在送出，請保留此頁……");
    status.focus({ preventScroll: true });
    button.disabled = true;
    setText(button, "送出中…");
    const view = globalThis.visualViewport;
    if (view?.scale > 1) {
      const { offsetLeft, width } = view;
      const box = status.getBoundingClientRect();
      const margin = Math.min(10, Math.floor((width - box.width) / 2));
      if (margin >= 0 && (box.left < offsetLeft + margin || box.right > offsetLeft + width - margin)) {
        // 先在原可視高度內排好狀態，避免水平置中連帶捲入下方的固定列。
        keepVisible(button, status);
        status.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
      }
    }
    function progress(message, values) {
      setText(status, message, values);
      if (document.activeElement === status) keepVisible(button, status);
    }
    try {
      if (!pending.attachments) {
        const manifest = [];
        for (const file of files) {
          progress("正在準備參考檔案 {index}／{count}……", {
            index: manifest.length + 1,
            count: files.length,
          });
          const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
          manifest.push({
            name: file.name,
            type: file.type || "application/octet-stream",
            size: file.size,
            sha256: [...new Uint8Array(hash)]
              .map((value) => value.toString(16).padStart(2, "0"))
              .join(""),
          });
        }
        pending.attachments = attachmentManifest(manifest);
      }
      for (; uploaded < files.length; uploaded += 1) {
        progress("正在上傳參考檔案 {index}／{count}，請保留此頁……", {
          index: uploaded + 1,
          count: files.length,
        });
        const result = await request("orders.upload", {
          ...pending,
          index: uploaded,
          data: await encodedFile(files[uploaded]),
        });
        if (result?.index !== uploaded || result.uploaded !== true)
          throw new Error("無法確認附件上傳結果，請重試送出。");
      }
      progress("檔案已準備完成，正在建立委託與傳送通知……");
      const receipt = await request("orders.submit", pending);
      if (!/^LL-[A-F0-9]{16}$/.test(receipt?.orderId)) throw new Error("收件回執格式不正確。");
      accepted = true;
      setText(status, "已收到委託，編號 {id}。請保存編號，等候繪師確認需求與報價。", {
        id: receipt.orderId,
      });
      setText(button, "已收件");
      link.hidden = false;
      if (!link.href) link.href = "../progress/";
      if (document.activeElement === status) {
        // 短視窗先收窄回執行距，保留原按鈕上方的可點空間。
        if (
          avoid &&
          link.getBoundingClientRect().bottom - status.getBoundingClientRect().top > avoid.top - 10
        )
          status.classList.add("compact-receipt");
        revealResult(status, link, avoid);
      }
    } catch (error) {
      status.textContent = "";
      // 可確定未受理的錯誤才解鎖編輯；網路中斷或不明回應保留冪等重試。
      if (
        ["VALIDATION", "VERSION", "CLOSED", "RATE_LIMIT", "NOT_CONFIGURED"].includes(error.code)
      ) {
        restore();
        pending = null;
        setText(button, "送出委託");
        const focus = document.activeElement === status;
        showError(() => t(error.message) + " " + t("可按「返回」修改內容。"), focus);
        if (focus)
          revealResult(
            document.querySelector("#commission-back"),
            document.querySelector("#commission-error"),
          );
      } else {
        setText(retry, "送件結果未確認。請保留本頁，用相同內容重試。");
        retry.hidden = false;
        setText(button, "重試送出");
        button.setAttribute("aria-describedby", retry.id);
      }
    } finally {
      actions.removeEventListener("pointerdown", onRepeatPress);
      sending = false;
      button.disabled = accepted;
      if (!retry.hidden && document.activeElement === status) {
        // 只透過重試按鈕的說明提供錯誤訊息，避免同時觸發頁首警示。
        button.focus({ preventScroll: true });
        revealResult(retry, button);
      }
    }
  });
  return {
    showStep(step) {
      button.hidden = step !== 2 || !apiUrl;
    },
  };
}
