#!/usr/bin/env node
/* Seeded old-vs-new build comparison: node aos/tools/determinism.js <buildA.html> <buildB.html> [--seeds 3]
 * Runs the same seeded bot-vs-bot games on both builds and compares unit state (pos/hp/gold/level) at t=60s and t=300s. */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const [A, B] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const NS = +(process.argv[process.argv.indexOf('--seeds') + 1] || 3);
const PAIRS = [['vanguard', 'beta'], ['harin', 'vanguard'], ['beta', 'harin']];

async function run(browser, build, a, b, seed) {
  const page = await browser.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.goto('file://' + build + `?auto&a=${a}&b=${b}&d=1`);
  await page.waitForFunction(() => window.__aos && window.__aos.G.running, { timeout: 120000 });
  const r = await page.evaluate(async ([a, b, seed]) => {
    let s = seed >>> 0; Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const X = window.__aos; await X.newGame({ blue: [{ def: a }], red: [{ def: b }], diff: 1, auto: true });
    const G = X.G; G.paused = true; const out = {};
    const snap = () => G.units.map((u) => [u.type, u.team, +u.x.toFixed(4), +u.z.toFixed(4), +u.hp.toFixed(3), u.gold === undefined ? 0 : Math.round(u.gold), u.level || 0].join(',')).join(';');
    for (let i = 0; i < 9000 && !G.over; i++) { X.update(1 / 30); if (i === 1799) out.t60 = snap(); if (i === 8999) out.t300 = snap(); }
    out.t = G.t; out.n = G.units.length; out.end = snap();
    return out;
  }, [a, b, seed]);
  await page.close();
  return { r, errs };
}
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  let bad = 0;
  for (const [a, b] of PAIRS) for (let k = 0; k < NS; k++) {
    const seed = 777 + k * 31;
    const o = await run(browser, A, a, b, seed), n = await run(browser, B, a, b, seed);
    const same = ['t60', 't300', 'end', 't', 'n'].every((f) => String(o.r[f]) === String(n.r[f]));
    if (!same) bad++;
    console.log(`${same ? 'SAME' : 'DIFF'} ${a} vs ${b} seed ${seed}  t=${o.r.t.toFixed(1)}/${n.r.t.toFixed(1)} units ${o.r.n}/${n.r.n}  errs old/new ${o.errs.length}/${n.errs.length}`);
    if (n.errs.length) console.log('   new errors:', n.errs.slice(0, 3));
  }
  await browser.close();
  console.log(bad ? `${bad} MISMATCHES` : 'all identical');
  process.exit(bad ? 1 : 0);
})();
