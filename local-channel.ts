type Channel = { port: number; token: string };

export function connectLocalChannel(value: unknown, onWake: (signal: unknown) => void, controller: AbortController) {
  if (!value || typeof value !== "object") return;
  const {port, token} = value as Channel;
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || typeof token !== "string" || !/^[0-9a-f]{64}$/.test(token)) return;
  const url = `http://127.0.0.1:${port}/bb-finder-stream/${token}`;
  return { key: token, async run() {
    // Connect only using a capability learned from the authenticated file open.
    // A dead channel is replaced by the next ordinary BB notification.
    const response = await fetch(url, {signal: controller.signal, credentials: "omit", redirect: "error", cache: "no-store"});
    if (!response.ok || !response.body) return;
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      for (;;) {
        const {done, value: chunk} = await reader.read();
        if (done) break;
        buffer += chunk;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) if (line) onWake(JSON.parse(line));
        if (buffer.length > 512) throw Error("Invalid Finder wakeup.");
      }
    } finally { reader.releaseLock(); }
  }};
}
