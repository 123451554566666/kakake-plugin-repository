import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const pluginRoot = path.join(root, "plugins");
const errors = [];
const allowedPlatforms = new Set(["windows", "android", "backend"]);
const allowedCategories = new Set(["development", "automation", "media", "system", "communication", "other"]);
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const idPattern = /^[a-z0-9]+([.-][a-z0-9]+)*$/;

function fail(where, message) { errors.push(`${where}: ${message}`); }
function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (e) { fail(file, `invalid JSON (${e.message})`); return null; }
}
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const full = path.join(dir, d.name);
    if (d.isSymbolicLink()) { fail(full, "symbolic links are not allowed in plugin source"); return []; }
    return d.isDirectory() ? walk(full) : [full];
  });
}

if (!fs.existsSync(pluginRoot)) {
  fail("plugins/", "directory is missing");
} else {
  for (const dirent of fs.readdirSync(pluginRoot, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const dir = path.join(pluginRoot, dirent.name);
    const manifestPath = path.join(dir, "manifest.json");
    if (!fs.existsSync(manifestPath)) { fail(dir, "manifest.json is required"); continue; }
    const m = readJson(manifestPath);
    if (!m) continue;
    const where = `plugins/${dirent.name}/manifest.json`;
    if (m.schemaVersion !== 1) fail(where, "schemaVersion must be 1");
    if (typeof m.id !== "string" || !idPattern.test(m.id)) fail(where, "id must be lowercase and URL-safe");
    if (m.id !== dirent.name) fail(where, "directory name must equal manifest id");
    if (typeof m.name !== "string" || !m.name.trim()) fail(where, "name is required");
    if (typeof m.version !== "string" || !semver.test(m.version)) fail(where, "version must be SemVer MAJOR.MINOR.PATCH");
    if (typeof m.description !== "string" || !m.description.trim()) fail(where, "description is required");
    if (!m.author || typeof m.author.name !== "string" || !m.author.name.trim()) fail(where, "author.name is required");
    if (typeof m.license !== "string" || !m.license.trim()) fail(where, "license is required");
    if (!allowedCategories.has(m.category)) fail(where, "category is not supported");
    if (!Array.isArray(m.platforms) || !m.platforms.length || m.platforms.some(x => !allowedPlatforms.has(x))) fail(where, "platforms must contain supported platform values");
    if (typeof m.apiVersion !== "string" || !m.apiVersion) fail(where, "apiVersion is required");
    if (!m.kakake || typeof m.kakake.minVersion !== "string") fail(where, "kakake.minVersion is required");
    if (typeof m.entry !== "string" || m.entry.startsWith("/") || m.entry.split(/[\\/]/).includes("..")) fail(where, "entry must be a safe relative path");
    else if (!fs.existsSync(path.join(dir, m.entry))) fail(where, `entry file not found: ${m.entry}`);
    if (!Array.isArray(m.permissions)) fail(where, "permissions must be an array");
    if (!fs.existsSync(path.join(dir, "README.md"))) fail(where, "README.md is required");

    // 若插件带有 Kakake 运行时清单，必须与商店 ID/版本一致，避免商店更新错装到另一个插件目录。
    const packagePath = path.join(dir, "package.json");
    if (fs.existsSync(packagePath)) {
      const pkg = readJson(packagePath);
      if (pkg && pkg.name !== m.id) fail(packagePath, "package.json.name must equal manifest id");
      if (pkg && pkg.version !== m.version) fail(packagePath, "package.json.version must equal manifest version");
    }
    const pluginPath = path.join(dir, "plugin.json");
    if (fs.existsSync(pluginPath)) {
      const runtime = readJson(pluginPath);
      if (runtime && runtime.name !== m.id) fail(pluginPath, "plugin.json.name must equal manifest id");
      if (runtime && runtime.version !== m.version) fail(pluginPath, "plugin.json.version must equal manifest version");
    }

    for (const file of walk(dir)) {
      const rel = path.relative(dir, file).replaceAll("\\", "/");
      if (/(^|\/)\.env($|\.)|(^|\/)(id_rsa|credentials\.json|auth-key\.json)$/i.test(rel)) {
        fail(file, "possible secret or credential file");
      }
    }
  }
}

if (errors.length) {
  console.error("Plugin repository validation failed:\n- " + errors.join("\n- "));
  process.exit(1);
}
console.log("Plugin repository validation passed.");
