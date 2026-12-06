import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

const directory = fileURLToPath(new URL("../", import.meta.url));
const env = loadEnv("production", directory, "VITE_");
const workspace = URL.parse(env.VITE_WORKSPACE_URL ?? "");
const project = "https://eixbmsethgrtezhdmgsh.supabase.co";

if (workspace?.protocol !== "https:" || workspace.username || workspace.password ||
    workspace.pathname !== "/" || workspace.search || workspace.hash ||
    ["localhost", "127.0.0.1", "[::1]"].includes(workspace.hostname)) {
  throw new Error("Set VITE_WORKSPACE_URL to the Golden Rose production HTTPS origin before packaging.");
}
if (env.VITE_SUPABASE_URL !== project || !env.VITE_SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_publishable_")) {
  throw new Error("Set the Golden Rose production project URL and publishable API key before packaging.");
}

const childEnv = {
  ...process.env,
  VITE_SUPABASE_URL: project,
  VITE_SUPABASE_PUBLISHABLE_KEY: env.VITE_SUPABASE_PUBLISHABLE_KEY,
  VITE_WORKSPACE_URL: workspace.origin,
};

function run(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: directory,
    env: childEnv,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run(process.env.npm_execpath, ["run", "build"]);
writeFileSync(new URL("../dist/release-config.json", import.meta.url), JSON.stringify({ workspaceOrigin: workspace.origin }));
const packageArgs = ["--win", "nsis", "--x64"];
const installedElectron = fileURLToPath(new URL("../node_modules/electron/dist/", import.meta.url));
if (process.platform === "win32" && process.arch === "x64" && existsSync(resolve(installedElectron, "electron.exe"))) {
  // With the locked Electron distribution already installed, skip ZIP extraction
  // and its staging-directory rename on Windows.
  packageArgs.push("--config.electronDist=" + installedElectron);
}
if (process.env.GR_WINDOWS_RELEASE_DIR) {
  packageArgs.push("--config.directories.output=" + resolve(process.env.GR_WINDOWS_RELEASE_DIR));
}
run(fileURLToPath(new URL("../node_modules/electron-builder/cli.js", import.meta.url)), packageArgs);
