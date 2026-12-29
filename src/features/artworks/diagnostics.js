const codes = new Set([
  "FORBIDDEN",
  "CONFLICT",
  "VALIDATION",
  "CONFIG",
  "NOT_CONFIGURED",
  "NOT_FOUND",
  "CAPACITY",
  "ATTACHMENT",
  "BUSY",
  "GITHUB",
  "GITHUB_TRANSIENT",
  "DEPLOY_VERSION",
  "API_RESULT",
  "API_REDIRECT",
  "DOWNLOAD_VERSION",
  "DOWNLOAD_CHUNK",
  "DOWNLOAD_HASH",
  "DRIVE_DOWNLOAD",
  "DRIVE_SIZE",
  "DRIVE_FULL_SIZE",
  "DRIVE_SCOPE",
  "LEASE_EXPIRED",
  "GIT_DIVERGED",
  "MEDIA_INTEGRITY",
  "MEDIA_DIMENSIONS",
  "MEDIA_FRAMES",
  "MEDIA_DURATION",
  "MEDIA_OUTPUT",
  "PROCESS_TIMEOUT",
  "PROCESS_FAILED",
  "PROCESS_MISSING",
  "UNKNOWN",
]);
const phases = new Set(["prepare", "download", "validate", "commit", "verify", "promote"]);
const events = {
  queued: "已排隊",
  retry_requested: "要求重試",
  dispatch_sent: "已送出觸發",
  dispatch_pending: "觸發待確認",
  claimed: "已領取",
  phase: "處理階段",
  stored: "已保存",
  promoted: "已送往部署",
  published: "已發布",
  superseded: "已取代",
  failed: "失敗",
};
const time = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
  Number.isFinite(Date.parse(value))
    ? value
    : t("未記錄");
const sha = (value) =>
  typeof value === "string" && /^[a-f0-9]{40}$/.test(value) ? value : t("未記錄");
const count = (value) =>
  Number.isInteger(value) && value >= 0 && value <= 1000000 ? String(value) : t("未記錄");

// 只投影受限欄位；不顯示整份回應、自由訊息、識別碼或連結。
export function artworkDiagnosticLines(job) {
  const trace = job?.trace;
  return [
    t("已觀察到的領取次數：{count}", { count: count(trace?.attempts) }),
    t("開始觀察時間：{time}", { time: time(trace?.observedSince) }),
    t("作品保存版本：{sha}", { sha: sha(job?.commitSha) }),
    t("核驗部署版本：{sha}", { sha: sha(job?.deploymentSha) }),
    t("部署確認時間：{time}（非首次上線時間）", { time: time(job?.deploymentConfirmedAt) }),
    ...(Array.isArray(trace?.events) ? trace.events.slice(-24) : []).map(
      (entry) =>
        `${time(entry?.at)} · ${t(typeof entry?.event === "string" && Object.hasOwn(events, entry.event) ? events[entry.event] : "未知事件")} · ${t("領取序號：{count}", { count: count(entry?.attempt) })}` +
        (phases.has(entry?.phase) ? ` · ${entry.phase}` : "") +
        (entry?.event === "failed" ? ` · ${codes.has(entry?.code) ? entry.code : "UNKNOWN"}` : ""),
    ),
  ];
}

export function renderArtworkDiagnostics(host, job) {
  host.open = false;
  host.hidden = !job;
  const summary = document.createElement("summary");
  setText(summary, "唯讀發布紀錄");
  host.replaceChildren(summary);
  if (!job) return;
  for (const [index] of artworkDiagnosticLines(job).entries()) {
    const row = document.createElement("p");
    setText(row, () => artworkDiagnosticLines(job)[index]);
    host.append(row);
  }
}
import { setText, t } from "../../shared/i18n.js";
