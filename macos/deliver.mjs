import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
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
  const ticket = randomBytes(32).toString("hex");
  let acknowledged = false;
  const server = createServer((req, res) => {
    const origin = req.headers.origin;
    let local = false;
    try { local = ["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname); } catch {}
    if (req.headers.host !== "127.0.0.1:" + server.address().port ||
        req.url !== "/bb-finder-open/" + ticket || !(origins.has(origin) || local)) {
      res.writeHead(403).end(); return;
    }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
    if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
    if (req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ hostId, path }));
    } else if (req.method === "POST") {
      acknowledged = true; res.writeHead(204).end();
    } else res.writeHead(405).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await exec("/usr/bin/open", ["-b","dev.bb.desktop"]);
    const port = String(server.address().port);
    const until = Date.now() + 100000;
    let problem = "No desktop window acknowledged the preview.";
    while (Date.now() < until && !acknowledged) {
      try { await exec("bb", ["finder-open","notify",port,ticket], { timeout: 7000 }); }
      catch (err) { problem = String(err.stderr || "Could not reach the BB CLI.").replaceAll(ticket, "[ticket]").slice(0,320); }
      if (!acknowledged) await delay(1100);
    }
    if (!acknowledged) throw new Error("BB could not open " + path + ". " + problem);
  } finally { server.close(); server.closeIdleConnections(); }
}
deliver(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
