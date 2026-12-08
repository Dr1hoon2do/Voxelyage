#!/usr/bin/env node
/* 같은 시드 게임을 한 페이지에서 (다른 게임 뒤에) 두 번 돌려 상태가 같은지 비교: node aos/tools/leakprobe.js [build.html] */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const BUILD = path.resolve(process.argv[2] || path.join(__dirname, '..', 'dist', 'index.html'));
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('file://' + BUILD + '?auto&a=vanguard&b=beta&d=1');
  await page.waitForFunction(() => window.__aos && window.__aos.G.running, { timeout: 120000 });
  const res = await page.evaluate(async () => {
    const seed = (s) => { let a = s >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
    const X = window.__aos, G = X.G;
    const snap = () => G.units.map((u) => [u.type, u.team, +u.x.toFixed(4), +u.z.toFixed(4), +u.hp.toFixed(3), u.gold === undefined ? 0 : Math.round(u.gold), u.level || 0].join(',')).join(';');
    const play = async (a, b, sd, secs) => {
      seed(sd); await X.newGame({ blue: [{ def: a }], red: [{ def: b }], diff: 1, auto: true }); G.paused = true;
      const o = {};
      for (let i = 0; i < secs * 30 && !G.over; i++) { X.update(1 / 30); if (i === 1799) o.t60 = snap(); if (i === 8999) o.t300 = snap(); }
      o.t = G.t; return o;
    };
    const A = await play('harin', 'vanguard', 4242, 300);
    await play('beta', 'harin', 99, 150);
    const B = await play('harin', 'vanguard', 4242, 300);
    return { t60: A.t60 === B.t60, t300: A.t300 === B.t300, tA: A.t, tB: B.t, a60: A.t60, b60: B.t60 };
  });
  console.log(JSON.stringify({ t60: res.t60, t300: res.t300, tA: res.tA, tB: res.tB }), 'errors', errs.length);
  if (!res.t60) { const a = res.a60.split(';'), b = res.b60.split(';'); for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { console.log('first diff idx', i, a[i], '|', b[i]); break; } }
  await browser.close();
  process.exit(res.t60 && res.t300 && !errs.length ? 0 : 1);
})();
