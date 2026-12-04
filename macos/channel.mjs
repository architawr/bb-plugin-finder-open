import { randomBytes, createHash } from "node:crypto";
import { fork } from "node:child_process";
import { once } from "node:events";
import { mkdir, lstat, readdir, unlink } from "node:fs/promises";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

function isSignal(value) {
  return Number.isInteger(value?.port) && value.port >= 1024 && value.port <= 65535 &&
    typeof value.ticket === "string" && /^[a-f0-9]{64}$/.test(value.ticket);
}

// Only the current user's Finder helpers can reach this Unix socket. It carries
// single-use wakeups. Document reads and receipts stay on the per-file listener.
function publish(socketPath, signal) {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, method: "POST", path: "/" + signal.port + "/" + signal.ticket,
      signal: AbortSignal.timeout(400) }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("error", reject);
      res.on("data", chunk => { body += chunk; });
      res.on("end", () => {
        try { resolve(JSON.parse(body)); } catch (err) { reject(err); }
      });
    });
    req.on("error", reject);
    req.end();
  });
}

export async function wakeLocalDesktop(origins, signal) {
  const group = createHash("sha256").update([...origins].sort().join("\n")).digest("hex").slice(0, 10);
  const directory = join(tmpdir(), "bbfo-" + group);
  await mkdir(directory, { mode: 0o700, recursive: true });
  const info = await lstat(directory);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077)) throw Error("Private socket directory required.");
  let idle;
  for (const name of await readdir(directory)) {
    if (!/^[0-9a-f]{12}\.sock$/.test(name)) continue;
    const socket = join(directory, name);
    try {
      const channel = await publish(socket, signal);
      if (channel.delivered) return channel;
      idle = channel;
    } catch (err) {
      if (err.code === "ECONNREFUSED") await unlink(socket).catch(() => {});
    }
  }
  if (idle) return idle;
  const socket = join(directory, randomBytes(6).toString("hex") + ".sock");
  const child = fork(fileURLToPath(import.meta.url), [socket], {
    detached: true, stdio: ["ignore", "ignore", "ignore", "ipc"], execArgv: [],
  });
  try {
    const ready = once(child, "message", { signal: AbortSignal.timeout(1000) });
    child.send([...origins]);
    const [channel] = await ready;
    return channel;
  } finally {
    if (child.connected) child.disconnect();
    child.unref();
  }
}

export async function startChannel(socketPath, origins, idleMs = 30000) {
  const token = randomBytes(32).toString("hex");
  const clients = new Set();
  let idle;
  const stream = createServer((req, res) => {
    const origin = req.headers.origin;
    const local = typeof origin === "string" && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
    if (!(origins.has(origin) || local) || req.headers.host !== "127.0.0.1:" + stream.address().port ||
        req.url !== "/bb-finder-stream/" + token) { res.writeHead(403).end(); return; }
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.setHeader("Access-Control-Allow-Private-Network", "true");
      res.writeHead(204).end(); return;
    }
    if (req.method !== "GET") { res.writeHead(405).end(); return; }
    clearTimeout(idle);
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    res.write("\n");
    clients.add(res);
    res.on("close", () => {
      clients.delete(res);
      if (!clients.size) armIdleTimer();
    });
  });
  const control = createServer((req, res) => {
    const [, port, ticket] = (req.url || "").split("/");
    const signal = { port: Number(port), ticket };
    if (req.method !== "POST" || !isSignal(signal)) { res.writeHead(400).end(); return; }
    for (const client of clients) client.write(JSON.stringify(signal) + "\n");
    res.end(JSON.stringify(descriptor()));
  });
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(idle);
    for (const client of clients) client.destroy();
    control.close();
    stream.close();
    stream.closeAllConnections();
  }
  function armIdleTimer() {
    clearTimeout(idle);
    if (!closed) idle = setTimeout(close, idleMs);
  }
  function descriptor() { return {port: stream.address().port, token, delivered: clients.size > 0}; }
  try {
    stream.listen(0, "127.0.0.1"); await once(stream, "listening");
    control.listen(socketPath); await once(control, "listening");
  } catch (err) { close(); throw err; }
  armIdleTimer();
  return { descriptor, close };
}

if (process.send && process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.once("message", async origins => {
    const channel = await startChannel(process.argv[2], new Set(origins));
    process.send(channel.descriptor());
  });
}
