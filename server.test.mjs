import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

const port = 4100 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
let server;

before(async () => {
  server = spawn(process.execPath, ["server.mjs"], { env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
  await ready();
});
after(async () => {
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await once(server, "exit");
  }
});

async function postRaw(body) {
  const response = await fetch(`${base}/api/triage`, { method: "POST", headers: { "content-type": "application/json" }, body });
  return { status: response.status, body: await response.json() };
}
const post = (text) => postRaw(JSON.stringify({ text }));
async function ready() {
  for (let i = 0; i < 100; i++) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) throw new Error(`server exited: ${server.exitCode}`);
    try { const response = await fetch(base); if (response.status < 500) return; } catch { await new Promise(r => setTimeout(r, 20)); }
  }
  throw new Error("server did not start");
}
const invalid = { status: 400, body: { status: "invalid_input" } };
const manual = { status: 200, body: { status: "manual_review", topic: null, draft: null } };

test("accepts delivery topic", async () => assert.deepEqual(await post("доставка"), { status: 200, body: { status: "ready", topic: "delivery", draft: "Спасибо за обращение. Уточним детали заявки." } }));
test("accepts pricing topic", async () => assert.deepEqual(await post("стоимость"), { status: 200, body: { status: "ready", topic: "pricing", draft: "Спасибо за обращение. Уточним детали заявки." } }));
test("accepts other topic", async () => assert.deepEqual(await post("привет"), { status: 200, body: { status: "ready", topic: "other", draft: "Спасибо за обращение. Уточним детали заявки." } }));
test("rejects malformed incoming JSON", async () => assert.deepEqual(await postRaw("{broken"), invalid));
test("rejects missing text", async () => assert.deepEqual(await postRaw("{}"), invalid));
test("rejects empty text", async () => assert.deepEqual(await post(""), invalid));
test("rejects whitespace-only text", async () => assert.deepEqual(await post("   "), invalid));
test("rejects null text", async () => assert.deepEqual(await postRaw('{"text":null}'), invalid));
test("rejects numeric text", async () => assert.deepEqual(await postRaw('{"text":42}'), invalid));
test("times out close to the 300 ms limit", async () => {
  const started = performance.now();
  assert.deepEqual(await post("[timeout]"), manual);
  const elapsed = performance.now() - started;
  // 300 ms server limit plus up to 700 ms scheduling/CI load tolerance; lower bound catches a missing timeout.
  assert.ok(elapsed >= 280 && elapsed < 1000, `timeout response took ${elapsed.toFixed(1)} ms`);
});
test("falls back when AI throws", async () => assert.deepEqual(await post("[error]"), manual));
test("falls back on malformed AI JSON", async () => assert.deepEqual(await post("[bad-json]"), manual));
test("falls back on unknown AI topic", async () => assert.deepEqual(await post("[bad-topic]"), manual));
test("falls back on empty AI draft", async () => assert.deepEqual(await post("[empty-draft]"), manual));
test("recovers with a valid request after AI failure", async () => {
  assert.deepEqual(await post("[error]"), manual);
  assert.deepEqual(await post("стоимость"), { status: 200, body: { status: "ready", topic: "pricing", draft: "Спасибо за обращение. Уточним детали заявки." } });
});
