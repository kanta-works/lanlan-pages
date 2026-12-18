import { setAttribute, setText, t } from "../../shared/i18n.js";
// 播放許可由可見範圍、使用者選擇、分頁及檢視器共同決定，避免背景影片持續下載或播放。
export function setupPlayback({ isModalOpen, onMotionChange = () => {} }) {
  const backgroundVideos = [...document.querySelectorAll("video[data-autoplay]")];
  const motionButtons = [...document.querySelectorAll("[data-animation-toggle]")];
  const playbackStatus = document.querySelector("#playback-status");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const connection = navigator.connection;
  const supportsVisibility = "IntersectionObserver" in window;
  const inView = new WeakSet();
  const pendingPlayback = new WeakSet();
  const blockedPlayback = new Set();
  let animationsEnabled = !reducedMotion.matches && !connection?.saveData;
  let motionWasChosen = false;
  let controlsState = "";

  function isNearViewport(video, margin = 0) {
    if (video.closest("[hidden]")) return false;
    const rect = video.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > -margin &&
      rect.top < innerHeight + margin &&
      rect.right > 0 &&
      rect.left < innerWidth
    );
  }
  function loadPoster(video) {
    if (!video.hasAttribute("poster") && video.dataset.poster) video.poster = video.dataset.poster;
  }
  function isFullyBuffered(video) {
    // readyState=4 只代表預估可順播，不保證整支影片已下載完成。
    return (
      Number.isFinite(video.duration) &&
      video.buffered.length === 1 &&
      video.buffered.start(0) <= 0.05 &&
      video.buffered.end(0) >= video.duration - 0.05
    );
  }

  function wantsBackgroundPlayback(video, checkPosition = true) {
    return (
      animationsEnabled &&
      !document.hidden &&
      !isModalOpen() &&
      inView.has(video) &&
      (checkPosition ? isNearViewport(video) : !video.closest("[hidden]"))
    );
  }
  function updateMotionControls(checkPosition = true) {
    const blocked = [...blockedPlayback].some((video) =>
      wantsBackgroundPlayback(video, checkPosition),
    );
    const nextState = `${animationsEnabled}:${blocked}`;
    if (controlsState === nextState) return;
    controlsState = nextState;
    const label = blocked ? "啟動所有動畫" : animationsEnabled ? "暫停所有動畫" : "播放所有動畫";
    const text = animationsEnabled && !blocked ? "暫停動畫" : "播放動畫";
    const icon = animationsEnabled && !blocked ? "#pause" : "#play";
    for (const button of motionButtons) {
      button.hidden = false;
      button.setAttribute("aria-pressed", String(!animationsEnabled));
      setAttribute(button, "aria-label", label);
      setText(button.querySelector("span"), text);
      button.querySelector("use").setAttribute("href", icon);
    }
    playbackStatus.hidden = !blocked;
    setText(
      playbackStatus,
      blocked ? "瀏覽器暫時限制自動播放。請點「播放動畫」啟動，或點選作品放大播放。" : "",
    );
  }
  function noticeFor(video, message = "") {
    const notice = video.parentElement.querySelector(".video-notice");
    if (notice) {
      if (notice.textContent !== t(message)) setText(notice, message);
      if (notice.hidden !== !message) notice.hidden = !message;
    }
  }
  async function playBackground(video, allowed = wantsBackgroundPlayback(video)) {
    if (!allowed || pendingPlayback.has(video) || video.error) return;
    if (!video.muted) video.muted = true;
    loadPoster(video);
    if (!video.hasAttribute("src")) video.src = video.dataset.src;
    if (!video.paused) return;
    pendingPlayback.add(video);
    try {
      await video.play();
      blockedPlayback.delete(video);
      noticeFor(video);
      if (!wantsBackgroundPlayback(video)) video.pause();
    } catch (error) {
      if (error.name === "NotAllowedError" && wantsBackgroundPlayback(video)) {
        blockedPlayback.add(video);
        noticeFor(video, "點「播放動畫」或放大作品觀看");
      } else if (error.name === "AbortError" && wantsBackgroundPlayback(video)) {
        // 快速切換分類時，前一次 pause 可能讓尚未完成的 play 中止。
        requestAnimationFrame(() => {
          if (wantsBackgroundPlayback(video)) void playBackground(video);
        });
      } else if (error.name !== "AbortError") {
        noticeFor(video, "動畫無法播放，請放大作品後重試。");
      }
    } finally {
      pendingPlayback.delete(video);
      updateMotionControls();
    }
  }
  function syncBackground(videos = backgroundVideos, checkPosition = true) {
    // 舊瀏覽器也依實際位置判斷，不能把整頁的作品都視為可見。
    if (!supportsVisibility) {
      for (const video of backgroundVideos) {
        if (isNearViewport(video)) inView.add(video);
        else inView.delete(video);
        if (isNearViewport(video, 200)) loadPoster(video);
      }
    }
    // 全頁同步仍即時量測位置；先讀完再播放，避免媒體寫入與版面讀取交錯。
    // IO 已提供最新可見狀態，只處理本次進出畫面的影片，不重掃整份作品。
    const decisions = videos.map((video) => [
      video,
      wantsBackgroundPlayback(video, supportsVisibility && checkPosition),
    ]);
    for (const [video, allowed] of decisions) {
      if (allowed) void playBackground(video, true);
      else {
        if (!video.paused || pendingPlayback.has(video)) video.pause();
        // pause 不會停止下載；中止尚未完成的離屏影片，完整緩衝則保留供返回時使用。
        if (video.hasAttribute("src") && !isFullyBuffered(video)) {
          video.removeAttribute("src");
          video.load();
        }
      }
    }
    updateMotionControls(supportsVisibility && checkPosition);
  }
  for (const video of backgroundVideos) {
    video.muted = true;
    video.defaultMuted = true;
    video.addEventListener("error", () => noticeFor(video, "動畫載入失敗，點選作品重試"));
  }
  const visibilityObserver =
    supportsVisibility
      ? new IntersectionObserver(
          (entries) => {
            const changedVideos = new Set();
            for (const { target, isIntersecting, intersectionRect } of entries) {
              // 邊界相接也可能回報 isIntersecting；面積為零時仍不啟動影片。
              if (isIntersecting && intersectionRect.width > 0 && intersectionRect.height > 0)
                inView.add(target);
              else inView.delete(target);
              changedVideos.add(target);
            }
            syncBackground([...changedVideos], false);
          },
          { threshold: 0.01 },
        )
      : null;
  if (visibilityObserver) {
    backgroundVideos.forEach((video) => visibilityObserver.observe(video));
    // poster 不受 preload="none" 控制，另用觀察器延後載入作品縮圖。
    const posterObserver = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting || target.closest("[hidden]")) continue;
          loadPoster(target);
          posterObserver.unobserve(target);
        }
      },
      { rootMargin: "200px 0px" },
    );
    backgroundVideos
      .filter((video) => video.dataset.poster)
      .forEach((video) => posterObserver.observe(video));
  } else {
    let scheduled = false;
    const scheduleSync = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        syncBackground();
      });
    };
    window.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync);
  }

  for (const button of motionButtons) {
    button.addEventListener("click", () => {
      motionWasChosen = true;
      const blocked = [...blockedPlayback].some((video) => wantsBackgroundPlayback(video));
      animationsEnabled = blocked || !animationsEnabled;
      blockedPlayback.clear();
      syncBackground();
      onMotionChange();
    });
  }
  function syncMotionPreference() {
    if (!motionWasChosen) {
      animationsEnabled = !reducedMotion.matches && !connection?.saveData;
      syncBackground();
      onMotionChange();
    }
  }
  reducedMotion.addEventListener("change", syncMotionPreference);
  connection?.addEventListener("change", syncMotionPreference);

  return { sync: () => syncBackground(), isEnabled: () => animationsEnabled };
}
