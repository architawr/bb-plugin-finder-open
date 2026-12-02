import { test } from "node:test";
import assert from "node:assert/strict";
import { listenForDocument } from "./deliver.mjs";

test("only the selected document reaches one BB desktop window", async t => {
  const origin = "https://bb.example.test";
  const target = {hostId: "test-mac", path: "/Some folder/Заметка.md"};
  const listener = await listenForDocument(target, new Set([origin]));
  t.after(() => listener.close());
  const base = `http://127.0.0.1:${listener.port}/bb-finder-open/${listener.ticket}`;
  const first = base + "/a".padEnd(33, "a");
  const second = base + "/b".padEnd(33, "b");
  const call = (url, method = "GET", allowed = origin) => fetch(url, { method, headers: { Origin: allowed } });
  assert.equal((await call(first, "GET", "https://unrelated.example")).status, 403);
  assert.equal((await call(first.replace(listener.ticket, "0".repeat(64)))).status, 403);
  assert.equal((await call(first, "OPTIONS")).status, 204);
  assert.equal((await call(first, "POST")).status, 409);
  assert.deepEqual(await (await call(first)).json(), target);
  assert.equal((await call(second)).status, 409);
  assert.equal((await call(second, "POST")).status, 409);
  assert.equal(listener.acknowledged(), false);
  assert.equal((await call(first, "POST")).status, 204);
  assert.equal(listener.acknowledged(), true);
});
