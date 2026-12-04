import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { wakeLocalDesktop } from "./channel.mjs";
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
    const signal = {port: listener.port, ticket: listener.ticket};
    // Activation and delivery can proceed together.
    const [, channel] = await Promise.all([
      exec("/usr/bin/open", ["-b", "dev.bb.desktop"]),
      wakeLocalDesktop(origins, signal).catch(() => null),
    ]);
    listener.setChannel(channel);
    if (channel?.delivered) await listener.waitForReceipt(450);
    const until = Date.now() + 100000;
    let problem = "No desktop window acknowledged the preview.";
    while (Date.now() < until && !listener.acknowledged()) {
      const cancel = new AbortController();
      try {
        const notify = exec("bb", ["plugin", "run", "finder-open", "notify", String(signal.port), signal.ticket],
          { timeout: 7000, signal: cancel.signal }).catch(err => {
          if (!cancel.signal.aborted)
            problem = String(err.stderr || "Could not reach the BB CLI.").replaceAll(signal.ticket, "[ticket]").slice(0,320);
        });
        await Promise.race([notify, listener.receipt]);
        if (!listener.acknowledged()) await listener.waitForReceipt(700);
      } finally { cancel.abort(); }
    }
    if (!listener.acknowledged()) throw new Error("BB could not open " + path + ". " + problem);
  } finally { listener.close(); }
}
export async function listenForDocument({ hostId, path }, origins) {
  const ticket = randomBytes(32).toString("hex");
  let acknowledged = false;
  let channel;
  let confirm;
  const receipt = new Promise(resolve => { confirm = resolve; });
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
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ hostId, path, ...(channel && { channel: { port: channel.port, token: channel.token } }) }));
    } else if (req.method === "POST") {
      if (owner !== client) { res.writeHead(409).end(); return; }
      acknowledged = true; res.writeHead(204).end(); confirm();
    } else res.writeHead(405).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { port: server.address().port, ticket, receipt, acknowledged: () => acknowledged,
    setChannel(value) { channel = value; },
    async waitForReceipt(ms) {
      const cancel = new AbortController();
      try { await Promise.race([receipt, delay(ms, undefined, {signal: cancel.signal})]); }
      finally { cancel.abort(); }
    },
    close() { server.close(); server.closeIdleConnections(); } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  deliver(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
