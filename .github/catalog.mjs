import { collectCatalog } from "../worker.js";
import { validateMirror } from "../releases.js";

const token = process.env.GITHUB_TOKEN;
const api = "https://api.github.com/repos/ChatTMD/Sonickit/contents/catalog.json";
const headers = { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" };
const result = await fetch(api + "?ref=catalog-data", { headers, redirect: "error" });
if (!result.ok) throw new Error("Catalog read failed " + result.status);
const previous = await result.json();
const last = JSON.parse(Buffer.from(previous.content, "base64").toString());
const { apps, retryAt } = await collectCatalog(token);
if (retryAt || !Object.values(apps).every(p => p.stars !== null && p.release?.version &&
    (p.release.exe || p.release.zip) && Number.isSafeInteger(p.counts?.total))) {
  throw new Error("Incomplete GitHub response, keeping last verified file");
}
const updatedAt = Date.now();
const snapshot = { updatedAt, apps };
validateMirror(snapshot);
if (JSON.stringify(last.apps) !== JSON.stringify(apps) || updatedAt - last.updatedAt >= 6 * 3600000) {
  const response = await fetch(api, {
    method: "PUT", redirect: "error", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "更新公开应用版本与下载统计", branch: "catalog-data", sha: previous.sha,
      content: Buffer.from(JSON.stringify(snapshot, null, 2) + "\n").toString("base64")
    })
  });
  if (!response.ok) throw new Error("Catalog write failed " + response.status);
}
