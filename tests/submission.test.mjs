import test from "node:test";
import assert from "node:assert/strict";
import { setupSubmission } from "../src/features/commission/submission.js";
import { backend, submission } from "./helpers/apps-script.mjs";

function submissionElements() {
  const elements = new Map();
  return (selector) => {
    if (!elements.has(selector))
      elements.set(selector, {
        disabled: false,
        hidden: true,
        textContent: "",
        files: [],
        addEventListener(type, listener) {
          this[type] = listener;
        },
        parentElement: new EventTarget(),
        classList: new Set(),
        closest(selector) {
          if (selector === "#commission") {
            this.parentElement.closest = () => null;
            return this.parentElement;
          }
          return this;
        },
        pointerdown(options) {
          const event = new Event("pointerdown", { cancelable: true });
          for (const [key, value] of Object.entries({ target: this, ...options }))
            Object.defineProperty(event, key, { value });
          this.parentElement.dispatchEvent(event);
        },
        id: selector.slice(1),
        setAttribute(name, value) {
          this[name] = value;
        },
        getAttributeNode(name) {
          return { nodeValue: this[name] };
        },
        removeAttribute(name) {
          delete this[name];
        },
        getBoundingClientRect: () => ({
          top: 100,
          bottom: 150,
          left: 20,
          right: 110,
          height: 0,
        }),
        focus() {
          document.activeElement = this;
        },
      });
    return elements.get(selector);
  };
}

test("前端逐檔上傳，第二檔回應中斷後從該檔續傳，不要求素材連結且不重複建檔", async () => {
  const service = backend();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7WQAAAAASUVORK5CYII=",
    "base64",
  );
  const files = Array.from(
    { length: 5 },
    (_, index) => new File([png], `測試-${index}.png`, { type: "image/png" }),
  );
  const element = submissionElements();
  element("#integration-data").textContent = JSON.stringify({
    apiUrl: "https://script.google.com/macros/s/fixture/exec",
  });
  element("#commission-reference").files = files;
  const originals = ["requestAnimationFrame", "document", "FormData", "fetch", "FileReader"].map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)],
  );
  const calls = [];
  let interrupt = true;
  try {
    globalThis.requestAnimationFrame = (fn) => fn();
    globalThis.document = { querySelector: element, documentElement: { clientHeight: 800 } };
    globalThis.FormData = class {
      get() {
        return "";
      }
    };
    globalThis.FileReader = class {
      async readAsDataURL(file) {
        this.result =
          "data:" +
          file.type +
          ";base64," +
          Buffer.from(await file.arrayBuffer()).toString("base64");
        this.onload();
      }
    };
    globalThis.fetch = async (_, options) => {
      const request = JSON.parse(options.body);
      calls.push(request);
      const result = service.invoke(request.action, request.payload);
      if (request.action === "orders.upload" && request.payload.index === 1 && interrupt) {
        interrupt = false;
        throw new Error("模擬上傳成功後回應中斷");
      }
      return { ok: true, json: async () => result };
    };
    const button = element("#commission-submit");
    const input = element("#nickname");
    setupSubmission(
      { querySelectorAll: () => [input, button] },
      {},
      () => submission({ referenceUrl: "" }),
      () => {},
      () => {},
    );
    await button.click();
    assert.equal(input.disabled, true);
    assert.equal(service.rows.length, 1);
    assert.equal(service.files.size, 3);
    await button.click();
    assert.equal(button.textContent, "已收件");
    assert.deepEqual(
      calls.filter((call) => call.action === "orders.upload").map((call) => call.payload.index),
      [0, 1, 1, 2, 3, 4],
    );
    assert.equal(new Set(calls.map((call) => call.payload.requestId)).size, 1);
    assert.equal(service.files.size, 6);
    assert.equal(service.rows.length, 2);
    assert.equal(element("#commission-reference-url").required, false);
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

test("Sheets 已寫入但回應失敗時，前端重試保留識別碼且只建立一筆訂單", async () => {
  const service = backend();
  const element = submissionElements();
  element("#integration-data").textContent = JSON.stringify({
    apiUrl: "https://script.google.com/macros/s/fixture/exec",
  });
  const originals = ["requestAnimationFrame", "document", "FormData", "fetch"].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ]);
  const requests = [];
  let displayedError = "";
  try {
    // 以最小 DOM 替身執行真正的送件處理器；API 串到同一份 Apps Script 測試環境。
    globalThis.requestAnimationFrame = (fn) => fn();
    globalThis.document = { querySelector: element, documentElement: { clientHeight: 800 } };
    globalThis.FormData = class {
      get() {
        return "";
      }
    };
    globalThis.fetch = async (_, options) => {
      const request = JSON.parse(options.body);
      requests.push(request);
      const response = service.invoke(request.action, request.payload);
      return { ok: true, json: async () => response };
    };
    const input = element("#nickname");
    const button = element("#commission-submit");
    setupSubmission(
      { querySelectorAll: () => [input, button] },
      {},
      () => submission(),
      (message) => {
        displayedError = message;
      },
      () => {
        displayedError = "";
      },
    );
    service.faults.flush = true;
    await button.click();
    assert.equal(service.rows.length, 2);
    assert.equal(input.disabled, true);
    assert.equal(button.disabled, false);
    const retry = element("#submit-retry");
    assert.equal(displayedError, "");
    assert.equal(retry.hidden, false);
    assert.match(retry.textContent, /保留本頁.*相同內容重試/);
    assert.equal(button["aria-describedby"], retry.id);
    assert.equal(document.activeElement, button);
    service.faults.flush = false;
    await button.click();
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[1].payload, requests[0].payload);
    assert.equal(service.rows.length, 2);
    assert.equal(button.textContent, "已收件");
    assert.equal(button.disabled, true);
    assert.equal(displayedError, "");
    assert.equal(retry.hidden, true);
    assert.equal(retry.textContent, "");
    assert.equal(button["aria-describedby"], undefined);
    assert.equal(document.activeElement, element("#submit-status"));
    assert.equal(element("#progress-link").href, "../progress/");
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});

