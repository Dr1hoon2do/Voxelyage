#!/usr/bin/env node
/* Bot-behaviour scenario tests for Line Wars (aos).
 *
 *   node aos/tools/bt-scenarios.js [--only name] [--build path/to/index.html] [--seeds N] [--verbose]
 *   node aos/tools/bt-scenarios.js --bench N D [--build ...]     (N auto games at difficulty D)
 *
 * Every scenario drives the headless game through window.__aos (stepping update() directly,
 * with the render loop paused), uses a seeded Math.random so runs are repeatable, runs several
 * seeds and judges by thresholds / majority. Prints PASS/FAIL + measured numbers; exits non-zero
 * on any FAIL.
 *
 * Conventions: blue attacks toward +x, red toward -x. A "melee bot" is harin or beta, the "ranged
 * bot" is vanguard. "Human" heroes are driven by setting hero.in each tick (no keyboard needed).
 */
'use strict';
const path = require('path');
const { chromium } = require('playwright');

/* ------------------------------ CLI ------------------------------ */
const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf('--' + name); return i < 0 ? dflt : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
const BUILD = path.resolve(opt('build', path.join(__dirname, '..', 'dist', 'index.html')));
const ONLY = opt('only', null);
const SEEDS = +opt('seeds', 4);
const VERBOSE = !!opt('verbose', false);
const BENCH = argv.indexOf('--bench') >= 0;
const LAUNCH_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'];
const MELEE = ['harin', 'beta'];

/* ------------------------- in-page helper library ------------------------- */
// Installed before the game script runs: seeded PRNG + small sim helpers on window.T.
function installPageLib() {
  window.__seed = (s) => { let a = s >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const DT = 1 / 30;
  window.MAPCFG_ = { blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true, lanes: [0, 1, 2] };
  window.T = {
    DT,
    /** New game with the render loop paused so only our ticks advance the sim. */
    async start(cfg, seed) {
      window.__seed(seed);
      await __aos.newGame(cfg.mode === 'arena' ? cfg : { lanes: cfg.blue.length > 1 || cfg.red.length > 1 ? [0, 1, 2] : [1], ...cfg });   // 1v1 scenarios are single-lane unit tests (waves only in mid) unless cfg.lanes says otherwise; teams get all lanes
      __aos.G.paused = true;
      return __aos.G;
    },
    /** Advance `seconds` of sim time; `hook(G, tick)` runs before each tick and may return 'stop'. */
    run(seconds, hook) {
      const G = __aos.G, n = Math.round(seconds / DT);
      for (let i = 0; i < n && !G.over; i++) { if (hook && hook(G, i) === 'stop') break; __aos.update(DT); }
    },
    dir: (h) => (h.team === 0 ? 1 : -1),
    hero: (G, def, team) => G.heroes.find((h) => h.defKey === def && (team == null || h.team === team)),
    foeOf: (G, h) => G.heroes.find((e) => e.team !== h.team),
    /** x of the allied minion furthest toward the enemy, or null. */
    frontAlly(G, h) {
      let best = null; const d = h.team === 0 ? 1 : -1;
      for (const u of G.units) if (u.type === 'minion' && u.team === h.team && !u.dead && (best === null || u.x * d > best * d)) best = u.x;
      return best;
    },
    /** Human-style control: keep a hero alive, still, and optionally firing at whatever is in range. */
    drive(h, { atk = true, mx = 0, mz = 0, immortal = true } = {}) {
      h.in.mx = mx; h.in.mz = mz; h.in.atk = atk; h.in.prefer = null;
      if (immortal) h.hp = h.maxhp;
    },
    place(h, x, z = 0) { h.x = x; h.z = z; h.vx = 0; h.vz = 0; },
  };
}

/* ------------------------------ harness ------------------------------ */
async function openPage(browser) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e && e.stack || e)));
  await page.addInitScript(installPageLib);
  await page.goto('file://' + BUILD + '?auto&a=vanguard&b=beta&d=1');
  await page.waitForFunction(() => window.__aos && window.__aos.G.running, { timeout: 120000 });
  return page;
}

const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
const f = (v, d = 2) => (typeof v === 'number' ? v.toFixed(d) : String(v));

/* ------------------------------ scenarios ------------------------------
 * Each scenario: { name, doc, run(page, ctx) -> { pass, info } } ; ctx = { seeds }.
 * Helpers inside page.evaluate bodies come from window.T / window.__aos. */

/** 1. A human vanguard shoots a melee bot in the open lane before any minion arrives. */
async function noStandingStill(page, { seeds }) {
  const rows = [];
  for (const def of MELEE) for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async ([def, s]) => {
      const G = await T.start({ blue: [{ def: 'vanguard', player: true }], red: [{ def }], diff: 1, auto: false }, s);
      const p = G.player, bot = T.hero(G, def);
      T.place(p, 4, 0);
      // Drop the bot inside the player's range (5 units out, ahead of its own side of the centre) and measure 10 s.
      T.place(bot, p.x + Math.min(5, p.range - 1), 0);
      const hp0 = bot.hp, maxhp = bot.maxhp, d0 = Math.hypot(bot.x - p.x, bot.z - p.z);
      let hitPlayer = 0, minDist = d0, ticksInRange = 0;
      p.lastDmgT = -9;
      T.run(10, (G) => {
        T.drive(p, { atk: true });
        if (p.lastDmgT >= G.t - 0.04) hitPlayer++;   // set by the bot's damage on the previous tick
        const d = Math.hypot(bot.x - p.x, bot.z - p.z); if (d < minDist) minDist = d; if (d <= p.range) ticksInRange++;
      });
      const hpLossPct = Math.max(0, (hp0 - bot.hp)) / maxhp * 100;
      return { def, s, hpLossPct, hitPlayer, d0, minDist, inRangeSec: ticksInRange / 30, botDead: bot.dead };
    }, [def, s]);
    rows.push(r);
  }
  const ran = rows.filter((r) => !r.skipped);
  // A run fails only if the bot neither stayed healthy (<25% hp loss) nor fought back (damage on the player).
  const bad = ran.filter((r) => r.hpLossPct >= 25 && r.hitPlayer === 0);
  const info = rows.map((r) => r.skipped ? `${r.def}#${r.s}: skipped(${r.why})` : `${r.def}#${r.s}: hpLoss=${f(r.hpLossPct, 0)}% hitsOnPlayer=${r.hitPlayer} inRange=${f(r.inRangeSec, 1)}s d0=${f(r.d0, 1)}->min ${f(r.minDist, 1)}`);
  return { pass: bad.length === 0 && ran.length >= rows.length / 2, info, summary: `${ran.length - bad.length}/${ran.length} runs ok; mean hpLoss ${f(mean(ran.map((r) => r.hpLossPct)), 0)}%` };
}

/** 2. Bot-vs-bot lane phase: count ahead/behind flips relative to the front allied minion. */
async function noOscillation(page, { seeds }) {
  const rows = [];
  for (const def of MELEE) for (let s = 1; s <= seeds; s++) {
    const side = s % 2; // alternate the melee bot's side
    const r = await page.evaluate(async ([def, s, side]) => {
      const cfg = side === 0 ? { blue: [{ def }], red: [{ def: 'vanguard' }] } : { blue: [{ def: 'vanguard' }], red: [{ def }] };
      const G = await T.start({ ...cfg, diff: 1, auto: true }, s);
      const bot = T.hero(G, def), foe = T.foeOf(G, bot), d = T.dir(bot);
      T.run(12, () => {});                      // wait for the first wave
      let state = null, flips = 0, ticksNear = 0, total = 0, rState = null, rFlips = 0;
      const t0 = G.t;
      T.run(60, (G) => {
        total++;
        if (bot.dead || foe.dead) return;
        const fa = T.frontAlly(G, bot); if (fa === null) return;
        if (Math.hypot(foe.x - bot.x, foe.z - bot.z) > 16) return;
        ticksNear++;
        const rel = (bot.x - fa) * d;           // >0 = ahead of the front minion
        const s2 = rel > 0.5 ? 'ahead' : rel < -1.5 ? 'behind' : state;
        if (state && s2 !== state) flips++;
        state = s2;
        // second metric: crossing in/out of the foe's attack range (hysteresis 1.5) -- the classic "dance in and out"
        const dd = Math.hypot(foe.x - bot.x, foe.z - bot.z), r2 = dd < foe.range ? 'in' : dd > foe.range + 1.5 ? 'out' : rState;
        if (rState && r2 !== rState) rFlips++;
        rState = r2;
      });
      return { def, s, side, flips, rFlips, nearSec: ticksNear / 30, simSec: G.t - t0 };
    }, [def, s, side]);
    rows.push(r);
  }
  const per = (r) => (r.nearSec > 5 ? r.flips / r.nearSec * 60 : 0);
  const perR = (r) => (r.nearSec > 5 ? r.rFlips / r.nearSec * 60 : 0);
  const THRESH = 6; // flips per minute (in the engagement window); baseline calibrated below
  const info = rows.map((r) => `${r.def}#${r.s}(${r.side ? 'red' : 'blue'}): flips=${r.flips} rangeFlips=${r.rFlips} nearSec=${f(r.nearSec, 0)} -> ${f(per(r), 1)}/min (range ${f(perR(r), 1)}/min)`);
  const worst = Math.max(...rows.map(per));
  return { pass: mean(rows.map(per)) <= THRESH && worst <= THRESH * 1.5 && mean(rows.map(perR)) <= THRESH * 2, info, summary: `ahead/behind flips mean ${f(mean(rows.map(per)), 1)}/min worst ${f(worst, 1)}/min (limit mean ${THRESH}); foe-range flips mean ${f(mean(rows.map(perR)), 1)}/min (limit ${THRESH * 2})` };
}

/** 3. Retaliation: hit by an enemy hero within my attack range -> within 0.6 s prefer that hero and attack. */
async function retaliate(page, { seeds }) {
  const rows = [];
  const matchups = [['harin', 'vanguard'], ['beta', 'vanguard'], ['vanguard', 'beta']];
  for (const [botDef, humDef] of matchups) for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async ([botDef, humDef, s]) => {
      const G = await T.start({ blue: [{ def: humDef, player: true }], red: [{ def: botDef }], diff: 1, auto: false }, s);
      const p = G.player, bot = T.hero(G, botDef);
      T.place(bot, 8, 0);                              // out of the fountain (protected) so it can be hit
      let hits = 0, answered = 0, pending = null, lastHitT = -9, sampled = 0;
      T.run(14, (G) => {
        // glue the human to the bot's front (inside the bot's attack range) and keep it firing; bot stays healthy
        const want = Math.max(0.8, Math.min(bot.range, p.range) * 0.7);
        T.place(p, bot.x - T.dir(p) * want, bot.z);
        T.drive(p, { atk: true });
        p.sl = 0; p.silT = 0;   // keep the human foe free of harin's statuses
        bot.hp = Math.max(bot.hp, bot.maxhp * 0.7); bot.mp = bot.maxmp; if (bot.bot) bot.bot.state = 'lane';
        // pending window check (uses in.* produced during the previous tick of update)
        if (pending) {
          if (bot.in.prefer === p && bot.in.atk) pending.ok = true;
          if (G.t - pending.t >= 0.6) { hits++; if (pending.ok) answered++; pending = null; }
        }
        // new hit?
        const inRange = Math.hypot(bot.x - p.x, bot.z - p.z) - (p.r || 0) * 0.6 <= bot.range;
        if (!pending && bot.lastHeroHitT !== undefined && bot.lastHeroHitT > lastHitT && bot.lastHeroHitT >= G.t - 0.1) {
          lastHitT = bot.lastHeroHitT;
          if (inRange && !bot.dead) pending = { t: G.t, ok: bot.in.prefer === p && bot.in.atk };
        }
      });
      return { botDef, humDef, s, hits, answered };
    }, [botDef, humDef, s]);
    rows.push(r);
  }
  const by = {};
  for (const r of rows) { const k = r.botDef; (by[k] = by[k] || { hits: 0, ans: 0 }); by[k].hits += r.hits; by[k].ans += r.answered; }
  const info = Object.entries(by).map(([k, v]) => `${k}: answered ${v.ans}/${v.hits} (${f(v.hits ? v.ans / v.hits * 100 : 0, 0)}%)`);
  const tot = Object.values(by).reduce((a, v) => ({ hits: a.hits + v.hits, ans: a.ans + v.ans }), { hits: 0, ans: 0 });
  const ratio = tot.hits ? tot.ans / tot.hits : 0;
  return { pass: tot.hits >= 5 && ratio >= 0.6, info, summary: `overall ${tot.ans}/${tot.hits} = ${f(ratio * 100, 0)}% (need >=60%)` };
}

/** 4. Minions-only heat: enemy hero parked at its base; bot must not target a hero while minions hit it. */
async function minionHeat(page, { seeds }) {
  const rows = [];
  for (const def of [...MELEE, 'vanguard']) for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async ([def, s]) => {
      const G = await T.start({ blue: [{ def }], red: [{ def: 'vanguard' }], diff: 1, auto: true }, s);
      const bot = T.hero(G, def), foe = T.foeOf(G, bot);
      const base = foe.x;
      let heatTicks = 0, heroTargetTicks = 0, minTargetTicks = 0, minFoeDist = 1e9;
      T.run(70, (G) => {
        T.place(foe, base, 0); foe.hp = foe.maxhp; foe.in.mx = foe.in.mz = 0; foe.in.atk = false;   // foe is out of the fight
        bot.hp = Math.max(bot.hp, bot.maxhp * 0.5);   // avoid a retreat that ends the observation
        const dFoe = Math.hypot(foe.x - bot.x, foe.z - bot.z); if (dFoe < minFoeDist) minFoeDist = dFoe;
        if (bot.lastMinHitT !== undefined && G.t - bot.lastMinHitT < 1.0) {
          heatTicks++;
          const pr = bot.in.prefer;
          if (pr && pr.type === 'hero') heroTargetTicks++;
          if (pr && pr.type === 'minion') minTargetTicks++;
        }
      });
      return { def, s, heatTicks, heroTargetTicks, minTargetTicks, minFoeDist };
    }, [def, s]);
    rows.push(r);
  }
  const heat = rows.reduce((a, r) => a + r.heatTicks, 0), bad = rows.reduce((a, r) => a + r.heroTargetTicks, 0);
  const info = rows.map((r) => `${r.def}#${r.s}: heatTicks=${r.heatTicks} heroTargeted=${r.heroTargetTicks} minionTargeted=${r.minTargetTicks} closestFoe=${f(r.minFoeDist, 0)}`);
  return { pass: heat >= 30 && bad === 0, info, summary: `${bad} hero-target ticks during ${heat} minion-heat ticks` };
}

/** 5. Lethal evade: a ~25% hp bot next to the enemy hero must not approach (distance trend / retreat). */
async function lethalEvade(page, { seeds }) {
  const rows = [];
  for (const def of [...MELEE, 'vanguard']) for (let s = 1; s <= seeds; s++) {
    const side = s % 2;
    const r = await page.evaluate(async ([def, s, side]) => {
      const humDef = def === 'vanguard' ? 'beta' : 'vanguard';
      const botTeam = side;
      const cfg = botTeam === 0 ? { blue: [{ def }], red: [{ def: humDef, player: true }] } : { blue: [{ def: humDef, player: true }], red: [{ def }] };
      const G = await T.start({ ...cfg, diff: 1, auto: false }, s);
      const bot = T.hero(G, def), p = G.player, d = T.dir(bot);
      T.place(bot, 2 * d * -1, 0);                   // bot a little on its own side of the centre
      T.place(p, bot.x + d * 6, 0);                  // foe 6 units toward the enemy base (inside its range)
      bot.hp = bot.maxhp * 0.25;
      const dist = () => Math.hypot(bot.x - p.x, bot.z - p.z);
      const d0 = dist(); let retreatSeen = false, closest = d0, approachTicks = 0, ticks = 0;
      T.run(3, (G) => {
        T.drive(p, { atk: false });                  // foe stands still (a threat, but must not kill the test subject)
        bot.hp = Math.max(bot.hp, bot.maxhp * 0.2);
        ticks++;
        if (bot.bot.state === 'retreat') retreatSeen = true;
        if (dist() < closest) closest = dist();
      });
      return { def, s, side, d0, d1: dist(), closest, retreatSeen, state: bot.bot.state };
    }, [def, s, side]);
    rows.push(r);
  }
  // ok = state went to retreat, or ended farther than it started (and never closed in by > 0.5 on the way)
  const ok = (r) => r.retreatSeen || (r.d1 > r.d0 + 0.5 && r.closest > r.d0 - 0.5);
  const info = rows.map((r) => `${r.def}#${r.s}: d ${f(r.d0, 1)}->${f(r.d1, 1)} (closest ${f(r.closest, 1)}) retreat=${r.retreatSeen} ${ok(r) ? '' : '<-- approached'}`);
  const n = rows.filter(ok).length;
  return { pass: n / rows.length >= 0.8, info, summary: `${n}/${rows.length} evaded (need >=80%)` };
}

/** 6. No chasing past the wave: foe stands >6 units beyond the bot's front-most allied minion. */
async function noChasePastWave(page, { seeds }) {
  const rows = [];
  // offset 8 = the premise (foe >6 beyond the wave, must not be chased); offset 2 = control (foe at the wave, info only)
  for (const offset of [8, 2]) for (const def of [...MELEE, 'vanguard']) for (let s = 1; s <= seeds; s++) {
    const side = s % 2;
    const r = await page.evaluate(async ([def, s, side, offset]) => {
      const humDef = def === 'vanguard' ? 'beta' : 'vanguard';
      const real = side === 0 ? { blue: [{ def }], red: [{ def: humDef, player: true }] } : { blue: [{ def: humDef, player: true }], red: [{ def }] };
      const G = await T.start({ ...real, diff: 1, auto: false }, s);
      const bot = T.hero(G, def), p = G.player, d = T.dir(bot);
      let ticks = 0, engage = 0, maxAhead = -99, farAhead = 0;
      T.run(60, (G) => {
        const fa = T.frontAlly(G, bot);
        // hold the foe `offset` units beyond the front allied minion (kept inside the lane, short of the enemy's outer tower)
        T.place(p, fa !== null && G.t > 6 ? Math.max(-30, Math.min(30, fa + d * offset)) : d * 30, 0);
        T.drive(p, { atk: true });
        if (fa === null || G.t <= 12 || bot.dead) return;
        if ((p.x - bot.x) * d < 0) return;              // foe already behind the bot: nothing to chase
        ticks++;
        if (bot.bot.mode === 'engage') engage++;
        const ahead = (bot.x - fa) * d; if (ahead > maxAhead) maxAhead = ahead; if (ahead > 4) farAhead++;
      });
      return { def, s, side, offset, ticks, engage, maxAhead, farAhead };
    }, [def, s, side, offset]);
    rows.push(r);
  }
  const agg = (rs) => rs.reduce((a, r) => ({ t: a.t + r.ticks, e: a.e + r.engage, far: a.far + r.farAhead }), { t: 0, e: 0, far: 0 });
  const main = rows.filter((r) => r.offset === 8), ctl = rows.filter((r) => r.offset === 2);
  const tot = agg(main), ct = agg(ctl);
  const frac = tot.t ? tot.e / tot.t : 0;
  const info = rows.map((r) => `${r.offset === 8 ? 'foe+8' : 'ctrl+2'} ${r.def}#${r.s}(${r.side ? 'red' : 'blue'}): engageTicks=${r.engage}/${r.ticks} maxAheadOfWave=${f(r.maxAhead, 1)} ticksBot>4AheadOfWave=${r.farAhead}`);
  return { pass: tot.t > 300 && frac <= 0.1 && tot.far / tot.t <= 0.05, info, summary: `engage fraction ${f(frac * 100, 1)}% of ${tot.t} ticks (need <=10%); bot >4 past the wave ${f(tot.far / tot.t * 100, 1)}% (need <=5%); control (foe at the wave) ${f(ct.t ? ct.e / ct.t * 100 : 0, 1)}% of ${ct.t}` };
}

/** 7. Long auto game sanity: no exceptions, no mutual deadlock, game progresses. */
async function laneStateSanity(page, { seeds }) {
  const rows = [];
  for (let s = 1; s <= Math.min(seeds, 3); s++) {
    const before = page.errors.length;
    const r = await page.evaluate(async (s) => {
      const side = s % 2;
      const cfg = side === 0 ? { blue: [{ def: 'harin' }], red: [{ def: 'vanguard' }] } : { blue: [{ def: 'vanguard' }], red: [{ def: 'harin' }] };
      const G = await T.start({ ...cfg, diff: 1, auto: true }, s);
      const hs = G.heroes.map((h) => ({ h, lx: h.x, lz: h.z, still: 0, maxStill: 0 }));
      let bothStill = 0, maxBothStill = 0, thrown = null;
      try {
        T.run(120, (G) => {
          let stuckNow = 0, laneAlive = 0;
          for (const o of hs) {
            const moved = Math.hypot(o.h.x - o.lx, o.h.z - o.lz); o.lx = o.h.x; o.lz = o.h.z;
            const live = !o.h.dead && o.h.bot.state === 'lane';
            if (live) laneAlive++;
            if (live && moved < 0.01 && !o.h.in.atk && !o.h.recall) { o.still += T.DT; if (o.still > o.maxStill) o.maxStill = o.still; stuckNow++; } else o.still = 0;
          }
          if (laneAlive === 2 && stuckNow === 2) { bothStill += T.DT; if (bothStill > maxBothStill) maxBothStill = bothStill; } else bothStill = 0;
        });
      } catch (e) { thrown = String(e && e.stack || e); }
      return { s, side, t: G.t, waveN: G.waveN, maxBothStill, maxStill: hs.map((o) => +o.maxStill.toFixed(1)), cs: G.heroes.map((h) => h.cs), kills: G.heroes.map((h) => h.kills), lv: G.heroes.map((h) => h.level), thrown, over: G.over };
    }, s);
    r.pageErrors = page.errors.slice(before);
    rows.push(r);
  }
  const bad = (r) => r.thrown || r.pageErrors.length || r.maxBothStill > 8 || (!r.over && r.t < 119) || r.waveN < 3 || (r.cs[0] + r.cs[1] + r.kills[0] + r.kills[1] === 0);
  const info = rows.map((r) => `#${r.s}: t=${f(r.t, 0)} waves=${r.waveN} cs=${r.cs} kills=${r.kills} lv=${r.lv} maxStill(single)=${r.maxStill}s bothStill=${f(r.maxBothStill, 1)}s errors=${r.pageErrors.length + (r.thrown ? 1 : 0)}${r.thrown ? ' ' + r.thrown.split('\n')[0] : ''}${r.pageErrors[0] ? ' ' + r.pageErrors[0].split('\n')[0] : ''}`);
  return { pass: !rows.some(bad), info, summary: `${rows.filter((r) => !bad(r)).length}/${rows.length} games sane` };
}

// ==== combat scenarios ====
/** Page-side helper for the combat block: raise a hero to level `lv` with skills learnt (idempotent install). */
async function combatLib(page) {
  await page.evaluate(() => {
    if (T.lvl) return;
    T.lvl = (h, lv) => { h.level = lv; h.sp = lv; for (let g = 0; g < 12 && h.sp > 0; g++) { let any = false; for (const k of [3, 0, 1, 2]) if (h.sp > 0 && __aos.learnSkill(h, k)) any = true; if (!any) break; } h.hp = h.maxhp; h.mp = h.maxmp; };
    T.hpOf = (h, p) => { h.hp = h.maxhp * p; };
  });
}

/** 8. Ranged bot (vanguard) vs a human melee rushing it: keeps retaliating, spends its peel dash, is not simply stood on. */
async function rangedKitesMelee(page, { seeds }) {
  await combatLib(page);
  const rows = [];
  for (let s = 1; s <= seeds; s++) for (const humDef of MELEE) {
    const r = await page.evaluate(async ([humDef, s]) => {
      const G = await T.start({ blue: [{ def: humDef, player: true }], red: [{ def: 'vanguard' }], diff: 2, auto: false }, s);
      const p = G.player, bot = T.hero(G, 'vanguard');
      T.lvl(p, 5); T.lvl(bot, 5);
      T.place(bot, 6, 0); T.place(p, -6, 0);
      let botDmg = 0, peel = 0, minD = 99, lastPhp = p.hp, lastE = 0, closeT = 0, dashSeen = 0;
      T.run(8, (G) => {
        // the human melee runs at the bot and attacks; it is kept alive/at hp so the whole chase is observed
        const dx = bot.x - p.x, dz = bot.z - p.z, d = Math.hypot(dx, dz) || 1;
        const near = d < p.range + 0.3; p.in.mx = near ? 0 : dx / d; p.in.mz = near ? 0 : dz / d; p.in.atk = near; p.in.prefer = bot;
        if (p.hp < lastPhp) botDmg += lastPhp - p.hp; lastPhp = p.hp = Math.max(p.hp, p.maxhp * 0.3);
        p.hp = Math.min(p.maxhp, p.hp + 1.5);
        if (bot.cd[2] > lastE + 0.5) peel++; lastE = bot.cd[2];
        if (bot.hp < bot.maxhp * 0.3) bot.hp = bot.maxhp * 0.3;
        if (d < minD) minD = d; if (d < 3) closeT += T.DT;
      });
      return { humDef, s, botDmg, peel, minD, closeT, botHp: bot.hp / bot.maxhp };
    }, [humDef, s]);
    rows.push(r);
  }
  const info = rows.map((r) => `${r.humDef}#${r.s}: dmgToHuman=${f(r.botDmg, 0)} peelDashes=${r.peel} minDist=${f(r.minD, 1)} secWithin3=${f(r.closeT, 1)} botHp=${f(r.botHp * 100, 0)}%`);
  const dmgOK = rows.filter((r) => r.botDmg > 60).length, peelOK = rows.filter((r) => r.peel >= 1).length;
  return { pass: dmgOK / rows.length >= 0.8 && peelOK / rows.length >= 0.7 && mean(rows.map((r) => r.closeT)) < 6.5, info,
    summary: `retaliates ${dmgOK}/${rows.length}, peel-dash used ${peelOK}/${rows.length}, mean time stuck within 3u ${f(mean(rows.map((r) => r.closeT)), 1)}s of 8s` };
}

/** 9. Melee bot vs a stationary shooter in the open: it must close the gap (dash/CC used) rather than sit outside range. */
async function meleeClosesGap(page, { seeds }) {
  await combatLib(page);
  const rows = [];
  for (const def of MELEE) for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async ([def, s]) => {
      const G = await T.start({ blue: [{ def: 'vanguard', player: true }], red: [{ def }], diff: 2, auto: false }, s);
      const p = G.player, bot = T.hero(G, def);
      T.lvl(p, 6); T.lvl(bot, 6);
      T.place(p, 0, 0); T.place(bot, 9, 0);
      T.hpOf(p, 0.5);   // wounded shooter: a fight the melee bot should take
      let t2 = null, used = 0, lastCd = [0, 0, 0, 0], minD = 99;
      T.run(6, (G) => {
        p.in.mx = p.in.mz = 0; p.in.atk = false; p.hp = Math.min(p.hp, p.maxhp * 0.5); p.hp = Math.max(p.hp, p.maxhp * 0.3);
        const d = Math.hypot(bot.x - p.x, bot.z - p.z); if (d < minD) minD = d; if (t2 === null && d < bot.range + 0.8) t2 = G.t;
        for (let i = 0; i < 4; i++) { if (bot.cd[i] > lastCd[i] + 0.5) used++; lastCd[i] = bot.cd[i]; }
        bot.hp = Math.max(bot.hp, bot.maxhp * 0.8);
      });
      return { def, s, t2, used, minD };
    }, [def, s]);
    rows.push(r);
  }
  const info = rows.map((r) => `${r.def}#${r.s}: closedAt=${r.t2 === null ? 'never' : f(r.t2, 1) + 's'} skillsUsed=${r.used} minDist=${f(r.minD, 1)}`);
  const closed = rows.filter((r) => r.t2 !== null && r.t2 < 4.5).length, used = rows.filter((r) => r.used >= 1).length;
  return { pass: closed / rows.length >= 0.75 && used / rows.length >= 0.75, info, summary: `closed to melee range <4.5s in ${closed}/${rows.length}, used a dash/CC skill in ${used}/${rows.length}` };
}

