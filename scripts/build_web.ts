/** Puts the static files and processed data next to the compiled code in dist/. */
import { cpSync, mkdirSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const copy = (from: string, to: string) => cpSync(new URL(from, root), new URL(to, root));

mkdirSync(new URL("dist/data/teams/", root), { recursive: true });
copy("src/web/index.html", "dist/index.html");
copy("src/web/style.css", "dist/style.css");
for (const file of ["league-2026.json", "tuning.json", "teams/fbs-2026.json"]) copy(`data/${file}`, `dist/data/${file}`);
writeFileSync(new URL("dist/.nojekyll", root), ""); // serve the files as they are
console.log("Built dist/");