function pendingSubmission(context) {
  const element = submissionElements();
  const button = element("#commission-submit");
  const status = element("#submit-status");
  const error = element("#commission-error");
  const input = element("#nickname");
  const frames = [];
  const calls = [];
  const service = backend();
  const keys = ["document", "FormData", "fetch", "requestAnimationFrame"];
  for (const key of keys) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    context.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  globalThis.document = { querySelector: element, documentElement: { clientHeight: 800 } };
  globalThis.requestAnimationFrame = (fn) => frames.push(fn);
  globalThis.FormData = class {
    get() {
      return "";
    }
  };
  globalThis.fetch = (_, options) => {
    const request = JSON.parse(options.body);
    const gate = Promise.withResolvers();
    calls.push({
      request,
      interrupt: () => gate.reject(new Error("送達前中斷")),
      respond(website = "") {
        const result = service.invoke(request.action, { ...request.payload, website });
        gate.resolve({ ok: true, json: async () => result });
      },
    });
    return gate.promise;
  };
  element("#integration-data").textContent = JSON.stringify({ apiUrl: "/fixture" });
  setupSubmission(
    { querySelectorAll: () => [input, button] },
    {},
    () => submission(),
    (message, focus) => {
      error.textContent = message();
      error.hidden = false;
      if (focus) error.focus();
    },
    () => {
      error.hidden = true;
    },
  );
  return { element, button, input, status, error, calls, frames };
}