/** 10. Trade only when favourable: wounded bot vs healthy foe must not walk in; healthy bot vs nearly-dead foe must. */
async function tradeOnlyWhenFavorable(page, { seeds }) {
  await combatLib(page);
  const rows = [];
  for (const def of MELEE) for (const fav of [true, false]) for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async ([def, fav, s]) => {
      const G = await T.start({ blue: [{ def: 'vanguard', player: true }], red: [{ def }], diff: 2, auto: false }, s);
      const p = G.player, bot = T.hero(G, def);
      T.lvl(p, 6); T.lvl(bot, 6);
      T.place(p, 0, 0); T.place(bot, 10, 0);
      let closest = 99, ticks = 0, killed = false;
      T.run(5, (G) => {
        p.in.mx = p.in.mz = 0; p.in.atk = false;
        if (fav) { bot.hp = bot.maxhp * 0.95; p.hp = Math.min(p.hp, p.maxhp * 0.22); } else { bot.hp = Math.min(bot.hp, bot.maxhp * 0.42); p.hp = p.maxhp; p.mp = p.maxmp; }
        if (bot.bot.state !== 'lane') bot.bot.state = 'lane';
        const d = Math.hypot(bot.x - p.x, bot.z - p.z); if (d < closest) closest = d; ticks++; if (p.dead) killed = true;
      });
      return { def, fav, s, closest, killed };
    }, [def, fav, s]);
    rows.push(r);
  }
  const go = rows.filter((r) => r.fav), no = rows.filter((r) => !r.fav);
  const goOK = go.filter((r) => r.closest < 4 || r.killed).length, noOK = no.filter((r) => r.closest > 4.5).length;
  const info = rows.map((r) => `${r.def}#${r.s} ${r.fav ? 'favourable' : 'unfavourable'}: closest=${f(r.closest, 1)}${r.killed ? " killed" : ""}`);
  return { pass: goOK / go.length >= 0.75 && noOK / no.length >= 0.75, info, summary: `favourable: engaged ${goOK}/${go.length} (need >=75%); unfavourable: held off ${noOK}/${no.length} (need >=75%)` };
}
// ==== end combat scenarios ====

const SCENARIOS = [
  { name: 'no-standing-still', fn: noStandingStill },
  { name: 'no-oscillation', fn: noOscillation },
  { name: 'no-frame-chatter', fn: noFrameChatter },
  { name: 'retaliate', fn: retaliate },
  { name: 'minion-heat', fn: minionHeat },
  { name: 'lethal-evade', fn: lethalEvade },
  { name: 'no-chase-past-wave', fn: noChasePastWave },
  { name: 'lane-state-sanity', fn: laneStateSanity },
  { name: 'ranged-kites-melee', fn: rangedKitesMelee },
  { name: 'melee-closes-gap', fn: meleeClosesGap },
  { name: 'trade-only-when-favorable', fn: tradeOnlyWhenFavorable },
];

// ==== survival scenarios ====
// Helper: game with one bot (`def`, blue when side 0) and a human foe; returns { G, bot, p, d }.
const SURV_SETUP = `
  window.SV = {
    async make(def, side, s) {
      const humDef = def === 'vanguard' ? 'beta' : 'vanguard';
      const cfg = side === 0 ? { blue: [{ def }], red: [{ def: humDef, player: true }] } : { blue: [{ def: humDef, player: true }], red: [{ def }] };
      const G = await T.start({ ...cfg, diff: 1, auto: false }, s);
      const bot = T.hero(G, def), p = G.player, d = T.dir(bot);
      return { G, bot, p, d, bx: bot.team === 0 ? -1 : 1 };
    },
  };`;
async function svEnsure(page) { await page.evaluate(SURV_SETUP); }

/** 프레임 속도와 무관한 진동 방지: 30/60/20fps 틱으로 하린 봇을 돌려도 제자리에서 이동 방향이 매 틱 뒤집히는 구간이 없어야 한다. */
async function noFrameChatter(page, { seeds }) {
  const rows = [];
  for (const dt of [1 / 60, 1 / 20]) for (let s = 1; s <= Math.min(seeds, 2); s++) {
    const r = await page.evaluate(async ([dt, s]) => {
      const cfg = s % 2 ? { blue: [{ def: 'harin' }], red: [{ def: 'beta' }] } : { blue: [{ def: 'vanguard' }], red: [{ def: 'harin' }] };
      await T.start({ ...cfg, diff: 1, auto: true }, s); const G = __aos.G, h = T.hero(G, 'harin');
      const Wn = Math.round(2 / dt), buf = []; let bad = 0, last = -9;
      while (G.t < 150 && !G.over) {
        __aos.update(dt); buf.push([h.x, h.z, h.in.mx, h.in.mz, h.dead || h.cast || h.stunT > 0 || h.rootT > 0 || h.recall ? 1 : 0]); if (buf.length > Wn) buf.shift();
        if (buf.length < Wn || G.t - last < 3 || buf.some((b) => b[4])) continue;
        let rev = 0; for (let k = 1; k < Wn; k++) { const a = buf[k], c = buf[k - 1]; if (Math.hypot(a[2], a[3]) > 0.3 && Math.hypot(c[2], c[3]) > 0.3 && a[2] * c[2] + a[3] * c[3] < 0) rev++; }
        if (rev >= 6 && Math.hypot(buf[Wn - 1][0] - buf[0][0], buf[Wn - 1][1] - buf[0][1]) < 3) { bad++; last = G.t; }
      }
      return { bad };
    }, [dt, s]);
    rows.push({ dt: +dt.toFixed(3), s, ...r });
  }
  const tot = rows.reduce((a, r) => a + r.bad, 0);
  return { pass: tot <= 1, info: rows.map((r) => JSON.stringify(r)), summary: `chatter windows total=${tot} (<=1)` };
}

/** 8. Low hp, no enemy near, far from base: the bot recalls and arrives home (teleport) inside ~12 s. */
async function recallCompletesWhenSafe(page, { seeds }) {
  await svEnsure(page);
  const rows = [];
  for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async (s) => {
      const { G, bot, p, d } = await SV.make('vanguard', s % 2, s);
      T.place(bot, 12 * d * -1, 0); T.place(p, 36 * d, 0);          // foe far away on its own side
      bot.hp = bot.maxhp * 0.2;
      let recallSeen = false, retreatSeen = false, tHome = null;
      T.run(14, (G) => {
        T.drive(p, { atk: false });
        if (bot.recall) recallSeen = true;
        if (bot.bot.state === 'retreat') retreatSeen = true;
        if (tHome === null && Math.abs(bot.x) > 30) tHome = G.t;
      });
      return { s, recallSeen, retreatSeen, home: Math.abs(bot.x) > 30, hp: bot.hp / bot.maxhp, tHome, x: bot.x };
    }, s);
    rows.push(r);
  }
  const ok = (r) => r.recallSeen && r.retreatSeen && r.home;
  const n = rows.filter(ok).length;
  return { pass: n === rows.length, info: rows.map((r) => `#${r.s}: recall=${r.recallSeen} retreatState=${r.retreatSeen} home=${r.home} x=${f(r.x, 1)} hp=${f(r.hp * 100, 0)}%`), summary: `${n}/${rows.length} recalled home when safe` };
}

/** 9. Low hp with an enemy hero chasing inside 15 units: the bot must never channel a recall while it is hunted. */
async function noRecallWhenHunted(page, { seeds }) {
  await svEnsure(page);
  const rows = [];
  for (const def of ['vanguard', 'harin']) for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async ([def, s]) => {
      const { G, bot, p, d } = await SV.make(def, s % 2, s);
      T.place(bot, 8 * d * -1, 0); T.place(p, bot.x + d * 7, 0);
      let badTicks = 0, ticks = 0, retreat = 0;
      T.run(6, (G) => {
        const dx = bot.x - p.x, dz = bot.z - p.z, dd = Math.hypot(dx, dz) || 1;
        T.drive(p, { atk: false, mx: dx / dd, mz: dz / dd });          // foe chases without damaging
        bot.hp = Math.max(bot.hp, bot.maxhp * 0.2); if (G.t < 0.1) bot.hp = bot.maxhp * 0.2;
        ticks++; if (dd < 15 && bot.recall) badTicks++; if (bot.bot.state === 'retreat') retreat++;
      });
      return { def, s, badTicks, ticks, retreat };
    }, [def, s]);
    rows.push(r);
  }
  const bad = rows.filter((r) => r.badTicks > 0).length;
  return { pass: bad === 0, info: rows.map((r) => `${r.def}#${r.s}: recallWhileHunted=${r.badTicks}/${r.ticks} retreatTicks=${r.retreat}`), summary: `${rows.length - bad}/${rows.length} runs never recalled while hunted` };
}

/** 10. Healing in the fountain then leaving: state goes base -> lane, hp is topped up, and the bot walks back out. */
async function returnsToLaneAfterHeal(page, { seeds }) {
  await svEnsure(page);
  const rows = [];
  for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async (s) => {
      const { G, bot, p, d } = await SV.make('harin', s % 2, s);
      T.place(bot, (bot.team === 0 ? -1 : 1) * 41, 0); T.place(p, 30 * d, 0);
      const x0 = bot.x; bot.hp = bot.maxhp * 0.3; bot.mp = bot.maxmp * 0.3;
      let sawBase = false, leftAt = null, maxHp = 0;
      T.run(40, (G) => {
        T.drive(p, { atk: false });
        if (bot.bot.state === 'base') sawBase = true;
        maxHp = Math.max(maxHp, bot.hp / bot.maxhp);
        if (sawBase && leftAt === null && bot.bot.state === 'lane') leftAt = G.t;
      });
      return { s, sawBase, leftAt, maxHp, moved: (bot.x - x0) * d, state: bot.bot.state, hp: bot.hp / bot.maxhp };
    }, s);
    rows.push(r);
  }
  const ok = (r) => r.sawBase && r.leftAt !== null && r.leftAt < 30 && r.maxHp > 0.85 && r.moved > 10;
  const n = rows.filter(ok).length;
  return { pass: n === rows.length, info: rows.map((r) => `#${r.s}: base=${r.sawBase} leftAt=${r.leftAt === null ? 'never' : f(r.leftAt, 1)}s maxHp=${f(r.maxHp * 100, 0)}% movedTowardEnemy=${f(r.moved, 1)} end=${r.state}`), summary: `${n}/${rows.length} healed then returned to lane` };
}

/** 11. Retreating from a chaser at low hp: the hero escape skill (a cooldown starts) is used while the state is retreat. */
async function retreatUsesEscapeSkill(page, { seeds }) {
  await svEnsure(page);
  const rows = [];
  for (const def of [...MELEE, 'vanguard']) for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async ([def, s]) => {
      const { G, bot, p, d } = await SV.make(def, s % 2, s);
      T.place(bot, 2 * d * -1, 0); T.place(p, bot.x + d * 5, 0);
      bot.hp = bot.maxhp * 0.22; bot.mp = bot.maxmp; bot.rank = [1, 1, 1, 1];   // all skills learnt so the escape skill is castable
      const cd0 = bot.cd.slice(); let used = false, retreat = false;
      T.run(3, (G) => {
        T.drive(p, { atk: false });
        bot.hp = Math.max(bot.hp, bot.maxhp * 0.2);
        if (bot.bot.state === 'retreat') retreat = true;
        for (let i = 0; i < 4; i++) if (bot.cd[i] > cd0[i] + 0.5) used = true;
      });
      return { def, s, used, retreat };
    }, [def, s]);
    rows.push(r);
  }
  const n = rows.filter((r) => r.used && r.retreat).length;
  return { pass: n / rows.length >= 0.75, info: rows.map((r) => `${r.def}#${r.s}: retreat=${r.retreat} skillUsed=${r.used}`), summary: `${n}/${rows.length} used an escape skill while retreating (need >=75%)` };
}

/** 12. Rich and safe in lane: the bot goes home and spends its gold (items bought, gold drops). */
async function shopsWhenRichAndSafe(page, { seeds }) {
  await svEnsure(page);
  const rows = [];
  for (let s = 1; s <= seeds; s++) {
    const r = await page.evaluate(async (s) => {
      const { G, bot, p, d } = await SV.make('vanguard', s % 2, s);
      T.place(bot, 14 * d * -1, 0); T.place(p, 38 * d, 0);
      bot.gold = 1500; bot.bot.lastRecall = -99;
      const worth = () => bot.inv.reduce((a, id) => a + __aos.ITEM[id].cost, 0);
      const items0 = worth();
      T.run(16, () => { T.drive(p, { atk: false }); bot.hp = bot.maxhp; });
      const items1 = worth();
      return { s, bought: items1 - items0, gold: bot.gold };
    }, s);
    rows.push(r);
  }
  const n = rows.filter((r) => r.bought >= 500).length;   // item-recipe model: bought = inventory worth gained
  return { pass: n === rows.length, info: rows.map((r) => `#${r.s}: bought=${r.bought} goldLeft=${f(r.gold, 0)}`), summary: `${n}/${rows.length} spent their gold when rich and safe` };
}

SCENARIOS.push(
  { name: 'recall-completes-when-safe', fn: recallCompletesWhenSafe },
  { name: 'no-recall-when-hunted', fn: noRecallWhenHunted },
  { name: 'returns-to-lane-after-heal', fn: returnsToLaneAfterHeal },
  { name: 'retreat-uses-escape-skill', fn: retreatUsesEscapeSkill },
  { name: 'shops-when-rich-and-safe', fn: shopsWhenRichAndSafe },
);
// ==== /survival scenarios ====

// ==== item scenarios ====
/** 13. Recipe maths: buying consumes owned components and charges only the difference; sell refunds 70%; full inventory handled. */
async function itemRecipeAndSell(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1 }, 7);
    const A = __aos, h = G.player || G.heroes[0];
    h.inv.length = 0; h.gold = 5000; A.recalc(h);
    const out = {};
    A.buyItem(h, 'ingot'); A.buyItem(h, 'ingot');
    const q = A.buyQuote(h, 'ironsword'); out.q = [q.price, q.consumes.join(','), q.slotsAfter];
    const g0 = h.gold; A.buyItem(h, 'ironsword'); out.paid = g0 - h.gold; out.invAfter = h.inv.join(',');
    out.expPaid = A.ITEM.ironsword.cost - 2 * A.ITEM.ingot.cost;
    // recursive: l_storm needs twinfeather (feather x2) + ironsword; own ironsword and one feather -> consumes both (second feather bought fresh)
    A.buyItem(h, 'feather');
    const q2 = A.buyQuote(h, 'l_storm'); out.q2 = [q2.price, q2.consumes.join(',')];
    out.exp2 = A.ITEM.l_storm.cost - A.ITEM.ironsword.cost - A.ITEM.feather.cost;
    // sell refund
    const gold0 = h.gold, idx = h.inv.indexOf('feather'); A.sellItem(h, idx); out.refund = h.gold - gold0; out.expRefund = Math.floor(0.7 * A.ITEM.feather.cost);
    h.inv.length = 0; h.gold = 1000; A.buyItem(h, 'dsword'); const gs = h.gold; A.sellItem(h, 0); out.startRefund = h.gold - gs; out.expStart = Math.floor(0.7 * 350);
    // full inventory
    h.inv.length = 0; h.gold = 9000; for (let i = 0; i < 6; i++) A.buyItem(h, 'fruit');
    const qf = A.buyQuote(h, 'ingot'); out.full = [qf.ok, qf.reason];
    const qm = A.buyQuote(h, 'heart'); out.fullMerge = [qm.ok, qm.slotsAfter];   // consumes 2 fruit -> fits
    // recalc: stats from inventory
    h.inv.length = 0; A.recalc(h); const hp0 = h.maxhp; A.buyItem(h, 'fruit'); out.hpGain = h.maxhp - hp0;
    return out;
  });
  const ok = r.q[0] === r.expPaid && r.paid === r.expPaid && r.invAfter === 'ironsword' && r.q2[0] === r.exp2 && r.refund === r.expRefund && r.startRefund === r.expStart
    && r.full[0] === false && r.full[1] === '인벤토리가 가득 찼습니다' && r.fullMerge[0] === true && r.hpGain === 150;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'recipe discount, recursive consume, 70% refund, full inventory OK' : 'recipe/sell mismatch' };
}
/** 14. Boots movement speed does not stack (highest wins); other boots stats do; desc format. */
async function itemBootsNoStack(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'beta' }], red: [{ def: 'vanguard' }], diff: 1 }, 8);
    const A = __aos, h = G.heroes[0];
    h.inv.length = 0; h.gold = 9000; A.recalc(h);
    const base = h.baseMs, ar0 = h.armor;
    A.buyItem(h, 'boots1'); const b1 = h.baseMs;
    A.buyItem(h, 'bArm'); const b2 = h.baseMs, ar2 = h.armor;     // consumes boots1
    A.buyItem(h, 'boots1'); A.buyItem(h, 'bSwift'); // bSwift consumes boots1; now bArm + bSwift
    const sw = h.baseMs, arB = h.armor;
    h.inv.length = 0; A.buyItem(h, 'bArm'); A.buyItem(h, 'bAs'); const two = h.baseMs;
    return { base, b1, b2, ar2: ar2 - ar0, sw, arB: arB - ar0, two, desc: A.itemDesc('bArm'), ups: A.itemUpgrades('boots1').length };
  });
  const near = (a, b) => Math.abs(a - b) < 1e-6;
  const ok = near(r.b1 - r.base, 0.25) && near(r.b2 - r.base, 0.25) && r.ar2 === 18 && near(r.sw - r.base, 0.45) && r.arB === 18 && near(r.two - r.base, 0.25)
    && r.desc[r.desc.length - 1] === '중복 불가 : 이동속도 +25' && r.desc[0].startsWith('방어력 +') && r.ups >= 5;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'boots ms = max, other stats stack, desc format OK' : 'boots rule broken' };
}
/** 15. Bots buy a starter item at t=0 and complete builds (legend items) over a long auto game; no page errors. */
async function itemBotBuilds(page, { seeds }) {
  const rows = [];
  for (const def of ['vanguard', 'beta', 'harin']) {
    const r = await page.evaluate(async (def) => {
      const G = await T.start({ blue: [{ def }], red: [{ def: def === 'vanguard' ? 'beta' : 'vanguard' }], diff: 1, auto: true }, 21);
      const b = G.heroes.find((h) => h.team === 0 && h.bot), A = __aos;
      const startOk = b.inv.length === 1 && A.ITEM[b.inv[0]].tier === 'start';
      let legendAt = null, items10 = 0;
      for (let t = 0; t < 900 && !G.over; t++) { T.run(1); if (legendAt === null && b.inv.some((id) => A.ITEM[id].tier === 'legend')) legendAt = t; if (t === 660) items10 = b.inv.length; }
      return { def, startOk, legendAt, inv: b.inv.join(','), n: b.inv.length, over: G.over, t: G.t, items10 };
    }, def);
    rows.push(r);
  }
  const n = rows.filter((r) => r.startOk && ((r.legendAt !== null && r.legendAt <= 780) || (r.over && r.n >= 3))).length;
  return { pass: n === rows.length, info: rows.map((r) => `${r.def}: start=${r.startOk} firstLegend@${r.legendAt}s inv=[${r.inv}] ended=${r.over}@${Math.round(r.t)}s`), summary: `${n}/${rows.length} bots bought a starter item at t=0 and a legend by ~12 min` };
}
SCENARIOS.push(
  { name: 'item-recipe-and-sell', fn: itemRecipeAndSell },
  { name: 'item-boots-no-stack', fn: itemBootsNoStack },
  { name: 'item-bot-builds', fn: itemBotBuilds },
);
/** 16. Recipe graph: every `from` id exists, tier counts, every epic used by a legend, every basic used by an epic/legend; shop UI lists every tier. */
async function itemRecipeGraph(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }], diff: 1, auto: false }, 3);
    const A = __aos, o = { missing: [], cnt: {} };
    for (const it of A.ITEMS) { o.cnt[it.tier] = (o.cnt[it.tier] || 0) + 1; for (const f of it.from) if (!A.ITEM[f]) o.missing.push(it.id + '<-' + f); }
    const used = (tiers) => new Set(A.ITEMS.filter((i) => tiers.includes(i.tier)).flatMap((i) => i.from));
    o.epicUnused = A.ITEMS.filter((i) => i.tier === 'epic' && !used(['legend']).has(i.id)).map((i) => i.id);
    o.basicUnused = A.ITEMS.filter((i) => i.tier === 'basic' && !used(['epic', 'legend']).has(i.id)).map((i) => i.id);
    o.costs = A.ITEMS.filter((i) => i.tier === 'legend').map((i) => i.cost);
    o.all = A.ITEMS.length; o.noText = A.ITEMS.filter((i) => i.tier === 'legend' && (!i.passive || !i.pos || !i.sit)).map((i) => i.id);
    // shop UI: render each tab / filter and count grid cells
    o.tabs = {};
    for (const t of ['all', 'atk', 'as', 'ap', 'armor', 'mr', 'hp', 'mp', 'cdr', 'ms']) o.tabs[t] = A.shopView(t);
    o.pos = A.shopView('all', 'pos:원딜'); o.posL = A.shopView('ap', 'pos:마법사'); A.shopView('rec');
    return o;
  });
  const ok = !r.missing.length && !r.epicUnused.length && !r.basicUnused.length && !r.noText.length && r.cnt.basic === 10 && r.cnt.epic === 14 && r.cnt.legend === 24 && r.cnt.start === 4
    && r.tabs.all === r.all && Object.values(r.tabs).every((n) => n > 0) && r.pos >= 4 && r.posL >= 3 && Math.min(...r.costs) >= 1400 && Math.max(...r.costs) <= 2000;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? '10/14/24 items (+4 start), recipes resolve, every basic/epic is used, shop stat-category tabs x position filters list items' : 'recipe graph / shop listing broken' };
}
/** 17. cdr stat shortens cooldowns as cd*100/(100+cdr), uncapped. */
async function itemCdr(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }], diff: 1, auto: false }, 4);
    const A = __aos, p = G.player; p.rank = [1, 1, 1, 0]; const o = {};
    const base = A.skS(p, 0).cd[0];
    const cast = () => { p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; p.cast = null; p.dash = null; p.stunT = 0; A.castSkill(p, 0, 1, 0); return p.cd[0]; };
    p.inv = []; A.recalc(p); o.none = cast() / base;
    p.inv = ['glass', 'clockglove']; A.recalc(p); o.cdr30 = p.cdr; o.r30 = cast() / base;
    p.inv = ['clockglove', 'clockglove', 'glass']; A.recalc(p); o.cap = p.cdr; o.rcap = cast() / base;
    return o;
  });
  const ok = Math.abs(r.none - 1) < 1e-6 && Math.abs(r.cdr30 - 30) < 1e-6 && Math.abs(r.r30 - 100 / 130) < 1e-6 && Math.abs(r.cap - 50) < 1e-6 && Math.abs(r.rcap - 100 / 150) < 1e-6;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'cooldown = cd*100/(100+cdr), no cap' : 'cdr broken' };
}
const FX_SETUP = `window.FX = async (def, foeDef, inv, s) => {
  const G = await T.start({ blue: [{ def, player: true }], red: [{ def: foeDef }], diff: 1, auto: false }, s);
  const p = G.player, foe = T.hero(G, foeDef), A = __aos;
  foe.bot = null; foe.in.mx = foe.in.mz = 0; foe.in.atk = false;
  p.inv = inv.slice(); p.level = 6; A.recalc(p); p.hp = p.maxhp; T.place(p, 0, 0); T.place(foe, 2, 0);
  return { G, p, foe, A };
};
window.FXminions = (G) => { let n = 0; while (n++ < 3000 && G.units.filter((u) => u.type === 'minion' && !u.dead).length < 4) T.run(0.2); };`;
/** 18. Effect checks: 성벽 깃발 aura, 잿불 갑옷 aura ticks, 쐐기 도끼 shred, 폭풍 시위 ramp. */
async function itemEffects(page) {
  await page.evaluate(FX_SETUP);
  const r = await page.evaluate(async () => {
    const o = {};
    { // 성벽 깃발: near ally minion -20% damage taken and +15% ms, far one unaffected
      const { G, p, A } = await FX('harin', 'vanguard', ['l_banner'], 5); FXminions(G);
      const al = G.units.filter((u) => u.type === 'minion' && u.team === p.team && !u.dead), fo = G.units.filter((u) => u.type === 'minion' && u.team !== p.team && !u.dead);
      const near = al[0], far = al[1] || fo[0]; far.team = p.team;
      for (const u of G.units) if (u.type === 'minion' && u !== near && u !== far) u.dead = true;
      for (const m of [near, far]) { m.hp = m.maxhp = 99999; m.atkCd = 99; m.armor = 0; }
      T.run(1, () => { T.place(near, 3, 0); T.place(far, 30, 0); T.place(p, 0, 0); near.vx = near.vz = far.vx = far.vz = 0; });
      const e = G.heroes.find((h) => h.team !== p.team); e.armorPen = 0;
      const hn = near.hp, hf = far.hp; A.damage(e, near, 100); A.damage(e, far, 100);
      o.dmgNear = hn - near.hp; o.dmgFar = hf - far.hp; o.msNear = A.msMul(near); o.msFar = A.msMul(far);
    }
    { // 잿불 갑옷: 1 s next to an enemy minion and the enemy hero
      const { G, p, foe, A } = await FX('beta', 'vanguard', ['l_ember'], 6); FXminions(G);
      const m = G.units.find((u) => u.type === 'minion' && u.team !== p.team && !u.dead);
      for (const u of G.units) if (u.type === 'minion' && u !== m) u.dead = true;
      m.hp = m.maxhp = 2000; m.atkCd = 99; foe.hp = foe.maxhp = 5000;
      const m0 = m.hp, f0 = foe.hp;
      T.run(2, () => { T.place(m, 2, 1); T.place(foe, -2, 0); p.hp = p.maxhp; m.atkCd = 99; foe.atkCd = 99; foe.in.atk = false; });
      o.emberM = (m0 - m.hp) / 2; o.emberH = (f0 - foe.hp) / 2; o.expM = 2 * (0.01 * m.maxhp + 0.03 * p.armor); o.expH = 0.01 * foe.maxhp + 0.03 * p.armor; o.mHp = m.hp;
      T.place(m, 9, 0); T.place(foe, 9, 2); m.hp = m.maxhp; const m1 = m.hp; T.run(1, () => { T.place(m, 9, 0); m.atkCd = 99; p.hp = p.maxhp; T.place(foe, 9, 2); foe.atkCd = 99; }); o.outside = m1 - m.hp;
    }
    { // 쐐기 도끼: armor shred stacks from every 3rd basic hit, reduces effective armor
      const { G, p, foe, A } = await FX('beta', 'vanguard', ['l_axe'], 7);
      foe.maxhp = foe.hp = 99999; foe.armor = 100; foe.atkCd = 99; p.asBase *= 2;
      const hits = []; let last = 0;
      T.run(16, () => { T.drive(p, { atk: true }); T.place(foe, 1.5, 0); foe.hp = foe.maxhp; foe.atkCd = 99; hits.push(foe.shred || 0); });
      o.shred = Math.max(...hits); o.shredNow = foe.shred; o.shredT = foe.shredT > G.t;
      p.in.atk = false; foe.shredT = 0; const d0 = A.damage(p, foe, 100); foe.shred = 3; foe.shredT = G.t + 6; const d3 = A.damage(p, foe, 100);
      o.d0 = d0; o.d3 = d3; o.exp3 = 100 * 100 / (100 + 100 * 0.7);
      T.run(7, () => { T.drive(p, { atk: false }); T.place(foe, 30, 0); foe.atkCd = 99; }); o.expired = !(foe.shredT > G.t);
    }
    { // 폭풍 시위: attack speed ramps +5% per consecutive hit up to +30%, resets after 3 s idle
      const { G, p, foe, A } = await FX('vanguard', 'beta', ['l_storm'], 8);
      foe.maxhp = foe.hp = 99999; foe.atkCd = 99; const base = p.asBase * (1 + p.asItem);
      let max = 0; T.run(10, () => { T.drive(p, { atk: true }); T.place(foe, 4, 0); foe.hp = foe.maxhp; foe.atkCd = 99; max = Math.max(max, p.fxAs); });
      o.stMax = max; o.asRatio = p.as / base;
      T.run(5, () => { T.drive(p, { atk: false }); T.place(foe, 30, 0); foe.atkCd = 99; for (const u of G.units) if (u.type === 'minion') u.dead = true; }); o.stIdle = p.fxAs; o.dbg = [G.t, p.stT, p.stN, p.in.atk, p.atkCd, foe.x];
    }
    return o;
  });
  const near = (a, b, e = 0.06) => Math.abs(a - b) <= Math.abs(b) * e + 1e-6;
  const bad = [];
  if (!(near(r.dmgNear, 80, 0.01) && near(r.dmgFar, 100, 0.01))) bad.push('banner dmg ' + r.dmgNear + '/' + r.dmgFar);
  if (!(r.msNear - r.msFar > 0.14 && r.msNear - r.msFar < 0.16)) bad.push('banner ms ' + r.msNear + '/' + r.msFar);
  if (!(near(r.emberM, r.expM, 0.2) && r.emberH > 0 && r.emberH <= r.expH * 1.1 && r.outside === 0)) bad.push(`ember ${r.emberM.toFixed(1)}~${r.expM.toFixed(1)} hero ${r.emberH.toFixed(1)}~${r.expH.toFixed(1)} outside ${r.outside}`);
  if (!(r.shred === 3 && r.shredT && near(r.d3, r.exp3, 0.01) && near(r.d0, 50, 0.01) && r.expired)) bad.push('axe ' + JSON.stringify([r.shred, r.shredT, r.d0, r.d3, r.exp3, r.expired]));
  if (!(near(r.stMax, 0.3, 0.001) && r.asRatio > 1.2 && r.stIdle === 0)) bad.push('storm ' + JSON.stringify([r.stMax, r.asRatio, r.stIdle]));
  return { pass: bad.length === 0, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : 'banner aura, ember ticks, axe shred stacks, storm ramp OK' };
}
SCENARIOS.push(
  { name: 'item-recipe-graph', fn: itemRecipeGraph },
  { name: 'item-cdr', fn: itemCdr },
  { name: 'item-effects', fn: itemEffects },
);
/** 19. Smoke: each legend equipped on a hero that fights (basic attacks + all skills) for 6 s: no page errors, stats stay finite. */
async function itemLegendSmoke(page) {
  await page.evaluate(FX_SETUP);
  const e0 = page.errors.length;
  const r = await page.evaluate(async () => {
    const bad = [];
    for (const it of __aos.ITEMS.filter((i) => i.tier === 'legend')) {
      for (const def of ['harin', 'vanguard']) {
        const { G, p, foe, A } = await FX(def, def === 'harin' ? 'vanguard' : 'beta', [it.id], 11);
        p.rank = [2, 2, 2, 1]; foe.maxhp = foe.hp = 20000; foe.atkCd = 99;
        T.run(6, (G, k) => { T.drive(p, { atk: true }); T.place(foe, 2.5, 0); foe.hp = Math.min(foe.maxhp, foe.hp); foe.atkCd = 99; p.mp = p.maxmp; if (k % 20 === 0) A.castSkill(p, (k / 20) % 3, 1, 0); });
        for (const k of ['hp', 'ap', 'armor', 'mr', 'as', 'maxhp']) if (!Number.isFinite(p[k])) bad.push(it.id + ':' + k);
      }
    }
    return bad;
  });
  const errs = page.errors.slice(e0);
  return { pass: !r.length && !errs.length, info: r.concat(errs), summary: r.length || errs.length ? 'legend smoke failed' : 'all 24 legends fight for 6 s without errors' };
}
SCENARIOS.push({ name: 'item-legend-smoke', fn: itemLegendSmoke });
/** 20. mr / magicPen item stats: cloak adds mr (reduces magic damage), a magicPen item stat reduces the target's effective mr. */
async function itemMrPen(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'beta', player: true }], red: [{ def: 'vanguard' }], diff: 1, auto: false }, 12);
    const A = __aos, p = G.player, foe = T.hero(G, 'vanguard'), o = {};
    p.inv = []; A.recalc(p); const mr0 = p.mr;
    p.inv = ['cloak', 'cloak']; A.recalc(p); o.mrGain = p.mr - mr0;
    p.inv = ['mantle']; A.recalc(p); o.mantle = p.mr - mr0;
    A.ITEM.t_pen = { id: 't_pen', name: 't', ic: 't', tier: 'basic', cost: 1, from: [], stats: { magicPen: 0.3 }, uniq: null, passive: null };
    foe.inv = ['t_pen']; A.recalc(foe); o.pen = foe.magicPen; delete A.ITEM.t_pen;
    const loss = () => { p.shield = 0; p.protected = false; p.hp = p.maxhp; A.damage(foe, p, 100, { type: 'magic' }); return p.maxhp - p.hp; };
    p.mr = 100; foe.magicPen = 0; o.noPen = loss(); foe.magicPen = 0.3; o.withPen = loss();
    p.armor = 100; foe.armorPen = 0; foe.magicPen = 0.3; p.hp = p.maxhp; A.damage(foe, p, 100); o.physIgnoresMagicPen = p.maxhp - p.hp;
    return o;
  });
  const ok = r.mrGain === 30 && r.mantle === 32 && Math.abs(r.pen - 0.3) < 1e-6 && Math.abs(r.noPen - 50) < 0.01 && Math.abs(r.withPen - 100 * 100 / 170) < 0.01 && Math.abs(r.physIgnoresMagicPen - 50) < 0.01;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'mr from items, magicPen shrinks effective mr, phys unaffected' : 'mr/magicPen broken' };
}
/** 21. More legend effects: scythe heal, moon/guardrune shields, thornaxe reflect+AS stacks, oath AP, undying scaling, fuse burn, thunder burst, pioneer AS, quiver ms, blood lifesteal, clock buffs, hat/pierce stats. */
async function itemEffects2(page) {
  await page.evaluate(FX_SETUP);
  const r = await page.evaluate(async () => {
    const o = {};
    { // 수확의 낫 / 개척 활: kill a minion
      const { G, p, A } = await FX('beta', 'vanguard', ['l_scythe', 'l_pioneer'], 31); FXminions(G);
      const m = G.units.find((u) => u.type === 'minion' && u.team !== p.team && !u.dead); p.hp = p.maxhp * 0.5; p.mp = 0; const h0 = p.hp;
      m.hp = 1; T.place(m, 1, 0); A.damage(p, m, 50); o.scytheHp = p.hp - h0; o.scytheMp = p.mp; o.pioFx = (T.run(0.05), p.fxAs);
    }
    { // 달빛 부적 / 수호 룬 갑옷: shields; guardrune also heals half
      const { G, p, foe, A } = await FX('beta', 'vanguard', ['l_moon'], 32); p.shield = 0; p.hp = p.maxhp * 0.2; A.damage(foe, p, 1); o.moon = p.shield; const sh1 = p.shield; p.hp = p.maxhp * 0.2; A.damage(foe, p, 1); o.moonCd = p.shield - sh1;
      const F2 = await FX('beta', 'vanguard', ['l_guardrune'], 33); const q = F2.p; q.shield = 0; q.hp = q.maxhp * 0.5; const hb = q.hp; F2.A.damage(F2.foe, q, 1); o.gr = [q.shield, q.hp - hb];
    }
    { // 가시 도끼: reflects 15% of physical damage, AS stacks on hit
      const { G, p, foe, A } = await FX('beta', 'vanguard', ['l_thornaxe'], 34); foe.maxhp = foe.hp = 9999; foe.armor = 0; foe.armorPen = 0; p.armor = 0; const f0 = foe.hp;
      A.damage(foe, p, 100); T.run(0.1); o.thornRefl = f0 - foe.hp; o.thornAs = p.fxAs;
    }
    { // 서약의 부적: magic hit -> AP +15%
      const { G, p, foe, A } = await FX('harin', 'vanguard', ['l_oath', 'sage'], 35); const a0 = p.apB; A.damage(foe, p, 10, { type: 'magic' }); T.run(0.1); o.oath = p.ap / a0; T.run(3.5); o.oathEnd = p.ap / a0;
    }
    { // 불굴의 인장: hp 50% lost -> +20% armor/mr
      const { G, p, A } = await FX('beta', 'vanguard', ['l_undying', 'hide'], 36); p.hp = p.maxhp; T.run(0.1); const a1 = p.armor; p.hp = p.maxhp * 0.5; T.run(0.1); o.undying = p.armor / a1; T.run(0.1);
    }
    { // 화염 도화선: cast -> nearby enemy minions burn (and lose hp)
      const { G, p, A } = await FX('harin', 'vanguard', ['l_fuse', 'sage'], 37); FXminions(G); p.rank = [1, 1, 1, 0];
      const ms = G.units.filter((u) => u.type === 'minion' && u.team !== p.team && !u.dead); for (const u of ms) { T.place(u, 2, 0); u.hp = u.maxhp = 9999; u.atkCd = 99; }
      p.mp = p.maxmp; A.castSkill(p, 0, 1, 0); T.run(1.2); o.burn = ms.length ? ms[0].burnT > 0 : null; const hb = ms[0].hp; T.run(1); o.burnLoss = hb - ms[0].hp;
    }
    { // 벼락 지팡이: 3rd skill hit -> burst on neighbours
      const { G, p, foe, A } = await FX('harin', 'vanguard', ['l_thunder', 'sage'], 38); foe.hp = foe.maxhp = 99999; foe.mr = 0; const f0 = foe.hp;
      for (let i = 0; i < 3; i++) { A.damage(p, foe, 10, { type: 'magic' }); } o.thunderN = p.thN; o.thunderDmg = f0 - foe.hp; o.thunderSlow = foe.slows.length;
    }
    { // 폭풍 시위 이외 AS/MS 효과: quiver (hp<=40% -> +15% ms), clock (cast -> +25% AS +15% ms), blood (lifesteal x2 under 50% hp)
      const { G, p, foe, A } = await FX('vanguard', 'beta', ['l_quiver', 'l_clock', 'l_blood'], 39); p.rank = [1, 1, 1, 0]; p.hp = p.maxhp; const ms0 = A.msMul(p); p.hp = p.maxhp * 0.3; o.quiver = A.msMul(p) / ms0;
      p.hp = p.maxhp; p.mp = p.maxmp; A.castSkill(p, 0, 1, 0); T.run(0.5); o.clockAs = p.fxAs; o.clockMs = A.msMul(p) / ms0;
      p.ls = 0.2; p.omni = 0; foe.armor = 0; foe.hp = foe.maxhp = 99999; p.hp = p.maxhp * 0.8; const a = p.hp; (A.ST.statBasic = true, A.damage(p, foe, 100), A.ST.statBasic = false); const g1 = p.hp - a; p.hp = p.maxhp * 0.3; const b = p.hp; (A.ST.statBasic = true, A.damage(p, foe, 100), A.ST.statBasic = false); o.bloodRatio = (p.hp - b) / g1;
    }
    { // 마녀의 모자 / 관통 파쇄창 / 서리 성채 / 서리 룬 방패
      const { G, p, foe, A } = await FX('harin', 'vanguard', ['l_hat', 'l_pierce'], 40); o.hatAp = p.ap; o.pierce = p.armorPen;
      const H = await FX('beta', 'vanguard', ['l_citadel'], 41); H.foe.hp = H.foe.maxhp = 99999; T.place(H.foe, 2, 0); const ms0 = H.A.msMul(H.foe), as0 = H.foe.asBase * (1 + H.foe.asItem); T.run(1.2, () => { T.place(H.foe, 2, 0); H.foe.atkCd = 99; });
      o.citMs = H.A.msMul(H.foe) / ms0; o.citAs = H.foe.as / as0;
      const R = await FX('beta', 'vanguard', ['l_runeshield', 'sage'], 42); R.foe.hp = R.foe.maxhp = 99999; R.foe.mr = 0; const m1 = R.A.msMul(R.foe); R.A.damage(R.p, R.foe, 10, { type: 'magic' }); o.runeSlow = 1 - R.A.msMul(R.foe) / m1;
    }
    return o;
  });
  const bad = [], chk = (c, m) => { if (!c) bad.push(m); }, nr = (a, b, e = 0.05) => Math.abs(a - b) <= Math.abs(b) * e + 1e-6;
  chk(r.scytheHp > 15 && r.scytheMp === 12, 'scythe ' + r.scytheHp + '/' + r.scytheMp);
  chk(nr(r.pioFx, 0.2, 0.01), 'pioneer ' + r.pioFx);
  chk(r.moon >= 80 && r.moonCd <= 0 && r.gr[0] > 40 && r.gr[1] > r.gr[0] * 0.25, 'shields ' + JSON.stringify([r.moon, r.moonCd, r.gr]));
  chk(nr(r.thornRefl, 15, 0.1) && nr(r.thornAs, 0.04, 0.01), 'thornaxe ' + r.thornRefl + '/' + r.thornAs);
  chk(nr(r.oath, 1.15, 0.01) && nr(r.oathEnd, 1, 0.01), 'oath ' + r.oath + '/' + r.oathEnd);
  chk(nr(r.undying, 1.2, 0.02), 'undying ' + r.undying);
  chk(r.burn === true && r.burnLoss > 5, 'fuse ' + r.burn + '/' + r.burnLoss);
  chk(r.thunderN === 0 && r.thunderDmg > 30 + 40 && r.thunderSlow >= 1, 'thunder ' + r.thunderN + '/' + r.thunderDmg);
  chk(nr(r.quiver, 1.15 / 1, 0.02) && nr(r.clockAs, 0.25, 0.01) && r.clockMs > 1.14, 'quiver/clock ' + [r.quiver, r.clockAs, r.clockMs]);
  chk(nr(r.bloodRatio, 2, 0.02), 'blood ' + r.bloodRatio);
  chk(nr(r.citMs, 0.85, 0.02) && nr(r.citAs, 0.9, 0.02), 'citadel ' + r.citMs + '/' + r.citAs);
  chk(r.runeSlow > 0.19 && r.runeSlow < 0.36, 'runeshield ' + r.runeSlow);
  chk(nr(r.pierce, 0.3, 0.01) && nr(r.hatAp, 82 * 1.2, 0.01), 'pierce/hat ' + r.pierce + '/' + r.hatAp);
  return { pass: bad.length === 0, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : 'scythe/pioneer/moon/guardrune/thornaxe/oath/undying/fuse/thunder/quiver/clock/blood/citadel/runeshield OK' };
}
SCENARIOS.push({ name: 'item-mr-magicpen', fn: itemMrPen }, { name: 'item-effects-2', fn: itemEffects2 });
// ==== /item scenarios ====


