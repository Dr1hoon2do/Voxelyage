#!/usr/bin/env node
/* Statistical bot-vs-bot bench for Line Wars (aos).
 *
 *   node aos/tools/bt-bench.js --hero harin|beta|vanguard [--vs vanguard] [--d 0|1|2] [--n 32] [--workers 4]
 *                              [--build path/to/index.html] [--seed 1000] [--compare other/index.html]
 *                              [--maxt 1500] [--game-timeout 240] [--verbose] [--json out.json]
 *
 * N games, the tested hero alternating blue/red (game i: side = i % 2), spread over W parallel Playwright
 * pages. Randomness is seeded per game (seed + i) so (seed, build) is reproducible; each game is stepped
 * with G.paused=true and __aos.update(1/30) only (no rendering), at most --maxt sim seconds (default 1500).
 * A draw = timeout at --maxt. Win rate has a Wilson 95% CI (draws count as non-wins).
 *
 * --compare runs both builds on identical (seed, side) pairs and prints the paired difference with 95% CI.
 *
 * Minion-kill-by-source counters use the small `// STATS` block in src/main.js (G.stats.mk); builds without
 * it report those as n/a. Everything else is derived from public G state sampled by this tool.
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const opt = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const HERO = opt('hero', 'harin'), VS = opt('vs', 'vanguard'), D = +opt('d', 1), N = +opt('n', 32);
const WORKERS = +opt('workers', Math.min(4, require('os').cpus().length));
const SEED = +opt('seed', 1000), MAXT = +opt('maxt', 1500), GTO = +opt('game-timeout', 240) * 1000;
const VERBOSE = !!opt('verbose', false), JSON_OUT = opt('json', null);
const BUILD = path.resolve(opt('build', path.join(__dirname, '..', 'dist', 'index.html')));
const CMP = opt('compare', null) ? path.resolve(opt('compare')) : null;
const LAUNCH_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'];
const SAMPLE = 10;   // sim seconds between wave-balance samples

function installLib() {
  window.__seed = (s) => { let a = s >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  /** Runs one game; returns a compact record. */
  window.__runGame = async (hero, vs, side, diff, seed, maxt, SAMPLE) => {
    window.__seed(seed);
    const A = window.__aos, DT = 1 / 30;
    const cfg = side === 0 ? { blue: [{ def: hero }], red: [{ def: vs }], diff, auto: true } : { blue: [{ def: vs }], red: [{ def: hero }], diff, auto: true };
    await A.newGame(cfg);
    const G = A.G; G.paused = true;
    const mk = [{ atk: 0, skill: 0, minion: 0, tower: 0, other: 0 }, { atk: 0, skill: 0, minion: 0, tower: 0, other: 0 }];
    G.stats.mk = mk;
    const me = side, foe = 1 - side;
    const H = G.heroes.find((h) => h.team === me), E = G.heroes.find((h) => h.team === foe);
    const samples = [];   // [t, ownMin, enemyMin, ownTowerFrac, enemyTowerFrac, ownNexusFrac, enemyNexusFrac]
    const towerFall = [null, null];   // [own, enemy] first tower death time
    const frac = (arr) => arr.reduce((s, u) => s + u.hp, 0) / arr.reduce((s, u) => s + u.maxhp, 0);
    const snap = () => {
      let om = 0, em = 0;
      for (const u of G.units) if (u.type === 'minion' && !u.dead) { if (u.team === me) om++; else em++; }
      samples.push([+G.t.toFixed(1), om, em, +frac(G.towers[me]).toFixed(3), +frac(G.towers[foe]).toFixed(3), +(G.nexus[me].hp / G.nexus[me].maxhp).toFixed(3), +(G.nexus[foe].hp / G.nexus[foe].maxhp).toFixed(3)]);
    };
    let next = 0;
    const n = Math.round(maxt / DT);
    for (let i = 0; i < n && !G.over; i++) {
      if (G.t >= next) { snap(); next += SAMPLE; }
      A.update(DT);
      if (towerFall[0] === null && G.towers[me].some((t) => t.dead)) towerFall[0] = +G.t.toFixed(1);
      if (towerFall[1] === null && G.towers[foe].some((t) => t.dead)) towerFall[1] = +G.t.toFixed(1);
    }
    return {
      over: !!G.over, win: G.over ? G.winner === me : null, t: +G.t.toFixed(1),
      h: { k: H.kills, d: H.deaths, cs: H.cs, lv: H.level }, e: { k: E.kills, d: E.deaths, cs: E.cs, lv: E.level },
      mk: mk[me], mkE: mk[foe], towerFall, samples,
      towersLeft: [G.towers[me].filter((t) => !t.dead).length, G.towers[foe].filter((t) => !t.dead).length],
    };
  };
}

