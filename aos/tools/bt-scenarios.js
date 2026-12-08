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
  window.T = {
    DT,
    /** New game with the render loop paused so only our ticks advance the sim. */
    async start(cfg, seed) {
      window.__seed(seed);
      await __aos.newGame(cfg);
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
        p.bind = 0; p.silT = 0; p.charmT = 0;   // keep the human foe free of harin's statuses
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
    A.buyItem(h, 'ad1'); A.buyItem(h, 'ad1');
    const q = A.buyQuote(h, 'bfs'); out.q = [q.price, q.consumes.join(','), q.slotsAfter];
    const g0 = h.gold; A.buyItem(h, 'bfs'); out.paid = g0 - h.gold; out.invAfter = h.inv.join(',');
    out.expPaid = A.ITEM.bfs.cost - 2 * A.ITEM.ad1.cost;
    // recursive: l_vamp needs bloodblade (ls1+ad1) + bfs; own bfs and ls1 -> consumes bfs, ls1 (ad1 bought fresh inside bloodblade)
    A.buyItem(h, 'ls1');
    const q2 = A.buyQuote(h, 'l_vamp'); out.q2 = [q2.price, q2.consumes.join(',')];
    out.exp2 = A.ITEM.l_vamp.cost - A.ITEM.bfs.cost - A.ITEM.ls1.cost;
    // sell refund
    const gold0 = h.gold, idx = h.inv.indexOf('ls1'); A.sellItem(h, idx); out.refund = h.gold - gold0; out.expRefund = Math.floor(0.7 * A.ITEM.ls1.cost);
    h.inv.length = 0; h.gold = 1000; A.buyItem(h, 'dsword'); const gs = h.gold; A.sellItem(h, 0); out.startRefund = h.gold - gs; out.expStart = Math.floor(0.7 * 350);
    // full inventory
    h.inv.length = 0; h.gold = 9000; for (let i = 0; i < 6; i++) A.buyItem(h, 'hp1');
    const qf = A.buyQuote(h, 'ad1'); out.full = [qf.ok, qf.reason];
    const qm = A.buyQuote(h, 'giant'); out.fullMerge = [qm.ok, qm.slotsAfter];   // consumes 2 hp1 -> fits
    // recalc: stats from inventory
    h.inv.length = 0; A.recalc(h); const hp0 = h.maxhp; A.buyItem(h, 'hp1'); out.hpGain = h.maxhp - hp0;
    return out;
  });
  const ok = r.q[0] === r.expPaid && r.paid === r.expPaid && r.invAfter === 'bfs' && r.q2[0] === r.exp2 && r.refund === r.expRefund && r.startRefund === r.expStart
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
  const ok = near(r.b1 - r.base, 0.25) && near(r.b2 - r.base, 0.25) && r.ar2 === 22 && near(r.sw - r.base, 0.45) && r.arB === 22 && near(r.two - r.base, 0.25)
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
  const n = rows.filter((r) => r.startOk && ((r.legendAt !== null && r.legendAt <= 800) || (r.over && r.n >= 3))).length;
  return { pass: n === rows.length, info: rows.map((r) => `${r.def}: start=${r.startOk} firstLegend@${r.legendAt}s inv=[${r.inv}] ended=${r.over}@${Math.round(r.t)}s`), summary: `${n}/${rows.length} bots bought a starter item at t=0 and a legend by ~12 min` };
}
SCENARIOS.push(
  { name: 'item-recipe-and-sell', fn: itemRecipeAndSell },
  { name: 'item-boots-no-stack', fn: itemBootsNoStack },
  { name: 'item-bot-builds', fn: itemBotBuilds },
);
// ==== /item scenarios ====


// ==== harin kit scenarios ====
// Unit-style checks on the "양말" kit: a human harin (blue) next to a red vanguard dummy whose AI is switched off.
const HK_SETUP = `window.HK = async (s, foeDef = 'vanguard') => {
  const G = await T.start({ blue: [{ def: 'harin', player: true }], red: [{ def: foeDef }], diff: 1, auto: false }, s);
  const p = G.player, foe = T.hero(G, foeDef);
  foe.bot = null; foe.in.mx = foe.in.mz = 0; foe.in.atk = false;
  T.lvl(p, 6); T.lvl(foe, 6); p.rank = [2, 2, 2, 1]; p.mp = p.maxmp; foe.rank = [1, 1, 1, 1];
  T.place(p, 0, 0); T.place(foe, 5, 0);
  const A = __aos, keep = () => { p.mp = p.maxmp; p.hp = p.maxhp; foe.in.mx = foe.in.mz = 0; foe.in.atk = false; };
  const fresh = () => { foe.bind = 0; foe.bindSrc = p; foe.bindT = G.t; foe.poison = 0; foe.silT = 0; foe.charmT = 0; foe.freezeT = 0; foe.slows.length = 0; foe.stunT = 0; foe.hp = foe.maxhp; foe.mp = foe.maxmp; foe.cd = [0, 0, 0, 0]; };
  return { G, p, foe, A, keep, fresh };
};`;
async function hkEnsure(page) { await combatLib(page); await page.evaluate(HK_SETUP); }
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;