// ==== harin kit scenarios ====
// Unit-style checks on the slime-witch kit: a human harin (blue) next to a red vanguard dummy whose AI is switched off.
const HK_SETUP = `window.HK = async (s, foeDef = 'vanguard') => {
  const G = await T.start({ blue: [{ def: 'harin', player: true }], red: [{ def: foeDef }], diff: 1, auto: false }, s);
  const p = G.player, foe = T.hero(G, foeDef);
  foe.bot = null; foe.in.mx = foe.in.mz = 0; foe.in.atk = false;
  T.lvl(p, 6); T.lvl(foe, 6); p.rank = [3, 3, 3, 1]; p.mp = p.maxmp; foe.rank = [1, 1, 1, 1];
  T.place(p, 0, 0); T.place(foe, 5, 0);
  const A = __aos, keep = () => { p.mp = p.maxmp; p.hp = p.maxhp; foe.in.mx = foe.in.mz = 0; foe.in.atk = false; };
  const fresh = () => { foe.sl = 0; foe.slSrc = p; foe.slT = G.t; foe.slDec = 0; foe.silT = 0; foe.fslowT = 0; foe.slows.length = 0; foe.stunT = 0; foe.rootT = 0; foe.pull = null; foe.hp = foe.maxhp; foe.mp = foe.maxmp; foe.cd = [0, 0, 0, 0]; p.att = null; p.link = null; p.swamps.length = 0; p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; p.hp = p.maxhp; };
  const minion = async (n = 1) => { let t = 0; while (t++ < 3000 && G.units.filter((u) => u.type === 'minion' && u.team === 1 && !u.dead).length < n) T.run(0.2); return G.units.filter((u) => u.type === 'minion' && u.team === 1 && !u.dead).slice(0, n); };
  const still = (...ms) => ms.forEach((m) => { m.vx = m.vz = 0; m.atkCd = 9; });
  return { G, p, foe, A, keep, fresh, minion, still };
};`;
async function hkEnsure(page) { await combatLib(page); await page.evaluate(HK_SETUP); }
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;

