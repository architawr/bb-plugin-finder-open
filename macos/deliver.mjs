import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { once } from "node:events";

const exec = promisify(execFile);
async function json(path) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return {}; }
}
async function deliver(path) {
  if (!isAbsolute(path) || !/\.(md|markdown)$/i.test(path) || !(await stat(path)).isFile())
    throw new Error("Select a Markdown file in Finder.");
  const data = process.env.BB_DATA_DIR || join(homedir(), ".bb");
  const hostId = (await readFile(join(data, "host-id"), "utf8")).trim();
  const target = await json(join(homedir(), "Library/Application Support/bb/server-target.json"));
  const cli = await json(join(data, "config.json"));
  const urls = [target.customServerUrl, target.connectServer?.url, cli.serverUrl, process.env.BB_SERVER_URL];
  const origins = new Set(urls.filter(Boolean).map(url => new URL(url).origin));
  const listener = await listenForDocument({ hostId, path }, origins);
  try {
    await exec("/usr/bin/open", ["-b","dev.bb.desktop"]);
    const port = String(listener.port);
    const until = Date.now() + 100000;
    let problem = "No desktop window acknowledged the preview.";
    while (Date.now() < until && !listener.acknowledged()) {
      try { await exec("bb", ["finder-open","notify",port,listener.ticket], { timeout: 7000 }); }
      catch (err) { problem = String(err.stderr || "Could not reach the BB CLI.").replaceAll(listener.ticket, "[ticket]").slice(0,320); }
      if (!listener.acknowledged()) await delay(1100);
    }
    if (!listener.acknowledged()) throw new Error("BB could not open " + path + ". " + problem);
  } finally { listener.close(); }
}
export async function listenForDocument({ hostId, path }, origins) {
  const ticket = randomBytes(32).toString("hex");
  let acknowledged = false;
  let owner = "";
  let leaseUntil = 0;
  const server = createServer((req, res) => {
    const origin = req.headers.origin;
    let local = false;
    try { local = ["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname); } catch {}
    const [base, client] = (req.url || "").split(/\/(?=[^/]+$)/);
    if (!client || !/^[0-9a-f]{32}$/.test(client) || req.headers.host !== "127.0.0.1:" + server.address().port ||
        base !== "/bb-finder-open/" + ticket || !(origins.has(origin) || local)) {
      res.writeHead(403).end(); return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    if (req.method === "GET") {
      if (owner !== client && Date.now() < leaseUntil) { res.writeHead(409).end(); return; }
      owner = client;
      leaseUntil = Date.now() + 12000;
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ hostId, path }));
    } else if (req.method === "POST") {
      if (owner !== client) { res.writeHead(409).end(); return; }
      acknowledged = true; res.writeHead(204).end();
    } else res.writeHead(405).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: server.address().port, ticket, acknowledged: () => acknowledged,
    close() { server.close(); server.closeIdleConnections(); } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  deliver(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
