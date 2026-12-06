import fs from "node:fs";
import path from "node:path";

const owner = process.env.GITHUB_REPOSITORY?.split("/")[0] || "123451554566666";
const repo = process.env.GITHUB_REPOSITORY?.split("/")[1] || "kakake-plugin-repository";
const branch = process.env.DEFAULT_BRANCH || "main";
const base = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}`;
const pluginRoot = path.resolve("plugins");
const plugins = [];

for (const dirent of fs.readdirSync(pluginRoot, { withFileTypes: true })) {
  if (!dirent.isDirectory()) continue;
  const dir = path.join(pluginRoot, dirent.name);
  const manifestPath = path.join(dir, "manifest.json");
  if (!fs.existsSync(manifestPath)) continue;
  const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const releaseTag = `plugin/${m.id}/v${m.version}`;
  const assetName = `${m.id}-${m.version}.zip`;
  const releaseUrl = `https://github.com/${owner}/${repo}/releases/download/${encodeURIComponent(releaseTag)}/${assetName}`;
  const shaFile = path.join(dir, "release.json");
  let release = null;
  if (fs.existsSync(shaFile)) {
    try { release = JSON.parse(fs.readFileSync(shaFile, "utf8")); } catch {}
  }
  plugins.push({
    id: m.id,
    name: m.name,
    version: m.version,
    description: m.description,
    author: m.author?.name || "Kakake Community",
    category: m.category,
    tags: m.tags || [],
    platforms: m.platforms,
    apiVersion: m.apiVersion,
    kakake: m.kakake,
    permissions: m.permissions,
    homepage: m.homepage || null,
    repositoryUrl: m.repository || m.homepage || null,
    changelog: m.changelog || "",
    manifestUrl: `${base}/plugins/${dirent.name}/manifest.json`,
    readmeUrl: `${base}/plugins/${dirent.name}/README.md`,
    downloadUrl: release?.version === m.version ? release.downloadUrl : null,
    sha256: release?.version === m.version ? release.sha256 : null,
    releaseTag: release?.version === m.version ? release.tag : null,
    updatedAt: release?.version === m.version ? release.publishedAt : null,
    status: release?.version === m.version ? "published" : "source-only"
  });
}

plugins.sort((a, b) => a.name.localeCompare(b.name));
const index = {
  schemaVersion: 1,
  repository: "com.kakake.official-plugin-repository",
  generatedAt: new Date().toISOString(),
  plugins
};
fs.mkdirSync("index", { recursive: true });
fs.writeFileSync("index/plugins.json", JSON.stringify(index, null, 2) + "\n");
console.log(`Generated index for ${plugins.length} plugin(s).`);