/** Damage types: phys uses armor (+armorPen), magic uses mr (+magicPen), true ignores both; base mr; skill/minion/tower tags. */
async function damageTypes(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh, minion } = await HK(1, 'beta'); const o = {};
    const loss = (dmg, ot, setup) => { p.armor = 100; p.mr = 0; foe.armorPen = foe.magicPen = 0; setup && setup(); p.hp = p.maxhp; p.shield = 0; const h0 = p.hp; A.damage(foe, p, dmg, ot); return (h0 - p.hp) / dmg; };
    o.phys = loss(100, {}); o.physT = loss(100, { type: 'phys' }); o.magicA = loss(100, { type: 'magic' }); o.pure = loss(100, { pure: true }); o.true_ = loss(100, { type: 'true' });
    p.armor = 0; p.mr = 100; p.hp = p.maxhp; A.damage(foe, p, 100, { type: 'magic' }); o.magicM = (p.maxhp - p.hp) / 100;
    p.mr = 100; foe.magicPen = 0.5; p.hp = p.maxhp; A.damage(foe, p, 100, { type: 'magic' }); o.magicPen = (p.maxhp - p.hp) / 100; foe.magicPen = 0;
    o.mr1 = p.mr; A.recalc(p); const mr6 = p.mr; p.level = 1; A.recalc(p); o.mrBase = [p.mr, mr6, p.level];
    o.units = [G.towers[0][0].mr > 0, G.towers[1][0].mr > 0, p.mr > 0, foe.mr > 0];
    // skills: armor 100 / mr 0 vs armor 0 / mr 100 on the target; a typed skill takes ~0.5 vs ~1 of its raw damage
    const skill = (caster, tgt, i, frac, t) => {
      const one = (a, m) => { for (const u of [p, foe]) { u.stunT = 0; u.airDur = 0; u.pull = null; u.rootT = 0; u.dash = null; u.cast = null; u.rec = null; }
        tgt.armor = a; tgt.mr = m; tgt.hp = tgt.maxhp; tgt.sl = 0; fresh(); tgt.armor = a; tgt.mr = m; tgt.hp = tgt.maxhp; caster.mp = caster.maxmp; caster.cd = [0, 0, 0, 0]; caster.rank[i] = Math.max(caster.rank[i], 1);
        T.place(caster, 0, 0); T.place(tgt, 3, 0); const dx = 1; A.castSkill(caster, i, dx, 0, frac); T.run(t, () => { tgt.hp = tgt.hp; caster.mp = caster.maxmp; }); const l = tgt.maxhp - tgt.hp; tgt.hp = tgt.maxhp; return l; };
      const a = one(100, 0), m = one(0, 100); return a > 0 && m > 0 ? (a < m * 0.7 ? 'phys' : m < a * 0.7 ? 'magic' : 'mixed') : 'nohit ' + a + '/' + m;
    };
    o.hq = skill(p, foe, 0, 1, 0.6); o.hw = skill(p, foe, 1, 1, 0.6); o.he = skill(p, foe, 2, 3 / 6.5, 0.8); o.hr = skill(p, foe, 3, 1, 1.0);
    // beta/vanguard: swap roles (foe casts at the player, who sits at +3)
    const betaFoe = foe; o.bq = skill(betaFoe, p, 0, 1, 0.6); o.be = skill(betaFoe, p, 2, 1, 0.5); o.br = skill(betaFoe, p, 3, 1, 1.0);
    return o;
  });
  const bad = [];
  if (!near(r.phys, 0.5, 0.01) || !near(r.physT, 0.5, 0.01)) bad.push('phys vs armor 100 ' + r.phys);
  if (!near(r.magicA, 1, 0.01) || !near(r.magicM, 0.5, 0.01)) bad.push(`magic ${r.magicA}/${r.magicM}`);
  if (!near(r.pure, 1, 0.01) || !near(r.true_, 1, 0.01)) bad.push('true ' + r.pure + '/' + r.true_);
  if (!near(r.magicPen, 100 / 150, 0.01)) bad.push('magicPen ' + r.magicPen);
  if (!(r.mrBase[1] > r.mrBase[0]) || !near(r.mrBase[0], 36, 0.01)) bad.push('mr base/level ' + JSON.stringify(r.mrBase)); if (r.units.includes(false)) bad.push('mr missing ' + r.units);
  const want = { hq: 'magic', hw: 'magic', he: 'magic', hr: 'magic', bq: 'phys', be: 'phys', br: 'phys' };
  for (const k in want) if (r[k] !== want[k]) bad.push(`skill ${k} is ${r[k]}, want ${want[k]}`);
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : 'phys=armor, magic=mr (+magicPen), true ignores both; harin Q/W/E/R magic, beta Q/E/R phys' };
}
/** Stacks: cap 5, hold 4 s then -1/s, contact refresh, one outgoing-damage multiplier (-7.6%/stack) and the slow table. */
async function harinSlimeStacks(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(1); const o = {};
    fresh(); A.addSlime(foe, p, 40); o.cap = foe.sl;
    fresh(); T.place(foe, 30, 0); T.place(p, -20, 0); A.addSlime(foe, p, 12); const at = {};
    T.run(3.5, () => keep()); at.t35 = foe.sl; T.run(1.5, () => keep()); at.t50 = foe.sl; T.run(3, () => keep()); at.t80 = foe.sl; o.decay = at;
    fresh(); T.place(foe, 2.2, 0); T.place(p, 0, 0); A.addSlime(foe, p, 3); T.run(10, () => { keep(); p.in.atk = false; }); o.contact = foe.sl;
    fresh(); T.place(foe, 30, 0); T.place(p, -20, 0); A.addSlime(foe, p, 3); T.run(3, () => keep()); A.addSlime(foe, p, 1); T.run(3.5, () => keep()); o.refresh = foe.sl;   // reapplication restarts the 4 s hold
    const tbl = [];
    for (const n of [0, 5, 10, 15, 20, 25]) { fresh(); T.place(foe, 30, 0); T.place(p, -20, 0); foe.sl = n; p.hp = p.maxhp; const hp0 = p.hp; A.damage(foe, p, 100, { pure: true }); tbl.push({ n, out: (hp0 - p.hp) / 100, ms: A.msMul(foe) }); }
    o.tbl = tbl; return o;
  });
    const bad = [];
  if (r.cap !== 25) bad.push('cap ' + r.cap);
  if (!(r.decay.t35 === 12 && r.decay.t50 >= 5 && r.decay.t50 <= 9 && r.decay.t80 === 0)) bad.push('decay ' + JSON.stringify(r.decay));
  if (r.contact !== 3) bad.push('contact refresh ' + r.contact); if (r.refresh !== 4) bad.push('reapply refresh ' + r.refresh);
  for (const t of r.tbl) { if (!near(t.out, 1 - 0.25 * t.n / 25, 0.002)) bad.push(`out n=${t.n} ${t.out}`); if (!near(t.ms, 1 - 0.32 * Math.pow(t.n / 25, 1.15), 0.002)) bad.push(`ms n=${t.n} ${t.ms}`); }
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : 'cap 25, hold 4 s then -1/0.2 s, contact+reapply refresh, outgoing damage -1%/stack (-25% @25), slow 32%*(n/25)^1.15' };
}
/** Max stacks: the foe's movement skills (mv) are locked while 5 stacks last (not rooted); Harin heals near a max-stack champion. */
async function harinMaxStack(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(2); const o = {};
    fresh(); foe.sl = 24; o.c4 = A.canCast(foe, 2); foe.sl = 25; o.c5 = A.canCast(foe, 2); o.rooted5 = foe.rootT > 0; o.q5 = A.canCast(foe, 0);
    o.beta = null;
    fresh(); T.place(foe, 30, 0); T.place(p, -20, 0); A.addSlime(foe, p, 25); T.run(5.5, () => keep()); o.after = { sl: foe.sl, can: A.canCast(foe, 2) };
    // regeneration rate: near (<4) a max-stack champion vs far
    fresh(); T.place(foe, 3, 0); T.place(p, 0, 0); A.addSlime(foe, p, 25); T.run(0.3, () => { keep(); foe.hp = foe.maxhp; }); p.hp = p.maxhp * 0.5; const hp0 = p.hp; T.run(2, () => { foe.hp = foe.maxhp; foe.mp = foe.maxmp; p.mp = p.maxmp; A.addSlime(foe, p, 25); }); o.nearRate = p.slRegen; o.nearGain = (p.hp - hp0) / 2 / p.maxhp;
    T.place(foe, 9, 0); A.addSlime(foe, p, 25); T.run(0.1, () => { keep(); A.addSlime(foe, p, 25); p.hp = p.maxhp * 0.5; }); o.farRate = p.slRegen; o.lvl = p.level;
    // a champion at 0 stacks gives nothing
    fresh(); T.place(foe, 3, 0); T.run(0.2, () => keep()); o.zero = p.slRegen;
    return o;
  });
  const bad = [];
  if (!r.c4 || r.c5 || r.rooted5 || !r.q5) bad.push('mv gate wrong ' + JSON.stringify({ c4: r.c4, c5: r.c5, rooted5: r.rooted5, q5: r.q5 }));
  if (r.after.sl >= 25 || !r.after.can) bad.push('gate not released after decay ' + JSON.stringify(r.after));
  const base = 0.002 * 0.32, nearExp = base + 0.002 + 0.0001 * r.lvl;
  if (!near(r.nearRate, nearExp, 0.002)) bad.push(`near regen rate ${r.nearRate} want ${nearExp}`); if (!near(r.farRate, base, 0.002)) bad.push(`far regen ${r.farRate} want ${base}`);
  if (r.nearGain < r.nearRate * 0.8) bad.push('hp did not rise by the regen rate ' + r.nearGain); if (r.zero !== 0) bad.push('regen without stacks ' + r.zero);
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : `25 stacks lock mv skills (no root), released on decay; regen near max-stack foe ${f(r.nearRate * 100, 2)}%/s vs ${f(r.farRate * 100, 2)}%/s far` };
}
/** Slow-based regen: slow fraction x 2% maxhp/s per champion, minions count 1/3, total capped at 1.2. */
async function harinSlowRegen(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh, minion, still } = await HK(3); const o = {};
    fresh(); T.place(foe, 30, 0); foe.sl = 15; foe.slT = G.t; T.run(0.1, () => { keep(); foe.slT = G.t; }); o.hero = p.slRegen;   // 15 stacks: 32%*(0.6)^1.15 = 17.8% slow
    fresh(); T.place(foe, 30, 0); T.run(0.1, () => keep()); o.none = p.slRegen;
    const ms = await minion(3); fresh(); T.place(p, 0, 0); T.place(foe, 30, 0); ms.forEach((m, i) => { T.place(m, 3 + i * 0.3, i - 1); still(m); m.fslow = 0.3; m.fslowT = 9; m.fsrc = p; });
    T.run(0.1, () => { keep(); ms.forEach((m) => { m.fslow = 0.3; m.fslowT = 9; m.fsrc = p; still(m); }); }); o.mins = p.slRegen;   // 3 x 0.3 / 3 = 0.3 -> 0.6%/s
    return o;
  });
  const bad = [];
  if (!near(r.hero, 0.002 * 0.32 * Math.pow(0.6, 1.15), 0.0001)) bad.push('hero ' + r.hero); if (r.none !== 0) bad.push('none ' + r.none); if (!near(r.mins, 0.002 * 0.9, 0.0001)) bad.push('minions ' + r.mins);
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : 'slow regen = slow x 0.2% maxhp/s (minions weighted like heroes)' };
}
/** Q: cone pull of every enemy (minions too) to Harin's front with small damage; heroes +2 stacks. */
async function harinQPull(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh, minion, still } = await HK(5); fresh(); T.place(foe, 5, 0); const o = { hp0: foe.hp };
    A.castSkill(p, 0, 1, 0, 1); T.run(1.5, () => keep());
    o.d = Math.hypot(foe.x - p.x, foe.z - p.z); o.sl = foe.sl; o.dmg = o.hp0 - foe.hp; o.cd = p.cd[0];
    const [m, m2, m3] = await minion(3); fresh(); T.place(foe, 20, 5); T.place(p, 0, 0); T.place(m, 5, 0.4); T.place(m2, 0, 5); T.place(m3, 7.5, 0); [m, m2, m3].forEach((x) => { x.hp = x.maxhp; still(x); });
    A.castSkill(p, 0, 1, 0, 1); T.run(0.9, () => { keep(); T.place(foe, 20, 5); still(m2, m3); m2.x = 0; m2.z = 5; m3.x = 7.5; m3.z = 0; m.atkCd = 9; });
    o.md = Math.hypot(m.x - p.x, m.z - p.z); o.mdmg = m.maxhp - m.hp; o.m2 = Math.hypot(m2.x - p.x, m2.z - p.z); o.m3 = Math.hypot(m3.x - p.x, m3.z - p.z); o.m3hurt = m3.hp < m3.maxhp; o.m2hurt = m2.hp < m2.maxhp; o.msl = m.sl || 0;
    return o;
  });
  const ok = r.d < 2.8 && r.d > 1.6 && r.sl === 2 && r.dmg > 0 && r.dmg < 200 && r.cd > 5 && r.md < 3 && r.mdmg > 0 && r.m2 > 4.5 && !r.m2hurt && r.m3 > 6.5 && !r.m3hurt;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? `hero pulled to ${f(r.d, 1)} (+2 stacks, ${f(r.dmg, 0)} dmg), minion pulled to ${f(r.md, 1)}; off-cone / out-of-range untouched` : 'Q pull broken' };
}
/** W: dash + attach. Root time = 1/1.5/2/2.5/3 s by rank; DoT; lifesteal (minion 40%); Harin immobile but can cast; breaks on CC / death. */
async function harinWAttach(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh, minion, still } = await HK(6); const o = { roots: [] }; const want5 = [0.6, 0.9, 1.2, 1.5, 1.8];
    // no target -> mana refunded, short cooldown
    fresh(); T.place(foe, 30, 0); const mp0 = p.mp; A.castSkill(p, 1, 1, 0, 1); T.run(0.4, () => {}); o.refund = !p.att && p.mp >= mp0 - 0.5 && p.cd[1] < 1.1; o.rf = [!!p.att, p.mp, mp0, p.cd[1], foe.dead];

    for (let rk = 1; rk <= 5; rk++) {
      fresh(); p.rank[1] = rk; T.place(foe, 3.6, 0); T.place(p, 0, 0); A.castSkill(p, 1, 1, 0, 1); let rooted = 0, x0 = foe.x, moved = 0, att0 = false;
      T.run(3, () => { keep(); foe.in.mx = 1; foe.in.mz = 0; if (foe.rootT > 0) rooted++; if (p.att) att0 = true; if (rooted > 0 && rooted < want5[rk - 1] * 30 - 6) moved = Math.max(moved, Math.abs(foe.x - x0)); });
      o.roots.push({ rk, t: +(rooted / 30).toFixed(2), moved: +moved.toFixed(2), att0, sl: foe.sl });
    }
    // DoT amount / immobile while attached / casting while attached
    fresh(); p.rank[1] = 5; T.place(foe, 3, 0); T.place(p, 0, 0); const hp0 = foe.hp; A.castSkill(p, 1, 1, 0, 1); T.run(0.4, () => keep()); const px = p.x; let canQ = null;
    T.run(1, () => { keep(); p.in.mx = -1; p.in.mz = 0; p.in.atk = true; if (canQ === null && p.att) { canQ = A.canCast(p, 0); A.castSkill(p, 0, 1, 0, 1); } }); o.pMoved = Math.abs(p.x - px); o.canQ = canQ; o.qCast = p.cd[0] > 1; o.dot = hp0 - foe.hp; o.canE = p.att ? A.canCast(p, 2) : 'ended';
    // minion: lifesteal 40%, damage over time, sustain
    const [m] = await minion(1); fresh(); p.in.atk = false; p.in.mx = 0; p.rank[1] = 5; T.place(foe, 40, 0); T.place(p, 0, 0); T.place(m, 3, 0); m.hp = m.maxhp; still(m);
    p.hp = p.maxhp * 0.4; p.mp = p.maxmp; const h0 = p.hp, m0 = m.hp; A.castSkill(p, 1, 1, 0, 1); let T0 = 0;
    T.run(3.4, () => { p.mp = p.maxmp; foe.hp = foe.maxhp; T0++; still(m); m.x = Math.max(m.x, 1.3); });
    o.mdmg = m0 - m.hp; o.heal = p.hp - h0; o.regen = p.hpRegen * (T0 / 30); o.mroot = m.rootT;
    // breaks: stun on Harin / target death
    fresh(); p.rank[1] = 5; T.place(foe, 3, 0); T.place(p, 0, 0); A.castSkill(p, 1, 1, 0, 1); T.run(0.5, () => keep()); o.on = !!p.att; p.stunT = 0.3; T.run(0.1, () => keep()); o.stunBreak = !p.att;
    T.run(1, () => keep()); fresh(); p.rank[1] = 5; foe.rootT = 0; T.place(foe, 3, 0); A.castSkill(p, 1, 1, 0, 1); T.run(0.4, () => keep()); o.on2 = !!p.att; foe.hp = 1; T.run(1.2, () => { p.hp = p.maxhp; p.mp = p.maxmp; }); o.deathBreak = !p.att && foe.dead;
    return o;
  });
  const want = [0.6, 0.9, 1.2, 1.5, 1.8], bad = [];
  r.roots.forEach((x, i) => { if (!(x.t >= want[i] - 0.1 && x.t <= want[i] + 0.3)) bad.push(`rank ${x.rk}: rooted ${x.t}s want ~${want[i]}`); if (x.moved > 0.6) bad.push(`rank ${x.rk}: foe moved ${x.moved}`); if (!x.att0 || x.sl < 1) bad.push(`rank ${x.rk}: no attach/stack`); });
  if (r.pMoved > 0.3) bad.push('attached Harin moved ' + r.pMoved); if (!r.canQ || !r.qCast) bad.push('cannot cast while attached'); if (r.canE === true) bad.push('mv skill castable while attached'); if (!(r.dot > 40)) bad.push('no DoT ' + r.dot);
  if (!(r.mdmg > 30 && Math.abs(r.heal - r.regen - 0.3 * r.mdmg) < 6)) bad.push(`minion lifesteal: dmg ${f(r.mdmg, 1)} heal ${f(r.heal, 1)} regen ${f(r.regen, 1)} (want heal-regen ~ 0.3*dmg)`);
  if (!(r.on && r.stunBreak && r.on2 && r.deathBreak && r.refund)) bad.push('break rules ' + JSON.stringify({ on: r.on, stun: r.stunBreak, on2: r.on2, death: r.deathBreak, refund: r.refund, rf: r.rf }));
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : `root ${r.roots.map((x) => x.t).join('/')} s by rank, DoT, 30% minion lifesteal, immobile but can cast, breaks on stun/death, refund w/o target` };
}
/** E: leap (arc, 0.35 s) + swamp r3 / 4 s: slow by rank, +1 stack / 0.8 s for heroes, DoT + mana for minions; blocked when rooted / attached. */
async function harinESwamp(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh, minion, still } = await HK(7); const o = {};
    fresh(); T.place(foe, 5, 1.5); const x0 = p.x; let maxY = 0, sw = 0, landedAt = -1; A.castSkill(p, 2, 1, 0, 5 / 6.5);
    let t0 = G.t; T.run(0.8, () => { keep(); T.place(foe, 5, 1.5); maxY = Math.max(maxY, p.airY || 0); if (p.swamps.length && landedAt < 0) landedAt = G.t - t0; });
    o.x = p.x; o.maxY = maxY; o.landedAt = landedAt; o.sw = p.swamps.length; o.slow = A.slowSum(foe); o.hpLoss = foe.maxhp - foe.hp;
    T.run(3, () => { keep(); T.place(foe, 5, 0); foe.in.mx = -1; }); o.sl = foe.sl; o.fx = foe.x;
    T.run(1.3, () => { keep(); T.place(foe, 5, 0); }); o.gone = p.swamps.length === 0; T.run(0.5, () => keep()); foe.slT = -99; T.run(0.3, () => { keep(); T.place(foe, 20, 0); }); o.slowOff = A.slowSum(foe) <= foe.sl * 0.2;
    // blocked when rooted / attached
    fresh(); p.rootT = 1; o.blkRoot = !A.canCast(p, 2); p.rootT = 0; p.att = { tgt: foe, t: 0, dur: 1, tick: 0, sec: 0, r: 1 }; o.blkAtt = !A.canCast(p, 2); p.att = null;
    // minions: slowed, DoT, mana back
    const ms = await minion(3); fresh(); foe.respawn = 1; T.place(foe, 40, 0); T.place(p, 0, 0); ms.forEach((m, i) => { m.hp = m.maxhp; T.place(m, 5 + i * 0.5, i - 1); still(m); });
    p.mp = p.maxmp * 0.3; const hp0 = ms.map((m) => m.hp); A.castSkill(p, 2, 1, 0, 5 / 6.5); const mp0 = p.mp; let tt = 0, slowMin = 9;
    T.run(2.6, () => { p.hp = p.maxhp; tt++; ms.forEach((m, i) => { m.x = 5 + i * 0.5; m.z = i - 1; still(m); if (m.fslowT > 0) slowMin = Math.min(slowMin, m.fslow); }); });
    o.mDmg = ms.map((m, i) => +(hp0[i] - m.hp).toFixed(1)); o.mSlow = slowMin; o.mpGain = p.mp - mp0 - p.mpRegen * (tt / 30);
    return o;
  });
  const bad = [];
  if (!(r.maxY > 1 && r.landedAt > 0.25 && r.landedAt < 0.6 && Math.abs(r.x - 5) < 0.9 && r.sw === 1)) bad.push('leap/landing ' + JSON.stringify({ maxY: r.maxY, landedAt: r.landedAt, x: r.x, sw: r.sw }));
  if (!near(r.slow, 0.35 + 0.0, 0.2) || r.slow < 0.35) bad.push('swamp slow ' + r.slow); if (r.hpLoss <= 0) bad.push('no landing damage'); if (r.sl < 4) bad.push('stacks in swamp ' + r.sl); if (r.fx < 4.5) bad.push('foe walked out of the swamp ' + r.fx);
  if (!r.gone) bad.push('swamp outlived 4 s'); if (!r.slowOff) bad.push('slow lingers after leaving'); if (!r.blkRoot || !r.blkAtt) bad.push('E not blocked when rooted/attached');
  if (!(r.mDmg.every((d) => d > 25) && r.mSlow >= 0.35 - 0.001 && r.mpGain > 3)) bad.push('minion effects ' + JSON.stringify({ d: r.mDmg, s: r.mSlow, mp: r.mpGain }));
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : `leap arc ${f(r.maxY, 1)} lands at ${f(r.landedAt, 2)} s; swamp slow ${f(r.slow, 2)}, foe +${r.sl} stacks, minions take ${r.mDmg.join('/')} and give mana` };
}
/** R: rope link. Spring pull grows with distance; no time limit; ends at break distance / upkeep out / recast / long CC / death; cd starts at release. */
async function harinRLink(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(8); const o = {};
    fresh(); T.place(foe, 6, 0); A.castSkill(p, 3, 1, 0, 1); T.run(0.1, () => { keep(); T.place(foe, 6, 0); }); T.run(0.9, () => keep());
    o.linked = !!p.link; o.sl = foe.sl; o.cdBefore = p.cd[3]; T.run(4, () => keep()); o.cdHeld = Math.abs(p.cd[3] - o.cdBefore) < 0.01 && p.cd[3] > 90;
    // spring: displacement per tick vs distance
    const pull = (d) => { T.place(p, 0, 0); T.place(foe, d, 0); foe.stunT = 5; foe.hp = foe.maxhp; const x0 = foe.x; A.update(T.DT); return x0 - foe.x; };
    o.pull = [3, 5, 8, 10].map((d) => +pull(d).toFixed(4)); foe.stunT = 0;
    // heal + tiny damage
    p.hp = p.maxhp * 0.5; const h0 = p.hp, f0 = foe.hp; T.run(3, () => { p.mp = p.maxmp; foe.hp = Math.min(foe.maxhp, foe.hp); T.place(foe, 5, 0); }); o.heal = (p.hp - h0) / p.maxhp / 3; o.dmg3 = f0 - foe.hp;
    // no time limit: 40 s at distance 5 with mana kept
    T.place(foe, 5, 0); T.run(40, () => { keep(); T.place(p, 0, 0); T.place(foe, 5, 0); foe.stunT = 0; foe.hp = foe.maxhp; }); o.persist = !!p.link; o.sl40 = foe.sl;
    // breaks: distance
    T.place(foe, 12, 0); T.run(0.1, () => keep()); o.distBreak = !p.link; o.cdFull = p.cd[3] > p.cdMax[3] - 0.5 && p.cdMax[3] === 100;
    // upkeep: no mana
    fresh(); T.place(foe, 5, 0); p.cd = [0, 0, 0, 0]; A.castSkill(p, 3, 1, 0, 1); T.run(1, () => keep()); const had = !!p.link; p.mp = 0.1; T.run(0.2, () => { foe.hp = foe.maxhp; }); o.upkeepBreak = had && !p.link;
    // recast releases
    fresh(); T.place(foe, 5, 0); A.castSkill(p, 3, 1, 0, 1); T.run(1, () => keep()); const had2 = !!p.link; A.castSkill(p, 3, null, null, null); o.recast = had2 && !p.link && p.cd[3] > 99;
    // CC: 0.6 s stun keeps it, >1 s breaks
    fresh(); T.place(foe, 5, 0); A.castSkill(p, 3, 1, 0, 1); T.run(1, () => keep()); p.stunT = 0.6; T.run(0.8, () => keep()); o.shortCC = !!p.link; p.stunT = 1.5; T.run(1.3, () => { keep(); p.stunT = Math.max(p.stunT, 0.5); }); o.longCC = !p.link;
    // target dies
    T.run(1, () => keep()); p.stunT = 0; fresh(); T.place(foe, 5, 0); A.castSkill(p, 3, 1, 0, 1); T.run(1, () => keep()); const had3 = !!p.link; foe.hp = 1; T.run(0.5, () => { p.hp = p.maxhp; p.mp = p.maxmp; }); o.deathBreak = had3 && !p.link;
    return o;
  });
  const bad = [];
  if (!r.linked || r.sl < 1 || !r.cdHeld) bad.push('link start ' + JSON.stringify({ l: r.linked, sl: r.sl, cdHeld: r.cdHeld }));
  const [p3, p5, p8, p10] = r.pull; if (!(p3 < 0.002 && p5 > 0.05 && p8 > p5 * 2 && p10 > p8 * 1.3)) bad.push('spring ' + JSON.stringify(r.pull));
  if (!r.persist || r.sl40 < 5) bad.push('no persistence/stacks ' + JSON.stringify({ persist: r.persist, sl: r.sl40 }));
  if (!(r.heal >= 0.008 && r.heal < 0.08)) bad.push('heal/s ' + r.heal); if (r.dmg3 > r.heal * 0 + 150) bad.push('link damage not tiny ' + r.dmg3);
  if (!r.distBreak || !r.cdFull) bad.push('distance break / cd ' + JSON.stringify({ d: r.distBreak, cd: r.cdFull })); if (!r.upkeepBreak) bad.push('upkeep break'); if (!r.recast) bad.push('recast');
  if (!r.shortCC || !r.longCC) bad.push('CC rule ' + JSON.stringify({ s: r.shortCC, l: r.longCC })); if (!r.deathBreak) bad.push('death break');
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : `spring pull/tick ${r.pull.join('/')} @3/5/8/10, still linked after 40 s, ends on distance/upkeep/recast/CC>1s/death, cd 100 starts at release, heal ${f(r.heal * 100, 1)}%/s` };
}
/** Base AP is 0 with no growth for every hero (like LoL); only items add AP. */
async function harinApZero(page) {
  const r = await page.evaluate(async () => {
    const A = __aos, o = { base: {} };
    for (const k of Object.keys(A.HERO_DEFS)) o.base[k] = [A.HERO_DEFS[k].base.ap, A.HERO_DEFS[k].base.apg];
    const G = await T.start({ blue: [{ def: 'harin', player: true }], red: [{ def: 'vanguard' }], diff: 1, auto: false }, 1); const p = G.player;
    o.l1 = p.ap; p.level = 12; A.recalc(p); o.l12 = p.ap; p.inv = ['sage']; A.recalc(p); o.item = p.ap; p.inv = ['dshield', 'bArm', 'heart', 'herbal', 'l_guardrune', 'hide']; A.recalc(p); o.full = p.ap;
    o.build = A.HERO_DEFS.harin.build.every((id) => !!A.ITEM[id]);
    return o;
  });
  const bad = Object.entries(r.base).filter(([, v]) => v[0] !== 0 || v[1] !== 0).map(([k]) => k);
  const ok = bad.length === 0 && r.l1 === 0 && r.l12 === 0 && r.item === 44 && r.full > 0 && r.build;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'base AP 0 / growth 0 for all heroes; level 12 harin AP 0; items still add AP' : 'AP rule broken ' + bad.join(',') };
}
/** Bot harin: uses Q/W/E in the lane vs minions (clear / last-hit / sustain) and the full kit on a champion. */
async function harinBotKit(page, { seeds }) {
  await hkEnsure(page);
  const lane = [], fight = [];
  for (let s = 1; s <= Math.min(seeds, 2); s++) {
    lane.push(await page.evaluate(async (s) => {
      const G = await T.start({ blue: [{ def: 'harin' }], red: [{ def: 'vanguard', player: true }], diff: 2, auto: false }, s);
      const bot = T.hero(G, 'harin'), p = G.player; T.lvl(bot, 6); bot.hp = bot.maxhp * 0.6; bot.hp0 = 1;
      const used = [0, 0, 0, 0], prev = bot.cd.slice();
      T.run(110, () => { T.place(p, 44, 0); p.in.mx = p.in.mz = 0; p.in.atk = false; p.hp = p.maxhp; bot.mp = Math.max(bot.mp, bot.maxmp * 0.6);
        for (let i = 0; i < 4; i++) { if (bot.cd[i] > prev[i] + 0.5) used[i]++; prev[i] = bot.cd[i]; } });
      return { s, used, cs: bot.cs };
    }, s));
    fight.push(await page.evaluate(async (s) => {
      const G = await T.start({ blue: [{ def: 'harin' }], red: [{ def: 'vanguard', player: true }], diff: 2, auto: false }, s + 20);
      const bot = T.hero(G, 'harin'), p = G.player; T.lvl(bot, 9); T.lvl(p, 4); T.place(bot, -2, 0); T.place(p, 6, 0);
      const used = [0, 0, 0, 0], prev = bot.cd.slice(); let mx = 0, linked = 0, att = 0;
      T.run(40, () => { p.hp = p.maxhp; p.mp = p.maxmp; p.in.mx = p.in.mz = 0; p.in.atk = false; bot.hp = bot.maxhp; if (bot.mp < bot.maxmp * 0.5) bot.mp = bot.maxmp; if (bot.bot.state !== 'lane') bot.bot.state = 'lane';
        for (let i = 0; i < 4; i++) { if (bot.cd[i] > prev[i] + 0.5) used[i]++; prev[i] = bot.cd[i]; }
        mx = Math.max(mx, p.sl); if (bot.link) linked++; if (bot.att) att++; });
      return { s, used, mx, linked, att };
    }, s));
  }
  const okL = (r) => r.used[0] + r.used[1] + r.used[2] >= 2, okF = (r) => r.used[0] > 0 && r.used[1] > 0 && r.used[2] > 0 && r.mx >= 4;
  const nl = lane.filter(okL).length, nf = fight.filter(okF).length;
  return { pass: nl === lane.length && nf === fight.length, info: [...lane.map((r) => 'lane ' + JSON.stringify(r)), ...fight.map((r) => 'fight ' + JSON.stringify(r))], summary: `${nl}/${lane.length} lane runs cast >=2 of Q/W/E on minions; ${nf}/${fight.length} fight runs used Q+W+E and reached >=4 stacks` };
}
/** 하린 봇이 상대 점액 중첩을 쌓아 둔 유리한 상황에서는 스킬 쿨타임 동안에도 붙어서 평타로 중첩을 유지하며 싸움을 이어간다 (뒤로 빠져 대기 X). */
async function harinGripFight(page, { seeds }) {
  await combatLib(page);
  const rows = [];
  for (const foeDef of ['vanguard', 'beta']) for (let s = 1; s <= Math.min(seeds, 3); s++) {
    const r = await page.evaluate(async ([foeDef, s]) => {
      const G = await T.start({ blue: [{ def: 'harin' }], red: [{ def: foeDef }], diff: 2, auto: true }, s + 40);
      const bot = T.hero(G, 'harin'), foe = T.foeOf(G, bot); T.lvl(bot, 7); T.lvl(foe, 7);
      T.run(20, () => {});                                    // 라인 정리
      T.place(bot, -2, 0); T.place(foe, 2, 0); bot.cd = [7, 7, 7, 7]; bot.cdMax = [7, 7, 7, 7]; bot.mp = bot.maxmp; bot.hp = bot.maxhp * 0.75;
      foe.sl = 12; foe.slSrc = bot; foe.slT = G.t; foe.hp = foe.maxhp * 0.7;
      let eng = 0, n = 0, dsum = 0, hits = 0, prevHp = foe.hp, slMin = 99, wait = 0;
      T.run(6, () => { n++; if (bot.bot.goal === 'trade' || bot.bot.goal === 'fight') eng++; dsum += Math.hypot(bot.x - foe.x, bot.z - foe.z);
        slMin = Math.min(slMin, foe.sl); if (bot.bot.goal === 'farm' || bot.bot.goal === 'retreat') wait++;
        foe.hp = Math.min(foe.maxhp * 0.7, Math.max(foe.hp, foe.maxhp * 0.3)); if (bot.hp < bot.maxhp * 0.55) bot.hp = bot.maxhp * 0.55; });
      return { foeDef, s, eng: +(eng / n).toFixed(2), dist: +(dsum / n).toFixed(1), sl: foe.sl, slMin, wait: +(wait / n).toFixed(2) };
    }, [foeDef, s]);
    rows.push(r);
  }
  const okR = (r) => r.eng >= 0.7 && r.dist <= 4.8 && r.sl >= 10;
  const n = rows.filter(okR).length;
  return { pass: n >= rows.length - 1, info: rows.map((r) => JSON.stringify(r)), summary: `${n}/${rows.length} runs kept fighting (engaged>=70%, dist<=4.8, stacks kept>=10) while all skills were on cooldown` };
}

/** A bot opponent at 5 stacks never casts a movement skill; at 0 stacks its peel dash is used. */
async function harinGateObeyed(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const run = async (stacks, seed) => {
      const G = await T.start({ blue: [{ def: 'harin', player: true }], red: [{ def: 'vanguard' }], diff: 2, auto: false }, seed);
      const h = G.player, b = T.hero(G, 'vanguard'); T.lvl(b, 6); T.lvl(h, 6); T.place(h, 0, 0); T.place(b, 2.2, 0); let casts = 0, prev = b.cd[2];
      T.run(10, () => { h.hp = h.maxhp; h.mp = h.maxmp; h.in.atk = true; h.in.prefer = b; b.hp = Math.max(b.hp, b.maxhp * 0.6);
        if (stacks) { b.sl = stacks; b.slSrc = h; b.slT = G.t; } if (b.cd[2] > prev + 0.5) casts++; prev = b.cd[2]; });
      return casts;
    };
    return { gated: (await run(25, 3)) + (await run(25, 4)), free: (await run(0, 3)) + (await run(0, 4)) };
  });
  const ok = r.gated === 0 && r.free >= 1;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? `bot vanguard cast its dash ${r.free}x unlocked, 0x at 25 stacks` : 'gate not obeyed ' + JSON.stringify(r) };
}
SCENARIOS.push(
  { name: 'harin-slime-stacks', fn: harinSlimeStacks },
  { name: 'harin-grip-fight', fn: harinGripFight },
  { name: 'harin-max-stack-gate-regen', fn: harinMaxStack },
  { name: 'harin-slow-regen', fn: harinSlowRegen },
  { name: 'harin-q-pull', fn: harinQPull },
  { name: 'harin-w-attach', fn: harinWAttach },
  { name: 'harin-e-swamp', fn: harinESwamp },
  { name: 'harin-r-link', fn: harinRLink },
  { name: 'harin-ap-zero', fn: harinApZero },
  { name: 'harin-bot-kit', fn: harinBotKit },
  { name: 'harin-gate-obeyed', fn: harinGateObeyed },
);
// ==== /harin kit scenarios ====

/* ------------------------------ bench ------------------------------ */
/** N auto games per melee bot (alternating sides) vs the vanguard bot; prints W/D/L, CS and K/D. */
async function bench(page, N, D) {
  for (const mel of MELEE) {
    const agg = { w: 0, l: 0, draw: 0, cs: [0, 0], k: [0, 0], dth: [0, 0], lv: [0, 0], t: 0 };
    for (let i = 0; i < N; i++) {
      const r = await page.evaluate(async ([mel, side, D, seed]) => {
        const cfg = side === 0 ? { blue: [{ def: mel }], red: [{ def: 'vanguard' }] } : { blue: [{ def: 'vanguard' }], red: [{ def: mel }] };
        const G = await T.start({ ...cfg, diff: D, auto: true }, seed);
        for (let t = 0; t < 1500 && !G.over; t++) T.run(1);
        const m = G.heroes.find((h) => h.defKey === mel), v = G.heroes.find((h) => h.defKey === 'vanguard');
        return { win: G.over ? G.winner === m.team : null, t: G.t, m: [m.cs, m.kills, m.deaths, m.level], v: [v.cs, v.kills, v.deaths, v.level] };
      }, [mel, i % 2, D, 1000 + i]);
      if (r.win === null) agg.draw++; else if (r.win) agg.w++; else agg.l++;
      agg.cs[0] += r.m[0]; agg.cs[1] += r.v[0]; agg.k[0] += r.m[1]; agg.k[1] += r.v[1]; agg.dth[0] += r.m[2]; agg.dth[1] += r.v[2]; agg.lv[0] += r.m[3]; agg.lv[1] += r.v[3]; agg.t += r.t;
      if (VERBOSE) console.log(`  game ${i} ${mel} ${i % 2 ? 'red' : 'blue'}: ${r.win === null ? 'draw' : r.win ? 'W' : 'L'} t=${f(r.t, 0)}`);
    }
    const a = (v) => f(v / N, 1);
    console.log(`${mel} vs vanguard d${D}: W ${agg.w} / D ${agg.draw} / L ${agg.l} (of ${N}) | avg CS ${a(agg.cs[0])} vs ${a(agg.cs[1])} | K/D ${mel} ${agg.k[0]}/${agg.dth[0]}  vanguard ${agg.k[1]}/${agg.dth[1]} | avg lv ${a(agg.lv[0])} vs ${a(agg.lv[1])} | avg t ${f(agg.t / N, 0)}s`);
  }
}

