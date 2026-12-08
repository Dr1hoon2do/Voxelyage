#!/usr/bin/env node
/* Page smoke test: node aos/tools/smoke.js [build.html] [out.png]
 * Loads the menu, starts a game by clicking the real start button, checks for console/page errors and takes a 900x420 screenshot. */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const BUILD = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist', 'index.html'));
const OUT = process.argv[3] || 'smoke.png';
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 900, height: 420 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + (e && e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto('file://' + BUILD);
  await page.waitForFunction(() => window.__aos && !document.getElementById('startb').disabled, { timeout: 120000 });
  await page.click('#startb');
  await page.waitForFunction(() => window.__aos.G.running, { timeout: 60000 });
  await page.waitForTimeout(4000);
  const info = await page.evaluate(() => ({ t: window.__aos.G.t, units: window.__aos.G.units.length, hud: !document.getElementById('hud').classList.contains('off') }));
  await page.screenshot({ path: OUT });
  await browser.close();
  console.log(JSON.stringify(info), 'errors:', errs.length);
  for (const e of errs) console.log('  ', e.slice(0, 300));
  process.exit(errs.length || !info.hud || info.t < 1 ? 1 : 0);
})();
