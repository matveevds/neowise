import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");

const base = process.env.BASE_URL || "http://127.0.0.1:4317";
const out = process.env.ARTIFACT_DIR || "/tmp/neowise-qa-artifacts";
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const failures = [];
const results = [];
page.on("pageerror", error => failures.push(error.message));
const record = (name, pass, detail = "") => { results.push({ name, result: pass ? "PASS" : "FAIL", detail }); if (!pass) throw new Error(`${name}: ${detail}`); };
await page.goto(base);
record("page loads", await page.title() === "Входящие заявки");
const input = page.locator("#message"), button = page.getByRole("button", { name: "Разобрать заявку" }), result = page.locator("#result");
let apiCalls = 0;
page.on("request", request => { if (request.url().endsWith("/api/triage")) apiCalls++; });
for (const [text, topic] of [["доставка", "delivery"], ["стоимость", "pricing"], ["привет", "other"]]) {
  await input.fill(text); const response = page.waitForResponse(r => r.url().endsWith("/api/triage")); await button.click(); await response;
  await page.waitForFunction(topic => document.querySelector("#result").textContent.includes(`Тема: ${topic}`), topic);
  record(`${text} -> ${topic} with draft`, (await result.textContent()).includes("Черновик:") && (await result.textContent()).trim().length > 20);
}
const beforeInvalid = apiCalls;
for (const text of ["", "   "]) { await input.fill(text); await button.click(); await page.getByText("Введите текст заявки.").waitFor(); record(`invalid input ${JSON.stringify(text)} message and no API`, apiCalls === beforeInvalid); }
for (const [label, marker] of [["timeout", "[timeout]"], ["AI error", "[error]"], ["bad JSON", "[bad-json]"], ["bad topic", "[bad-topic]"], ["empty draft", "[empty-draft]"]]) {
  await input.fill("привет"); await button.click(); await page.waitForFunction(() => document.querySelector("#result").textContent.includes("Черновик:"));
  await input.fill(marker); const response = page.waitForResponse(r => r.url().endsWith("/api/triage")); await button.click(); await response;
  await page.getByText(/ручной разбор/).waitFor();
  record(`${label}: manual review, cleared draft, source retained`, !(await result.textContent()).includes("Черновик:") && (await input.inputValue()) === marker);
  await page.screenshot({ path: `${out}/manual-${label.replaceAll(" ", "-")}.png` });
}
await input.fill("[error]"); await button.click(); await page.getByText(/ручной разбор/).waitFor(); await input.fill("доставка"); { const response = page.waitForResponse(r => r.url().endsWith("/api/triage")); await button.click(); await response; }
await page.getByText("Тема: delivery").waitFor(); record("success after failure", (await result.textContent()).includes("Черновик:"));
await page.screenshot({ path: `${out}/success.png` });
await input.fill("привет"); await button.click(); await page.getByText("Тема: other").waitFor(); await input.fill("[error]"); await button.click(); await page.getByText(/ручной разбор/).waitFor(); record("stale draft cleared after success then failure", !(await result.textContent()).includes("Черновик:"));
await input.fill("[timeout]"); await button.click(); await result.getByText("Разбираем заявку…").waitFor(); record("button remains usable while request pending", await button.isEnabled()); await page.getByText(/ручной разбор/).waitFor(); record("button restored after request", await button.isEnabled());
await page.route("**/api/triage", route => route.abort()); await input.fill("network"); await button.click(); await page.getByText(/Сервис временно недоступен/).waitFor(); record("network error fallback", !(await result.textContent()).includes("Черновик:") && (await input.inputValue()) === "network"); await page.unrouteAll();
// Submit twice without waiting: first response is intentionally slower than the second.
let count = 0;
await page.route("**/api/triage", async route => { count++; const body = route.request().postDataJSON(); await new Promise(resolve => setTimeout(resolve, count === 1 ? 350 : 20)); await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "ready", topic: body.text === "slow" ? "delivery" : "pricing", draft: body.text }) }); });
await input.fill("slow"); await button.click(); await input.fill("fast"); await button.click(); await page.waitForFunction(() => document.querySelector("#result").textContent.includes("Тема: pricing")); await page.waitForTimeout(400); record("out-of-order responses keep fresh result", (await result.textContent()).includes("Тема: pricing") && (await result.textContent()).includes("fast")); await page.unrouteAll();
record("no uncaught page errors", failures.length === 0, failures.join("; "));
await browser.close();
console.log(JSON.stringify(results, null, 2));
