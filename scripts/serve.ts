/** Local preview of the built web app. Usage: npm run serve */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname } from "node:path";

const PORT = 8080;
const TYPES: Record<string, string> = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json" };
const site = new URL("../dist/", import.meta.url);

createServer(async (request, response) => {
  // URL parsing resolves any "..", so nothing outside dist/ can be asked for
  let path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path.endsWith("/")) path += "index.html";
  try {
    const body = await readFile(new URL(`.${path}`, site));
    response.writeHead(200, { "Content-Type": TYPES[extname(path)] ?? "text/plain" }).end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}`));