// ==== control scenarios ====
// Human-player basic-attack targeting (hold-to-chase, last-hit preference, joystick override, tap lock).
const CTRL_SETUP = `window.CT = async (s) => {
  const G = await T.start({ blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }], diff: 1, auto: false }, s);
  const p = G.player, bot = T.hero(G, 'beta');
  T.place(p, 0, 0); p.rank = [1, 1, 1, 1];
  return { G, p, bot };
};`;
async function ctrlChaseAndAttack(page, { seeds }) {
  await page.evaluate(CTRL_SETUP);
  const rows = [];
  for (let s = 1; s <= Math.min(seeds, 3); s++) rows.push(await page.evaluate(async (s) => {
    const { G, p, bot } = await CT(s);
    T.place(bot, p.range + 3.5, 0); const bx = bot.x, d0 = bx - p.x;
    const hp0 = bot.hp; let firstHit = -1, t = 0;
    T.run(8, () => { T.drive(p, { atk: true }); T.place(bot, bx, 0); if (bot.hp < hp0 && firstHit < 0) firstHit = t; t++; });
    const chased = p.x > 0.5, hit = bot.hp < hp0;
    // release: stop chasing
    T.place(bot, p.x + p.range + 4, 0); const x1 = p.x; const bx2 = bot.x;
    T.run(1.5, () => { T.drive(p, { atk: false }); T.place(bot, bx2, 0); });
    const stoppedOnRelease = Math.abs(p.x - x1) < 0.05;
    // joystick override: strong push away while attack held -> moves away, no chasing
    T.place(bot, p.x + p.range + 3, 0); const x2 = p.x, bx3 = bot.x;
    T.run(1.5, () => { T.drive(p, { atk: true, mx: -1 }); T.place(bot, bx3, 0); });
    const overridden = p.x < x2 - 2;
    return { chased, hit, d0, stoppedOnRelease, overridden, firstHitT: firstHit / 30 };
  }, s));
  const bad = rows.filter((r) => !(r.chased && r.hit && r.stoppedOnRelease && r.overridden));
  return { pass: bad.length === 0, info: rows.map((r) => JSON.stringify(r)), summary: `${rows.length - bad.length}/${rows.length} seeds chase+attack, stop on release, joystick overrides` };
}
async function ctrlLastHitMinion(page, { seeds }) {
  await page.evaluate(CTRL_SETUP);
  const rows = [];
  for (let s = 1; s <= Math.min(seeds, 3); s++) rows.push(await page.evaluate(async (s) => {
    const { G, p, bot } = await CT(s);
    T.place(bot, 40, 0);                                   // keep the enemy hero far away
    let t = 0; while (t++ < 3000 && G.units.filter((u) => u.type === 'minion' && u.team !== p.team && !u.dead).length < 2) { T.run(0.2); }
    const ms = G.units.filter((u) => u.type === 'minion' && u.team !== p.team && !u.dead).slice(0, 2);
    if (ms.length < 2) return { skipped: true };
    const [full, weak] = ms; T.place(p, 0, 0); weak.hp = 1; full.hp = full.maxhp; const fh = full.hp;
    const pos = [[2.5, 0], [4, 0.5]];
    let weakDeadFirst = false;
    T.run(1.2, () => { T.drive(p, { atk: true }); T.place(full, 2.5, 0); T.place(weak, 4, 0.5); weak.hp = weak.dead ? 0 : 1; full.dead || (full.hp = Math.min(full.hp, full.maxhp));
      for (const m of ms) { m.vx = m.vz = 0; m.atkCd = 9; } });
    return { weakDead: weak.dead, fullHurt: full.dead || full.hp < fh };
  }, s));
  const ran = rows.filter((r) => !r.skipped), bad = ran.filter((r) => !(r.weakDead && !r.fullHurt));
  return { pass: ran.length > 0 && bad.length === 0, info: rows.map((r) => JSON.stringify(r)), summary: `${ran.length - bad.length}/${ran.length} seeds last-hit the near-dead minion before the healthy nearer one` };
}
async function ctrlTapLock(page, { seeds }) {
  await page.evaluate(CTRL_SETUP);
  const r = await page.evaluate(async () => {
    const { G, p, bot } = await CT(1);
    T.place(bot, 4, 0); bot.hp = bot.maxhp;
    // a second enemy (the lock target) hero-priority is lowest hp; lock the healthier one via h.lock
    let t = 0; while (t++ < 3000 && G.units.filter((u) => u.type === 'minion' && u.team !== p.team && !u.dead).length < 1) T.run(0.2);
    const m = G.units.find((u) => u.type === 'minion' && u.team !== p.team && !u.dead); if (!m) return { skipped: true };
    p.lock = m; T.place(p, 0, 0); T.place(m, 3, 0); m.hp = m.maxhp; T.place(bot, 4, 1); const hp0 = bot.hp, m0 = m.hp;
    T.run(1, () => { T.drive(p, { atk: true }); T.place(m, 3, 0); T.place(bot, 4, 1); m.vx = m.vz = 0; m.atkCd = 9; bot.atkCd = 9; });
    const lockedHit = m.hp < m0 && bot.hp >= hp0;
    p.lock = null; m.hp = m.maxhp; T.run(1, () => { T.drive(p, { atk: true }); T.place(m, 3, 0); T.place(bot, 4, 1); bot.atkCd = 9; m.atkCd = 9; });
    const unlockedHeroFirst = bot.hp < hp0;
    // lock persists out of range -> dropped past range+6
    p.lock = m; T.place(m, p.x + p.range + 8, 0); T.run(0.1, () => T.drive(p, { atk: false })); const dropped = p.lock === null;
    return { lockedHit, unlockedHeroFirst, dropped };
  });
  return { pass: !r.skipped && r.lockedHit && r.unlockedHeroFirst && r.dropped, info: [JSON.stringify(r)], summary: 'tap-lock beats hero priority, unlocked prefers hero, lock drops out of sight' };
}
SCENARIOS.push(
  { name: 'damage-types', fn: damageTypes },
  { name: 'ctrl-attack-chase', fn: ctrlChaseAndAttack },
  { name: 'ctrl-last-hit-minion', fn: ctrlLastHitMinion },
  { name: 'ctrl-tap-lock', fn: ctrlTapLock },
);

/* ------------------------------ map: 3 lanes (top/mid/bottom) + river + jungle + per-lane structure chains ------------------------------ */
/** per-lane chain gating: t1 -> t2 -> t3 -> inhibitor in each of the 3 lanes; the twins open after ANY lane's inhibitor fell, the nexus after both twins; inhibitor respawn keeps it open */
async function mapTowerGating(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start(MAPCFG_, 1), A = __aos, out = { lanes: [] }, foe = G.heroes[0];
    const kill = (s) => { A.damage(foe, s, 1e7); };
    out.counts = [G.chains[1].length, G.towers[1].length, G.inhibs[1].length, G.chain[1].length];
    G.chains[1].forEach((ch, li) => {
      const prot = () => ch.map((s) => (s.protected ? 1 : 0)).join(''), o = { li };
      o.init = prot(); const hp0 = ch[1].hp; A.damage(foe, ch[1], 1e6); o.protectedTakesNoDamage = ch[1].hp === hp0 && !ch[1].dead;
      kill(ch[0]); o.t1 = prot(); kill(ch[1]); o.t2 = prot(); kill(ch[2]); o.t3 = prot(); kill(ch[3]); o.inhib = prot(); o.inhibDead = ch[3].dead;
      o.pos = ch.slice(0, 4).map((s) => A.Lane.projectToLane(s).li === li && Math.abs(A.Lane.projectToLane(s).off) < 0.01).every(Boolean);   // on its own lane's center line
      out.lanes.push(o);
    });
    const ch = G.chains[1][1]; kill(ch[4]); out.afterTwinA = ch.map((s) => (s.protected ? 1 : 0)).join(''); kill(ch[5]); out.afterTwinB = ch.map((s) => (s.protected ? 1 : 0)).join('');
    out.tiers = ch.map((s) => s.maxhp + '/' + s.dmg).join(' ');
    const ih = G.inhibs[1][0]; G.t = ih.respawnAt + 0.1; __aos.update(1 / 30); out.inhibBack = !ih.dead; out.afterRespawn = G.chains[1][0].map((s) => (s.protected ? 1 : 0)).join('');
    return out;
  });
  const L = r.lanes, pass = r.counts.join() === '3,11,3,15' && L[0].init === '0111111' && L[1].init === '0111001' && L[2].init === '0111001' && L.every((o) => o.protectedTakesNoDamage && o.inhibDead && o.pos)
    && L[0].t1 === '0011111' && L[0].t2 === '0001111' && L[0].t3 === '0000111' && L[0].inhib === '0000001' && L[1].t1 === '0011001' && L[1].t2 === '0001001' && L[1].t3 === '0000001' && L[2].t3 === '0000001'
    && r.afterTwinA === '0000001' && r.afterTwinB === '0000000' && r.inhibBack && r.afterRespawn === '0000000';
  return { pass, info: [JSON.stringify(r)], summary: 'per-lane chain t1>t2>t3>inhib gating in top/mid/bottom (hp/dmg ' + r.tiers + '), twins open after any inhib, nexus after twins, inhib respawn keeps chain open' };
}
/** destroying a lane's enemy inhibitor adds a super minion to OUR wave in that lane only until it respawns (INHIB_RESPAWN) */
async function mapInhibSuper(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start(MAPCFG_, 2), A = __aos, LI = 2, ih = G.inhibs[1][LI], supers = new Set(), seenAt = [];
    for (const h of G.heroes) { h.dead = true; h.respawn = 1e9; }
    for (const s of G.chain[1]) if (s.type !== 'inhib') s.hp = s.maxhp = 1e9;   // keep the base standing while unopposed minions march in
    const watch = () => { for (const u of G.units) if (u.type === 'minion' && u.kind === 'super' && !supers.has(u.id)) { supers.add(u.id); seenAt.push({ t: +G.t.toFixed(0), team: u.team, li: u.li }); } };
    T.run(60, watch); const before = supers.size;
    ih.protected = false; A.damage(G.heroes[0], ih, 1e7); const tDead = G.t, respawnAt = ih.respawnAt;
    T.run(120, watch); const during = supers.size, only = seenAt.every((x) => x.team === 0 && x.li === LI);
    const sm = G.units.find((u) => u.kind === 'super');
    T.run(respawnAt - G.t + 10); const back = !ih.dead;
    watch(); const n0 = supers.size; T.run(70, watch);
    return { before, during, only, respawnIn: +(respawnAt - tDead).toFixed(0), back, afterRespawn: supers.size - n0, superHp: sm ? Math.round(sm.maxhp) : null };
  });
  return { pass: r.before === 0 && r.during >= 3 && r.only && r.respawnIn === 240 && r.back && r.afterRespawn === 0, info: [JSON.stringify(r)], summary: `super minions only in the lane whose enemy inhibitor is down (${r.during} spawned, respawn ${r.respawnIn}s, none after)` };
}
/** every lane spawns a wave on the same cycle and its minions walk that lane's polyline to the enemy base; top lane reads up-left, bottom lane down-right on screen */
async function mapMinionsFollowLane(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start(MAPCFG_, 3), A = __aos, L = A.Lane;
    for (const h of G.heroes) { h.dead = true; h.respawn = 1e9; }
    for (const s of [...G.chain[0], ...G.chain[1]]) s.protected = true;   // nobody fights: all minions untargetable, they just walk their lane
    const view = (li, t) => { const a = L.laneAt(t, li); return A.worldToView(a.x, a.z).map((v) => +v.toFixed(1)); };
    const out = { screen: [0, 1, 2].map((li) => [view(li, 0), view(li, 0.5), view(li, 1)]), maxOff: [0, 0, 0], maxProg: [[0, 0], [0, 0], [0, 0]], first: [null, null, null], n: [0, 0, 0] }, seen = new Set();
    T.run(110, () => { for (const u of G.units) if (u.type === 'minion' && !u.dead) {
      u.invis = true; const p = L.projectToLane(u, u.li); out.maxOff[u.li] = Math.max(out.maxOff[u.li], Math.abs(p.off)); const pr = L.laneProgress(u.team, u, u.li); if (pr > out.maxProg[u.li][u.team]) out.maxProg[u.li][u.team] = pr;
      if (!seen.has(u.id)) { seen.add(u.id); out.n[u.li]++; if (out.first[u.li] === null) out.first[u.li] = +G.t.toFixed(1); }
    } });
    out.maxOff = out.maxOff.map((v) => +v.toFixed(2)); out.maxProg = out.maxProg.map((a) => a.map((v) => +v.toFixed(2)));
    return out;
  });
  const sc = r.screen, midDiag = sc[1][0][0] < 0 && sc[1][0][1] > 0 && sc[1][2][0] > 0 && sc[1][2][1] < 0, topUp = sc[0][1][0] < -20 && sc[0][1][1] < -20, botDown = sc[2][1][0] > 20 && sc[2][1][1] > 20;   // blue base lower-left, red upper-right (screen y grows downward)
  const pass = midDiag && topUp && botDown && r.maxOff.every((v) => v < 4.5) && r.maxProg.every((a) => a[0] > 0.9 && a[1] > 0.9) && r.n.every((n) => n >= 12) && Math.max(...r.first) - Math.min(...r.first) < 1;
  return { pass, info: [JSON.stringify(r)], summary: `3 lanes spawn waves together (first at ${r.first.join('/')}s, ${r.n.join('/')} minions each) and follow their own polyline (maxOff ${r.maxOff.join('/')}), reaching the enemy end in every lane` };
}
/** jungle camps: start dead, spawn on schedule, give gold/xp, respawn after their timer, buffs, aggro + leash */
async function mapJungleCamps(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }], diff: 1, auto: false }, 4), A = __aos, p = G.player, out = {};
    const bot = G.heroes.find((h) => h !== p); bot.dead = true; bot.respawn = 1e9;
    out.n = G.camps.length; out.kinds = G.camps.reduce((o, c) => { o[c.kind] = (o[c.kind] || 0) + 1; return o; }, {});
    out.aliveAt0 = G.camps.filter((c) => c.alive).length;
    T.run(130, () => { T.drive(p, { atk: false }); });
    out.aliveAt130 = G.camps.filter((c) => c.alive).length;
    const slime = G.camps.find((c) => c.kind === 'slime' && c.side < 0 && c.lane < 0), mana = G.camps.find((c) => c.kind === 'mana' && c.side < 0), boss = G.camps.find((c) => c.kind === 'boss' && c.lane < 0);
    out.sizes = [slime.members.length, mana.members.length, boss.members.length];
    // aggro: hit one slime -> camp chases the hero; leash: teleport far away -> monsters walk home and heal
    T.place(p, slime.x + 4, slime.z); A.damage(p, slime.members[0], 10);
    T.run(1.5, () => { p.hp = p.maxhp; T.drive(p, { atk: false }); });
    out.aggro = slime.members.filter((m) => Math.hypot(m.x - m.hx, m.z - m.hz) > 0.5).length >= 2;
    T.place(p, slime.x + 30, slime.z + 10); T.run(10, () => { T.drive(p, { atk: false }); });
    out.leashHome = slime.members.every((m) => Math.hypot(m.x - m.hx, m.z - m.hz) < 0.6 && m.hp >= m.maxhp * 0.9);
    T.place(p, slime.x + 4, slime.z);
    const g0 = p.gold, xp0 = p.xp + p.level * 1000, expect = slime.members.reduce((a, m) => a + m.gold, 0);
    for (const m of slime.members) A.damage(p, m, 1e6);
    out.gold = Math.round(p.gold - g0); out.expectGold = expect; out.xpGain = p.xp + p.level * 1000 > xp0; out.campDead = !slime.alive; out.timer = +(slime.respawnAt - G.t).toFixed(0);
    T.run(slime.respawnAt - G.t + 0.5, () => { T.drive(p, { atk: false }); p.hp = p.maxhp; });
    out.respawned = slime.alive && slime.members.every((m) => !m.dead && m.hp === m.maxhp);
    for (const m of mana.members) A.damage(p, m, 1e6);
    out.manaBuff = p.bfMana > G.t; out.noPowerBuff = !(p.bfPow > G.t);
    const g1 = p.gold; for (const m of boss.members) A.damage(p, m, 1e6); out.bossGold = Math.round(p.gold - g1); out.bossBuff = p.bfPow > G.t && p.bfMana > G.t;
    T.place(p, -30, -30); T.run(0.2, () => T.drive(p, { atk: false })); out.jungleFree = Math.abs(p.x + 30) < 0.5 && Math.abs(p.z + 30) < 0.5;
    T.place(p, -60, -60); T.run(0.2, () => T.drive(p, { atk: false })); out.clamped = Math.abs(p.x) + Math.abs(p.z) <= 90;
    return out;
  });
  const pass = r.n === 14 && r.aliveAt0 === 0 && r.aliveAt130 === 14 && r.sizes.join() === '3,3,1' && r.aggro && r.leashHome && r.gold >= r.expectGold && r.xpGain && r.campDead && r.timer === 75 && r.respawned && r.manaBuff && r.noPowerBuff && r.bossBuff && r.bossGold >= 150 && r.jungleFree && r.clamped;
  return { pass, info: [JSON.stringify(r)], summary: `${r.n} camps ${JSON.stringify(r.kinds)}; reward ${r.gold}g, respawn ${r.timer}s, buffs, aggro/leash, free jungle movement` };
}
/** bots play full games on the new map at d1 and d2: the nexus must fall within 25 min of game time, no page errors */
async function mapFullGame(page) {
  const rows = [];
  for (const d of [1, 2]) for (const [a, b] of [['vanguard', 'beta'], ['harin', 'vanguard'], ['beta', 'harin']]) {
    const before = page.errors.length;
    const r = await page.evaluate(async ([a, b, d]) => {
      const G = await T.start({ blue: [{ def: a }], red: [{ def: b }], diff: d, auto: true, lanes: [0, 1, 2] }, 7 + d);
      T.run(1500);
      return { a, b, d, over: G.over, t: +G.t.toFixed(0), winner: G.winner, nexusDead: G.nexus.some((n) => n.dead), towersDown: G.towers.map((t) => t.filter((x) => x.dead).length) };
    }, [a, b, d]);
    r.errors = page.errors.length - before; rows.push(r);
  }
  const bad = rows.filter((r) => !(r.over && r.nexusDead && r.t <= 1500 && r.errors === 0));
  return { pass: bad.length === 0, info: rows.map((r) => JSON.stringify(r)), summary: `${rows.length - bad.length}/${rows.length} bot games ended with a destroyed nexus within 25 min and no page errors (` + rows.map((r) => `d${r.d} ${r.a}-${r.b} ${r.t}s`).join(', ') + ')' };
}
/** minimap canvas shows the 3 lanes, the river, base fountains, towers and camps */
async function mapMinimap(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true, lanes: [0, 1, 2] }, 8), A = __aos;
    T.run(130); A.drawMini();
    const c = document.getElementById('mini'), g = c.getContext('2d'), W = c.width, px = (x, y) => Array.from(g.getImageData(Math.round(x), Math.round(y), 1, 1).data);
    const k = (W / 2 - 5) / (90 * Math.SQRT1_2);
    const at = (x, z) => { const [vx, vy] = A.worldToView(x, z); return px(W / 2 + vx * k, W / 2 + vy * k); }, tan = (c) => c[0] > 140 && c[1] > 130 && c[2] < 190 && c[2] > 90;
    /* mid-road samples away from hero dots (they have rings) and towers: >= 60% of the clear ones must be road colour */
    const midPts = Array.from({ length: 50 }, (_, k) => [(k - 25) * 2.5 + 1.2, k % 2 ? 3 : -3]).filter(([x, z]) => ![...G.heroes, ...G.chains.flat(2)].some((u) => u && !u.dead && Math.hypot(u.x - x, u.z - z) < (u.type === 'hero' ? 7 : 5)));
    const cp = G.camps.find((q) => q.kind === 'boss' && q.lane > 0), lp = (li, t) => { const a = A.Lane.laneAt(t, li); return at(a.x, a.z); };
    const water = (c) => c[2] > c[0] + 60 && c[2] > 150;
    return { square: c.width === c.height, midTan: midPts.filter(([x, z]) => tan(at(x, z))).length, midN: midPts.length, topTan: [0.2, 0.35, 0.65, 0.8].filter((t) => tan(lp(0, t))).length, botTan: [0.2, 0.35, 0.65, 0.8].filter((t) => tan(lp(2, t))).length,
      river: [[0, 18], [0, -18], [1, 50], [-1, -50]].filter(([x, z]) => water(at(x, z))).length, jungle: at(-23, -22), camp: at(cp.x, cp.z), blueTower: at(-22, 0), redTower: at(22, 0), bossAlive: cp.alive };
  });
  const pass = r.square && r.midN >= 8 && r.midTan >= 0.6 * r.midN && r.topTan >= 3 && r.botTan >= 3 && r.river >= 3 && r.jungle[1] > r.jungle[0] && r.jungle[1] > r.jungle[2] && r.blueTower[2] > r.blueTower[0] + 60 && r.redTower[0] > r.redTower[2] + 60 && r.camp[3] > 200 && r.bossAlive;
  return { pass, info: [JSON.stringify(r)], summary: 'minimap: square canvas, 3 lanes (tan), river (blue) crossing them, jungle (green), blue/red towers, camp dot' };
}
/** in-page helper: fraction of (alive, sampled) time each hero spends near its own lane / standing inside another lane's band (away from the bases) */
const LANE_WATCH = `window.laneWatch = (li) => {
  const G = __aos.G, L = __aos.Lane, rec = G.heroes.map(() => ({ n: 0, own: 0, other: 0 }));
  return { rec, tick(i) { if (i % 15) return; G.heroes.forEach((h, k) => { if (h.dead) return; const r = rec[k], mine = L.projectToLane(h, h.li);
    if (Math.hypot(Math.abs(h.x) - 58, h.z) < 24) return; r.n++; if (mine.d < 16) r.own++;
    for (let o = 0; o < 3; o++) if (o !== h.li && L.projectToLane(h, o).d < 8.2 && mine.d > 12) { r.other++; break; } }); },
    sum() { return rec.map((r) => ({ own: +(r.own / Math.max(1, r.n)).toFixed(2), other: +(r.other / Math.max(1, r.n)).toFixed(2) })); } };
};`;
/** team lane assignment: 1v1 = same lane (player choice), 2v2+ = allies on different lanes, the other team mirrors the pairs */
async function laneAssign(page) {
  const r = await page.evaluate(async () => {
    const lis = async (cfg) => { const G = await T.start({ diff: 1, ...cfg }, 1); return [G.heroes.filter((h) => h.team === 0).map((h) => h.li).join(''), G.heroes.filter((h) => h.team === 1).map((h) => h.li).join('')]; };
    const o = {};
    o.d11 = await lis({ blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }], auto: false });                       // default = mid
    o.top = await lis({ blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }], auto: false, lane: 0 });
    o.bot = await lis({ blue: [{ def: 'vanguard', player: true }], red: [{ def: 'beta' }], auto: false, lane: 2 });
    o.v2 = await lis({ blue: [{ def: 'vanguard', player: true }, { def: 'harin' }], red: [{ def: 'beta' }, { def: 'vanguard' }], auto: false, lane: 2 });
    o.v3 = await lis({ blue: [{ def: 'vanguard', player: true }, { def: 'harin' }, { def: 'beta' }], red: [{ def: 'beta' }, { def: 'vanguard' }, { def: 'harin' }], auto: false });
    o.auto3 = await lis({ blue: [{ def: 'vanguard' }, { def: 'harin' }, { def: 'beta' }], red: [{ def: 'beta' }, { def: 'vanguard' }, { def: 'harin' }], auto: true });
    o.explicit = await lis({ blue: [{ def: 'vanguard', lane: 0 }, { def: 'harin', lane: 2 }], red: [{ def: 'beta', lane: 0 }, { def: 'vanguard', lane: 2 }], auto: true });
    return o;
  });
  const same = (x, y) => x.join('/') === y;
  const pass = same(r.d11, '1/1') && same(r.top, '0/0') && same(r.bot, '2/2') && same(r.v2, '21/21') && same(r.v3, '102/102') && same(r.auto3, '102/102') && same(r.explicit, '02/02');
  return { pass, info: [JSON.stringify(r)], summary: `lane assignment: 1v1 same lane (default mid, chosen top/bottom), 2v2 ${r.v2.join(' vs ')}, 3v3 ${r.v3.join(' vs ')} (distinct lanes per team, enemy mirrors)` };
}
/** bot 1v1 in each lane: the game ends with a destroyed nexus, both heroes stay in their lane's area and not in the other lanes, no page errors */
async function laneBots1v1(page) {
  await page.evaluate(LANE_WATCH);
  const rows = [];
  for (const [li, a, b] of [[0, 'vanguard', 'beta'], [1, 'harin', 'vanguard'], [2, 'beta', 'harin']]) {
    const before = page.errors.length;
    const r = await page.evaluate(async ([li, a, b]) => {
      const G = await T.start({ blue: [{ def: a, lane: li }], red: [{ def: b, lane: li }], diff: 1, auto: true, lanes: [0, 1, 2] }, 40 + li), W = laneWatch(li);
      T.run(1500, (G, i) => W.tick(i));
      return { li, a, b, over: G.over, t: Math.round(G.t), winner: G.winner, nexusDead: G.nexus.some((n) => n.dead), lane: W.sum(), laneTowers: G.chains.map((c) => c.map((ch) => ch.slice(0, 3).filter((s) => s.dead).length)) };
    }, [li, a, b]);
    r.errors = page.errors.length - before; rows.push(r);
  }
  const ok = (r) => r.over && r.nexusDead && r.t <= 1500 && r.errors === 0 && r.lane.every((x) => x.own >= 0.45 && x.other <= 0.2);
  const bad = rows.filter((r) => !ok(r));
  return { pass: bad.length === 0, info: rows.map((r) => JSON.stringify(r)), summary: `${rows.length - bad.length}/${rows.length} lane 1v1 bot games (top/mid/bottom) ended in a destroyed nexus; heroes stayed in their lane (own-lane time ` + rows.map((r) => r.lane.map((x) => x.own).join('/')).join(', ') + ')' };
}
/** 3v3 bots (auto): every hero works its own lane (allies split top/mid/bottom, the enemy mirrors), nobody wanders into other lanes, all 3 lanes see wave fights and tower damage */
async function laneBotsTeam(page) {
  await page.evaluate(LANE_WATCH);
  const before = page.errors.length;
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard' }, { def: 'harin' }, { def: 'beta' }], red: [{ def: 'beta' }, { def: 'vanguard' }, { def: 'harin' }], diff: 1, auto: true, lanes: [0, 1, 2] }, 33), W = laneWatch(0), cs0 = G.heroes.map((h) => h.cs);
    T.run(420, (G, i) => W.tick(i));
    return { li: G.heroes.map((h) => h.li).join(''), lane: W.sum(), cs: G.heroes.map((h, k) => h.cs - cs0[k]), t: Math.round(G.t), laneDmg: G.chains.map((c) => c.map((ch) => ch.slice(0, 3).reduce((a, s) => a + (s.maxhp - s.hp), 0)).map(Math.round)), deaths: G.heroes.map((h) => h.deaths) };
  });
  r.errors = page.errors.length - before;
  const ok = r.errors === 0 && r.li === '102102' && r.lane.every((x) => x.own >= 0.4 && x.other <= 0.25) && r.cs.every((c) => c >= 5);
  return { pass: ok, info: [JSON.stringify(r)], summary: `3v3 bots: lanes ${r.li}, own-lane time ` + r.lane.map((x) => x.own).join('/') + `, cs ${r.cs.join('/')}, ${r.errors} page errors` };
}
SCENARIOS.push({ name: 'lane-assign', fn: laneAssign }, { name: 'lane-bots-1v1', fn: laneBots1v1 }, { name: 'lane-bots-team', fn: laneBotsTeam });
SCENARIOS.push(
  { name: 'map-tower-gating', fn: mapTowerGating },
  { name: 'map-inhib-super', fn: mapInhibSuper },
  { name: 'map-minions-follow-lane', fn: mapMinionsFollowLane },
  { name: 'map-jungle-camps', fn: mapJungleCamps },
  { name: 'map-minimap', fn: mapMinimap },
  { name: 'map-full-game', fn: mapFullGame },
);