test("只有在送件中的狀態段落按普通空白鍵才攔截翻頁，焦點移走後不拉回", async (context) => {
  const { element, button, status, calls, frames } = pendingSubmission(context);
  const blocked = (key, options = {}) => {
    let prevented = false;
    status.keydown({ key, ...options, preventDefault: () => (prevented = true) });
    return prevented;
  };
  assert.equal(blocked(" "), false);
  const first = button.click();
  assert.equal(document.activeElement, status);
  assert.equal(blocked(" "), true);
  assert.equal(blocked(" ", { repeat: true }), true);
  for (const key of ["Tab", "Enter", "PageDown", "ArrowUp"]) assert.equal(blocked(key), false);
  for (const key of ["shiftKey", "altKey", "ctrlKey", "metaKey"]) {
    assert.equal(blocked(" ", { [key]: true }), false);
  }
  const actions = button.parentElement;
  const press = (x) => {
    const event = Object.assign(new Event("pointerdown", { cancelable: true }), {
      button: 0,
      clientX: x,
      clientY: 120,
    });
    actions.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(press(40), true);
  assert.equal(press(180), false);
  const other = element("#commission-download");
  other.focus();
  assert.equal(press(40), false);
  calls[0].interrupt();
  await first;
  assert.equal(document.activeElement, other);
  assert.equal(blocked(" "), false);
  const second = button.click();
  other.focus();
  calls[1].respond();
  await second;
  assert.equal(calls.length, 2);
  assert.equal(document.activeElement, other);
  status.focus();
  assert.equal(press(40), false);
  assert.equal(frames.length, 0);
  assert.equal(element("#progress-link").hidden, false);
  assert.equal(blocked(" "), false);
});

test("中斷後拒收保留原因並能修改，下一幀不再追逐已移走的焦點", async (context) => {
  const { element, button, input, error, calls, frames } = pendingSubmission(context);
  const retry = element("#submit-retry");
  const first = button.click();
  calls[0].interrupt();
  await first;
  assert.equal(document.activeElement, button);
  assert.equal(frames.length, 1);
  let reads = 0;
  const rect = retry.getBoundingClientRect;
  retry.getBoundingClientRect = () => {
    reads++;
    return rect();
  };
  frames.shift()();
  assert.equal(reads, 1);
  const second = button.click();
  assert.equal(retry.hidden, true);
  assert.equal(button["aria-describedby"], undefined);
  calls[1].respond("synthetic");
  await second;
  assert.deepEqual(calls[0].request, calls[1].request);
  assert.equal(document.activeElement, error);
  assert.match(error.textContent, /無法受理這份委託。.*返回.*修改/);
  assert.equal(input.disabled, false);
  assert.equal(button.disabled, false);
  assert.equal(button.textContent, "送出委託");
  assert.equal(retry.textContent, "");
  assert.equal(frames.length, 1);
  input.focus();
  error.getBoundingClientRect = () => assert.fail("焦點移走後不應再調整位置");
  frames.shift()();
});

function pointer(actions, type, timeStamp, clientX = 50, detail = 1, target) {
  const event = Object.assign(new Event(type, { cancelable: true }), {
    button: 0,
    clientX,
    clientY: 120,
    detail,
  });
  Object.defineProperty(event, "timeStamp", { value: timeStamp });
  if (target) Object.defineProperty(event, "target", { value: target });
  actions.dispatchEvent(event);
  return event.defaultPrevented;
}

test("快速中斷與拒收後，原位第二下不啟動別的操作，移到下載及鍵盤操作仍可用", async (context) => {
  const { button, calls, error } = pendingSubmission(context);
  const actions = button.parentElement;
  assert.deepEqual(button["data-submit-labels"].split("\n"), [
    "送出委託",
    "送出中…",
    "重試送出",
    "已收件",
  ]);
  const click = { clientX: 50, clientY: 120, timeStamp: 100, detail: 1 };
  const first = button.click(click);
  calls[0].interrupt();
  await first;
  assert.equal(pointer(actions, "mousedown", 175), true);
  assert.equal(pointer(actions, "click", 180), true);
  assert.equal(pointer(actions, "click", 185), false);
  assert.equal(document.activeElement, button);
  const next = button.click({ ...click, timeStamp: 500 });
  calls[1].respond("synthetic");
  await next;
  assert.equal(document.activeElement, error);
  assert.equal(pointer(actions, "mousedown", 575), true);
  assert.equal(pointer(actions, "click", 578, 50, 0), false);
  pointer(actions, "pointermove", 582, 42);
  assert.equal(pointer(actions, "click", 585, 42), false);
  assert.equal(pointer(actions, "click", 590), false);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].request, calls[1].request);
});

test("同座標新操作可重試，成功後觸碰停用按鈕保留回執焦點", async (context) => {
  const { button, input, calls, status } = pendingSubmission(context);
  const actions = button.parentElement;
  const first = button.click({ clientX: 50, clientY: 120, timeStamp: 100, detail: 1 });
  calls[0].interrupt();
  await first;
  assert.equal(pointer(actions, "click", 550, 50, 3), false);
  const retry = button.click();
  calls[1].respond();
  await retry;
  assert.equal(document.activeElement, status);
  let prevented = false;
  const touch = { button: 0, preventDefault: () => (prevented = true) };
  button.pointerdown(touch);
  assert.equal(prevented, true);
  input.focus();
  prevented = false;
  button.pointerdown(touch);
  assert.equal(prevented, false);
  assert.equal(document.activeElement, input);
  assert.equal(calls.length, 2);
});

