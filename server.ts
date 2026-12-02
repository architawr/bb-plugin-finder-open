import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

const host = z.string().min(1).max(160);
const id = z.uuid();
const request = z.object({
  id, hostId: host,
  path: z.string().startsWith("/").max(8192).regex(/\.(md|markdown)$/i),
});
export const contract = defineRpcContract({
  receiver: { input: z.object({ stage: z.enum(["mounted","awake","looking-for-mac","mac-unavailable","ready","route","preview","accepted","error"]), focused: z.boolean() }), output: z.null() },
  next: { input: z.object({ hostId: host }), output: request.nullable() },
  opened: { input: request, output: z.boolean() },
});

export default function plugin(bb: BbPluginApi) {
  const db = bb.storage.database();
  db.exec(`CREATE TABLE IF NOT EXISTS requests (
    id TEXT PRIMARY KEY, hostId TEXT NOT NULL, path TEXT NOT NULL,
    expires INTEGER NOT NULL, opened INTEGER NOT NULL DEFAULT 0)`);
  const next = db.prepare(`SELECT id,hostId,path FROM requests WHERE hostId=?
    AND opened=0 AND expires>? ORDER BY rowid LIMIT 1`);
  const finish = db.prepare("UPDATE requests SET opened=1 WHERE id=? AND hostId=? AND path=?");
  bb.rpc.register(contract, {
    receiver: ({ stage, focused }) => { bb.log.info("Desktop " + stage + " (focused=" + focused + ")"); return null; },
    next: ({ hostId }) => request.nullable().parse(next.get(hostId, Date.now()) ?? null),
    opened: ({ id, hostId, path }) => finish.run(id, hostId, path).changes === 1,
  });
  bb.cli.register({
    name: "finder-open", summary: "Deliver a Markdown document to its Mac desktop window",
    commands: [{ name: "submit", summary: "Queue or confirm one document", usage: "bb finder-open submit <uuid> <host-id> <absolute-path>" }],
    async run(args) {
      const [verb, key, hostId, path] = args;
      const parsed = request.safeParse({ id: key, hostId, path });
      if (args.length !== 4 || verb !== "submit" || !parsed.success)
        return { exitCode: 1, stderr: "Expected submit, UUID, host ID and an absolute Markdown path." };
      const now = Date.now();
      db.prepare("DELETE FROM requests WHERE expires <= ?").run(now);
      db.prepare("INSERT OR IGNORE INTO requests (id,hostId,path,expires) VALUES (?,?,?,?)")
        .run(key, hostId, path, now + 125000);
      const row = db.prepare("SELECT opened FROM requests WHERE id=? AND hostId=? AND path=?")
        .get(key, hostId, path) as { opened: number } | undefined;
      if (!row) return { exitCode: 1, stderr: "Request ID conflict." };
      if (row.opened) {
        // Keep the receipt until expiry in case the CLI response is lost.
        return { exitCode: 0, stdout: "opened" };
      }
      bb.realtime.publish("pending", { hostId });
      return { exitCode: 0, stdout: "pending" };
    },
  });
}