/* ------------------------------ bot AI: jungle / shop / siege / defend ------------------------------ */
/** The bot clears jungle camps when the lane is quiet (no wave, foe parked at its base) and clears the same camp again after it respawns. */
async function botClearsCamp(page, { seeds }) {
  await combatLib(page);
  const rows = [];
  for (const def of ['vanguard', 'beta', 'harin']) for (let s = 1; s <= Math.min(seeds, 2); s++) {
    rows.push(await page.evaluate(async ([def, s]) => {
      const G = await T.start({ blue: [{ def }], red: [{ def: def === 'beta' ? 'vanguard' : 'beta', player: true }], diff: 2, auto: false }, s);
      G.waveT = 1e9; const bot = T.hero(G, def), p = G.player; T.lvl(bot, 7); __aos.recalc(bot); bot.hp = bot.maxhp; bot.mp = bot.maxmp;
      const was = {}, clears = []; let minHp = 1;
      T.run(285, (G) => {
        T.place(p, 56, 0); T.drive(p, { atk: false });
        for (const c of G.camps) { if (was[c.id] && !c.alive) clears.push({ id: c.id, kind: c.kind, t: Math.round(G.t) }); was[c.id] = c.alive; }
        minHp = Math.min(minHp, bot.hp / bot.maxhp);
      });
      const per = {}; for (const c of clears) per[c.id] = (per[c.id] || 0) + 1;
      const gt = bot.bot.stats.goalT;
      return { def, s, clears: clears.length, again: Object.values(per).filter((n) => n >= 2).length, kinds: clears.map((c) => c.kind + '@' + c.t).join(','), deaths: bot.deaths, minHp: +minHp.toFixed(2), jg: Math.round((gt.jungle || 0) + (gt.buff || 0) + (gt.boss || 0)) };
    }, [def, s]));
  }
  const ok = (r) => r.clears >= 2 && r.again >= 1 && r.deaths === 0;
  const n = rows.filter(ok).length;
  return { pass: n === rows.length, info: rows.map((r) => `${r.def}#${r.s}: clears=${r.clears} (${r.kinds}) respawn-clears=${r.again} deaths=${r.deaths} minHp=${r.minHp} jungleSec=${r.jg}`), summary: `${n}/${rows.length} bots cleared camps and re-cleared a respawned one without dying` };
}
/** Rich bot in the lane: recalls (state retreat), arrives at the fountain (state base), spends its gold, then walks back out. */
async function botRecallsAndBuys(page, { seeds }) {
  await svEnsure(page);
  const rows = [];
  for (const def of ['vanguard', 'beta', 'harin']) for (let s = 1; s <= Math.min(seeds, 2); s++) {
    rows.push(await page.evaluate(async ([def, s]) => {
      const { G, bot, p, d } = await SV.make(def, s % 2, s);
      G.waveT = 1e9; T.place(bot, 12 * d * -1, 0); T.place(p, 40 * d, 0); bot.gold = 1500; bot.bot.lastRecall = -99;
      const worth = () => bot.inv.reduce((a, id) => a + __aos.ITEM[id].cost, 0), w0 = worth();
      let recall = false, base = false, back = null;
      T.run(60, (G) => { T.drive(p, { atk: false }); bot.hp = Math.max(bot.hp, bot.maxhp * 0.9); if (bot.recall) recall = true; if (bot.bot.state === 'base') base = true; if (base && back === null && bot.bot.state === 'lane') back = G.t; });
      return { def, s, recall, base, bought: worth() - w0, back };
    }, [def, s]));
  }
  const ok = (r) => r.recall && r.base && r.bought >= 500 && r.back !== null;
  const n = rows.filter(ok).length;
  return { pass: n === rows.length, info: rows.map((r) => JSON.stringify(r)), summary: `${n}/${rows.length} recalled, shopped (>=500 worth) and returned to the lane` };
}
/** Full bot games: heroes hit towers only with minion cover, towers fall in chain order, and they do not stand in tower fire without cover. */
async function botSiegesInOrder(page, { seeds }) {
  const rows = [];
  for (let s = 1; s <= Math.min(seeds, 2); s++) {
    rows.push(await page.evaluate(async (s) => {
      const G = await T.start({ blue: [{ def: s === 1 ? 'vanguard' : 'harin' }], red: [{ def: 'beta' }], diff: 2, auto: true, lanes: [0, 1, 2] }, 40 + s);
      const hs = G.heroes; let hits = 0, covered = 0, exposed = 0, ticks = 0, order = true; const fell = [[], []];
      const near = (team, q, r) => G.units.filter((u) => !u.dead && u.type === 'minion' && u.team === team && Math.hypot(u.x - q.x, u.z - q.z) < r).length;
      T.run(900, (G) => {
        for (const h of hs) {
          if (h.dead) continue; ticks++;
          const pr = h.in.prefer; if (h.in.atk && pr && pr.structure && pr.type === 'tower' && Math.hypot(h.x - pr.x, h.z - pr.z) - pr.r * 0.6 <= h.range) { hits++; if (near(h.team, pr, pr.range + 1) >= 1 || pr.hp < pr.maxhp * 0.3) covered++; }
          for (const q of G.towers[1 - h.team]) if (!q.dead && Math.hypot(h.x - q.x, h.z - q.z) < q.range && near(h.team, q, q.range + 1) === 0) { exposed++; break; }
        }
        for (const t of [0, 1]) G.chains[t].forEach((ch, li) => ch.forEach((q, i) => { const k = i < 4 ? li * 10 + i : 100 + i; if (q.dead && !fell[t].includes(k)) {   // lane chain index 0..3 per lane; base (twins/nexus) 4..6 shared
          fell[t].push(k); const lane = fell[t].filter((x) => x < 100 && Math.floor(x / 10) === li);
          if (i < 4 && lane.length > 1 && i < lane[lane.length - 2] % 10) order = false;   // within a lane: t1 < t2 < t3 < inhib
          if (i >= 4 && !G.inhibs[t].some((x) => x.fallen)) order = false;               // twins/nexus only after some inhibitor fell
          if (i === 6 && !(G.chains[t][1][4].fallen && G.chains[t][1][5].fallen)) order = false;
        } }));
      });
      return { s, hits, covered, exposedPct: +(exposed / Math.max(1, ticks) * 100).toFixed(1), order, fell: fell.map((f) => f.map((x) => (x < 100 ? 'TMB'[Math.floor(x / 10)] + (x % 10 + 1) : 'x' + (x - 100))).join(' ')), over: G.over, t: Math.round(G.t) };
    }, s));
  }
  const ok = (r) => r.order && (r.hits === 0 || r.covered / r.hits >= 0.9) && r.exposedPct <= 4 && (r.fell[0].length + r.fell[1].length) >= 1;
  const n = rows.filter(ok).length;
  return { pass: n === rows.length, info: rows.map((r) => `#${r.s}: towerHits=${r.hits} covered=${r.covered} exposedTicks=${r.exposedPct}% fell=${r.fell} inOrder=${r.order} t=${r.t}s over=${r.over}`), summary: `${n}/${rows.length} games: tower hits covered >=90%, exposure <=4%, structures fall in chain order` };
}
/** The enemy wave piles onto the bot's tower while its own wave is gone: the bot comes to defend (goal defend) and the tower holds. */
async function botDefendsPush(page, { seeds }) {
  await svEnsure(page);
  const rows = [];
  for (const def of ['vanguard', 'beta', 'harin']) for (let s = 1; s <= Math.min(seeds, 2); s++) {
    rows.push(await page.evaluate(async ([def, s]) => {
      const { G, bot, p } = await SV.make(def, 0, s);
      let defend = 0, hit = 0, set = false, cs0 = 0;
      T.run(75, (G) => {
        T.drive(p, { atk: false }); T.place(p, 56, 0);
        if (G.t < 14) T.place(bot, -34, 0);
        if (G.t >= 14 && !set) { set = true; cs0 = bot.cs; G.waveT = 1e9; for (const u of G.units) if (u.type === 'minion' && u.team === 0) u.dead = true; }   // blue wave gone, red wave marches in alone
        if (set) { if (bot.bot.goal === 'defend') defend += T.DT; if (bot.in.atk && bot.in.prefer && bot.in.prefer.type === 'minion' && bot.in.prefer.team === 1) hit += T.DT; bot.hp = Math.max(bot.hp, bot.maxhp * 0.7); }
      });
      return { def, s, defendSec: +defend.toFixed(1), hitSec: +hit.toFixed(1), cs: bot.cs - cs0, towersAlive: G.towers[0].filter((t) => !t.dead).length, redLeft: G.units.filter((u) => u.type === 'minion' && u.team === 1 && u.li === 1 && !u.dead).length };
    }, [def, s]));
  }
  // 미니언 골드는 막타 영웅만 받으므로 cs 는 '포탑이 마무리한 미니언'을 세지 않는다: 영웅이 실제로 적 미니언을 공격한 시간(hitSec)으로 방어 참여를 본다
  const ok = (r) => (r.defendSec >= 1 || r.cs >= 5) && r.towersAlive >= 5 && (r.hitSec >= 3 || r.cs >= 3) && r.redLeft <= 1;
  const n = rows.filter(ok).length;
  return { pass: n === rows.length, info: rows.map((r) => JSON.stringify(r)), summary: `${n}/${rows.length} bots defended their tower against an unopposed enemy wave` };
}
/** Same seed => identical game, even after a different game ran in the same page (guards against state leaking between newGame calls: id counters, RNG shared with three.js UUIDs, caches). */
async function determinismAfterOtherGame(page) {
  const r = await page.evaluate(async () => {
    const snap = (G) => G.units.map((u) => [u.type, u.team, u.id, +u.x.toFixed(4), +u.z.toFixed(4), +u.hp.toFixed(3), u.gold === undefined ? 0 : Math.round(u.gold), u.level || 0].join(',')).join(';');
    const play = async (a, b, sd) => {
      const G = await T.start({ blue: [{ def: a }], red: [{ def: b }], diff: 1, auto: true }, sd), o = {};
      T.run(300, (G, i) => { if (i === 1799) o.t60 = snap(G); }); o.t300 = snap(G); o.t = +G.t.toFixed(2); return o;
    };
    const A = await play('harin', 'vanguard', 4242);
    await play('beta', 'harin', 99);   // 사이에 다른 게임
    const B = await play('harin', 'vanguard', 4242);
    return { t60: A.t60 === B.t60, t300: A.t300 === B.t300, tA: A.t, tB: B.t };
  });
  return { pass: r.t60 && r.t300 && r.tA === r.tB, info: [JSON.stringify(r)], summary: `unit states at t=60/300 identical after an unrelated game in between: t60=${r.t60} t300=${r.t300} (${r.tA}s/${r.tB}s)` };
}
SCENARIOS.push(
  { name: 'determinism-after-other-game', fn: determinismAfterOtherGame },
  { name: 'bot-clears-camp', fn: botClearsCamp },
  { name: 'bot-recalls-and-buys', fn: botRecallsAndBuys },
  { name: 'bot-sieges-in-order', fn: botSiegesInOrder },
  { name: 'bot-defends-push', fn: botDefendsPush },
);

/* ------------------------------ arena (테스트 전투) ------------------------------ */
async function arenaBasics(page) {
  const r = await page.evaluate(async () => {
    const out = {}, items = ['dsword', 'ingot', 'boots1'];
    await T.start({ mode: 'arena', blue: { def: 'harin', level: 12, items, bot: false }, red: { def: 'vanguard', level: 7, items: [], bot: 'dummy' }, seed: 3 }, 3);
    const G = __aos.G, b = G.heroes[0], d = G.heroes[1];
    out.units = G.units.length; out.towers = G.towers[0].length + G.towers[1].length + G.camps.length;
    out.lv = [b.level, d.level]; out.rank = b.rank.join(''); out.sp = [b.sp, d.sp]; out.inv = b.inv.join(',');
    out.stat = b.ad > 0 && Math.abs(b.maxhp - (b.def.base.hp + b.def.base.hpg * 11 + 70)) < 1;
    const snap = () => JSON.stringify([G.heroes.map((h) => [h.x, h.z, h.hp, h.mp, h.cd, h.rank, h.inv, h.level]), G.units.length]);
    const s0 = snap(); const dx0 = d.x;
    b.hp = 5; T.place(b, 10, 0); T.run(8);   // 허수아비는 입력이 없다 (bot=null): 가까이 있어도 때리지 않고 움직이지 않는다
    out.dummyMoved = Math.abs(d.x - dx0) > 1e-6 || d.in.mx !== 0 || G.arena.taken > 0 || b.dead;
    // 사망 -> 승자
    d.hp = 1; T.place(b, d.x - 3, 0); T.run(0.1); b.hp = b.maxhp;
    __aos.damage(b, d, 9999, { pure: true });
    out.over = G.over; out.winner = G.winner; out.res = !!G.arena.result && G.arena.result.winner;
    out.respawn = d.respawn > 1e6;
    await __aos.arena.reset(); __aos.G.paused = true;
    out.reset = snap() === s0 && !__aos.G.over;
    // 경계: 오래 한쪽으로 달려도 밖으로 못 나간다
    const b2 = __aos.G.heroes[0]; for (let i = 0; i < 300; i++) { b2.in.mx = 1; b2.in.mz = 0.3; __aos.update(1 / 30); }
    out.bound = Math.hypot(b2.x, b2.z) <= __aos.G.arena.R;
    return out;
  });
  const ok = r.units === 2 && r.towers === 0 && r.lv.join() === '12,7' && r.rank === '3333' && r.sp.join() === '0,0' && r.inv === 'dsword,ingot,boots1' && r.stat && !r.dummyMoved
    && r.over && r.winner === 0 && r.res === 0 && r.respawn && r.reset && r.bound;
  return { pass: ok, info: [JSON.stringify(r)], summary: `arena: lv/skills/items applied, no minions/structures, dummy still, death ends round (winner blue), reset identical, bounded` };
}
async function arenaDuel(page) {
  const rows = []; let pass = true, done = 0;
  for (const [a, c] of [['harin', 'vanguard'], ['beta', 'harin'], ['vanguard', 'beta']]) {
    const r = await page.evaluate(async ([a, c]) => {
      await T.start({ mode: 'arena', blue: { def: a, level: 12, items: [], bot: 'd1' }, red: { def: c, level: 12, items: [], bot: 'd1' }, seed: 5 }, 5);
      const G = __aos.G; let casts = 0;
      T.run(150, () => { for (const h of G.heroes) for (let k = 0; k < 4; k++) if (h.cd[k] > 0 && h.cdMax[k] - h.cd[k] < 0.04) casts++; });
      return { t: +G.t.toFixed(1), over: G.over, casts };
    }, [a, c]);
    rows.push(`${a}-${c} ${JSON.stringify(r)}`); if (r.casts < 6) pass = false; if (r.over) done++;
  }
  return { pass: pass && done >= 2, info: rows, summary: `arena bot duels (d1): skill use in all, ${done}/3 ended within 150s (no special rules, stalemates allowed)` };
}
SCENARIOS.push({ name: 'arena-basics', fn: arenaBasics }, { name: 'arena-duel', fn: arenaDuel });

