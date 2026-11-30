import { inlineJson, renderTemplate } from "./templates.mjs";

const publicPaths = Object.freeze({
  home: "/",
  commission: "/commission/",
  progress: "/progress/",
});

export function renderAnalytics(template, analytics, page) {
  if (!analytics) return "";
  if (
    typeof analytics.measurementId !== "string" ||
    !/^G-[A-Z0-9]+$/.test(analytics.measurementId) ||
    typeof analytics.hostname !== "string" ||
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(analytics.hostname)
  ) {
    throw new Error("site.json 的 analytics 必須設定有效的 GA4 評估 ID 與正式主機名稱。");
  }
  if (!Object.hasOwn(publicPaths, page.source)) return "";

  return renderTemplate(template, {
    ANALYTICS_CONFIG: inlineJson({
      measurementId: analytics.measurementId,
      hostname: analytics.hostname,
      path: publicPaths[page.source],
      title: page.title,
    }),
  });
}