test("停用期間的第二下沒有 click 也消耗配對，第三下立即可重試", async (context) => {
  const { button, calls, status } = pendingSubmission(context);
  const actions = button.parentElement;
  const first = button.click({ clientX: 50, clientY: 120, timeStamp: 100, detail: 1 });
  assert.equal(pointer(actions, "pointerdown", 116), true);
  assert.equal(document.activeElement, status);
  calls[0].interrupt();
  await first;
  assert.equal(pointer(actions, "mousedown", 225), false);
  assert.equal(pointer(actions, "click", 226), false);
  const next = button.click();
  calls[1].respond();
  await next;
  assert.deepEqual(calls[0].request, calls[1].request);
  assert.equal(calls.length, 2);
});

test("取消或鍵盤操作會結束連按，不誤攔下一次啟動", async (context) => {
  const { button, calls } = pendingSubmission(context);
  const actions = button.parentElement;
  for (const type of ["pointercancel", "keydown"]) {
    const run = button.click({ clientX: 50, clientY: 120, timeStamp: 100, detail: 1 });
    calls.at(-1).interrupt();
    await run;
    pointer(actions, type, 140);
    assert.equal(pointer(actions, "click", 165), false);
  }
});

test("手機回執和進度入口一併可見，連結避開送出前整個按鈕範圍", async (context) => {
  const { button, calls, element, status, frames } = pendingSubmission(context);
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else delete globalThis.window;
  });
  let y = 0;
  globalThis.window = { scrollBy: ({ top }) => (y += top) };
  const rect = (left, top, right, bottom) => () => ({
    left,
    top: top - y,
    right,
    bottom: bottom - y,
    height: bottom - top,
  });
  element("#mobile-estimate").getBoundingClientRect = rect(0, 488, 320, 568);
  button.getBoundingClientRect = rect(131, 430, 279, 480);
  const origin = button.getBoundingClientRect();
  const link = element("#progress-link");
  link.parentElement.style = {};
  status.getBoundingClientRect = rect(41, 492, 279, 578);
  link.getBoundingClientRect = rect(41, 608, 166, 632);
  const send = button.click({ clientX: 154, clientY: 460, timeStamp: 100, detail: 1 });
  status.getBoundingClientRect = rect(41, 492, 279, 607);
  calls[0].respond();
  await send;
  const first = y;
  frames.shift()();
  assert.equal(y, first);
  assert.equal(document.activeElement, status);
  assert.ok(status.getBoundingClientRect().top > 0);
  assert.ok(link.getBoundingClientRect().bottom < origin.top);
});

test("中斷後拒收的按鈕已改為新送件，原範圍第二下微移不啟動新請求", async (context) => {
  const { button, calls, error } = pendingSubmission(context);
  const actions = button.parentElement;
  const first = button.click();
  calls[0].interrupt();
  await first;
  const second = button.click({ clientX: 50, clientY: 120, timeStamp: 100, detail: 1 });
  calls[1].respond("synthetic");
  await second;
  assert.equal(document.activeElement, error);
  pointer(actions, "pointermove", 225, 52);
  assert.equal(pointer(actions, "mousedown", 230, 52, 1, button), true);
  assert.equal(pointer(actions, "click", 231, 52, 1, button), true);
  assert.equal(pointer(actions, "click", 260, 52, 1, button), false);
  assert.equal(calls.length, 2);
});

test("放大後依可視區偏移及固定列交集顯示重試、回執與進度", async (context) => {
  const { button, element, status, calls, frames } = pendingSubmission(context);
  for (const key of ["window", "visualViewport"]) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    context.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  let y = 0;
  const view = { offsetTop: 26, height: 512 };
  globalThis.visualViewport = view;
  globalThis.window = { scrollBy: ({ top }) => (y += top) };
  const rect = (top, bottom) => () => ({ top: top - y, bottom: bottom - y });
  const retry = element("#submit-retry");
  const link = element("#progress-link");
  element("#mobile-estimate").getBoundingClientRect = () => ({ top: 560, height: 80 });
  button.getBoundingClientRect = rect(475, 525);
  retry.getBoundingClientRect = rect(537, 658);
  status.getBoundingClientRect = rect(537, 652);
  link.getBoundingClientRect = rect(653, 677);
  const first = button.click();
  calls[0].interrupt();
  await first;
  assert.equal(retry.getBoundingClientRect().bottom, view.offsetTop + view.height - 10);
  assert.ok(button.getBoundingClientRect().top >= view.offsetTop);
  const scroll = y;
  frames.shift()();
  assert.equal(y, scroll);
  view.offsetTop = 90;
  y = 0;
  const next = button.click();
  calls[1].respond();
  await next;
  assert.equal(link.getBoundingClientRect().bottom, 550);
  assert.ok(status.getBoundingClientRect().top >= view.offsetTop);
  assert.equal(document.activeElement, status);
});