/* ------------------------------ MapGrid / Navigator / GoalPolicy ------------------------------ */
async function gridBake(page) {
  const r = await page.evaluate(async () => {
    const out = {}, Z = { WALL: 0, OPEN: 1, LANE: 2, JUNGLE: 3, BASE: 4, RIVER: 5 };
    const cnt = (m) => { const c = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < m.zone.length; i++) if (m.walk[i]) c[m.zone[i]]++; return c; };
    let G = await T.start({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true }, 1);
    const m = __aos.map; out.key = m.spec.key; out.zones = cnt(m); out.walk = m.walk.reduce((a, v) => a + v, 0);
    let prev = -1, mono = true; for (let x = -58; x <= 58; x += 2) { const t = m.laneT(x, 1); if (t < prev) mono = false; prev = t; } out.mono = mono && m.laneT(-58, 1) < 0.1 && m.laneT(58, 1) > 0.9;
    out.laneT = [0, 1, 2].every((li) => { let pv = -1, ok = true; for (let t = 0.12; t <= 0.88; t += 0.04) { const a = __aos.Lane.laneAt(t, li), q = m.laneT(a.x, a.z); if (q < pv || m.ln[m.at(a.x, a.z)] !== li || m.zoneName(a.x, a.z) !== 'lane') ok = false; pv = q; } return ok; });   // each lane's polyline bakes as lane zone, own index, monotonic progress
    out.camps = G.camps.length; out.campTag = G.camps.filter((c) => m.campAt(c.x, c.z) === c.id).length;
    out.obs = G.obstacles.length; out.obsBlocked = G.obstacles.filter((o) => !m.walkable(o.x, o.z)).length;
    out.wallOut = !m.walkable(70, 40) && !m.walkable(0, 90) && m.zoneName(0, 0) === 'lane' && m.zoneName(0, 30) === 'river' && m.zoneName(-23, -22) === 'jungle' && m.zoneName(-56, 0) === 'base';
    out.fount = m.fnt[m.at(-58, 0)] === 0 && m.fnt[m.at(58, 0)] === 1;
    T.run(2); out.dynThr = m.thr[0].some((v) => v > 0) || m.thr[1].some((v) => v > 0); const sf = m.findSafest(0, 0, 0, 10); out.safest = !!sf && m.walkable(sf.x, sf.z);
    G = await T.start({ mode: 'arena', blue: { def: 'harin', level: 5, items: [], bot: 'd1' }, red: { def: 'vanguard', level: 5, items: [], bot: 'd1' }, seed: 2 }, 2);
    const a = __aos.map; out.akey = a.spec.key; out.az = cnt(a); out.aHas = JSON.stringify(a.has); out.aCamp = a.camp.every((v) => v < 0);
    out.aIn = a.walkable(0, 0) && a.walkable(20, 0) && !a.walkable(23.5, 0) && !a.walkable(0, -30);
    out.aPol = G.heroes.every((h) => h.bot.policy === G.heroes[0].bot.policy && h.bot.policy.shop === false);
    return out;
  });
  const ok = r.key === 'canyon' && r.zones[2] > 700 && r.zones[3] > 800 && r.zones[4] > 20 && r.zones[5] > 100 && r.zones[0] === 0 && r.mono && r.laneT && r.camps === 14 && r.campTag === 14 && r.obs > 20 && r.obsBlocked === r.obs && r.wallOut && r.fount && r.dynThr && r.safest
    && r.akey === 'arena' && r.az[2] === 0 && r.az[3] === 0 && r.az[1] > 200 && r.aCamp && r.aIn && r.aPol && /"lane":false/.test(r.aHas);
  return { pass: ok, info: [JSON.stringify(r)], summary: `grid bakes: canyon lane/jungle/river/base zones + per-lane polyline layer + monotonic lane t + ${r.campTag}/${r.camps} camps tagged + ${r.obsBlocked}/${r.obs} obstacles blocked; arena open cells only, duel policy` };
}
async function navAroundWall(page) {
  const rows = []; let pass = true;
  for (const seed of [1, 2]) {
    const r = await page.evaluate(async (seed) => {
      const G = await T.start({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true }, seed), saved = G.obstacles;
      try {
        G.obstacles = []; for (let z = 12; z <= 42; z += 2.5) G.obstacles.push({ x: 0, z, r: 2 });   // 정글을 가로막는 바위 벽 (z 12..42, 라인 위쪽 끝 열려 있음 → 위로는 지도 경계, 아래로 돌아가야 한다)
        __aos.map.bake('canyon');
        const h = T.hero(G, 'vanguard'); h.bot.update = () => {}; for (const u of G.units) if (u.type === 'hero' && u !== h) { u.bot && (u.bot.update = () => {}); T.place(u, u.team ? 60 : -60, 0); }
        const sx = -12, sz = 30, tx = 12, tz = 30; T.place(h, sx, sz);
        const direct = __aos.map.rayClear(sx, sz, tx, tz, 1.7); let inside = 0, minSep = 99, reached = -1, maxz = 0;
        T.run(25, (G, i) => {
          h.hp = h.maxhp; __aos.botMove(h, tx, tz, 0.7);
          for (const o of G.obstacles) { const d = Math.hypot(h.x - o.x, h.z - o.z) - o.r; if (d < minSep) minSep = d; if (d < 0.3) inside++; }
          if (reached < 0 && Math.hypot(h.x - tx, h.z - tz) < 1.5) { reached = i / 30; return 'stop'; }
          maxz = Math.max(maxz, h.z);
        });
        return { direct, reached, inside, minSep: +minSep.toFixed(2), x: +h.x.toFixed(1), z: +h.z.toFixed(1) };
      } finally { G.obstacles = saved; }
    }, seed);
    rows.push(`seed${seed} ${JSON.stringify(r)}`); if (r.direct || r.reached < 0 || r.inside > 0) pass = false;
  }
  return { pass, info: rows, summary: 'navigator routes around a rock wall in the jungle (direct line blocked, target reached, never inside an obstacle)' };
}
async function aiNoModeChecks() {
  const fs = require('fs'), dir = path.join(__dirname, '..', 'src', 'ai'), bad = [];
  for (const f of fs.readdirSync(dir)) fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => { if (/mode\s*===?\s*['"]arena|G\.arena|state\.arena|\.arena\b/.test(l)) bad.push(`${f}:${i + 1}`); });
  const r = await page_arenaPolicy();
  return { pass: !bad.length && r.ok, info: [bad.join(' '), JSON.stringify(r)], summary: `no arena checks in src/ai (${bad.length} hits); duel bots use DuelPolicy (no shop, goal only fight)` };
}
let _pg = null;
async function page_arenaPolicy() {
  return _pg.evaluate(async () => {
    await T.start({ mode: 'arena', blue: { def: 'harin', level: 8, items: ['dsword'], bot: 'd1' }, red: { def: 'vanguard', level: 8, items: [], bot: 'd1' }, seed: 4 }, 4);
    const G = __aos.G, goals = new Set(), inv0 = G.heroes.map((h) => h.inv.join());
    T.run(20, (G, i) => { for (const h of G.heroes) { if (i > 2) goals.add(h.bot.goal); h.gold = 5000; } });
    return { ok: [...goals].join() === 'fight' && G.heroes.every((h, k) => h.inv.join() === inv0[k] && h.gold >= 5000), goals: [...goals].join() };
  });
}
SCENARIOS.push({ name: 'grid-bake', fn: gridBake }, { name: 'nav-around-wall', fn: navAroundWall }, { name: 'ai-mode-agnostic', fn: (page) => { _pg = page; return aiNoModeChecks(); } });

/* ------------------------------ lumina (서포터 여사제) ------------------------------ */
/** 각 스킬이 의도한 효과를 낸다: P 이동속도/스킬가속 전환, Q 1초 지연 피해+둔화, W 보호막+1회 강화(만료 시 소멸), E 장판(아군 이속/회복, 적 둔화/피해), R 밀치기+둔화 (자신에게도 가능) */
async function luminaSkills(page) {
  const r = await page.evaluate(async () => {
    const A = __aos, o = {}, G = await T.start({ blue: [{ def: 'lumina' }, { def: 'beta' }], red: [{ def: 'vanguard' }], diff: 1, auto: true }, 11);
    const L = T.hero(G, 'lumina'), B = T.hero(G, 'beta'), E = T.hero(G, 'vanguard');
    for (const h of G.heroes) { h.bot.update = () => {}; h.setLevel(12); }
    const reset = () => { for (const h of G.heroes) { h.hp = h.maxhp; h.mp = h.maxmp; h.cd = [0, 0, 0, 0]; h.shield = 0; h.stunT = 0; h.slows.length = 0; h.fslowT = 0; h.fslow = 0; h.wBuf = null; h.protected = false; } E.armor = 0; E.mr = 0; };
    const aim = (a, p, rng) => { const d = Math.hypot(p.x - a.x, p.z - a.z); return d < 0.3 ? [0, 0, 0.15] : [(p.x - a.x) / d, (p.z - a.z) / d, Math.min(1, d / rng)]; };
    const cast = (k, p, rng) => { L.cast = null; return A.castSkill(L, k, ...aim(L, p, rng)); };
    const pos = (l, b, e) => { T.place(L, l[0], l[1]); T.place(B, b[0], b[1]); T.place(E, e[0], e[1]); };
    // P
    pos([0, -12], [-30, -12], [30, -12]); reset(); T.run(0.3); o.msOut = A.msMul(L);
    L.lastDmgT = G.t; T.run(0.2); o.msIn = A.msMul(L); o.cdrIn = L.cdr; T.run(5); o.msBack = A.msMul(L); o.cdrBack = L.cdr;
    // Q: 지연 1초 후 피해 + 둔화, 그 전엔 피해 없음
    pos([0, -12], [-30, -12], [6, -12]); reset(); T.run(0.1); const h0 = E.hp; o.q0 = cast(0, E, 7.5); T.run(0.7); o.qEarly = E.hp - h0; T.run(0.9); o.qDmg = h0 - E.hp; o.qSlow = A.slowSum(E);
    // W: 보호막 + 다음 한 번만 강화
    pos([0, -12], [3, -12], [30, -12]); reset(); T.run(0.1); o.w0 = cast(1, B, 7); T.run(0.4); o.wShield = B.shield > 0 && L.shield === 0; o.wBuf = !!B.wBuf;
    E.hp = E.maxhp; A.damage(B, E, 1); o.wHit1 = E.maxhp - E.hp; T.run(0.2); o.wGone = !B.wBuf; const e1 = E.hp; A.damage(B, E, 1); o.wHit2 = e1 - E.hp;
    reset(); T.run(0.1); cast(1, L, 7); T.run(0.4); o.wSelf = L.shield > 0 && !!L.wBuf; T.run(5); o.wExpire = !L.wBuf || G.t > L.wBuf.until; E.hp = E.maxhp; A.damage(L, E, 1); o.wHitExp = E.maxhp - E.hp;
    // E: 아군 이속+재생, 적 둔화+지속 피해
    pos([0, -12], [1, -10.5], [2.5, -12]); reset(); B.hp = B.maxhp * 0.5; T.run(0.1); const bh = B.hp; o.e0 = cast(2, { x: 1.5, z: -11.5 }, 6.5); T.run(2.2); o.eMs = A.msMul(B); o.eHeal = (B.hp - bh) / B.maxhp; o.eSlow = A.slowSum(E); o.eDmg = E.maxhp - E.hp;
    // R: 아군(여기선 자신) 위치에서 파동 → 적이 밀려나고 피해 + 둔화
    pos([0, -12], [-30, -12], [2.5, -12]); reset(); T.run(0.1); const rx = E.x, rh = E.hp; o.r0 = cast(3, L, 7); T.run(0.9); o.rPush = E.x - rx; o.rDmg = rh - E.hp; o.rSlow = A.slowSum(E);
    // R: 아군에게 (대상 위치 기준)
    pos([-4, -12], [0, -12], [2.5, -12]); reset(); T.run(0.1); const rx2 = E.x; cast(3, B, 7); T.run(0.9); o.rAlly = E.x - rx2;
    return o;
  });
  const bad = [];
  if (!(r.msOut > 1.15 && r.msIn < 1.02 && r.msBack > 1.15)) bad.push('P ms ' + [r.msOut, r.msIn, r.msBack].map((v) => v.toFixed(2)));
  if (!(r.cdrIn - r.cdrBack >= 11)) bad.push(`P cdr ${r.cdrIn}/${r.cdrBack}`);
  if (!(r.q0 && r.qEarly === 0 && r.qDmg > 40 && r.qSlow > 0.3)) bad.push(`Q ${JSON.stringify([r.q0, r.qEarly, r.qDmg, r.qSlow])}`);
  if (!(r.w0 && r.wShield && r.wBuf && r.wHit1 > 60 && r.wGone && r.wHit2 < 5 && r.wSelf && r.wExpire && r.wHitExp < 5)) bad.push(`W ${JSON.stringify([r.w0, r.wShield, r.wBuf, r.wHit1, r.wGone, r.wHit2, r.wSelf, r.wExpire, r.wHitExp])}`);
  if (!(r.e0 && r.eMs > 1.15 && r.eHeal > 0.03 && r.eSlow > 0.15 && r.eDmg > 20)) bad.push(`E ${JSON.stringify([r.e0, r.eMs, r.eHeal, r.eSlow, r.eDmg])}`);
  if (!(r.r0 && r.rPush > 2.5 && r.rDmg > 100 && r.rSlow > 0.3 && r.rAlly > 2)) bad.push(`R ${JSON.stringify([r.r0, r.rPush, r.rDmg, r.rSlow, r.rAlly])}`);
  return { pass: !bad.length, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : 'lumina: P ooc ms/combat cdr, Q delayed hit+slow, W shield+single empowered hit (expires), E zone buff/debuff, R push+slow (self and ally)' };
}
/** 서포터 봇: 라인 게임(1v1, 2v2)에서 Q/W/E 중 둘 이상을 쓰고 게임이 끝까지 진행된다 (오류 없음) */
async function luminaBotLine(page) {
  const rows = []; let pass = true;
  for (const [blue, red, seed] of [[['lumina'], ['beta'], 6], [['lumina', 'harin'], ['vanguard', 'beta'], 4]]) {
    const before = page.errors.length;
    const r = await page.evaluate(async ([blue, red, seed]) => {
      const G = await T.start({ blue: blue.map((def) => ({ def })), red: red.map((def) => ({ def })), diff: 1, auto: true }, seed), L = T.hero(G, 'lumina'), n = [0, 0, 0, 0];
      T.run(1800, () => { for (let k = 0; k < 4; k++) if (L.cd[k] > 0 && L.cdMax[k] - L.cd[k] < 0.04) n[k]++; });
      return { n, over: G.over, t: +G.t.toFixed(0), winner: G.winner, kd: [L.kills, L.deaths], cs: L.cs, inv: L.inv.length };
    }, [blue, red, seed]);
    r.errors = page.errors.length - before; rows.push(`${blue}-${red} ${JSON.stringify(r)}`);
    if (r.n.slice(0, 3).filter((c) => c > 0).length < 2 || r.errors || !r.over) pass = false;
  }
  return { pass, info: rows, summary: 'lumina bot: >=2 of Q/W/E used in 1v1 and 2v2 lane games, games end, no page errors' };
}
/** 아레나: 루미나 봇이 다른 3명과 각각 1:1로 싸운다 (끝나지 않아도 되나 스킬은 쓴다) */
async function luminaArena(page) {
  const rows = []; let pass = true;
  for (const foe of ['vanguard', 'beta', 'harin']) {
    const r = await page.evaluate(async (foe) => {
      await T.start({ mode: 'arena', blue: { def: 'lumina', level: 12, items: [], bot: 'd1' }, red: { def: foe, level: 12, items: [], bot: 'd1' }, seed: 6 }, 6);
      const G = __aos.G, L = G.heroes[0], n = [0, 0, 0, 0]; let dealt = 0;
      T.run(120, () => { for (let k = 0; k < 4; k++) if (L.cd[k] > 0 && L.cdMax[k] - L.cd[k] < 0.04) n[k]++; });
      return { n, over: G.over, hp: G.heroes.map((h) => Math.round(h.hp)), dealt: Math.round(G.arena.dealt) };
    }, foe);
    rows.push(`lumina-${foe} ${JSON.stringify(r)}`); if (r.n.filter((c) => c > 0).length < 2 || r.dealt <= 0) pass = false;
  }
  return { pass, info: rows, summary: 'arena duels vs vanguard/beta/harin: lumina casts >=2 skills and deals damage in each' };
}
SCENARIOS.push({ name: 'lumina-skills', fn: luminaSkills }, { name: 'lumina-bot-line', fn: luminaBotLine }, { name: 'lumina-arena', fn: luminaArena });

/* ------------------------------ azure (푸른 마법사) ------------------------------ */
/** P 스킬 뒤 첫 평타 범위 피해/기운 둔화, Q 3명 관통+기운 사거리 2배, W 1초 vs 0.25초, E 둔화 vs 속박, R 이속 감소 곡선 */
async function azureSkills(page) {
  const r = await page.evaluate(async () => {
    const A = __aos, o = {}, G = await T.start({ blue: [{ def: 'azure' }], red: [{ def: 'vanguard' }, { def: 'beta' }, { def: 'harin' }], diff: 1, auto: true }, 12);
    const Z = T.hero(G, 'azure'), V = T.hero(G, 'vanguard'), B = T.hero(G, 'beta'), H = T.hero(G, 'harin'), foes = [V, B, H];
    for (const h of G.heroes) { h.bot.update = () => {}; h.setLevel(12); }
    Z.az = { aura: 0, p: false, ms: 0, blasts: [], fxT: 0 };
    const reset = () => { for (const h of G.heroes) { h.hp = h.maxhp; h.mp = h.maxmp; h.cd = [0, 0, 0, 0]; h.shield = 0; h.stunT = 0; h.rootT = 0; h.slows.length = 0; h.fslowT = 0; h.fslow = 0; h.protected = false; h.atkCd = 99; h.armor = 0; h.mr = 0; } Z.az.aura = 0; Z.az.p = false; Z.az.blasts.length = 0; };
    const cast = (k, p, rng) => { Z.cast = null; const d = Math.hypot(p.x - Z.x, p.z - Z.z); return A.castSkill(Z, k, (p.x - Z.x) / d, (p.z - Z.z) / d, Math.min(1, d / rng)); };
    const pos = (v, b, hh) => { T.place(Z, 0, -12); T.place(V, ...v); T.place(B, ...b); T.place(H, ...hh); };
    const far = [[60, 60], [62, 60], [64, 60]];
    // R: 이속 곡선
    pos(...far); reset(); T.run(0.1); o.r0 = cast(3, V, 1); T.run(0.15); o.ms0 = A.msMul(Z); T.run(1); o.ms1 = A.msMul(Z); T.run(1.2); o.ms2 = A.msMul(Z); o.auraEnd = Z.az.aura;
    // Q: 3명 관통(일렬) + 4번째 이후 미적중, 기운 없을 땐 사거리 8, 있으면 16
    pos([5, -12], [6.5, -12], [8, -12]); reset(); T.run(0.1); o.q0 = cast(0, { x: 5, z: -12 }, 1); T.run(1); o.qHit = foes.map((u) => u.hp < u.maxhp);
    pos([12, -12], [60, 60], [62, 60]); reset(); T.run(0.1); cast(0, { x: 12, z: -12 }, 1); T.run(1.2); o.qFar = V.hp < V.maxhp;
    reset(); Z.az.aura = 2; Z.az.ms = 0.5; T.run(0.05); cast(0, { x: 12, z: -12 }, 1); T.run(1); o.qFarAura = V.hp < V.maxhp;
    // W: 1초 지연 vs 기운 0.25초
    pos([5, -12], [60, 60], [62, 60]); reset(); T.run(0.1); let h0 = V.hp; cast(1, V, 7.5); T.run(0.7); o.wEarly = h0 - V.hp; T.run(0.6); o.wDmg = h0 - V.hp; o.wSlow = A.slowSum(V);
    reset(); V.hp = V.maxhp; Z.az.aura = 2; Z.az.ms = 0.5; T.run(0.05); h0 = V.hp; cast(1, V, 7.5); T.run(0.1); o.wFastEarly = h0 - V.hp; T.run(0.4); o.wFast = h0 - V.hp;
    // E: 둔화 vs 속박
    reset(); T.run(0.1); h0 = V.hp; o.e0 = cast(2, V, 7); T.run(0.4); o.eDmg = h0 - V.hp; o.eSlow = A.slowSum(V); o.eRoot = V.rootT;
    reset(); Z.az.aura = 2; Z.az.ms = 0.5; T.run(0.05); cast(2, V, 7); T.run(0.4); o.eRoot2 = V.rootT; o.eSlow2 = A.slowSum(V);
    // P: 스킬 뒤 첫 평타만 범위 추가 피해, 기운이면 둔화
    pos([5, -12], [6, -12], [60, 60]); reset(); T.run(0.1); Z.az.p = true; B.hp = B.maxhp; V.hp = V.maxhp; Z.def.passive.onHit(Z, V); o.pV = V.maxhp - V.hp; o.pB = B.maxhp - B.hp; o.pSlow = A.slowSum(B); o.pUsed = !Z.az.p;
    const b0 = B.hp; Z.def.passive.onHit(Z, V); o.pNone = b0 - B.hp;
    reset(); Z.az.aura = 2; Z.az.ms = 0.5; Z.az.p = true; Z.def.passive.onHit(Z, V); o.pSlowAura = A.slowSum(B);
    return o;
  });
  const bad = [], ms = [r.ms0, r.ms1, r.ms2];
  if (!(r.r0 && r.ms0 > 1.5 && r.ms1 < r.ms0 - 0.15 && r.ms1 > r.ms2 && r.ms2 < 1.15 && r.auraEnd === 0)) bad.push('R ' + ms.map((v) => v.toFixed(2)));
  if (!(r.q0 && r.qHit.every(Boolean) && !r.qFar && r.qFarAura)) bad.push(`Q ${JSON.stringify([r.q0, r.qHit, r.qFar, r.qFarAura])}`);
  if (!(r.wEarly === 0 && r.wDmg > 100 && r.wSlow > 0.2 && r.wFastEarly === 0 && r.wFast > 100)) bad.push(`W ${JSON.stringify([r.wEarly, r.wDmg, r.wSlow, r.wFastEarly, r.wFast])}`);
  if (!(r.e0 && r.eDmg > 50 && r.eSlow > 0.3 && r.eRoot === 0 && r.eRoot2 > 0.5 && r.eSlow2 < 0.1)) bad.push(`E ${JSON.stringify([r.e0, r.eDmg, r.eSlow, r.eRoot, r.eRoot2, r.eSlow2])}`);
  if (!(r.pV > 20 && r.pB > r.pV && r.pSlow < 0.01 && r.pUsed && r.pNone === 0 && r.pSlowAura > 0.2)) bad.push(`P ${JSON.stringify([r.pV, r.pB, r.pSlow, r.pUsed, r.pNone, r.pSlowAura])}`);
  return { pass: !bad.length, info: bad.length ? bad : [JSON.stringify(r)], summary: bad.length ? bad[0] : 'azure: P aoe + aura slow, Q pierce3 + 2x range, W 1s vs 0.25s, E slow vs root, R ms decay' };
}
async function azureBotLine(page) {
  const rows = []; let pass = true;
  for (const [blue, red, seed] of [[['azure'], ['beta'], 3], [['azure', 'harin'], ['vanguard', 'beta'], 4]]) {
    const before = page.errors.length;
    const r = await page.evaluate(async ([blue, red, seed]) => {
      const G = await T.start({ blue: blue.map((def) => ({ def })), red: red.map((def) => ({ def })), diff: 1, auto: true }, seed), Z = T.hero(G, 'azure'), n = [0, 0, 0, 0];
      T.run(1800, () => { for (let k = 0; k < 4; k++) if (Z.cd[k] > 0 && Z.cdMax[k] - Z.cd[k] < 0.04) n[k]++; });
      return { n, over: G.over, t: +G.t.toFixed(0), winner: G.winner, kd: [Z.kills, Z.deaths], cs: Z.cs };
    }, [blue, red, seed]);
    r.errors = page.errors.length - before; rows.push(`${blue}-${red} ${JSON.stringify(r)}`);
    if (r.n.filter((c) => c > 0).length < 2 || r.errors || !r.over) pass = false;
  }
  return { pass, info: rows, summary: 'azure bot: >=2 skills used in 1v1 and 2v2 lane games, games end, no page errors' };
}
async function azureArena(page) {
  const rows = []; let pass = true;
  for (const foe of ['vanguard', 'beta', 'harin', 'lumina']) {
    const r = await page.evaluate(async (foe) => {
      await T.start({ mode: 'arena', blue: { def: 'azure', level: 12, items: [], bot: 'd1' }, red: { def: foe, level: 12, items: [], bot: 'd1' }, seed: 6 }, 6);
      const G = __aos.G, Z = G.heroes[0], n = [0, 0, 0, 0];
      T.run(120, () => { for (let k = 0; k < 4; k++) if (Z.cd[k] > 0 && Z.cdMax[k] - Z.cd[k] < 0.04) n[k]++; });
      return { n, over: G.over, hp: G.heroes.map((h) => Math.round(h.hp)), dealt: Math.round(G.arena.dealt) };
    }, foe);
    rows.push(`azure-${foe} ${JSON.stringify(r)}`); if (r.n.filter((c) => c > 0).length < 2 || r.dealt <= 0) pass = false;
  }
  return { pass, info: rows, summary: 'arena duels vs vanguard/beta/harin/lumina: azure casts >=2 skills and deals damage in each' };
}
SCENARIOS.push({ name: 'azure-skills', fn: azureSkills }, { name: 'azure-bot-line', fn: azureBotLine }, { name: 'azure-arena', fn: azureArena });

/* ------------------------------ 미니언 도달 / 포탑 증폭 / 정글 평타 (회귀 방지) ------------------------------ */
/** 탑/바텀 라인 끝 미니언이 쌍둥이 포탑·넥서스까지 닿아 게임을 끝낸다 (예전: 라인 폭 클램프 + 사거리 밖이라 라인 끝 허공에 쌓임). 6분+ 풀 웨이브 게임에서 라인별 미니언 수도 상한 이내 */
async function minionReachTwin(page) {
  const rows = []; let pass = true;
  for (const [li, victim] of [[0, 0], [0, 1], [2, 0], [2, 1]]) {
    const r = await page.evaluate(async ([li, victim]) => {
      const G = await T.start({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true, lanes: [li] }, 7);
      for (const h of G.heroes) { h.dead = true; h.respawn = 1e9; }
      const ch = G.chains[victim][li]; for (let i = 0; i < 5; i++) __aos.damage(null, ch[i], 1e9, { pure: true });   // t1..t3, 억제기, 쌍둥이 A 파괴 -> 쌍둥이 B + 넥서스만 남음
      let mx = 0; T.run(240, (G) => { mx = Math.max(mx, G.units.filter((u) => u.type === 'minion' && !u.dead).length); });
      return { li, victim, over: G.over, t: Math.round(G.t), mx };
    }, [li, victim]);
    rows.push(JSON.stringify(r)); if (!r.over || r.mx > 60) pass = false;
  }
  const g = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true, lanes: [0, 1, 2] }, 5);
    for (const h of G.heroes) { h.dead = true; h.respawn = 1e9; }
    const mx = [0, 0, 0]; T.run(450, (G) => { const n = [0, 0, 0]; for (const u of G.units) if (u.type === 'minion' && !u.dead) n[u.li]++; for (let i = 0; i < 3; i++) mx[i] = Math.max(mx[i], n[i]); });
    return { mx, over: G.over };
  });
  rows.push('full 450s max per lane ' + g.mx.join('/')); if (Math.max(...g.mx) > 45) pass = false;
  return { pass, info: rows, summary: `waves of top/bottom lane destroy twin B + nexus (game over) on both sides; 450s heroless 3-lane game max minions/lane ${g.mx.join('/')} (<=45)` };
}
/** 포탑이 같은 영웅을 연속 공격하면 타마다 피해 +25% (최대 2.5배), 이탈 3초 후/미니언 대상은 초기화 */
async function towerRamp(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true, lanes: [1] }, 2);
    const A = __aos, B = T.hero(G, 'vanguard'), R = T.hero(G, 'beta'); G.waveT = 1e9; B.dead = true; B.respawn = 1e9;
    const tw = G.chains[0][1][0]; R.bot.update = () => {}; R.armor = 0; R.hp = R.maxhp = 1e6;
    const hits = [], watch = () => { const prev = { hp: R.hp }; return () => { const d = prev.hp - R.hp; prev.hp = R.hp; return d; }; };
    T.place(R, tw.x + 4, tw.z); R.in.atk = false; let w = watch(); const seq = [];
    T.run(14, () => { const d = w(); if (d > 1) seq.push(Math.round(d)); R.hp = Math.min(R.maxhp, R.hp); });
    const ramp = seq.slice();
    T.place(R, tw.x + 30, tw.z); T.run(6); R.hp = R.maxhp; w = watch(); T.place(R, tw.x + 4, tw.z);   // 날아가던 포탄이 맞을 수 있어 3초 초기화보다 넉넉히 떨어져 있는다
    const after = []; T.run(4, () => { const d = w(); if (d > 1) after.push(Math.round(d)); });
    // 미니언 대상: 스택 없음
    return { ramp, after, stack: tw.tstack, base: tw.dmg0 };
  });
  const q = r.ramp, ok = q.length >= 6 && q[1] > q[0] * 1.2 && q[2] > q[1] * 1.1 && q[6] > q[0] * 2.3 && q[q.length - 1] <= q[0] * 2.6 && r.after.length && r.after[0] < q[0] * 1.2;
  return { pass: !!ok, info: [JSON.stringify(r)], summary: `tower shots on a hero ramp ${q.slice(0, 8).join('>')} (cap ~2.5x), reset after leaving: first shot ${r.after[0]}` };
}
/** 영웅 평타(사람 자동 타겟 + 봇 prefer)와 스킬이 정글 몬스터(슬라임/늑대/골렘/보스)를 맞춘다 */
async function jungleAutoattack(page) {
  const rows = []; let pass = true;
  for (const def of ['vanguard', 'harin', 'beta', 'lumina', 'azure']) for (const kind of ['slime', 'wolf', 'mana', 'boss']) {
    const r = await page.evaluate(async ([def, kind]) => {
      const G = await T.start({ blue: [{ def, player: true }], red: [{ def: 'beta' }], diff: 1, auto: false }, 4), A = __aos, p = G.player;
      G.heroes.filter((h) => h !== p).forEach((h) => { h.dead = true; h.respawn = 1e9; }); G.waveT = 1e9;
      const camp = G.camps.find((c) => c.kind === kind && (c.side < 0 || kind === 'boss') && c.lane < 0); camp.alive = true; camp.members.forEach((m) => m.revive());
      const m0 = camp.members[0], hp = () => camp.members.reduce((s, m) => s + m.hp, 0), h0 = hp();
      p.setLevel && p.setLevel(6); p.hp = p.maxhp;
      p.in.prefer = null;
      T.run(4, () => { p.hp = p.maxhp; T.place(p, m0.x + m0.r * 0.6 + Math.min(p.range, 3.5) - 0.4, m0.z); p.in.mx = p.in.mz = 0; p.in.atk = true; p.in.prefer = null; });
      const auto = h0 - hp();
      const h1 = hp(); p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; p.in.atk = false; T.place(p, m0.x + 4, m0.z); T.run(0.2); const d = Math.hypot(m0.x - p.x, m0.z - p.z); let sk = 0, low = hp();
      for (const k of [0, 1, 2]) { p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; p.cast = null; A.castSkill(p, k, (m0.x - p.x) / d, (m0.z - p.z) / d, 1); T.run(1.2, () => { p.hp = p.maxhp; T.place(p, m0.x + 4, m0.z); low = Math.min(low, hp()); }); }
      sk = h1 - low;
      return { def, kind, auto: Math.round(auto), skill: Math.round(sk) };
    }, [def, kind]);
    rows.push(JSON.stringify(r)); if (r.auto <= 0) pass = false;
  }
  const sk = {}; for (const x of rows) { const o = JSON.parse(x); sk[o.def] = Math.max(sk[o.def] || 0, o.skill); }
  const noSk = Object.keys(sk).filter((d) => sk[d] <= 0);   // 서포터(lumina)의 Q/W/E 는 적 피해 스킬이 아닐 수 있어 제외하고 나머지는 스킬도 맞아야 한다
  if (noSk.filter((d) => d !== 'lumina').length) pass = false;
  return { pass, info: rows, summary: `human auto-attack damages every jungle camp kind (${rows.length} hero/camp combos); skills hit camps for all heroes except [${noSk.join()}]` };
}
SCENARIOS.push({ name: 'minion-reach-twin', fn: minionReachTwin }, { name: 'tower-ramp', fn: towerRamp }, { name: 'jungle-autoattack', fn: jungleAutoattack });
/* ------------------------------ 후반 밸런스: 마나 / 교전 시간 ------------------------------ */
const LATE_AD = ['bAs', 'l_storm', 'l_pierce', 'l_axe', 'l_clock', 'l_blood'], LATE_AP = ['bMag', 'l_hat', 'l_thunder', 'l_magicblade', 'l_fuse', 'l_moon'], LATE_DEF = ['bArm', 'l_undying', 'l_guardrune', 'l_ember', 'l_blood', 'l_citadel'];
async function lateMana(page) {
  const rows = []; let pass = true;
  for (const [def, items] of [['vanguard', LATE_AD], ['beta', LATE_AD], ['harin', LATE_AP], ['lumina', LATE_AP], ['azure', LATE_AP], ['vanguard', LATE_DEF], ['beta', LATE_DEF], ['harin', LATE_DEF], ['lumina', LATE_DEF], ['azure', LATE_DEF]]) {
    const r = await page.evaluate(async ([def, items]) => {
      await T.start({ mode: 'arena', blue: { def, level: 12, items, bot: false }, red: { def: 'vanguard', level: 12, items: [], bot: 'dummy' }, seed: 3 }, 3);
      const h = __aos.G.heroes[0], cost = [0, 1, 2, 3].map((k) => h.skMana(k));
      let rots = 0; h.mp = h.maxmp;   // 풀 로테이션(Q W E R) 반복: 한 바퀴 1.2초 동안 마나 재생
      while (rots < 50) { let ok = true; for (const c of cost) { if (h.mp >= c) h.mp -= c; else { ok = false; break; } } if (!ok) break; rots++; h.mp = Math.min(h.maxmp, h.mp + h.mpRegen * 1.2); }
      return { maxmp: h.maxmp, regen: +h.mpRegen.toFixed(1), rot: cost.reduce((a, b) => a + b, 0), rots };
    }, [def, items]);
    rows.push(`${def}${items === LATE_DEF ? '/def' : ''} ${JSON.stringify(r)}`); if (r.rots < 3) pass = false;
  }
  return { pass, info: rows, summary: 'lv12 full build: every hero (attack and defence build) sustains >=3 full Q-W-E-R rotations from a full mana pool' };
}
async function lateTtk(page) {
  const rows = []; let pass = true;
  // [blue, red, 허용 최대 시간(초)]: 딜러 관련 <= 45~60s, 회복/보호막 탱커가 낀 매치업은 끝나기만 하면 됨(<= 200s; 치유 감소 아이템은 따로 만들 예정) (def.build 그대로, 도망/교전 중단 없이 d1 봇)
  for (const [a, b, lim] of [['azure', 'azure', 45], ['vanguard', 'azure', 45], ['lumina', 'azure', 45], ['beta', 'azure', 60], ['beta', 'harin', 200], ['beta', 'beta', 200], ['harin', 'harin', 200], ['harin', 'lumina', 200]]) {
    const r = await page.evaluate(async ([a, b]) => {
      const bd = (d) => __aos.HERO_DEFS[d].build;
      await T.start({ mode: 'arena', blue: { def: a, level: 12, items: bd(a), bot: 'd1' }, red: { def: b, level: 12, items: bd(b), bot: 'd1' }, seed: 7 }, 7);
      const G = __aos.G; T.run(200); return { t: +G.t.toFixed(0), over: G.over, hp: G.heroes.map((h) => Math.round(h.hp / h.maxhp * 100)) };
    }, [a, b]);
    rows.push(`${a}-${b} ${JSON.stringify(r)} (<=${lim}s)`); if (!r.over || r.t > lim) pass = false;
  }
  return { pass, info: rows, summary: 'lv12 full-build bot duels end in time (dealer matchups <=45-60s, tank matchups <=200s)' };
}
SCENARIOS.push({ name: 'late-mana', fn: lateMana }, { name: 'late-ttk', fn: lateTtk });

