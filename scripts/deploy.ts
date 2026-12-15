/**
 * Publishes dist/ to the gh-pages branch, which GitHub Pages serves. The branch
 * holds only the built site, so each deploy replaces it. Usage: npm run deploy
 */
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();

const remote = git(root, "remote", "get-url", "origin");
const source = git(root, "rev-parse", "--short", "HEAD");

git(dist, "init", "-q", "-b", "gh-pages");
git(dist, "-c", "core.autocrlf=false", "add", "-A");
git(dist, "commit", "-q", "-m", `Deploy ${source}`);
git(dist, "push", "-q", "-f", remote, "gh-pages");
rmSync(new URL("../dist/.git", import.meta.url), { recursive: true, force: true });
console.log(`Deployed ${source} to gh-pages`);