test("停用中微移，拒收後原框內按下仍屬連按，跨過時限才放開也不送新單", async (context) => {
  const { button, calls, error } = pendingSubmission(context);
  const actions = button.parentElement;
  const first = button.click({ clientX: 50, clientY: 120, timeStamp: 100, detail: 1 });
  pointer(actions, "pointermove", 110, 52);
  calls[0].respond("synthetic");
  await first;
  assert.equal(document.activeElement, error);
  button.pointerdown({ button: 0, target: button, clientX: 52, clientY: 120, timeStamp: 225 });
  assert.equal(pointer(actions, "mousedown", 226, 52, 1, button), true);
  assert.equal(pointer(actions, "click", 320, 52, 1, button), true);
  assert.equal(pointer(actions, "click", 330, 52, 1, button), false);
  assert.equal(calls.length, 1);
});

test("按下時仍停用，解鎖後的放開不送件，下一次按下才啟動", async (context) => {
  const { button, calls } = pendingSubmission(context);
  const actions = button.parentElement;
  const first = button.click({ clientX: 50, clientY: 120, timeStamp: 100, detail: 1 });
  assert.equal(pointer(actions, "pointerdown", 130, 52, 1, button), true);
  calls[0].respond("synthetic");
  await first;
  assert.equal(pointer(actions, "click", 220, 52, 1, button), true);
  button.pointerdown({ button: 0, target: button, clientX: 52, clientY: 120, timeStamp: 250 });
  assert.equal(pointer(actions, "click", 255, 52, 1, button), false);
});

test("拒收前移出原框、取消或逾時，下一次可正常按下", async (context) => {
  const { button, calls } = pendingSubmission(context);
  const actions = button.parentElement;
  for (const type of ["pointermove", "pointercancel", "late"]) {
    const first = button.click({ clientX: 50, clientY: 120, timeStamp: 100, detail: 1 });
    if (type !== "late") pointer(actions, type, 112, 140);
    calls.at(-1).respond("synthetic");
    await first;
    const timeStamp = type === "late" ? 301 : 225;
    button.pointerdown({ button: 0, target: button, clientX: 52, clientY: 120, timeStamp });
    assert.equal(pointer(actions, "click", timeStamp + 1, 52, 1, button), false);
  }
});

test("放大時只在送件起點對齊被裁切的側邊，不反覆拉回手動平移", async (context) => {
  const { button, status, frames, calls } = pendingSubmission(context);
  const original = Object.getOwnPropertyDescriptor(globalThis, "visualViewport");
  context.after(() => {
    if (original) Object.defineProperty(globalThis, "visualViewport", original);
    else delete globalThis.visualViewport;
  });
  const view = { offsetTop: 0, offsetLeft: 64, height: 512, width: 256, scale: 1.25 };
  globalThis.visualViewport = view;
  let moves = 0;
  status.getBoundingClientRect = () => ({ left: 41, right: 279, width: 238, top: 160, bottom: 210 });
  status.scrollIntoView = () => {
    moves += 1;
    view.offsetLeft = 32;
  };
  const run = button.click();
  assert.equal(moves, 1);
  view.offsetLeft = 60;
  calls[0].interrupt();
  await run;
  frames.shift()();
  assert.equal(view.offsetLeft, 60);
  assert.equal(moves, 1);
});

