/** Writes the Beam Brackets home page and one page per topic in site/topics.json into dist/. */
import { cpSync, readFileSync, writeFileSync } from "node:fs";

interface Topic {
  slug: string;
  title: string;
  tagline: string;
  status: "live" | "development" | "planned";
  page: string;
  summary: string;
  exists: string[];
  needed: string[];
  source: string;
  plan: string;
}

const STATUS = { live: "Playable", development: "In development", planned: "Planned" };
const root = new URL("../", import.meta.url);
const topics: Topic[] = JSON.parse(readFileSync(new URL("site/topics.json", root), "utf-8"));

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const list = (items: string[]) => `<ul>${items.map((item) => `<li>${escape(item)}</li>`).join("")}</ul>`;
const tag = (topic: Topic) => `<span class="tag ${topic.status}">${STATUS[topic.status]}</span>`;

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#111111" />
    <link rel="icon" href="data:," />
    <title>${escape(title)}</title>
    <link rel="stylesheet" href="site.css" />
  </head>
  <body>
    <header><a href="index.html">Beam Brackets</a></header>
    <main>${body}</main>
  </body>
</html>
`;
}

function home(): string {
  const cards = topics
    .map((t) => `<a class="card" href="${t.page}">${tag(t)}<h2>${escape(t.title)}</h2><p class="muted">${escape(t.tagline)}</p></a>`)
    .join("");
  return page("Beam Brackets", `<h1>Beam Brackets</h1><p class="lede">Simulations and predictions for sports and other tournaments.</p><div class="grid">${cards}</div>`);
}

function topicPage(t: Topic): string {
  const body = `<p class="muted"><a href="index.html">All topics</a></p>
<h1>${escape(t.title)}</h1><p class="lede">${escape(t.tagline)}</p>${tag(t)}
<p>${escape(t.summary)}</p>
<div class="panel"><h2>What exists</h2>${list(t.exists)}<h2>Needed before it has a page of its own</h2>${list(t.needed)}
<p class="muted">Code: <code>${escape(t.source)}</code>. Plan: <code>${escape(t.plan)}</code>.</p></div>`;
  return page(`${t.title} - Beam Brackets`, body);
}

/** The football app is its own page; the other topics are generated. */
export function buildSite(): void {
  cpSync(new URL("site/site.css", root), new URL("dist/site.css", root));
  writeFileSync(new URL("dist/index.html", root), home());
  for (const topic of topics) if (topic.slug !== "football") writeFileSync(new URL(`dist/${topic.page}`, root), topicPage(topic));
}

if (import.meta.url === `file://${process.argv[1]}`) buildSite();