/* ------------------------------ workers ------------------------------ */
async function openPage(browser, build, errors) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(String(e && e.message || e).slice(0, 200)));
  await page.addInitScript(installLib);
  await page.goto('file://' + build + '?auto&a=vanguard&b=beta&d=1');
  await page.waitForFunction(() => window.__aos && window.__aos.G.running, { timeout: 180000 });
  return page;
}

/** Run all jobs ({build, i}) over `WORKERS` browsers-pages. Returns results keyed `${build}#${i}`. */
async function runJobs(jobs, builds) {
  const browser = await chromium.launch({ args: LAUNCH_ARGS });
  const results = {}, errors = [];
  const queue = jobs.slice(); let done = 0; const t0 = Date.now();
  const worker = async (wid) => {
    const pages = {};
    const get = async (b) => pages[b] || (pages[b] = await openPage(browser, b, errors));
    while (queue.length) {
      const job = queue.shift(); const side = job.i % 2, seed = SEED + job.i;
      let res = null;
      try {
        const page = await get(job.build);
        let timer;
        const tp = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('game wall-clock timeout')), GTO); });
        try { res = await Promise.race([page.evaluate(([h, v, s, d, sd, mt, sm]) => window.__runGame(h, v, s, d, sd, mt, sm), [HERO, VS, side, D, seed, MAXT, SAMPLE]), tp]); }
        finally { clearTimeout(timer); }
      } catch (e) {
        errors.push(`game ${job.i} (${path.basename(path.dirname(job.build))}): ${String(e && e.message || e).slice(0, 160)}`);
        if (pages[job.build]) { await pages[job.build].close().catch(() => {}); delete pages[job.build]; }
        res = { error: true };
      }
      res.i = job.i; res.side = side; res.seed = seed;
      results[job.build + '#' + job.i] = res; done++;
      if (VERBOSE) console.error(`  [${((Date.now() - t0) / 1000).toFixed(0)}s] game ${job.i} ${side ? 'red ' : 'blue'} ${res.error ? 'ERROR' : (res.win === null ? 'draw' : res.win ? 'W' : 'L') + ' t=' + res.t}`);
      else process.stderr.write(`\r  ${done}/${jobs.length} games (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    }
  };
  try { await Promise.all(Array.from({ length: Math.min(WORKERS, jobs.length) }, (_, w) => worker(w))); }
  finally { await browser.close(); }
  process.stderr.write('\n');
  return { results, errors, secs: (Date.now() - t0) / 1000 };
}

/* ------------------------------ stats ------------------------------ */
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
const sd = (a) => { if (a.length < 2) return NaN; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
const fx = (v, d = 1) => (typeof v === 'number' && isFinite(v) ? v.toFixed(d) : 'n/a');
const pct = (v, d = 0) => (isFinite(v) ? (v * 100).toFixed(d) + '%' : 'n/a');
function wilson(k, n, z = 1.96) {
  if (!n) return [NaN, NaN];
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [(c - r) / d, (c + r) / d];
}
const meanCI = (a) => { const m = mean(a), h = 1.96 * sd(a) / Math.sqrt(a.length); return [m, m - h, m + h]; };

function summarize(rs) {
  const ok = rs.filter((r) => !r.error), W = ok.filter((r) => r.win === true).length, L = ok.filter((r) => r.win === false).length, Dr = ok.length - W - L;
  const S = { n: ok.length, errors: rs.length - ok.length, W, L, Dr };
  S.winRate = W / ok.length; S.ci = wilson(W, ok.length);
  S.finish = (W + L) / ok.length;
  S.len = mean(ok.map((r) => r.t)); S.lenFin = mean(ok.filter((r) => r.over).map((r) => r.t));
  for (const k of ['k', 'd', 'cs', 'lv']) { S['h' + k] = mean(ok.map((r) => r.h[k])); S['e' + k] = mean(ok.map((r) => r.e[k])); }
  const hasMk = ok.some((r) => Object.values(r.mk).some((v) => v > 0) || Object.values(r.mkE).some((v) => v > 0));
  S.hasMk = hasMk;
  for (const src of ['atk', 'skill', 'minion', 'tower', 'other']) { S['mk_' + src] = mean(ok.map((r) => r.mk[src])); S['mkE_' + src] = mean(ok.map((r) => r.mkE[src])); }
  // wave balance: per-sample (own - enemy) minions, averaged over all samples of all games, and per-game mean
  const perGame = ok.map((r) => mean(r.samples.filter((s) => s[0] >= 30).map((s) => s[1] - s[2])));
  S.waveDiff = meanCI(perGame.filter(isFinite));
  S.ownMin = mean(ok.map((r) => mean(r.samples.map((s) => s[1])))); S.enMin = mean(ok.map((r) => mean(r.samples.map((s) => s[2]))));
  // per-minute structure hp fractions (games still running at that minute)
  S.minutes = [];
  const maxMin = Math.floor(Math.max(0, ...ok.map((r) => r.t)) / 60);
  for (let m = 0; m <= maxMin; m++) {
    const row = ok.map((r) => r.samples.find((s) => Math.abs(s[0] - m * 60) < SAMPLE / 2 + 0.1)).filter(Boolean);
    if (row.length < Math.max(2, ok.length * 0.1)) continue;
    S.minutes.push({ m, n: row.length, ownT: mean(row.map((s) => s[3])), enT: mean(row.map((s) => s[4])), ownN: mean(row.map((s) => s[5])), enN: mean(row.map((s) => s[6])), diff: mean(row.map((s) => s[1] - s[2])) });
  }
  const tf = (k) => { const v = ok.map((r) => r.towerFall[k]).filter((x) => x !== null); return { n: v.length, mean: mean(v), min: v.length ? Math.min(...v) : NaN }; };
  S.ownFall = tf(0); S.enFall = tf(1);
  return S;
}

function printSummary(title, S) {
  const L = (s) => console.log(s);
  L(`\n=== ${title} ===`);
  L(`${HERO} vs ${VS} d${D}  n=${S.n}${S.errors ? ` (+${S.errors} errored)` : ''}  seed=${SEED}  maxt=${MAXT}s`);
  L(`W/D/L ${S.W}/${S.Dr}/${S.L}   win rate ${pct(S.winRate, 1)}  Wilson95 [${pct(S.ci[0], 1)}, ${pct(S.ci[1], 1)}]   finish rate ${pct(S.finish, 0)} (draw = timeout)`);
  L(`avg game length ${fx(S.len, 0)}s (finished only ${fx(S.lenFin, 0)}s)`);
  L(`hero  K ${fx(S.hk)} D ${fx(S.hd)} CS ${fx(S.hcs)} lv ${fx(S.hlv)}   |  ${VS}  K ${fx(S.ek)} D ${fx(S.ed)} CS ${fx(S.ecs)} lv ${fx(S.elv)}`);
  if (S.hasMk) L(`minion kills by source, per game (hero side | enemy side):  hero-basic ${fx(S.mk_atk)}|${fx(S.mkE_atk)}  hero-skill ${fx(S.mk_skill)}|${fx(S.mkE_skill)}  minions ${fx(S.mk_minion)}|${fx(S.mkE_minion)}  towers ${fx(S.mk_tower)}|${fx(S.mkE_tower)}`);
  else L('minion kills by source: n/a (build has no STATS block)');
  L(`wave balance: mean (own - enemy) minions alive, t>=30s: ${fx(S.waveDiff[0], 2)} [95% ${fx(S.waveDiff[1], 2)}, ${fx(S.waveDiff[2], 2)}]   (avg alive own ${fx(S.ownMin, 1)} / enemy ${fx(S.enMin, 1)})`);
  L(`first tower fall: own (hero side) ${S.ownFall.n}/${S.n} games, mean ${fx(S.ownFall.mean, 0)}s (earliest ${fx(S.ownFall.min, 0)}s);  enemy ${S.enFall.n}/${S.n} games, mean ${fx(S.enFall.mean, 0)}s (earliest ${fx(S.enFall.min, 0)}s)`);
  L('min  n  minionDiff  ownTowers enemyTowers  ownNexus enemyNexus   (mean hp fraction of games still running)');
  for (const r of S.minutes) L(`${String(r.m).padStart(3)} ${String(r.n).padStart(3)}  ${fx(r.diff, 2).padStart(8)}   ${pct(r.ownT).padStart(7)} ${pct(r.enT).padStart(9)}   ${pct(r.ownN).padStart(7)} ${pct(r.enN).padStart(9)}`);
}

function printCompare(A, B, ra, rb) {
  // paired by game index i; score = 1 win, 0.5 draw, 0 loss
  const pairs = []; for (const i of Object.keys(ra)) if (rb[i] && !ra[i].error && !rb[i].error) pairs.push([ra[i], rb[i]]);
  const score = (r) => (r.win === null ? 0.5 : r.win ? 1 : 0);
  const rows = [
    ['win score (W=1,D=.5)', (r) => score(r), 3], ['win (1/0)', (r) => (r.win === true ? 1 : 0), 3], ['game length s', (r) => r.t, 0],
    ['hero kills', (r) => r.h.k, 2], ['hero deaths', (r) => r.h.d, 2], ['hero CS', (r) => r.h.cs, 1],
    ['mean minion diff', (r) => mean(r.samples.filter((s) => s[0] >= 30).map((s) => s[1] - s[2])), 2],
  ];
  console.log(`\n=== PAIRED COMPARE (B - A), ${pairs.length} paired games, same seeds/sides ===\nA = ${BUILD}\nB = ${CMP}`);
  for (const [name, fn, d] of rows) {
    const diffs = pairs.map(([a, b]) => fn(b) - fn(a)).filter(isFinite);
    const [m, lo, hi] = meanCI(diffs), sig = lo > 0 || hi < 0 ? '  *significant*' : '';
    console.log(`${name.padEnd(22)} A ${fx(mean(pairs.map(([a]) => fn(a)).filter(isFinite)), d)}  B ${fx(mean(pairs.map(([, b]) => fn(b)).filter(isFinite)), d)}  diff ${fx(m, d)}  95% CI [${fx(lo, d)}, ${fx(hi, d)}]${sig}`);
  }
  const sw = pairs.filter(([a, b]) => a.win !== b.win).length;
  console.log(`games whose outcome changed: ${sw}/${pairs.length}`);
}

/* ------------------------------ main ------------------------------ */
(async () => {
  const builds = CMP ? [BUILD, CMP] : [BUILD];
  // interleave builds per game index so a game's two builds run close together
  const jobs = []; for (let i = 0; i < N; i++) for (const b of builds) jobs.push({ build: b, i });
  const { results, errors, secs } = await runJobs(jobs, builds);
  const per = builds.map((b) => { const m = {}; for (let i = 0; i < N; i++) m[i] = results[b + '#' + i]; return m; });
  per.forEach((m, k) => printSummary(k === 0 ? `A: ${BUILD}` : `B: ${builds[k]}`, summarize(Object.values(m))));
  if (CMP) printCompare(builds[0], builds[1], per[0], per[1]);
  if (errors.length) { console.log(`\n${errors.length} error(s):`); [...new Set(errors)].slice(0, 12).forEach((e) => console.log('  ' + e)); }
  console.log(`\nwall time ${secs.toFixed(0)}s with ${WORKERS} worker(s)`);
  if (JSON_OUT) require('fs').writeFileSync(JSON_OUT, JSON.stringify({ args: { HERO, VS, D, N, SEED, MAXT }, builds, results }));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