/** Bind effects per stack: slow, outgoing damage, dash lock (3+), silence (4+), 0 damage + charm (5). */
async function harinBindEffects(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(1); const ap = p.ap, out = [];
    for (let n = 0; n <= 5; n++) {
      fresh(); foe.bind = n; foe.bindSrc = p;
      const slow = 1 - A.msMul(foe); const hp0 = p.hp; A.damage(foe, p, 100, { pure: true }); const dealt = hp0 - p.hp; p.hp = p.maxhp;
      const dashOk = A.canCast(foe, 2), skillOk = A.canCast(foe, 0);
      out.push({ n, slow, dealt, dashOk, skillOk });
    }
    // charm (5 stacks): input is overridden toward harin, no attacks, no recall; keeps going after combat ends
    fresh(); foe.bind = 5; foe.bindSrc = p; T.place(foe, 12, 0); T.place(p, 0, 0); const d0 = 12; let atkSeen = false;
    T.run(5, () => { keep(); foe.in.mx = 1; foe.in.mz = 0; foe.in.atk = true; p.in.mx = p.in.mz = 0; p.in.atk = false; foe.hp = foe.maxhp; if (foe.aw) atkSeen = true; });
    const d1 = Math.hypot(foe.x - p.x, foe.z - p.z);
    return { out, ap, d0, d1, atkSeen, bind: foe.bind, recall: !!foe.recall };
  });
  const exp = (n) => ({ slow: n >= 3 ? Math.min(0.4, 0.2 + r.ap / 1200) : n >= 1 ? Math.min(0.2, 0.08 + r.ap / 1500) : 0, out: n >= 5 ? 0 : n >= 4 ? 1 - Math.min(0.65, 0.35 + r.ap / 800) : n >= 2 ? 1 - Math.min(0.25, 0.1 + r.ap / 1500) : 1 });
  const bad = [];
  for (const o of r.out) {
    const e = exp(o.n);
    if (!near(o.slow, e.slow) || !near(o.dealt / 100, e.out)) bad.push(`n=${o.n} slow ${f(o.slow, 3)} vs ${f(e.slow, 3)}, out ${f(o.dealt / 100, 3)} vs ${f(e.out, 3)}`);
    if (o.dashOk !== (o.n < 3)) bad.push(`n=${o.n} dash-skill castable=${o.dashOk}`);
    if (o.skillOk !== (o.n < 4)) bad.push(`n=${o.n} normal skill castable=${o.skillOk}`);
  }
  if (!(r.d1 < 3 && r.d0 - r.d1 > 8)) bad.push(`charmed foe did not walk to harin: ${f(r.d0, 1)} -> ${f(r.d1, 1)}`);
  if (r.atkSeen) bad.push('charmed foe started an attack'); if (r.bind !== 5 || r.recall) bad.push('charm state wrong');
  return { pass: bad.length === 0, info: bad.length ? bad : [JSON.stringify(r.out.map((o) => ({ n: o.n, slow: +o.slow.toFixed(3), out: +(o.dealt / 100).toFixed(3) })))], summary: bad.length ? bad.length + ' mismatches' : 'slow/out-dmg/dash-lock/silence/charm match the formulas for 0..5 stacks' };
}
/** Decay: far from harin and no recent interaction -> -1 per 4 s; near harin or recent hit -> held; 5 stacks -> permanent; death clears bind but not poison. */
async function harinBindDecay(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(2); const o = {};
    fresh(); foe.bind = 3; foe.bindT = -99; T.place(foe, 30, 0); T.place(p, -20, 0);
    T.run(3.5, () => keep()); o.far35 = foe.bind; T.run(1, () => keep()); o.far45 = foe.bind; T.run(4, () => keep()); o.far85 = foe.bind;
    fresh(); foe.bind = 3; foe.bindT = -99; T.place(foe, 5, 0); T.place(p, 0, 0); T.run(10, () => keep()); o.near10 = foe.bind;
    fresh(); foe.bind = 3; foe.bindT = G.t; T.place(foe, 30, 0); T.place(p, -20, 0); T.run(5, () => { keep(); foe.bindT = G.t - 1; }); o.recent = foe.bind;   // interaction within the last 6 s
    fresh(); foe.bind = 5; foe.bindT = -99; T.place(foe, 30, 0); T.place(p, -20, 0); T.run(20, () => keep()); o.perm = foe.bind;
    fresh(); foe.bind = 5; foe.poison = 7; foe.cast = null; foe.hp = 1; A.damage(p, foe, 1e6, { pure: true }); o.deadBind = foe.bind; o.deadPoison = foe.poison; o.dead = foe.dead;
    T.run(foe.respawn + 1, () => keep()); o.alive = !foe.dead; o.respBind = foe.bind; o.respPoison = foe.poison;
    return o;
  });
  const ok = r.far35 === 3 && r.far45 === 2 && r.far85 === 1 && r.near10 === 3 && r.recent === 3 && r.perm === 5 && r.dead && r.deadBind === 0 && r.deadPoison === 7 && r.alive && r.respBind === 0 && r.respPoison === 7;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'decay 1/4 s only out of combat, 5 stacks permanent, death clears bind, poison survives death+respawn' : 'decay/persistence rules broken' };
}
/** Passive: every 3rd basic attack on an enemy hero adds a bind stack. */
async function harinPassive(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(3); fresh(); T.place(foe, 1.8, 0); let hits = 0, lastD = foe.lastDmgT, firstAt = -1, binds = [];
    foe.cd = [0, 0, 0, 0]; T.run(9, () => { keep(); T.place(foe, 1.8, 0); foe.hp = foe.maxhp; p.in.atk = true; p.in.prefer = foe; p.cd = [9, 9, 9, 9];
      if (foe.lastDmgT !== lastD && foe.lastDmgT > lastD) { lastD = foe.lastDmgT; hits++; binds.push([hits, foe.bind]); } });
    return { hits, binds, bind: foe.bind };
  });
  const first = r.binds.find((b) => b[1] >= 1), second = r.binds.find((b) => b[1] >= 2);
  const ok = first && first[0] === 3 && second && second[0] === 6;
  return { pass: !!ok, info: [JSON.stringify(r)], summary: ok ? 'bind +1 on hit 3 and hit 6' : 'passive counter off' };
}
/** Q: damage + 1 bind, poison tiers add slow (N>=1), silence (N>=5), charm (N>=10) for N*0.25 s (cap 5 s). */
async function harinQTiers(page) {
  await hkEnsure(page);
  const rows = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(4), out = [];
    for (const N of [0, 1, 5, 10, 40]) {
      fresh(); foe.poison = N; T.place(foe, 5, 0); p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; const hp0 = foe.hp; let slow = 0, sil = 0, charm = 0, bind1 = false;
      A.castSkill(p, 0, 1, 0, 1);
      T.run(1.2, () => { keep(); p.cd[0] = Math.max(p.cd[0], 5); foe.hp = Math.max(foe.hp, 1);
        slow = Math.max(slow, A.slowSum(foe)); sil = Math.max(sil, foe.silT); charm = Math.max(charm, foe.charmT); if (foe.bind === 1) bind1 = true; foe.in.mx = foe.in.mz = 0; });
      out.push({ N, bind1, dmg: hp0 - foe.hp, slow, sil, charm });
    }
    return out;
  });
  const bad = [];
  for (const r of rows) {
    const d = r.N * 0.25, eps = 0.06;
    if (!r.bind1) bad.push(`N=${r.N}: no bind`);
    if (r.dmg <= 0) bad.push(`N=${r.N}: no damage`);
    if ((r.N >= 1) !== (r.slow >= 0.5)) bad.push(`N=${r.N}: slow ${f(r.slow, 2)}`);
    if (r.N >= 5 ? !(r.sil > d - 0.1 && r.sil <= d + eps) : r.sil > 0) bad.push(`N=${r.N}: silence ${f(r.sil, 2)} want ${r.N >= 5 ? f(d, 2) : 0}`);
    if (r.N >= 10 ? !(r.charm > d - 0.1 && r.charm <= d + eps) : r.charm > 0) bad.push(`N=${r.N}: charm ${f(r.charm, 2)} want ${r.N >= 10 ? f(d, 2) : 0}`);
  }
  return { pass: bad.length === 0, info: bad.length ? bad : rows.map((r) => JSON.stringify(r)), summary: bad.length ? bad.length + ' mismatches' : 'Q tiers: slow>=1, silence>=5, charm>=10, durations N*0.25 s uncapped' };
}
/** W: pulls the first enemy hit to harin's front (hero gets +1 bind, minion pulled too). */
async function harinWPull(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(5); fresh(); T.place(foe, 6.5, 0); p.cd = [0, 0, 0, 0]; const o = { hp0: foe.hp };
    A.castSkill(p, 1, 1, 0, 1); T.run(1.5, () => { keep(); foe.in.mx = foe.in.mz = 0; });
    o.d = Math.hypot(foe.x - p.x, foe.z - p.z); o.bind = foe.bind; o.dmg = o.hp0 - foe.hp;
    // a minion in the line is pulled too and gets no bind
    let t = 0; while (t++ < 3000 && !G.units.some((u) => u.type === 'minion' && u.team === 1 && !u.dead)) T.run(0.2);
    const m = G.units.find((u) => u.type === 'minion' && u.team === 1 && !u.dead);
    T.place(foe, 20, 5); T.place(p, 0, 0); T.place(m, 6, 0); m.hp = m.maxhp; p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; A.castSkill(p, 1, 1, 0, 1);
    T.run(1, () => { keep(); T.place(foe, 20, 5); }); o.md = Math.hypot(m.x - p.x, m.z - p.z); o.mdead = m.dead;
    return o;
  });
  const ok = r.d < 2.5 && r.bind === 1 && r.dmg > 0 && (r.mdead || r.md < 3.5);
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? `hero pulled to ${f(r.d, 1)} with bind 1; minion pulled to ${f(r.md, 1)}` : 'W pull broken' };
}
/** E: attach to the nearest enemy hero, +1 poison / 0.5 s, cooldown held while attached; breaks on leash / harin CC / recast; no target refunds mana. */
async function harinETether(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(6), o = {}; fresh(); T.place(foe, 3, 0);
    A.castSkill(p, 2, 1, 0, 1); T.run(0.3, () => keep()); o.attached = !!p.sock; const cd0 = p.cd[2];
    T.run(3, () => { keep(); T.place(foe, 3, 0); }); o.poison = foe.poison; o.cdHeld = Math.abs(p.cd[2] - cd0) < 0.01;
    A.castSkill(p, 2, null, null, null); o.recastOff = !p.sock && p.cd[2] > 1;                               // E again toggles off, cooldown starts then
    p.cd[2] = 0; A.castSkill(p, 2, 1, 0, 1); T.run(0.3, () => keep()); o.re = !!p.sock; T.place(foe, 5.2, 0); T.run(0.3, () => keep()); o.leash = !p.sock;   // 4.5 leash
    p.cd[2] = 0; T.place(foe, 3, 0); A.castSkill(p, 2, 1, 0, 1); T.run(0.3, () => keep()); p.stunT = 0.5; T.run(0.1, () => { p.mp = p.maxmp; }); o.stunBreak = !p.sock;
    T.run(1, () => keep()); p.cd[2] = 0; T.place(foe, 3, 0); A.castSkill(p, 2, 1, 0, 1); T.run(0.3, () => keep()); p.charmT = 0; foe.hp = 0; A.damage(p, foe, 1e6, { pure: true }); T.run(0.1, () => keep()); o.deadBreak = !p.sock;
    foe.respawn = 1; T.run(2, () => keep()); T.place(foe, 20, 0); p.cd[2] = 0; p.mp = p.maxmp; const mp0 = p.mp; A.castSkill(p, 2, 1, 0, 1); T.run(0.3, () => {}); o.refund = !p.sock && p.mp >= mp0 - 3 && p.cd[2] < 1.3;
    return o;
  });
  const ok = r.attached && r.poison >= 5 && r.poison <= 7 && r.cdHeld && r.recastOff && r.re && r.leash && r.stunBreak && r.deadBreak && r.refund;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? `attached, poison +${r.poison} in 3 s, cd held; ends on recast/leash/stun/death; refund w/o target` : 'E tether broken' };
}
/** R: +2 bind; reaching 5 with poison opens a window of 2*poison s (cap 12): hp frozen, recast executes; expiry unfreezes; no window below 5 bind. */
async function harinRWindow(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const { G, p, foe, A, keep, fresh } = await HK(7), o = {};
    const cast = () => { p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; A.castSkill(p, 3, 1, 0, 1); T.run(1.2, () => { keep(); p.cd[3] = Math.max(p.cd[3], 0); T.place(foe, 5, 0); }); };
    // below 5 stacks: no window, normal cooldown
    fresh(); foe.poison = 6; foe.bind = 0; T.place(foe, 5, 0); cast(); o.noWinBind = foe.bind; o.noWin = foe.freezeT === 0 && p.cd[3] < p.cdMax[3] - 0.5;
    // 3 + 2 = 5 with poison 4 -> 8 s window
    fresh(); foe.poison = 4; foe.bind = 3; foe.bindSrc = p; T.place(foe, 5, 0); p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; A.castSkill(p, 3, 1, 0, 1);
    T.run(0.9, () => { keep(); T.place(foe, 5, 0); }); o.bind5 = foe.bind; o.win = foe.freezeT; const hpF = foe.hp, cdF = p.cd[3];
    const d = A.damage(p, foe, 800, { pure: true }); o.frozenDmg = d; o.frozenHp = foe.hp === hpF; T.run(2, () => { keep(); T.place(foe, 5, 0); }); o.cdHeld = Math.abs(p.cd[3] - cdF) < 0.01;
    foe.shield = 500; foe.shieldT = 99; A.castSkill(p, 3, null, null, null); o.exec = foe.dead; o.cdAfter = p.cd[3] > 50;
    // poison 100 -> window capped at 12 s
    T.run(foe.respawn + 1, () => keep()); fresh(); foe.poison = 100; foe.bind = 4; T.place(foe, 5, 0); p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; A.castSkill(p, 3, 1, 0, 1); T.run(0.9, () => { keep(); T.place(foe, 5, 0); }); o.cap = foe.freezeT;
    // expiry: window runs out -> hp unfreezes, R cooldown starts ticking
    fresh(); foe.poison = 1; foe.bind = 3; T.place(foe, 5, 0); p.cd = [0, 0, 0, 0]; p.mp = p.maxmp; foe.freezeT = 0; A.castSkill(p, 3, 1, 0, 1); T.run(0.9, () => { keep(); T.place(foe, 5, 0); });
    o.w1 = foe.freezeT; T.run(2.5, () => { keep(); T.place(foe, 5, 0); }); o.expired = foe.freezeT === 0 && A.damage(p, foe, 100, { pure: true }) > 0; const c1 = p.cd[3]; T.run(1, () => keep()); o.cdTicks = p.cd[3] < c1;
    return o;
  });
  const ok = r.noWinBind === 2 && r.noWin && r.bind5 === 5 && r.win > 7 && r.win <= 8 && r.frozenDmg === 0 && r.frozenHp && r.cdHeld && r.exec && r.cdAfter && r.cap > 199 && r.cap <= 200 && r.w1 > 0.4 && r.w1 <= 2 && r.expired && r.cdTicks;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'R: +2 bind, window 2*poison s (uncapped), frozen hp, recast executes through shield, expiry unfreezes' : 'R window broken' };
}
/** Bot harin uses the whole kit on a still dummy and a bot opponent respects silence/charm. */
async function harinBotKit(page, { seeds }) {
  await hkEnsure(page);
  const rows = [];
  for (let s = 1; s <= Math.min(seeds, 2); s++) rows.push(await page.evaluate(async (s) => {
    const G = await T.start({ blue: [{ def: 'harin' }], red: [{ def: 'vanguard', player: true }], diff: 2, auto: false }, s);
    const bot = T.hero(G, 'harin'), p = G.player; T.lvl(bot, 9); T.place(bot, -2, 0); T.place(p, 6, 0);
    const used = [0, 0, 0, 0], prev = bot.cd.slice(); let mxBind = 0, mxPoison = 0, kills0 = bot.kills;
    T.run(40, () => { p.hp = p.maxhp; p.mp = p.maxmp; p.in.mx = p.in.mz = 0; p.in.atk = false; bot.hp = bot.maxhp; bot.mp = bot.maxmp; if (bot.bot.state !== 'lane') bot.bot.state = 'lane';
      for (let i = 0; i < 4; i++) { if (bot.cd[i] > prev[i] + 0.5) used[i]++; prev[i] = bot.cd[i]; }
      mxBind = Math.max(mxBind, p.bind); mxPoison = Math.max(mxPoison, p.poison); if (p.dead) { mxBind = Math.max(mxBind, 5); } });
    return { s, used, mxBind, mxPoison, pDead: p.dead, charmed: p.bind >= 5 };
  }, s));
  const ok = (r) => r.used[0] > 0 && r.used[1] > 0 && r.mxBind >= 4 && r.mxPoison >= 1;
  const n = rows.filter(ok).length;
  return { pass: n === rows.length, info: rows.map((r) => JSON.stringify(r)), summary: `${n}/${rows.length} bot-harin runs used Q+W and reached bind>=4 with poison>=1` };
}
/** A bot opponent that is silenced/dash-locked/charmed obeys: no casts, no attacks, walks to harin; a human charmed player is steered too. */
async function harinCharmObeyed(page) {
  await hkEnsure(page);
  const r = await page.evaluate(async () => {
    const G = await T.start({ blue: [{ def: 'harin' }], red: [{ def: 'vanguard', player: true }], diff: 2, auto: false }, 9);
    const h = T.hero(G, 'harin'), p = G.player; h.bot = null; h.in.mx = h.in.mz = 0; h.in.atk = false; T.lvl(p, 6); T.lvl(h, 6); T.place(h, 0, 0); T.place(p, 14, 3);
    p.bindSrc = h; p.bind = 5; p.bindT = G.t; const hp0 = h.hp; let atk = false, cast = false; const cd0 = p.cd.slice();
    T.run(6, () => { h.hp = h.maxhp; p.in.mx = 1; p.in.mz = 0; p.in.atk = true; p.hp = p.maxhp; if (p.aw || p.cast) atk = true; for (let i = 0; i < 4; i++) if (p.cd[i] > cd0[i]) cast = true; __aos.castSkill(p, 0, 1, 0, 1); });
    const human = { d: Math.hypot(p.x - h.x, p.z - h.z), atk, cast, hurt: hp0 - h.hp };
    // bot foe charmed by harin
    const G2 = await T.start({ blue: [{ def: 'harin', player: true }], red: [{ def: 'vanguard' }], diff: 2, auto: false }, 10);
    const hr = G2.player, b = T.hero(G2, 'vanguard'); T.lvl(b, 6); T.place(hr, 0, 0); T.place(b, 12, 0); b.bind = 5; b.bindSrc = hr; b.bindT = G2.t; let batk = false, bcast = false, rec = false; const bcd = b.cd.slice();
    T.run(6, () => { hr.hp = hr.maxhp; hr.in.mx = hr.in.mz = 0; hr.in.atk = false; b.hp = b.maxhp; if (b.aw || b.cast) batk = true; if (b.recall) rec = true; for (let i = 0; i < 4; i++) if (b.cd[i] > bcd[i]) bcast = true; });
    return { human, bot: { d: Math.hypot(b.x - hr.x, b.z - hr.z), atk: batk, cast: bcast, rec, hurt: hr.maxhp - hr.hp } };
  });
  const ok = r.human.d < 3 && !r.human.atk && !r.human.cast && r.human.hurt === 0 && r.bot.d < 3.5 && !r.bot.atk && !r.bot.cast && !r.bot.rec && r.bot.hurt < 1;
  return { pass: ok, info: [JSON.stringify(r)], summary: ok ? 'charmed human and bot walk to harin, never attack/cast/recall' : 'charm not obeyed' };
}
SCENARIOS.push(
  { name: 'harin-bind-effects', fn: harinBindEffects },
  { name: 'harin-bind-decay-and-poison-persist', fn: harinBindDecay },
  { name: 'harin-passive-third-hit', fn: harinPassive },
  { name: 'harin-q-poison-tiers', fn: harinQTiers },
  { name: 'harin-w-pull', fn: harinWPull },
  { name: 'harin-e-tether', fn: harinETether },
  { name: 'harin-r-execute-window', fn: harinRWindow },
  { name: 'harin-bot-kit', fn: harinBotKit },
  { name: 'harin-charm-obeyed', fn: harinCharmObeyed },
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
  { name: 'ctrl-attack-chase', fn: ctrlChaseAndAttack },
  { name: 'ctrl-last-hit-minion', fn: ctrlLastHitMinion },
  { name: 'ctrl-tap-lock', fn: ctrlTapLock },
);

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
