// One visit to Mandate Desk's public page as an ordinary visitor, after it merged our pull request 3:
// the "Front-end work" preset, "Request sealed bids", and "Allow once" on its consent card.
// Their page then asks https://jp.guildstreet.site for a quote through our bridge page. One run, no retries.
import { createRequire } from "node:module";
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = { url: "https://jm-03.github.io/mandate-desk/", startedAt: new Date().toISOString(), consents: [], ours: [], errs: [], failed: [] };
const b = await chromium.launch();
const c = await b.newContext({ viewport: { width: 1440, height: 1000 }, locale: "en-US" });
c.on("request", (q) => { const u = new URL(q.url()); if (u.host === "jp.guildstreet.site") R.ours.push(`${q.method()} ${u.pathname}`); });
c.on("response", (s) => { if (s.status() >= 400) R.failed.push(`${s.status()} ${s.url().slice(0, 120)}`); });
const p = await c.newPage();
p.on("console", (m) => { if (m.type() === "error") R.errs.push(m.text().slice(0, 200)); });
const txt = (s) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, " ").trim() : "(none)"; }, s);
try {
  await p.goto(R.url); await p.waitForTimeout(1500);
  await p.locator('button.preset', { hasText: "Front-end work" }).click(); await p.waitForTimeout(400);
  R.item = await p.inputValue("#item"); R.ceiling = await p.inputValue("#ceiling"); R.routeNote = await txt("#routeNote");
  await p.locator("#run").click();
  for (let i = 0; i < 8; i++) { // the consent card may come once per site asked
    await p.waitForTimeout(1500);
    const open = await p.evaluate(() => { const d = document.querySelector("#consent"); return d && (d.open || getComputedStyle(d).display !== "none"); });
    if (!open) { if (i > 2) break; continue; }
    R.consents.push(await txt("#consentText"));
    if (i === 0) await p.screenshot({ path: path.join(HERE, "1-consent.jpg"), type: "jpeg", quality: 75 });
    await p.locator("#yes").click();
  }
  await p.waitForTimeout(6000);
  R.peers = await txt("#peers"); R.bids = await txt("#bids"); R.verdict = await txt("#verdict"); R.out = (await txt("#out")).slice(0, 1500); R.proof = (await txt("#proof")).slice(0, 600);
  await p.locator("#run-section").scrollIntoViewIfNeeded().catch(() => {});
  await p.screenshot({ path: path.join(HERE, "2-result.jpg"), type: "jpeg", quality: 75, fullPage: false });
} catch (e) { R.error = String(e).slice(0, 300); }
R.endedAt = new Date().toISOString();
fs.writeFileSync(path.join(HERE, "visit-run.json"), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1).slice(0, 3500));
await b.close();