test("放大側移後先在原可視高度排好狀態，再置中，不帶入固定明細", async (context) => {
  const { button, status, calls } = pendingSubmission(context);
  let y = 0;
  const view = { offsetTop: 50, offsetLeft: 64, height: 512, width: 256, scale: 1.25 };
  context.after(() => {
    delete globalThis.visualViewport;
    delete globalThis.window;
  });
  globalThis.visualViewport = view;
  globalThis.window = { scrollBy: ({ top }) => (y += top) };
  button.getBoundingClientRect = () => ({
    top: 496 - y, bottom: 546 - y, left: 131, right: 279, height: 50,
  });
  status.getBoundingClientRect = () => ({
    left: 41, right: 279, width: 238, top: 558 - y, bottom: 616 - y,
  });
  let bottom;
  status.scrollIntoView = () => {
    bottom = status.getBoundingClientRect().bottom;
    view.offsetLeft = 32;
  };
  const run = button.click({ clientX: 272, clientY: 536, detail: 1, timeStamp: 100 });
  assert.ok(bottom <= view.offsetTop + view.height);
  calls[0].interrupt();
  await run;
});

test("自動平移後以可視位置辨認明細、進度與其他動作，僅保護原框內一對按壓", async (context) => {
  const { button, calls, element } = pendingSubmission(context);
  const section = button.closest("#commission");
  const view = { offsetLeft: 64, offsetTop: 50, height: 512 };
  globalThis.visualViewport = view;
  context.after(() => delete globalThis.visualViewport);
  const first = { clientX: 144, clientY: 120, detail: 1, timeStamp: 100 };
  for (const selector of ["#mobile-estimate", "#progress-link", "#commission-download", "#commission-back"]) {
    const action = element(selector);
    view.offsetLeft = 64;
    view.offsetTop = 50;
    button.getBoundingClientRect = () => ({ left: 80, right: 151, top: 100, bottom: 150, height: 50 });
    const run = button.click(first);
    calls.at(-1).interrupt();
    await run;
    view.offsetLeft = 32;
    view.offsetTop = 60;
    // 第二下的版面位置不同，但仍在第一次看到的按鈕內。
    assert.equal(pointer(section, "pointerdown", 241, 114, 1, action), true);
    assert.equal(pointer(section, "mousedown", 242, 114, 1, action), true);
    assert.equal(pointer(section, "click", 310, 114, 1, action), true);
    assert.equal(pointer(section, "pointerdown", 312, 114, 1, action), false);
    assert.equal(pointer(section, "click", 313, 114, 1, action), false);
    assert.equal(document.activeElement, button);
  }
  assert.equal(new Set(calls.map(({ request }) => request.payload.requestId)).size, 1);
});

test("短視窗縮減觸控餘量，進度連結仍讓開原按壓範圍", async (context) => {
  const { button, calls, status, frames, element } = pendingSubmission(context);
  let y = 0;
  context.after(() => delete globalThis.window);
  globalThis.window = { scrollBy: ({ top }) => (y += top) };
  const rect = (top, bottom) => () => ({
    left: 41, right: 279, top: top - y, bottom: bottom - y, height: bottom - top,
  });
  const link = element("#progress-link");
  link.parentElement.style = {};
  document.documentElement.clientHeight = 305;
  element("#mobile-estimate").getBoundingClientRect = () => ({ top: 225, height: 80 });
  button.getBoundingClientRect = rect(162, 212);
  status.getBoundingClientRect = rect(224, 340);
  link.getBoundingClientRect = rect(340, 364);
  const run = button.click({ clientX: 155, clientY: 200, detail: 1, timeStamp: 100 });
  calls[0].respond();
  await run;
  const first = y;
  frames.shift()();
  assert.equal(y, first);
  assert.ok(status.getBoundingClientRect().top >= 0);
  assert.ok(link.getBoundingClientRect().bottom < 162);
});

test("連按期限後只有原位留白保留焦點，刻意按進度仍可啟動", async (context) => {
  const { button, calls, status, element } = pendingSubmission(context);
  const section = button.closest("#commission");
  const link = element("#progress-link");
  const run = button.click({ clientX: 50, clientY: 120, detail: 1, timeStamp: 100 });
  calls[0].respond();
  await run;
  assert.equal(document.activeElement, status);
  assert.equal(pointer(section, "pointerdown", 345, 52, 1, link.parentElement), true);
  assert.equal(pointer(section, "click", 346, 52, 1, link.parentElement), false);
  assert.equal(pointer(section, "pointerdown", 350, 52, 1, link), false);
  assert.equal(pointer(section, "click", 351, 52, 1, link), false);
  assert.equal(calls.length, 1);
});
