import { appendFile } from "node:fs/promises";
import { setTimeout } from "node:timers/promises";
import { workerClient } from "./lib/artwork-client.mjs";
import { deploymentService } from "./lib/artwork-deployment.mjs";
import { ArtworkWorkerError, artworkFailureSummary } from "./lib/artwork-errors.mjs";

async function main() {
  const env = {
    ...process.env,
    DEPLOY_BRANCH: process.env.DEPLOY_BRANCH || "production",
  };
  if (env.GITHUB_REF !== `refs/heads/${env.DEPLOY_BRANCH}`)
    throw new ArtworkWorkerError("DEPLOY_VERSION");
  const service = deploymentService(env);
  if (process.argv[2] === "check") {
    const live = await service.release();
    const allowed = await service.gate(live);
    await appendFile(
      env.GITHUB_OUTPUT,
      `current=${allowed}\ndeploy=${allowed && live !== env.GITHUB_SHA}\n`,
    );
    if (!allowed) console.log("事件已落後目前主線，略過部署。");
    return;
  }
  if (process.argv[2] !== "report") throw new ArtworkWorkerError("DEPLOY_VERSION");
  let verified = false;
  for (let attempt = 0; attempt < 8; attempt++) {
    const live = await service.release().catch(() => null);
    if (live === env.GITHUB_SHA) {
      verified = true;
      break;
    }
    await setTimeout(3000);
  }
  if (!verified || !(await service.gate(env.GITHUB_SHA)))
    throw new ArtworkWorkerError("DEPLOY_VERSION");
  if (env.DEPLOY_BRANCH === "production" && env.ARTWORKS_ENABLED === "true") {
    await workerClient()("deployed", { commitSha: env.GITHUB_SHA });
  }
  console.log("正式網站版本核對完成。");
}

await main().catch((error) => {
  console.error(`::error::部署核對未完成：${artworkFailureSummary(error)}`);
  process.exitCode = 1;
});
