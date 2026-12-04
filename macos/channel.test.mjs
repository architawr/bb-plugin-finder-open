import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { request } from "node:http";
import { startChannel, wakeLocalDesktop } from "./channel.mjs";

const signal = () => ({port: 45100, ticket: randomBytes(32).toString("hex")});
function endpoint(channel) { return `http://127.0.0.1:${channel.port}/bb-finder-stream/${channel.token}`; }

test("the next helper wakes an already paired desktop without a BB command", {timeout: 5000}, async t => {
  const origin = `https://${randomBytes(8).toString("hex")}.example.test`;
  const origins = new Set([origin]);
  const channel = await wakeLocalDesktop(origins, signal());
  assert.equal(channel.delivered, false);
  const controller = new AbortController();
  t.after(() => controller.abort());
  const url = endpoint(channel);
  assert.equal((await fetch(url, {headers: {Origin: "https://unrelated.example"}})).status, 403);
  assert.equal((await fetch(url + "x", {headers: {Origin: origin}})).status, 403);
  const stream = await fetch(url, {headers: {Origin: origin}, signal: controller.signal});
  const reader = stream.body.pipeThrough(new TextDecoderStream()).getReader();
  assert.equal((await reader.read()).value, "\n");
  const next = signal();
  const reused = await wakeLocalDesktop(origins, next);
  assert.equal(reused.token, channel.token);
  assert.equal(reused.delivered, true);
  assert.deepEqual(JSON.parse((await reader.read()).value), next);
});

test("an unused channel shuts down and removes its socket", async t => {
  const directory = await mkdtemp(join(tmpdir(), "fo-"));
  t.after(() => rm(directory, {recursive:true, force:true}));
  const socket = join(directory, "t.sock");
  const channel = await startChannel(socket, new Set(), 30);
  t.after(() => channel.close());
  await new Promise(r => setTimeout(r, 100));
  await assert.rejects(new Promise((resolve, reject) => {
    request({socketPath:socket}, resolve).on("error", reject).end();
  }), {code:"ENOENT"});
});
