// 回收原卡片而非複製影片，保留播放觀察器、放大事件及原始作品連結。
export function setupInfiniteGallery(grid, cards, motion) {
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const supportsVisibility = "IntersectionObserver" in window;
  const dialog = document.querySelector("#lightbox");
  const lanes = [];
  const speed = 0.018;
  const supportsAnimation = typeof grid.animate === "function";
  let frame = 0;
  let previousTime = 0;
  let dragFrame = 0;
  let dragDistance = 0;
  let inView = false;
  let pointerStart = null;

  function draw(lane) {
    lane.track.style.transform = `translate3d(${-lane.offset}px, 0, 0)`;
  }

  function stopAnimation(lane) {
    clearTimeout(lane.recycleTimer);
    lane.recycleTimer = 0;
    if (!lane.animation) return;
    // 直接讀動畫時間保存位置，不讀 computed transform，避免拖曳開始時強迫重算樣式。
    const elapsed = Math.min(Number(lane.animation.currentTime) || 0, lane.duration);
    lane.offset = elapsed * speed;
    lane.animation.cancel();
    lane.animation = null;
    draw(lane);
  }

  function startAnimation(lane) {
    if (!lane.scrollable || lane.animation) return;
    advance(lane, 0);
    // 終點留在多張卡片之後；回收工作晚到時，合成器仍能繼續位移。
    // 預留視窗內所需卡片，不把動畫延伸到軌道右側會出現空白的位置。
    const bufferedCards = Math.max(1, lane.track.children.length - Math.ceil(lane.width / lane.stride));
    const distance = bufferedCards * lane.stride;
    lane.duration = distance / speed;
    const animation = lane.track.animate([
      { transform: "translate3d(0, 0, 0)" },
      { transform: `translate3d(${-distance}px, 0, 0)` },
    ], { duration: lane.duration, easing: "linear", fill: "forwards" });
    lane.animation = animation;
    animation.startTime = document.timeline.currentTime - lane.offset / speed;
    animation.onfinish = () => {
      // 極長主執行緒阻塞或作品較少時的後備，平常由跨卡計時器提早回收。
      if (lane.animation === animation) recycle(lane);
    };
    scheduleRecycle(lane);
  }

  function scheduleRecycle(lane) {
    clearTimeout(lane.recycleTimer);
    const position = (Number(lane.animation.currentTime) || 0) * speed;
    const remaining = lane.stride - position % lane.stride;
    lane.recycleTimer = setTimeout(() => recycle(lane), Math.max(16, remaining / speed));
  }

  function recycle(lane) {
    if (!lane.animation) return;
    if (!canRun()) {
      sync();
      return;
    }
    const position = Math.min(Number(lane.animation.currentTime) || 0, lane.duration) * speed;
    if (position >= lane.stride) {
      lane.offset = position;
      advance(lane, 0);
      // 同一條動畫只平移時間原點，與 DOM 回收的距離相抵，不在每張接點停播／重建。
      lane.animation.startTime += (position - lane.offset) / speed;
    }
    scheduleRecycle(lane);
  }

  function advance(lane, distance) {
    if (!lane.scrollable) return;
    lane.offset += distance;
    while (lane.offset >= lane.stride) {
      lane.track.append(lane.track.firstElementChild);
      lane.offset -= lane.stride;
    }
    while (lane.offset < 0) {
      lane.track.prepend(lane.track.lastElementChild);
      lane.offset += lane.stride;
    }
    draw(lane);
  }

  function canRun() {
    return (
      lanes.some((lane) => lane.scrollable) &&
      // 舊瀏覽器無法追蹤位移中的影片可見性時，保留手動瀏覽及按需載入。
      supportsVisibility &&
      inView &&
      motion.isEnabled() &&
      !reducedMotion.matches &&
      !document.hidden &&
      !dialog.open &&
      pointerStart === null &&
      !grid.contains(document.activeElement)
    );
  }

  function tick(time) {
    frame = 0;
    if (!canRun()) return;
    // 每秒 18px；回到分頁時不補跑離開期間的距離。
    const distance = previousTime ? Math.min(time - previousTime, 64) * speed : 0;
    previousTime = time;
    for (const lane of lanes) advance(lane, distance);
    frame = requestAnimationFrame(tick);
  }

  function sync() {
    if (supportsAnimation) {
      const running = canRun();
      for (const lane of lanes) {
        if (running) startAnimation(lane);
        else stopAnimation(lane);
      }
      return;
    }
    if (canRun()) {
      if (!frame) {
        previousTime = 0;
        frame = requestAnimationFrame(tick);
      }
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
      previousTime = 0;
    }
  }

  function measure() {
    for (const lane of lanes) stopAnimation(lane);
    for (const lane of lanes) {
      const card = lane.track.firstElementChild;
      if (!card) continue;
      const oldStride = lane.stride;
      lane.stride = card.getBoundingClientRect().width + parseFloat(getComputedStyle(lane.track).gap);
      lane.width = lane.viewport.clientWidth;
      // 保留一張緩衝卡片，作品不足時維持靜態，避免循環右側出現缺口。
      lane.scrollable = (lane.track.children.length - 1) * lane.stride >= lane.width;
      lane.viewport.classList.toggle("is-static", !lane.scrollable);
      if (lane.scrollable) lane.viewport.scrollLeft = 0;
      lane.offset = lane.scrollable && oldStride ? lane.offset / oldStride * lane.stride : 0;
      draw(lane);
    }
    sync();
  }

  function mount() {
    if (lanes.length || !cards.length) return;
    grid.classList.add("is-infinite");
    for (let index = 0; index < Math.min(3, cards.length); index++) {
      const viewport = document.createElement("div");
      viewport.className = "gallery-lane";
      const track = document.createElement("div");
      track.className = "gallery-track";
      viewport.append(track);
      grid.append(viewport);
      lanes.push({ viewport, track, stride: 0, width: 0, offset: 0, scrollable: false, animation: null, recycleTimer: 0 });
    }
    cards.forEach((card, index) => lanes[index % lanes.length].track.append(card));
    measure();
  }

  function unmount() {
    if (!lanes.length) return;
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    dragDistance = 0;
    for (const lane of lanes) stopAnimation(lane);
    for (const card of cards) grid.append(card);
    for (const lane of lanes) lane.viewport.remove();
    lanes.length = 0;
    grid.classList.remove("is-infinite", "is-dragging");
    pointerStart = null;
    sync();
  }

  let suppressClick = false;
  function flushDrag() {
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    const distance = dragDistance;
    dragDistance = 0;
    if (distance) for (const lane of lanes) advance(lane, distance);
  }
  grid.addEventListener("pointerdown", (event) => {
    if (!lanes.length || !event.isPrimary || event.button !== 0 || event.target.closest(".is-static")) return;
    suppressClick = false;
    pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, dragging: false };
    sync();
  });
  grid.addEventListener("pointermove", (event) => {
    if (!pointerStart || event.pointerId !== pointerStart.id) return;
    const deltaX = event.clientX - pointerStart.x;
    const deltaY = event.clientY - pointerStart.y;
    if (!pointerStart.dragging) {
      if (Math.abs(deltaX) < 6 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
      pointerStart.dragging = true;
      grid.classList.add("is-dragging");
      // 開始橫向拖曳才擷取指標；一般點擊仍由原作品連結開啟檢視器。
      grid.setPointerCapture(event.pointerId);
      if (grid.contains(document.activeElement)) document.activeElement.blur();
    }
    event.preventDefault();
    // 高頻觸控／滑鼠事件累積距離，每個畫面最多更新一次三列與循環順序。
    dragDistance += pointerStart.lastX - event.clientX;
    if (!dragFrame) dragFrame = requestAnimationFrame(flushDrag);
    pointerStart.lastX = event.clientX;
  });
  function endDrag(event) {
    if (!pointerStart || event.pointerId !== pointerStart.id) return;
    flushDrag();
    suppressClick = pointerStart.dragging;
    pointerStart = null;
    grid.classList.remove("is-dragging");
    if (grid.hasPointerCapture(event.pointerId)) grid.releasePointerCapture(event.pointerId);
    motion.sync();
    sync();
  }
  grid.addEventListener("pointerup", endDrag);
  grid.addEventListener("pointercancel", endDrag);
  // 尚未開始橫拖就離開畫廊放開時，也必須解除暫停狀態。
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
  grid.addEventListener("lostpointercapture", (event) => {
    // 觸控從子作品的隱式擷取轉交給畫廊時，不能把子節點事件當成拖曳結束。
    if (event.target === grid) endDrag(event);
  });
  grid.addEventListener("dragstart", (event) => {
    if (lanes.length) event.preventDefault();
  });
  grid.addEventListener("click", (event) => {
    if (event.detail === 0) return;
    if (!suppressClick) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick = false;
  }, true);
  grid.addEventListener("focusin", (event) => {
    const card = event.target.closest(".artwork");
    if (!card) return;
    const lane = lanes.find((item) => item.track.contains(card));
    if (!lane || !lane.scrollable || pointerStart) return;
    sync();
    // Tab 可走訪所有原卡片；將焦點卡片完整帶入畫面，不複製可聚焦節點。
    lane.viewport.scrollLeft = 0;
    const index = [...lane.track.children].indexOf(card);
    const viewportStyle = getComputedStyle(lane.viewport);
    const viewportWidth = lane.viewport.clientWidth - parseFloat(viewportStyle.paddingLeft) - parseFloat(viewportStyle.paddingRight);
    const left = index * lane.stride - lane.offset;
    const width = card.getBoundingClientRect().width;
    if (left < 0 || left + width > viewportWidth) {
      lane.offset = Math.min(index * lane.stride, lane.track.scrollWidth - viewportWidth);
      draw(lane);
    }
    sync();
    motion.sync();
  });
  grid.addEventListener("focusout", () => {
    queueMicrotask(() => {
      // 焦點離開後才回收超出左側的卡片，避免打斷 Tab 順序。
      if (!grid.contains(document.activeElement)) {
        for (const lane of lanes) advance(lane, 0);
      }
      sync();
    });
  });

  if (supportsVisibility) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      sync();
    }).observe(grid);
  } else {
    const checkVisibility = () => {
      const rect = grid.getBoundingClientRect();
      inView = rect.bottom > 0 && rect.top < innerHeight;
      sync();
    };
    window.addEventListener("scroll", checkVisibility, { passive: true });
    window.addEventListener("resize", checkVisibility);
    checkVisibility();
  }
  if ("ResizeObserver" in window) new ResizeObserver(measure).observe(grid);
  else window.addEventListener("resize", measure);
  document.addEventListener("visibilitychange", sync);
  reducedMotion.addEventListener("change", sync);

  return { mount, unmount, sync };
}
