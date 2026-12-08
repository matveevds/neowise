import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const port = 3100 + Math.floor(Math.random() * 1000);
const server = spawn(process.execPath, ["server.mjs"], { env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
const base = `http://127.0.0.1:${port}`;
after(() => server.kill());

async function post(text) {
  const response = await fetch(`${base}/api/triage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
  return { status: response.status, body: await response.json() };
}
async function postRaw(body) {
  const response = await fetch(`${base}/api/triage`, { method: "POST", headers: { "content-type": "application/json" }, body });
  return { status: response.status, body: await response.json() };
}
async function ready() {
  for (let i = 0; i < 50; i++) { try { await fetch(base); return; } catch { await new Promise(r => setTimeout(r, 20)); } }
  throw new Error("server did not start");
}

test("triage validates input, model output and falls back within timeout", async () => {
  await ready();
  const invalid = { status: 400, body: { status: "invalid_input" } };
  for (const body of ["{broken", "{}", JSON.stringify({ text: "" }), JSON.stringify({ text: null }), JSON.stringify({ text: 42 }), JSON.stringify({ text: "   " })]) {
    assert.deepEqual(await postRaw(body), invalid, body);
  }
  assert.deepEqual(await post("доставка"), { status: 200, body: { status: "ready", topic: "delivery", draft: "Спасибо за обращение. Уточним детали заявки." } });
  const started = performance.now();
  for (const text of ["[timeout]"]) {
    assert.deepEqual(await post(text), { status: 200, body: { status: "manual_review", topic: null, draft: null } }, text);
  }
  const elapsed = performance.now() - started;
  assert.ok(elapsed >= 250 && elapsed < 900, `timeout response took ${elapsed.toFixed(1)} ms`);
  for (const text of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    assert.deepEqual(await post(text), { status: 200, body: { status: "manual_review", topic: null, draft: null } }, text);
  }
  assert.equal((await post("цена после ошибки")).body.status, "ready");
});
