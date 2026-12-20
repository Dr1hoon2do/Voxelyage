#!/usr/bin/env node
/* 프레임 시간 프로파일: node aos/tools/perf.js [build.html] [--seconds 20] [--q 2] [--a harin] [--b vanguard] [--mode 5v5] [--nosync] [--json]
 * 시드 고정 봇 대 봇 게임을 90초 진행(렌더 없이)한 뒤, 20초(기본) 구간을 고정 dt=1/30 으로 렌더 프레임 단위(frameStep)로 돌리며
 * game.perf(__aos.perf)로 단계별 프레임당 ms(sim.* / frame.* / render / overlay / total)와 draw call·삼각형 수를 측정한다.
 * swiftshader(소프트웨어 GL)라 render 절대값은 느리다: sim/HUD/overlay 같은 CPU 쪽 비교와 draw call 수가 의미 있다. */
'use strict';
const path = require('path');
const { chromium } = require('playwright');
const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : argv[i + 1]; };
const BUILD = path.resolve(argv.find((a) => a.endsWith('.html')) || path.join(__dirname, '..', 'dist', 'index.html'));
const M5 = opt('mode', '1v1') === '5v5', SEC = +opt('seconds', 20), Q = +opt('q', 2), A = opt('a', 'harin'), B = opt('b', 'vanguard');
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 900, height: 420 }, deviceScaleFactor: 1 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('file://' + BUILD + `?auto&a=${A}&b=${B}&d=1`);
  await page.waitForFunction(() => window.__aos && window.__aos.G.running, { timeout: 120000 });
  const res = await page.evaluate(async ([a, b, sec, q, sync, m5]) => {
    let s = 12345; Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const X = window.__aos, G = X.G;
    await X.newGame(m5 ? { ...X.make5v5Cfg({ role: 'mid' }), auto: true } : { blue: [{ def: a }], red: [{ def: b }], diff: 1, auto: true, lanes: [0, 1, 2] });
    X.game.gfx.Q.level = q; X.game.gfx.applyQuality();   // 화질 단계 고정 (0 낮음 1 보통(모바일 기본) 2 높음)
    G.paused = true; X.stepSim(90); G.paused = false;   // 90초 진행 후 측정 구간 시작
    window.__aos.game.loop.last = performance.now();
    // 워밍업(셰이더 컴파일 등)
    for (let i = 0; i < 20; i++) X.frameStep(1 / 30);
    X.perf.start(sync);
    const n = Math.round(sec * 30), t0 = performance.now();
    for (let i = 0; i < n; i++) X.frameStep(1 / 30);
    const wall = performance.now() - t0; X.perf.stop();
    const r = X.perf.report(); r.wallMsPerFrame = +(wall / n).toFixed(2); r.simT = +G.t.toFixed(1); r.units = G.units.length; r.quality = X.game.gfx.Q.level;
    return r;
  }, [A, B, SEC, Q, !argv.includes('--nosync'), M5]);
  if (argv.includes('--json')) console.log(JSON.stringify(res));
  else {
    console.log(`${path.basename(BUILD)}  ${M5 ? '5v5' : A + ' vs ' + B}  ${SEC}s @30fps  frames=${res.frames} simT=${res.simT} units=${res.units} Q=${res.quality}`);
    for (const k of Object.keys(res.ms)) console.log('  ' + k.padEnd(18) + res.ms[k].toFixed(3).padStart(9) + ' ms');
    console.log(`  total ${res.total} ms/frame (wall ${res.wallMsPerFrame}), draws ${res.draws}, tris ${res.tris}`);
  }
  if (errs.length) console.log('errors:', errs.slice(0, 3));
  await browser.close();
})();