/* ------------------------------ 소환사 스펠 / 정글 아이템 ------------------------------ */
/** 아레나(원형 경계, 장애물 없음)에서 사람(p) vs 허수아비(foe). p 는 레벨 6, 스펠 지정. */
const SP_ARENA = `window.SPA = async (spells, def, foeDef, seed) => {
  await T.start({ mode: 'arena', blue: { def: def || 'vanguard', level: 6, items: [], bot: false, spells }, red: { def: foeDef || 'beta', level: 6, items: [], bot: 'dummy' }, seed: seed || 3 }, seed || 3);
  const G = __aos.G, p = G.player, foe = G.heroes.find((h) => h !== p); T.place(p, 0, 0); T.place(foe, 3, 0); p.hp = p.maxhp; p.mp = p.maxmp; p.in.mx = p.in.mz = 0; p.in.atk = false;
  return { G, p, foe, A: __aos };
};`;
async function spellFlash(page) {
  await page.evaluate(SP_ARENA);
  const r = await page.evaluate(async () => {
    const o = {}; let { G, p, foe, A } = await SPA(['flash', 'ignite']);
    T.place(foe, 20, 0); const ok = A.castSpell(p, 0, 1, 0); o.ok = ok; o.moved = p.x; o.cd = p.spells[0].cd; o.again = A.castSpell(p, 0, 1, 0);
    T.run(1); o.cdAfter = p.spells[0].cd < 240 && p.spells[0].cd > 238;   // 쿨감(cdr)이 아닌 실제 시간으로만 감소
    ({ G, p, foe, A } = await SPA(['flash', 'ignite'])); T.place(foe, 20, 0);
    G.obstacles.push({ x: 2.5, z: 0, r: 1 }); T.place(p, 0, 0); A.castSpell(p, 0, 1, 0); o.wallX = p.x;   // 장애물(x 1.5~3.5) 앞에서 멈춘다
    G.obstacles.length = 0; p.spells[0].cd = 0; T.place(p, 19, 0); A.castSpell(p, 0, 1, 0); o.edge = Math.hypot(p.x, p.z); o.R = G.arena.R; o.edgeX = p.x;   // 맵 밖 방지
    T.place(p, 0, 0); p.spells[0].cd = 0; p.in.mx = 0; p.in.mz = 1; A.castSpell(p, 0, null, null); o.dirZ = p.z;   // 조준 없음 → 이동 방향
    T.place(p, 0, 0); p.in.mx = p.in.mz = 0; p.face = Math.PI / 2; p.spells[0].cd = 0; A.castSpell(p, 0, null, null); o.faceX = p.x;   // 이동도 없음 → 바라보는 방향
    return o;
  });
  const bad = [];
  if (!(r.ok && Math.abs(r.moved - 4.5) < 0.35 && r.cd === 240 && !r.again && r.cdAfter)) bad.push('flash move/cd ' + JSON.stringify([r.ok, r.moved, r.cd, r.again, r.cdAfter]));
  if (!(r.wallX < 1.5)) bad.push('wall ' + r.wallX);
  if (!(r.edge <= r.R - 2.5 + 1e-6 && r.edge > 19.9)) bad.push('edge ' + r.edge);
  if (!(r.dirZ > 4 && r.faceX > 4)) bad.push('fallback dir ' + [r.dirZ, r.faceX]);
  return { pass: !bad.length, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : `flash: ${r.moved.toFixed(2)} blink, cd 240, stops at obstacle (x=${r.wallX.toFixed(2)}), stays in arena, move/face fallback` };
}
async function spellIgnite(page) {
  await page.evaluate(SP_ARENA);
  const r = await page.evaluate(async () => {
    const o = {}; const { G, p, foe, A } = await SPA(['ignite', 'flash'], 'beta', 'vanguard');
    foe.maxhp = foe.hp = 5000; foe.hpRegen = 0; foe.armor = 200; foe.shield = 0; T.place(foe, 20, 0); o.far = A.castSpell(p, 0, null, null); o.farCd = p.spells[0].cd;   // 사거리 밖 → 실패, 쿨타임 안 돎
    T.place(foe, 3, 0); const h0 = foe.hp; o.ok = A.castSpell(p, 0, null, null); o.cd = p.spells[0].cd;
    T.run(2.5, () => { T.place(foe, 3, 0); foe.in.atk = false; }); o.mid = h0 - foe.hp; o.grv = A.healMul(foe);
    foe.hp -= 1000; const hh = foe.hp; A.G.player.hp = p.maxhp; const heal = (a) => { const b = foe.hp; foe.hp = Math.min(foe.maxhp, foe.hp + a * A.healMul(foe)); return foe.hp - b; }; o.healDur = heal(100);
    T.run(3.2, () => { T.place(foe, 3, 0); foe.in.atk = false; }); o.total = h0 - 1000 + 60 - foe.hp; o.healAfter = A.healMul(foe); o.expect = A.igniteTotal(p);
    return o;
  });
  const bad = [];
  if (!(!r.far && r.farCd === 0 && r.ok && r.cd === 90)) bad.push('cast/cd ' + JSON.stringify([r.far, r.farCd, r.ok, r.cd]));
  if (!(Math.abs(r.mid - r.expect * 0.5) < r.expect * 0.12)) bad.push(`dot half ${r.mid.toFixed(1)} ~ ${(r.expect / 2).toFixed(1)}`);
  if (!(Math.abs(r.grv - 0.6) < 1e-6 && r.healAfter === 1 && Math.abs(r.healDur - 60) < 1e-6)) bad.push('heal reduce ' + JSON.stringify([r.grv, r.healDur, r.healAfter]));
  if (!(Math.abs(r.total - r.expect) < r.expect * 0.1)) bad.push(`dot total ${r.total.toFixed(1)} ~ ${r.expect}`);
  return { pass: !bad.length, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : `ignite: true-damage DoT ${r.total.toFixed(0)} (=${r.expect}), 40% heal reduction while burning, out-of-range cast refused, cd 90` };
}
async function spellDefence(page) {   // 회복 / 방어막 / 탈진
  await page.evaluate(SP_ARENA);
  const r = await page.evaluate(async () => {
    const o = {};
    { // 회복: 자신 90+15*lv, 이동 속도 +30%; 팀 게임이면 가장 약한 아군에게 절반
      const G = await T.start({ blue: [{ def: 'lumina', player: true, spells: ['heal', 'flash'] }, { def: 'harin' }], red: [{ def: 'beta' }, { def: 'vanguard' }], diff: 1, auto: false }, 5), A = __aos, p = G.player, al = G.heroes.find((h) => h.team === p.team && h !== p);
      G.heroes.filter((h) => h.team !== p.team).forEach((h) => { h.bot = null; T.place(h, 50, 40); }); al.bot = null; p.setLevel(6); al.setLevel(6); p.armor = p.mr = 0;
      p.hp = p.maxhp * 0.2; al.hp = al.maxhp * 0.2; T.place(p, 0, 0); T.place(al, 3, 0); const a0 = al.hp, p0 = p.hp; p.hsp = 0; al.hsp = 0;
      o.healOk = A.castSpell(p, 0, null, null); o.self = p.hp - p0; o.ally = al.hp - a0; o.exp = 90 + 15 * 5; o.ms = A.msMul(p); o.cd = p.spells[0].cd;
      T.place(al, 20, 0); p.spells[0].cd = 0; p.hp = p.maxhp * 0.2; const b0 = al.hp; A.castSpell(p, 0, null, null); o.far = al.hp - b0;   // 반경 밖 아군은 안 받는다
    }
    { // 방어막
      const { G, p, foe, A } = await SPA(['barrier', 'flash']); p.shield = 0; p.armor = 0; const ok = A.castSpell(p, 0, null, null); o.shield = p.shield; o.shExp = 100 + 22 * 5; o.shOk = ok; o.shCd = p.spells[0].cd;
      const h0 = p.hp; A.damage(foe, p, 60, { pure: true }); o.absorbed = p.hp === h0 && p.shield < o.shield; T.run(2.3); o.shGone = p.shield === 0;
    }
    { // 탈진: 둔화 30% + 피해 35% 감소
      const { G, p, foe, A } = await SPA(['exhaust', 'flash'], 'vanguard', 'beta'); p.armor = 0; p.mr = 0; foe.armorPen = 0;
      const h0 = p.hp; A.damage(foe, p, 100, { pure: true }); o.before = h0 - p.hp; p.hp = p.maxhp;
      T.place(foe, 20, 0); o.exFar = A.castSpell(p, 0, null, null); T.place(foe, 3, 0); o.exOk = A.castSpell(p, 0, null, null); o.slow = A.slowSum(foe);
      const h1 = p.hp; A.damage(foe, p, 100, { pure: true }); o.after = h1 - p.hp; T.run(2.8); o.slowEnd = A.slowSum(foe); const h2 = p.hp; A.damage(foe, p, 100, { pure: true }); o.restored = h2 - p.hp; o.exCd = p.spells[0].cd;
    }
    return o;
  });
  const bad = [];
  if (!(r.healOk && Math.abs(r.self - r.exp) < 1 && Math.abs(r.ally - r.exp / 2) < 1 && Math.abs(r.ms - r.ms / r.ms * (r.ms)) < 1e9 && r.ms > 1.25 && r.far === 0 && r.cd === 240)) bad.push('heal ' + JSON.stringify([r.healOk, r.self, r.ally, r.exp, r.ms, r.far, r.cd]));
  if (!(r.shOk && Math.abs(r.shield - r.shExp) < 1 && r.absorbed && r.shGone && r.shCd === 180)) bad.push('barrier ' + JSON.stringify([r.shOk, r.shield, r.shExp, r.absorbed, r.shGone, r.shCd]));
  if (!(!r.exFar && r.exOk && Math.abs(r.slow - 0.3) < 1e-6 && Math.abs(r.after - r.before * 0.65) < 0.01 && r.slowEnd === 0 && Math.abs(r.restored - r.before) < 0.01 && r.exCd > 205 && r.exCd <= 210)) bad.push('exhaust ' + JSON.stringify([r.exFar, r.exOk, r.slow, r.before, r.after, r.slowEnd, r.restored, r.exCd]));
  return { pass: !bad.length, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : `heal self ${r.self.toFixed(0)}/ally ${r.ally.toFixed(0)} +30% ms, barrier ${r.shield.toFixed(0)} for 2 s, exhaust slows 30% and cuts damage 35% for 2.5 s` };
}
async function spellMobility(page) {   // 유체화 / 정화
  await page.evaluate(SP_ARENA);
  const r = await page.evaluate(async () => {
    const o = {};
    { const { G, p, foe, A } = await SPA(['ghost', 'cleanse'], 'beta', 'vanguard'); const ms0 = A.msMul(p), pad = () => { T.place(p, 0, 0); T.place(foe, 0.2, 0); };
      foe.anchor = null; pad(); T.run(0.5, pad); o.pushNo = Math.hypot(p.x - foe.x, p.z - foe.z);   // 겹쳐 있으면 서로 밀려난다
      A.castSpell(p, 0, null, null); o.msGhost = A.msMul(p) / ms0; pad(); o.cd = p.spells[0].cd; T.run(0.3, () => {}); o.ghostOverlap = Math.hypot(p.x - foe.x, p.z - foe.z); T.run(6, () => { pad(); }); o.ms6 = A.msMul(p) / ms0; }
    { const { G, p, foe, A } = await SPA(['cleanse', 'flash'], 'beta', 'vanguard');
      A.G.player.hp = p.maxhp; A.damage(foe, p, 1, {}); const A2 = A; p.stunT = 2; p.rootT = 2; p.silT = 2; p.slows.push({ amt: 0.5, t: 3, src: foe }); T.place(foe, 3, 0);
      o.ok = A.castSpell(p, 0, null, null); o.cleared = p.stunT === 0 && p.rootT === 0 && p.silT === 0 && p.slows.length === 0;
      A.slowSum(p); foe.hp = foe.hp; const ap = (t) => { const s = foe.bot; };
      p.status.applyStun(1.5); p.rootT = 1; p.status.applySlow(0.5, 2, foe); T.run(0.1); o.immune = p.stunT === 0 && p.rootT === 0 && p.slows.length === 0; T.run(1.6); p.status.applyStun(1); o.after = p.stunT > 0; o.cleCd = p.spells[0].cd; }
    return o;
  });
  const bad = [];
  if (!(r.pushNo > 0.5)) bad.push('overlap normally pushed apart: ' + r.pushNo);
  if (!(r.msGhost > 1.39 && r.msGhost < 1.41 && r.ghostOverlap < 0.3 && r.cd === 180 && r.ms6 < 1.01)) bad.push('ghost ' + JSON.stringify([r.msGhost, r.ghostOverlap, r.cd, r.ms6]));
  if (!(r.ok && r.cleared && r.immune && r.after && r.cleCd > 205 && r.cleCd <= 210)) bad.push('cleanse ' + JSON.stringify([r.ok, r.cleared, r.immune, r.after, r.cleCd]));
  return { pass: !bad.length, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : `ghost +40% ms and no unit collision (6 s), cleanse removes stun/root/silence/slow + 1.5 s immunity` };
}
const JG_SETUP = `window.JG = async (def, spells, kind, seed) => {
  const G = await T.start({ blue: [{ def, player: true, spells }], red: [{ def: 'beta' }], diff: 1, auto: false }, seed || 4), A = __aos, p = G.player;
  G.heroes.filter((h) => h !== p).forEach((h) => { h.dead = true; h.respawn = 1e9; }); G.waveT = 1e9; p.setLevel(6); p.hp = p.maxhp * 0.5; p.mp = p.maxmp * 0.5;
  const camp = G.camps.find((c) => c.kind === (kind || 'slime') && c.side < 0 && c.lane < 0); camp.alive = true; camp.members.forEach((m) => m.revive());
  return { G, p, A, camp, m: camp.members[0] };
};`;
async function spellSmite(page) {
  await page.evaluate(JG_SETUP);
  const r = await page.evaluate(async () => {
    const o = {}; const { G, p, A, camp, m } = await JG('vanguard', ['smite', 'flash'], 'wolf');
    camp.members.forEach((x) => { if (x !== m) x.dead = true; }); m.hp = m.maxhp = 3000; T.place(p, m.x + 3, m.z); const h0 = m.hp; m.armor = 500; o.far = 0; o.ok = A.castSpell(p, 0, null, null); o.dmg = h0 - m.hp; o.exp = A.smiteDmg(p, m); o.cd = p.spells[0].cd;   // 방어력 무시(고정 피해)
    T.run(0.1); o.again = A.castSpell(p, 0, null, null); T.run(15); o.back = p.spells[0].cd === 0;
    // 몬스터 체력이 강타 피해 이하면 처치(보스 마무리) + 골드
    m.hp = 100; const g0 = p.gold; T.place(p, m.x + 3, m.z); A.castSpell(p, 0, null, null); o.killed = m.dead; o.gold = p.gold - g0;
    // 챔피언은 불가: 근처에 적 영웅만 있고 몬스터/미니언이 없으면 실패하고 쿨타임이 돌지 않는다
    const e = G.heroes.find((h) => h !== p); e.dead = false; e.hp = e.maxhp; e.bot = null; T.place(e, p.x + 2, p.z); p.spells[0].cd = 0; const eh = e.hp; o.hero = A.castSpell(p, 0, null, null); o.heroHp = eh - e.hp; o.heroCd = p.spells[0].cd;
    for (const u of G.units) if (u.type === 'minion') u.dead = true; return o;
  });
  const bad = [];
  if (!(r.ok && Math.abs(r.dmg - r.exp) < 0.5 && r.cd === 15 && !r.again && r.back)) bad.push('smite ' + JSON.stringify([r.ok, r.dmg, r.exp, r.cd, r.again, r.back]));
  if (!(r.killed && r.gold >= 12)) bad.push('finish ' + JSON.stringify([r.killed, r.gold]));
  if (!(!r.hero && r.heroHp === 0 && r.heroCd === 0)) bad.push('hero must be untargetable ' + JSON.stringify([r.hero, r.heroHp, r.heroCd]));
  return { pass: !bad.length, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : `smite: ${r.dmg.toFixed(0)} true damage to a monster (lv6), kills a weakened one, cd 15, cannot hit champions` };
}
async function spellBotUse(page) {
  await page.evaluate(JG_SETUP);
  const rows = []; let pass = true;
  { // 아레나 봇 대 봇 (만렙, 기본 스펠 점멸+점화): 한 판에서 스펠이 실제로 쓰인다
    const r = await page.evaluate(async () => {
      let tot = 0; const used = {};
      for (const [a, b, seed] of [['vanguard', 'beta', 7], ['azure', 'harin', 8], ['lumina', 'vanguard', 9]]) {
        await T.start({ mode: 'arena', blue: { def: a, level: 12, items: __aos.HERO_DEFS[a].build, bot: 'd2' }, red: { def: b, level: 12, items: __aos.HERO_DEFS[b].build, bot: 'd2' }, seed }, seed);
        T.run(90); for (const h of __aos.G.heroes) for (const s of h.spells) { tot += s.n; used[s.id] = (used[s.id] || 0) + s.n; }
      }
      return { tot, used };
    });
    rows.push('arena bots ' + JSON.stringify(r)); if (r.tot < 1) pass = false;
  }
  { // 정글러 봇은 강타로 체력이 낮은 몬스터를 마무리한다 (h.role === 'jungle' → 강타 필수)
    const r = await page.evaluate(async () => {
      const { G, p, A, camp, m } = await JG('harin', null, 'wolf'), jg = G.heroes.find((h) => h !== p);
      jg.dead = false; jg.hp = jg.maxhp; jg.role = 'jungle'; jg.setSpells(null, 'jungle'); const has = jg.spells.some((s) => s.id === 'smite');
      p.dead = true; p.respawn = 1e9; T.place(jg, m.x + 2, m.z); camp.members.forEach((x) => { if (x !== m) x.dead = true; }); m.hp = 80; m.lastHeroHitBy = jg; m.lastDmgT = G.t;
      T.run(3, () => { if (!m.dead) T.place(jg, m.x + 2, m.z); });
      return { has, n: jg.spells.find((s) => s.id === 'smite').n, dead: m.dead, set: jg.spells.map((s) => s.id).join() };
    });
    rows.push('jungle bot ' + JSON.stringify(r)); if (!(r.has && r.n >= 1 && r.dead)) pass = false;
  }
  return { pass, info: rows, summary: 'bots use summoner spells: arena d2 duels cast >=1 spell, jungler bot smites a weakened monster' };
}
async function itemJungle(page) {
  await page.evaluate(JG_SETUP);
  const r = await page.evaluate(async () => {
    const o = {};
    { let m3_; const { G, p, A, camp, m } = await JG('beta', ['flash', 'smite'], 'slime'); p.inv = []; A.recalc(p); m.armor = 0; m.mr = 0; const m2 = camp.members[1]; m2.armor = 0; m2.mr = 0;
      const d0 = A.damage(p, m, 100, { pure: true }); m.hp = m.maxhp; p.inv = ['jtooth']; A.recalc(p); const d1 = A.damage(p, m, 100, { pure: true }); o.ratio = d1 / d0;
      const dmin = A.damage(p, G.units.find((u) => u.type === 'minion') || p, 0, {}); o.stat = [p.jgDmg, p.jgHeal, p.jgMana, p.jgGold];
      // 처치 보상: 체력/마나 회복, 골드 +4, 충전
      m.hp = 1; p.hp = p.maxhp * 0.5; p.mp = p.maxmp * 0.5; const hp0 = p.hp, mp0 = p.mp, g0 = p.gold; A.damage(p, m, 50, { pure: true }); o.dead = m.dead; o.heal = p.hp - hp0; o.mana = p.mp - mp0; o.gold = p.gold - g0; o.charge = p.jgN; o.mg = m.gold;
      // 강타 사용으로도 충전
      T.place(p, m2.x + 3, m2.z); const n0 = p.jgN; A.castSpell(p, 1, null, null); o.smiteCharge = p.jgN - n0; m2.revive(); m3_ = camp.members[2]; m3_.revive();
      // 진화 (몬스터 12마리 → 발톱, 36마리 → 숲의 지배자)
      p.jgN = 11; m2.hp = 1; A.damage(p, m2, 50, { pure: true }); o.evo1 = p.inv.join(); o.evoMs = p.maxhp;
      p.jgN = 35; const m3 = m3_; m3.hp = 1; A.damage(p, m3, 50, { pure: true }); o.evo2 = p.inv.join(); o.kingMs = A.msMul(p); o.kingStat = p.jgBoss;
    }
    { // 정글 수호자: 몬스터 처치 시 보호막, 보스 피해 증가
      const { G, p, A, camp, m } = await JG('beta', ['flash', 'smite'], 'slime'); p.inv = ['l_jwarden']; A.recalc(p); m.armor = 0; m.hp = 1; p.shield = 0; A.damage(p, m, 50, { pure: true }); o.warden = p.shield; o.wExp = 60 + 0.06 * p.maxhp;
      const boss = G.camps.find((c) => c.kind === 'boss'); const b = boss.members[0]; b.revive(); b.armor = 0; const x0 = b.hp; A.damage(p, b, 100, { pure: true }); o.bossDmg = (x0 - b.hp) / 100;
    }
    { // 정글러 봇 구매: 정글 시작템으로 시작
      const { G, p, A } = await JG('vanguard', null, 'slime'), jg = G.heroes.find((h) => h !== p); jg.dead = false; jg.role = 'jungle'; jg.gold = 1000; jg.inv = []; jg.bot.queue = []; jg.bot.buyIdx = 0; A.botBuy(jg); o.botInv = jg.inv.join(); o.start = A.startItemsFor(jg).join(); jg.role = null; o.startPlain = A.startItemsFor(jg).join();
    }
    return o;
  });
  const bad = [];
  if (!(Math.abs(r.ratio - 1.25) < 1e-6)) bad.push('monster damage x1.25: ' + r.ratio);
  if (!(r.dead && Math.abs(r.heal - 40) < 1.01 && Math.abs(r.mana - 25) < 1.01 && r.gold === r.mg + 4 && r.charge === 1)) bad.push('kill reward ' + JSON.stringify([r.dead, r.heal, r.mana, r.gold, r.mg, r.charge]));
  if (r.smiteCharge !== 1) bad.push('smite charge ' + r.smiteCharge);
  if (!(r.evo1.includes('jclaw') && !r.evo1.includes('jtooth') && r.evo2.includes('l_jking') && r.kingMs > 1 && r.kingStat === 0.2)) bad.push('evolve ' + JSON.stringify([r.evo1, r.evo2, r.kingMs, r.kingStat]));
  if (!(Math.abs(r.warden - r.wExp) < 1 && Math.abs(r.bossDmg - 1.5) < 1e-6)) bad.push('warden ' + JSON.stringify([r.warden, r.wExp, r.bossDmg]));
  if (!(r.botInv.startsWith('jtooth') && !r.botInv.includes('dsword') && r.start.startsWith('jtooth') && r.startPlain.startsWith('dshield'))) bad.push('bot start ' + JSON.stringify([r.botInv, r.start, r.startPlain]));
  return { pass: !bad.length, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : `jungle items: monster dmg x1.25, kill heal ${r.heal.toFixed(0)}hp/${r.mana.toFixed(0)}mp +4 gold, smite charges, evolves jtooth -> jclaw (12) -> l_jking (36), warden shield + boss dmg, jungler bot starts with jtooth` };
}
async function shopJungle(page) {
  await page.evaluate(JG_SETUP);
  const r = await page.evaluate(async () => {
    const { G, p, A } = await JG('beta', null, 'slime'); p.gold = 5000; const o = {};
    o.all = A.shopView('all', 'all'); o.jg = A.shopView('all', 'pos:정글'); o.names = [...document.querySelectorAll('#shgrid .gi .gn')].map((e) => e.textContent); o.tank = A.shopView('all', 'pos:탱커');
    o.btn = [...document.querySelectorAll('#shflt button')].map((b) => b.textContent); o.rec = A.shopView('rec', 'all');
    o.jtooth = A.buyQuote(p, 'jtooth'); p.inv = []; A.recalc(p); o.buy = A.buyItem(p, 'jtooth') && A.buyItem(p, 'jclaw'); o.inv = p.inv.join(); o.price = 5000 - p.gold;
    return o;
  });
  const bad = [];
  if (!(r.btn.includes('정글') && r.jg === 4 && ['야생 사냥꾼의 이빨', '야생 사냥꾼의 발톱', '숲의 지배자', '정글 수호자'].every((n) => r.names.includes(n)))) bad.push('jungle filter ' + JSON.stringify([r.btn, r.jg, r.names]));
  if (!(r.all > r.jg && r.tank > 0)) bad.push('other filters ' + [r.all, r.tank]);
  if (!(r.buy && r.inv === 'jclaw' && r.price === 700)) bad.push('recipe buy ' + JSON.stringify([r.buy, r.inv, r.price]));
  return { pass: !bad.length, info: bad.concat([JSON.stringify(r)]), summary: bad.length ? bad[0] : `shop: '정글' filter shows ${r.jg} jungle items (of ${r.all}), jtooth + jclaw recipe = 700 gold` };
}
SCENARIOS.push({ name: 'spell-flash', fn: spellFlash }, { name: 'spell-ignite', fn: spellIgnite }, { name: 'spell-defence', fn: spellDefence }, { name: 'spell-mobility', fn: spellMobility }, { name: 'spell-smite', fn: spellSmite }, { name: 'spell-bot-use', fn: spellBotUse }, { name: 'item-jungle', fn: itemJungle }, { name: 'shop-jungle-filter', fn: shopJungle });
/* ------------------------------ 5 vs 5 (탑 정글 미드 원딜 서포터) ------------------------------ */
/** 5개 역할의 라인/정글 배정, 양 팀 대칭, 영웅 겹침 처리, 역할 선택에 따른 구성 */
async function fiveAssign(page) {
  const r = await page.evaluate(async () => {
    const A = __aos, out = {};
    const sig = (G, t) => G.heroes.filter((h) => h.team === t).map((h) => h.role + ':' + h.li + ':' + h.defKey).join(',');
    let G = await T.start(A.make5v5Cfg({ role: 'mid' }), 1); out.mid = [sig(G, 0), sig(G, 1)]; out.n = G.heroes.length; out.player = G.player && G.player.role; out.bots = G.heroes.filter((h) => h.bot).length; out.pol = G.heroes.filter((h) => h.bot).map((h) => h.bot.policy.constructor.name).join();
    out.tm = G.heroes.map((h) => h.team).join('');
    G = await T.start(A.make5v5Cfg({ role: 'support', def: 'vanguard' }), 2); out.sup = [sig(G, 0), sig(G, 1)];
    G = await T.start(A.make5v5Cfg({ role: 'jungle', def: 'azure' }), 3); out.jg = [sig(G, 0), sig(G, 1)];
    out.dupFree = ['vanguard', 'beta', 'harin', 'lumina', 'azure'].every((d) => [A.composeTeam({ role: 'top', def: d })].every((t) => new Set(t.map((x) => x.def)).size === 5));
    return out;
  });
  const lane = (sg) => sg.split(',').map((x) => x.split(':').slice(0, 2).join(':')).join(',');
  const want = 'top:0,jungle:1,mid:1,adc:2,support:2';
  const sym = (p) => lane(p[0]) === want && lane(p[1]) === want;
  const defs = (sg) => sg.split(',').map((x) => x.split(':')[2]);
  const pass = sym(r.mid) && sym(r.sup) && sym(r.jg) && r.n === 10 && r.player === 'mid' && r.bots === 9 && r.dupFree && r.tm === '0000011111'
    && r.mid[0].includes('top:0:harin') && r.mid[0].includes('jungle:1:beta') && r.mid[0].includes('mid:1:azure') && r.mid[0].includes('adc:2:vanguard') && r.mid[0].includes('support:2:lumina') && r.mid[1] === r.mid[0]
    && new Set(defs(r.sup[0])).size === 5 && defs(r.sup[0])[4] === 'vanguard' && new Set(defs(r.jg[0])).size === 5 && defs(r.jg[0])[1] === 'azure';
  return { pass, info: [JSON.stringify(r)], summary: `5v5 assignment: 10 heroes (9 bots), roles→lanes ${want} on both teams, default comp harin/beta/azure/vanguard/lumina, my pick fixed + no duplicates inside my team, enemy mirrors the default` };
}
/** 5v5 풀게임(봇): 정글러가 캠프를 치우고 갱킹을 시도, 서포터가 원딜 곁에 머물고, 게임이 끝난다 */
async function fiveRoles(page) {
  const before = page.errors.length;
  const r = await page.evaluate(async () => {
    const G = await T.start({ ...__aos.make5v5Cfg({ role: 'mid' }), auto: true }, 5);
    const hs = G.heroes, jg = hs.filter((h) => h.role === 'jungle'), pairs = [0, 1].map((t) => [hs.find((h) => h.team === t && h.role === 'adc'), hs.find((h) => h.team === t && h.role === 'support')]);
    const near = [0, 0], tot = [0, 0], cs = hs.map(() => 0), lane = hs.map(() => ({ n: 0, own: 0 }));
    const L = __aos.Lane;
    T.run(1800, (G, i) => {
      if (i % 15) return;
      pairs.forEach(([a, b], t) => { if (a.dead || b.dead || (Math.abs(a.x) > 50 && Math.abs(b.x) > 50)) return; tot[t]++; if (Math.hypot(a.x - b.x, a.z - b.z) <= 6) near[t]++; });
      hs.forEach((h, k) => { if (h.dead || !h.bot || h.role === 'jungle' || h.role === 'support') return; if (Math.abs(h.x) > 50) return; lane[k].n++; if (L.projectToLane(h, h.li).d < 16) lane[k].own++; });
    });
    return { over: G.over, t: Math.round(G.t), nexusDead: G.nexus.some((n) => n.dead), supNear: near.map((n, t) => +(n / Math.max(1, tot[t])).toFixed(2)), jg: jg.map((h) => h.bot ? { team: h.team, camps: h.bot.stats.camps, gank: h.bot.stats.gank, arr: h.bot.stats.gankArr, lv: h.level, goalT: Object.fromEntries(Object.entries(h.bot.stats.goalT).map(([k, v]) => [k, Math.round(v)])) } : null),
      lanerOwn: lane.map((l) => l.n ? +(l.own / l.n).toFixed(2) : null), lv: hs.map((h) => h.level), cs: hs.map((h) => h.cs), kd: hs.map((h) => h.kills + '/' + h.deaths) };
  });
  r.errors = page.errors.length - before;
  const jgs = r.jg.filter(Boolean), gank = jgs.reduce((a, j) => a + j.gank, 0), camps = jgs.reduce((a, j) => a + j.camps, 0);
  const pass = r.errors === 0 && r.over && r.nexusDead && r.t <= 1800 && gank >= 1 && jgs.every((j) => j.camps >= 6) && r.supNear.every((v) => v >= 0.7);
  return { pass, info: [JSON.stringify(r)], summary: `5v5 bot game ended t=${r.t}s (nexus ${r.nexusDead}); junglers cleared ${jgs.map((j) => j.camps).join('/')} camps, ${gank} gank attempts (${jgs.map((j) => j.arr).join('/')} arrived); supports within 6 of adc ${r.supNear.join('/')}; ${r.errors} page errors` };
}
/** 5v5 성능: 헤드리스 sim ms/틱 (목표 3ms 이하), 1v1(3라인) 대비 */
async function fivePerf(page) {
  const r = await page.evaluate(async () => {
    const meas = async (cfg, seed) => { const G = await T.start(cfg, seed); T.run(240); const t0 = performance.now(), t1 = G.t; T.run(60); const n = Math.round((G.t - t1) / T.DT); return { ms: +((performance.now() - t0) / Math.max(1, n)).toFixed(2), units: G.units.length, t: Math.round(G.t) }; };
    const one = await meas({ blue: [{ def: 'vanguard' }], red: [{ def: 'beta' }], diff: 1, auto: true, lanes: [0, 1, 2] }, 9);
    const five = await meas({ ...__aos.make5v5Cfg({ role: 'mid' }), auto: true }, 9);
    const worst = await meas({ ...__aos.make5v5Cfg({ role: 'mid' }), auto: true }, 11); return { one, five, worst };
  });
  const pass = r.five.ms <= 3 && r.worst.ms <= 3;
  return { pass, info: [JSON.stringify(r)], summary: `sim ms/tick (headless, t=240..300 s): 1v1 ${r.one.ms} (${r.one.units} units) vs 5v5 ${r.five.ms}/${r.worst.ms} (${r.five.units} units); limit 3` };
}
SCENARIOS.push({ name: '5v5-assign', fn: fiveAssign }, { name: '5v5-roles', fn: fiveRoles }, { name: '5v5-perf', fn: fivePerf });

/* ------------------------------ main ------------------------------ */
(async () => {
  const browser = await chromium.launch({ args: LAUNCH_ARGS });
  let failed = 0;
  try {
    const page = await openPage(browser);
    if (BENCH) {
      const i = argv.indexOf('--bench');
      await bench(page, +argv[i + 1] || 6, +argv[i + 2] || 1);
    } else {
      const list = SCENARIOS.filter((s) => !ONLY || s.name === ONLY);
      if (!list.length) { console.error('no such scenario: ' + ONLY + ' (have: ' + SCENARIOS.map((s) => s.name).join(', ') + ')'); process.exit(2); }
      for (const sc of list) {
        const t0 = Date.now();
        let res;
        try { res = await sc.fn(page, { seeds: SEEDS }); } catch (e) { res = { pass: false, info: [], summary: 'scenario threw: ' + (e && e.message || e) }; }
        if (!res.pass) failed++;
        console.log(`${res.pass ? 'PASS' : 'FAIL'}  ${sc.name}  [${((Date.now() - t0) / 1000).toFixed(0)}s]  ${res.summary}`);
        if (VERBOSE || !res.pass) for (const l of res.info) console.log('        ' + l);
      }
      console.log(failed ? `\n${failed} scenario(s) FAILED` : '\nall scenarios passed');
    }
  } finally { await browser.close(); }
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

/** 골드 규칙: 미니언·정글몹은 막타 영웅만, 영웅 처치는 어시스트(10초 안, 현상금 40%)에게도 */
async function goldLastHit(page) {
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'vanguard' }, { def: 'beta' }], red: [{ def: 'harin' }, { def: 'azure' }], diff: 1, auto: true, lanes: [1] }, 5), A = __aos, [a, b] = G.heroes.filter((h) => h.team === 0), [e1, e2] = G.heroes.filter((h) => h.team === 1);
    const o = {}, mins = (team) => G.units.find((q) => q.type === 'minion' && q.team === team && !q.dead); let n = 0; while (n++ < 400 && !(mins(0) && mins(1))) T.run(0.5);
    const goldOf = (h) => h.gold;
    // 1) 미니언: a 가 때리고 포탑/미니언이 마무리 → 아무도 골드 없음. a 가 마무리 → a 만.
    const m1 = mins(1);
    if (!m1) return { err: 'no minion' };
    const g0 = [goldOf(a), goldOf(b)]; A.damage(a, m1, 1, { quiet: true }); m1.hp = 1; A.damage(mins(0) || e1, m1, 999);
    o.nonHeroKill = [goldOf(a) - g0[0], goldOf(b) - g0[1]];
    n = 0; while (n++ < 400 && !mins(1)) T.run(0.5); const m2 = mins(1); if (!m2) return { err: 'no minion 2', o };
    const g1 = [goldOf(a), goldOf(b)]; A.damage(b, m2, 1, { quiet: true }); m2.hp = 1; A.damage(a, m2, 999);
    o.heroLast = [goldOf(a) - g1[0], goldOf(b) - g1[1]];
    // 2) 영웅 킬: b 가 먼저 때리고 a 가 마무리 → b 는 40% + 어시스트 1, 10초 지나면 없음
    const bounty = 300 + 20 * e1.level, ass0 = b.assists || 0, g2 = [goldOf(a), goldOf(b)];
    e1.hp = e1.maxhp; A.damage(b, e1, 10); T.run(1); e1.hp = 5; A.damage(a, e1, 999);
    o.assist = [Math.round(goldOf(a) - g2[0]), Math.round(goldOf(b) - g2[1]), bounty, (b.assists || 0) - ass0];
    e2.hp = e2.maxhp; const ass1 = b.assists || 0, g3 = goldOf(b); A.damage(b, e2, 10); T.run(11); e2.hp = 5; A.damage(a, e2, 999);
    o.stale = [Math.round(goldOf(b) - g3), (b.assists || 0) - ass1];
    return o;
  });
  const near = (x, y) => Math.abs(x - y) < 40;   // 수동 골드 수입(초당)이 섞이므로 오차 허용
  const pass = !r.err && r.nonHeroKill[0] < 40 && r.nonHeroKill[1] < 40 && r.heroLast[0] > 5 && r.heroLast[1] < 40 && near(r.assist[1], Math.round(r.assist[2] * 0.4)) && r.assist[3] === 1 && r.stale[1] === 0 && r.stale[0] < 40;
  return { pass, info: [JSON.stringify(r)], summary: 'minion gold only to the last-hitting hero (tower/minion finish = nobody); hero kill pays assisters within 10 s 40% of the bounty (assists+1), stale damage pays nothing' };
}
SCENARIOS.push({ name: 'gold-lasthit', fn: goldLastHit });
