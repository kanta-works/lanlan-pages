import { ArtworkWorkerError } from "./artwork-errors.mjs";

const validSha = (value) =>
  typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const requireVersion = (value) => {
  if (!value) throw new ArtworkWorkerError("DEPLOY_VERSION");
};

/** main 是部署權威；production 與網站現況都必須是事件版本的祖先。 */
export async function deploymentGate({ branch, sha, heads, liveSha, compare }) {
  requireVersion(
    ["main", "production"].includes(branch) &&
      validSha(sha) &&
      validSha(heads.main) &&
      validSha(heads.production) &&
      validSha(liveSha),
  );
  if (heads[branch] !== sha || heads.main !== sha) return false;
  for (const previous of new Set([heads.production, liveSha])) {
    if (previous === sha) continue;
    requireVersion(
      ["ahead", "identical"].includes(await compare(previous, sha)),
    );
  }
  return true;
}

export function deploymentService(env, fetcher = fetch) {
  requireVersion(
    /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(env.GITHUB_REPOSITORY || ""),
  );
  let site;
  try {
    site = new URL(env.PAGE_URL);
  } catch {
    throw new ArtworkWorkerError("DEPLOY_VERSION");
  }
  requireVersion(
    site.protocol === "https:" && !site.username && !site.password,
  );
  async function github(route) {
    try {
      const response = await fetcher(
        `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/${route}`,
        {
          headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2026-03-10",
          },
          signal: AbortSignal.timeout(30000),
        },
      );
      requireVersion(response.ok);
      return await response.json();
    } catch {
      throw new ArtworkWorkerError("DEPLOY_VERSION");
    }
  }
  const heads = async () => ({
    main: (await github("git/ref/heads/main")).object?.sha,
    production: (await github("git/ref/heads/production")).object?.sha,
  });
  async function release() {
    const url = new URL(
      "release.json",
      site.href.endsWith("/") ? site : site.href + "/",
    );
    url.searchParams.set("version", env.GITHUB_SHA);
    try {
      const response = await fetcher(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      requireVersion(response.ok);
      const value = (await response.json()).commitSha;
      requireVersion(validSha(value));
      return value;
    } catch {
      throw new ArtworkWorkerError("DEPLOY_VERSION");
    }
  }
  async function gate(liveSha) {
    const before = await heads();
    const allowed = await deploymentGate({
      branch: env.DEPLOY_BRANCH,
      sha: env.GITHUB_SHA,
      heads: before,
      liveSha: liveSha || (await release()),
      compare: async (a, b) => (await github(`compare/${a}...${b}`)).status,
    });
    const after = await heads();
    return (
      allowed &&
      before.main === after.main &&
      before.production === after.production
    );
  }
  return { gate, release };
}
