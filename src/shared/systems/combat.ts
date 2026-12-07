/**
 * CombatSystem — 전투의 규칙: 선분 충돌 검사, 근접 공격, 총, 대포, 폭발, 적 찾기.
 * 피해는 항상 LivingEntity.takeDamage(엔티티)나 VitalsSystem.damage(플레이어)를 지난다.
 */
import { CONFIG } from '../core/config';
import { SEA_LEVEL } from '../core/constants';
import { hash2 } from '../core/noise';
import { isAlly, isHostile } from '../combat/teams';
import { Bullet } from '../entity/bullet';
import { Cannonball } from '../entity/cannonball';
import { LivingEntity } from '../entity/livingEntity';
import { ITEMS } from '../gameplay/items';
import type { WeaponDef } from '../gameplay/itemRegistry';
import { Item } from '../gameplay/content/itemIds';
import { baseOf } from '../gameplay/batch';
import type { PlayerState } from '../player';
import type { SkillId } from '../skills/skillDefs';
import type { Ship } from '../ships/ship';
import type { Sim, Target } from '../sim';
import { BLOCK_SOLID, Block } from '../world/blocks';
import { MATERIAL, SWING_TIME, blockDamageFraction } from '../world/materials';
import { raycastVoxels } from '../world/raycast';

export type RayTestHit =
  | { kind: 'block'; x: number; y: number; z: number; dist: number; bx: number; by: number; bz: number }
  | { kind: 'ship'; x: number; y: number; z: number; dist: number; ship: Ship; bx: number; by: number; bz: number }
  | { kind: 'entity'; x: number; y: number; z: number; dist: number; entity: LivingEntity }
  | { kind: 'player'; x: number; y: number; z: number; dist: number; player: PlayerState }
  | { kind: 'water'; x: number; y: number; z: number; dist: number };

/** 접속자가 알려 오는 맞힌 대상 */
export interface HitClaim {
  kind: 'entity' | 'player';
  id: number;
}

export interface RayOpts {
  /** 쏜 편 (같은 편은 맞지 않는다) */
  team: string;
  ignoreEntity?: number;
  ignorePlayer?: number;
  /** 이 배는 맞은 것으로 치지 않는다 (쏜 배의 난간·갑판을 갓 떠난 포탄) */
  ignoreShip?: number;
  /** 수면에 닿는 것을 맞은 것으로 볼까 (기본 true) */
  water?: boolean;
}

export interface Foe {
  kind: 'entity' | 'player';
  entity?: LivingEntity;
  player?: PlayerState;
  /** 발 위치 (월드) */
  x: number;
  y: number;
  z: number;
  /** 월드 속도 (배 위에 있으면 배의 속도) — 앞질러 겨눌 때 쓴다 */
  vx: number;
  vz: number;
  dist: number;
}

const SURFACE = SEA_LEVEL - 0.12;
const PLAYER_R = 0.35;
const PLAYER_H = 1.8;
const CANNON_COOLDOWN = 1.6;
const MAX_BREAK = 26;
/** 폭발의 블록 피해 = 폭발 피해 × 이 배율 × 거리 감쇠 (한가운데에서 85 × 2 = 170) */
const BLOCK_BLAST = 2;

/** 시선 yaw/pitch 의 방향 벡터 (전방 = (−sin yaw, −cos yaw)) */
export function lookDir(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

/** 선분(origin + dir·t, 0≤t≤maxT)과 세로 원기둥의 첫 교차 t. 없으면 null */
function rayCylinder(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cy: number, cz: number, r: number, h: number, maxT: number): number | null {
  const a = dx * dx + dz * dz;
  const rx = ox - cx, rz = oz - cz;
  let t: number;
  if (a < 1e-9) {
    if (rx * rx + rz * rz > r * r) return null;
    // 거의 수직: 높이 구간만 본다
    const t0 = (cy - oy) / (dy || 1e-9), t1 = (cy + h - oy) / (dy || 1e-9);
    t = Math.max(0, Math.min(t0, t1));
    if (t > Math.max(t0, t1) || t > maxT) return null;
    return t;
  }
  const b = 2 * (rx * dx + rz * dz);
  const c = rx * rx + rz * rz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  t = c <= 0 ? 0 : (-b - sq) / (2 * a); // 이미 안에 있으면 0
  if (t < 0 || t > maxT) return null;
  const y = oy + dy * t;
  if (y >= cy - 0.05 && y <= cy + h + 0.05) return t;
  // 위에서 내려다보는 경우: 옆면 위로 지나가도 윗면 원판에 닿으면 맞는다
  if (dy < -1e-6 && oy > cy + h) {
    const tt = (cy + h - oy) / dy;
    const px = ox + dx * tt - cx, pz = oz + dz * tt - cz;
    if (tt >= 0 && tt <= maxT && px * px + pz * pz <= r * r) return tt;
  }
  return null;
}

/** 시선에서 이만큼(rad) 안에 있는 가까운 상대는 겨눈 것으로 본다 */
const ASSIST_ANGLE = 0.55;

export class CombatSystem {
  private readonly cannons = new Map<string, { loaded: boolean; readyAt: number }>();
  private seq = 0;

  constructor(private readonly sim: Sim) {}

  /* ---------------- 선분 충돌 ---------------- */
  rayTest(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number, o: RayOpts): RayTestHit | null {
    const sim = this.sim;
    let best: RayTestHit | null = null;
    const consider = (h: RayTestHit) => {
      if (!best || h.dist < best.dist) best = h;
    };
    // 지형 블록
    const wh = raycastVoxels((x, y, z) => {
      const b = sim.world.getBlock(x, y, z);
      return b > 0 && BLOCK_SOLID[b] === 1;
    }, ox, oy, oz, dx, dy, dz, len);
    if (wh) consider({ kind: 'block', x: ox + dx * wh.dist, y: oy + dy * wh.dist, z: oz + dz * wh.dist, dist: wh.dist, bx: wh.x, by: wh.y, bz: wh.z });
    // 배
    for (const s of sim.ships) {
      if (s.id === o.ignoreShip) continue;
      if (Math.hypot(ox - s.x, oy - s.y, oz - s.z) > s.radius + len + 1) continue;
      const h = s.raycast(ox, oy, oz, dx, dy, dz, len);
      if (h) consider({ kind: 'ship', x: ox + dx * h.dist, y: oy + dy * h.dist, z: oz + dz * h.dist, dist: h.dist, ship: s, bx: h.x, by: h.y, bz: h.z });
    }
    // 생명체와 플레이어
    for (const e of sim.entities.list) {
      if (!(e instanceof LivingEntity) || e.removed || e.dead || e.id === o.ignoreEntity || isAlly(o.team, e.team)) continue;
      const w = e.worldPos(sim);
      const t = rayCylinder(ox, oy, oz, dx, dy, dz, w.x, w.y, w.z, e.hitRadius, e.hitHeight, len);
      if (t !== null) consider({ kind: 'entity', x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, dist: t, entity: e });
    }
    // 플레이어끼리는 PvP 방에서만 맞는다 (쏜 사람 자신은 제외)
    if (!isAlly(o.team, 'player') || sim.room.pvp) {
      for (const p of sim.players) {
        if (p.dead || p.id === o.ignorePlayer) continue;
        const t = rayCylinder(ox, oy, oz, dx, dy, dz, p.x, p.y, p.z, PLAYER_R, PLAYER_H, len);
        if (t !== null) consider({ kind: 'player', x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, dist: t, player: p });
      }
    }
    // 수면
    if (o.water !== false && dy < -1e-6 && oy > SURFACE) {
      const t = (SURFACE - oy) / dy;
      if (t >= 0 && t <= len) consider({ kind: 'water', x: ox + dx * t, y: SURFACE, z: oz + dz * t, dist: t });
    }
    return best;
  }

  /* ---------------- 적 찾기 ---------------- */
  /** team 편이 (x,y,z) 근처 range m 안에서 적대하는 가장 가까운 상대 (생명체 또는 플레이어) */
  nearestFoe(team: string, x: number, y: number, z: number, range: number, excludeEntity = 0): Foe | null {
    let best: Foe | null = null;
    for (const e of this.sim.entities.list) {
      if (!(e instanceof LivingEntity) || e.removed || e.dead || e.id === excludeEntity || !isHostile(team, e.team)) continue;
      const w = e.worldPos(this.sim);
      const d = Math.hypot(w.x - x, w.y - y, w.z - z);
      if (d < range && (!best || d < best.dist)) {
        const sh = e.ship ? this.sim.getShip(e.ship) : undefined;
        best = { kind: 'entity', entity: e, x: w.x, y: w.y, z: w.z, vx: (sh?.vx ?? 0) + (sh ? 0 : e.vx), vz: (sh?.vz ?? 0) + (sh ? 0 : e.vz), dist: d };
      }
    }
    if (isHostile(team, 'player')) {
      for (const p of this.sim.players) {
        if (p.dead) continue;
        const d = Math.hypot(p.x - x, p.y - y, p.z - z);
        if (d < range && (!best || d < best.dist)) {
          const sh = p.groundShip ? this.sim.getShip(p.groundShip) : undefined;
          best = { kind: 'player', player: p, x: p.x, y: p.y, z: p.z, vx: sh ? sh.vx : p.vx, vz: sh ? sh.vz : p.vz, dist: d };
        }
      }
    }
    return best;
  }

  /* ---------------- 플레이어 공격 ---------------- */
  weaponOf(p: PlayerState): { key: number; def: WeaponDef } | null {
    const inv = this.sim.inventoryOf(p);
    const d = inv.held ? ITEMS[inv.held] : undefined;
    return d?.weapon ? { key: inv.held, def: d.weapon } : null;
  }

  /**
   * 공격한다 (시선 방향 dir): 근접 무기·도구·맨손이면 reach 안의 생명체를 치고, 총이면 발사한다.
   * 쿨다운 중이면 아무 일도 없다.
   */
  attack(p: PlayerState, dx: number, dy: number, dz: number, claim?: HitClaim): { ok: boolean; hit: boolean; text?: string } {
    if (p.dead) return { ok: false, hit: false };
    const w = this.weaponOf(p);
    if (w?.def.kind === 'ranged') return this.fire(p, w.def, dx, dy, dz);
    if (p.swingCd > 0.05) return { ok: false, hit: false };
    const inv = this.sim.inventoryOf(p);
    const tool = inv.tool();
    const def = w?.def;
    const spear = baseOf(inv.heldKey()) === Item.Spear;
    const reach = this.reachOf(p);
    const skill: SkillId = spear || tool.cls === 'blade' ? 'blade' : 'blunt';
    const base = (spear && tool.damage ? tool.damage : def?.damage ?? (tool.cls === 'axe' ? 9 : tool.cls === 'pick' ? 7 : tool.cls === 'shovel' ? 6 : 4)) * this.sim.skills.mul(p, skill);
    // 공격 대기는 휘두르는 시간에 맞춘다 (대기가 더 길면 이어 휘두를 때 두 번에 한 번 거절된다)
    p.swingCd = Math.min(def?.cooldown ?? Infinity, SWING_TIME[tool.cls]) * 0.9;
    const strong = this.sim.vitals.canWork(p);
    this.sim.vitals.spend(p, CONFIG.vitals.swingCost * 1.3);
    const h = (claim && this.claimedHit(p, claim, reach)) ?? this.meleeTarget(p.x, p.y + CONFIG.player.eye, p.z, dx, dy, dz, reach, p.id);
    if (h && h.kind === 'entity') {
      this.sim.skills.gain(p, skill, 1);
      const killed = h.entity.takeDamage(base * (strong ? 1 : 0.5), this.sim, 'player', p.id);
      if (!killed) h.entity.knockback(dx, dz, spear ? 1.4 : tool.cls === 'axe' || tool.cls === 'pick' ? 1.2 : tool.cls === 'blade' ? 0.8 : 1);
      if (spear && tool.instance) this.sim.mining.wearTool(p, tool.instance, base);
      this.sim.effects.push('hit', h.x, h.y, h.z, 1);
      return { ok: true, hit: true };
    }
    if (h && h.kind === 'player') {
      const dmg = base * (strong ? 1 : 0.5);
      this.sim.vitals.damage(h.player, dmg, '다른 플레이어');
      this.sim.events.push(h.player.id, `맞았다 (체력 -${Math.ceil(dmg)})`, 'bad');
      this.sim.effects.push('hit', h.x, h.y, h.z, 1);
      return { ok: true, hit: true };
    }
    return { ok: true, hit: false };
  }

  /**
   * 근접 공격이 맞는 것: 시선이 정확히 지나가는 것을 먼저, 없으면 가까이 있고 시선 쪽에 있는 생명체
   * (발치를 보거나 몸통 옆을 스치듯 겨눠도 바로 앞의 상대는 맞는다)
   */
  meleeTarget(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, playerId: number): RayTestHit | null {
    const h = this.rayTest(ox, oy, oz, dx, dy, dz, reach, { team: 'player', ignorePlayer: playerId, water: false });
    if (h && (h.kind === 'entity' || h.kind === 'player')) return h;
    let best: RayTestHit | null = null;
    let bestAng = Math.PI;
    for (const e of this.sim.entities.list) {
      if (!(e instanceof LivingEntity) || e.removed || e.dead || isAlly('player', e.team)) continue;
      const w = e.worldPos(this.sim);
      const cy = w.y + e.hitHeight / 2;
      const vx = w.x - ox, vy = cy - oy, vz = w.z - oz;
      const dist = Math.hypot(vx, vy, vz);
      if (dist > reach + e.hitRadius) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, (vx * dx + vy * dy + vz * dz) / (dist || 1))));
      const size = Math.atan(Math.hypot(e.hitRadius, e.hitHeight / 2) / (dist || 1)); // 가까울수록 몸이 시야에서 크다
      if (ang - size < ASSIST_ANGLE && ang < bestAng && !this.blockedBetween(ox, oy, oz, vx / (dist || 1), vy / (dist || 1), vz / (dist || 1), Math.max(0, dist - e.hitRadius))) {
        bestAng = ang;
        best = { kind: 'entity', x: w.x, y: cy, z: w.z, dist, entity: e };
      }
    }
    return best ?? h;
  }

  /** 이 방향으로 len 만큼 가는 선이 지형 블록에 막히는가 (벽 너머의 상대를 치지 못하게) */
  private blockedBetween(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, len: number): boolean {
    if (len <= 0) return false;
    return !!raycastVoxels((x, y, z) => {
      const b = this.sim.world.getBlock(x, y, z);
      return b > 0 && BLOCK_SOLID[b] === 1;
    }, ox, oy, oz, dx, dy, dz, len);
  }

  /** 근접 공격이 닿는 거리 (m) */
  reachOf(p: PlayerState): number {
    const inv = this.sim.inventoryOf(p);
    if (baseOf(inv.heldKey()) === Item.Spear) return 3.2;
    return this.weaponOf(p)?.def.reach ?? 2.2;
  }

  /**
   * 접속자가 "이것을 맞혔다"고 알려 온 경우: 때리는 쪽 화면이 본 모습(조금 앞선 위치)이 기준이므로 호스트는 판정을 다시 하지 않고,
   * 대상이 있고 적대 대상이며 너무 멀지만 않은지만 본다 (거리는 지연을 감안해 여유를 둔다). 받아들일 수 없으면 null.
   */
  private claimedHit(p: PlayerState, c: HitClaim, reach: number): RayTestHit | null {
    const ex = p.x, ey = p.y + CONFIG.player.eye, ez = p.z;
    const slack = 2.5;
    if (c.kind === 'entity') {
      const e = this.sim.entities.get(c.id);
      if (!(e instanceof LivingEntity) || e.removed || e.dead || isAlly('player', e.team)) return null;
      const w = e.worldPos(this.sim);
      const cy = w.y + e.height / 2;
      const dist = Math.hypot(w.x - ex, cy - ey, w.z - ez);
      return dist > reach + slack + e.width ? null : { kind: 'entity', x: w.x, y: cy, z: w.z, dist, entity: e };
    }
    const q = this.sim.players.find((o) => o.id === c.id);
    if (!q || q.dead || q.id === p.id || !this.sim.room.pvp) return null;
    const cy = q.y + PLAYER_H / 2;
    const dist = Math.hypot(q.x - ex, cy - ey, q.z - ez);
    return dist > reach + slack + PLAYER_R * 2 ? null : { kind: 'player', x: q.x, y: cy, z: q.z, dist, player: q };
  }

  /** 작살을 던진다: 눈에서 dir 로 날아가 처음 맞은 것에 피해를 주고, 맞은 자리(또는 떨어진 자리)에 떨어져 주울 수 있다 */
  throwSpear(p: PlayerState, dx: number, dy: number, dz: number): { ok: boolean; text?: string } {
    if (p.dead) return { ok: false };
    const inv = this.sim.inventoryOf(p);
    const key = inv.heldKey();
    if (!key || baseOf(key) !== Item.Spear) return { ok: false, text: '작살을 들어야 던질 수 있다' };
    if (p.swingCd > 0.05) return { ok: false };
    const inst = this.sim.items.get(key);
    const dmg = ((inst?.damage ?? 12) * 1.2) * (this.sim.vitals.canWork(p) ? 1 : 0.5) * this.sim.skills.mul(p, 'blade');
    p.swingCd = 0.8;
    this.sim.vitals.spend(p, CONFIG.vitals.swingCost * 1.5);
    const ex = p.x, ey = p.y + CONFIG.player.eye, ez = p.z;
    const len = 18;
    const h = this.rayTest(ex, ey, ez, dx, dy, dz, len, { team: 'player', ignorePlayer: p.id, water: false });
    inv.remove(key, 1);
    let t = h ? Math.max(0, h.dist - 0.3) : len;
    if (h?.kind === 'entity') {
      this.sim.skills.gain(p, 'blade', 1);
      h.entity.takeDamage(dmg, this.sim, 'player', p.id);
      this.sim.effects.push('hit', h.x, h.y, h.z, 1);
      if (inst) inst.durability -= 40; // 던져 맞히면 날이 상한다
      t = Math.max(0, h.dist - 0.1);
    }
    // 포물선은 단순하게: 날아간 거리에 따라 약간 떨어진 높이에 떨어진다
    const drop = (t / len) ** 2 * 3;
    this.sim.dropSystem.spawnDrop(key, 1, ex + dx * t, ey + dy * t - drop, ez + dz * t, dx * 0.5, 0.4, dz * 0.5);
    return { ok: true };
  }

  private fire(p: PlayerState, def: WeaponDef, dx: number, dy: number, dz: number): { ok: boolean; hit: boolean; text?: string } {
    if (p.swingCd > 0.05) return { ok: false, hit: false };
    const inv = this.sim.inventoryOf(p);
    if (def.ammo !== undefined && !inv.has(def.ammo)) {
      p.swingCd = 0.3;
      this.sim.events.push(p.id, '탄환이 없다', 'bad');
      return { ok: false, hit: false, text: '탄환이 없다' };
    }
    if (def.ammo !== undefined) inv.remove(def.ammo, 1);
    p.swingCd = def.cooldown;
    const skill: SkillId = def.ammo === Item.Arrow ? 'bow' : 'gun';
    this.sim.skills.gain(p, skill, 0.5);
    this.spawnBullet(def.damage * this.sim.skills.mul(p, skill), def.speed ?? 80, def.spread ?? 0.02, 'player', 0, p.id, p.groundShip, p.x, p.y + CONFIG.player.eye, p.z, dx, dy, dz);
    return { ok: true, hit: false };
  }

  /** 총알을 쏜다 (플레이어·선원 공용). 흩어짐은 결정적 난수 */
  spawnBullet(damage: number, speed: number, spread: number, team: string, shooterEntity: number, shooterPlayer: number, ignoreShip: number, x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    const n = this.seq++;
    const jx = (hash2(n, 1, this.sim.seed) - 0.5) * 2 * spread, jy = (hash2(n, 2, this.sim.seed) - 0.5) * 2 * spread, jz = (hash2(n, 3, this.sim.seed) - 0.5) * 2 * spread;
    let vx = dx + jx, vy = dy + jy, vz = dz + jz;
    const l = Math.hypot(vx, vy, vz) || 1;
    vx = (vx / l) * speed; vy = (vy / l) * speed; vz = (vz / l) * speed;
    const sx = x + dx * 0.8, sy = y + dy * 0.8 - 0.1, sz = z + dz * 0.8;
    this.sim.entities.spawn(new Bullet(this.sim.entities.newId(), team, shooterEntity, shooterPlayer, sx, sy, sz, vx, vy, vz, damage, ignoreShip));
    this.sim.effects.push('muzzle', sx, sy, sz, 0.8);
  }

  /* ---------------- 대포 ---------------- */
  private cannonKey(t: Target): string {
    return `${t.kind === 'ship' ? t.ship!.id : 0}:${t.x},${t.y},${t.z}`;
  }

  loadedCannons(): string[] {
    return [...this.cannons].filter(([, c]) => c.loaded).map(([k]) => k);
  }

  /** 접속자: 호스트가 알려 준 장전 상태로 맞춘다 */
  setLoadedCannons(keys: readonly string[]): void {
    this.cannons.clear();
    for (const k of keys) this.cannons.set(k, { loaded: true, readyAt: 0 });
  }

  cannonLoaded(t: Target): boolean {
    return this.cannons.get(this.cannonKey(t))?.loaded ?? false;
  }

  /** 대포를 쓴다: 장전돼 있지 않으면 포탄·화약 한 개씩 써서 장전하고, 장전돼 있으면 시선 방향으로 쏜다 */
  useCannon(p: PlayerState, t: Target): { ok: boolean; text: string } {
    const key = this.cannonKey(t);
    let c = this.cannons.get(key);
    if (!c) {
      c = { loaded: false, readyAt: 0 };
      this.cannons.set(key, c);
    }
    const inv = this.sim.inventoryOf(p);
    if (!c.loaded) {
      if (!inv.has(Item.Cannonball) || !inv.has(Item.Gunpowder)) return { ok: false, text: '장전하려면 포탄과 화약이 필요하다' };
      inv.remove(Item.Cannonball, 1);
      inv.remove(Item.Gunpowder, 1);
      c.loaded = true;
      return { ok: true, text: '대포를 장전했다' };
    }
    if (this.sim.time < c.readyAt) return { ok: false, text: '아직 식지 않았다' };
    const d = lookDir(p.yaw, Math.max(-0.12, Math.min(0.4, p.pitch)));
    const pos = t.kind === 'ship' ? t.ship!.localToWorld(t.x + 0.5, t.y + 0.5, t.z + 0.5, { x: 0, y: 0, z: 0 }) : { x: t.x + 0.5, y: t.y + 0.5, z: t.z + 0.5 };
    this.fireCannon(pos.x, pos.y, pos.z, d.x, d.y, d.z, 'player', 0, p.id, t.kind === 'ship' ? t.ship : undefined);
    c.loaded = false;
    c.readyAt = this.sim.time + CANNON_COOLDOWN;
    return { ok: true, text: '발사!' };
  }

  /** 대포알을 쏜다 (플레이어·선원 공용). 배에서 쏘면 배의 속도가 더해진다 */
  fireCannon(x: number, y: number, z: number, dx: number, dy: number, dz: number, team: string, shooterEntity: number, shooterPlayer: number, ship?: Ship, shot?: { damage: number; radius: number }): void {
    const speed = 46;
    const grace = ship?.id ?? 0;
    const mx = x + dx * 1.3, my = y + dy * 1.3 + 0.2, mz = z + dz * 1.3;
    const vx = dx * speed + (ship?.vx ?? 0), vy = dy * speed + (ship?.vy ?? 0), vz = dz * speed + (ship?.vz ?? 0);
    this.sim.entities.spawn(new Cannonball(this.sim.entities.newId(), team, shooterEntity, shooterPlayer, mx, my, mz, vx, vy, vz, grace, shot?.damage, shot?.radius));
    this.sim.effects.push('muzzle', mx, my, mz, 2.2);
  }

  /** 선원이 쏠 수 있게 대포를 장전해 두는 용 (AI) */
  loadCannon(shipId: number, x: number, y: number, z: number): void {
    const key = `${shipId}:${x},${y},${z}`;
    const c = this.cannons.get(key);
    this.cannons.set(key, { loaded: true, readyAt: c?.readyAt ?? 0 }); // 식는 시간은 그대로 둔다
  }

  /** 장전돼 있고 식었으면 true */
  cannonReady(shipId: number, x: number, y: number, z: number): boolean {
    const c = this.cannons.get(`${shipId}:${x},${y},${z}`);
    return !!c && c.loaded && this.sim.time >= c.readyAt;
  }

  /** 선원이 대포를 쏜다 (장전돼 있어야 한다). 쐈으면 true */
  crewFireCannon(shipId: number, x: number, y: number, z: number, ship: Ship, dx: number, dy: number, dz: number, team: string, shooterEntity: number, owner = 0): boolean {
    const c = this.cannons.get(`${shipId}:${x},${y},${z}`);
    if (!c || !c.loaded || this.sim.time < c.readyAt) return false;
    // 해적선 대포: 탄이 한정돼 있고, 몇 발 쏘면 쉬고, 종류에 따라 힘과 장전이 다르다
    const gun = ship.gun;
    if (gun && (gun.ammo <= 0 || this.sim.time < gun.restUntil)) return false;
    const pos = ship.localToWorld(x + 0.5, y + 0.5, z + 0.5, { x: 0, y: 0, z: 0 });
    this.fireCannon(pos.x, pos.y, pos.z, dx, dy, dz, team, shooterEntity, owner, ship, gun?.spec);
    c.loaded = false;
    c.readyAt = this.sim.time + CANNON_COOLDOWN + 1.5 + (gun?.spec.reload ?? 0);
    if (gun) {
      gun.ammo--;
      if (++gun.shots >= gun.spec.volley) {
        gun.shots = 0;
        gun.restUntil = this.sim.time + gun.spec.rest;
      }
    }
    return true;
  }

  /* ---------------- 폭발 ---------------- */
  /** (x,y,z) 에서 폭발: 주변 생명체·플레이어에 피해(가까울수록 큼, 같은 편 제외), 약한 블록(지형·배)을 부순다 */
  explode(x: number, y: number, z: number, radius: number, damage: number, team: string, byPlayer = 0): void {
    const sim = this.sim;
    sim.effects.push('explosion', x, y, z, radius);
    const reach = radius + 1.2;
    for (const e of sim.entities.list) {
      if (!(e instanceof LivingEntity) || e.removed || e.dead || isAlly(team, e.team)) continue;
      const w = e.worldPos(sim);
      const d = Math.hypot(w.x - x, w.y + e.height / 2 - y, w.z - z);
      if (d < reach) e.takeDamage(damage * (1 - d / reach), sim, team, byPlayer);
    }
    if (!isAlly(team, 'player') || sim.room.pvp) {
      for (const p of sim.players) {
        if (p.dead || (team === 'player' && p.id === byPlayer)) continue; // 자기 폭발에는 다치지 않는다
        const d = Math.hypot(p.x - x, p.y + 0.9 - y, p.z - z);
        if (d < reach) {
          const dmg = damage * (1 - d / reach);
          sim.vitals.damage(p, dmg, '폭발');
          sim.events.push(p.id, `폭발에 맞았다 (체력 -${Math.ceil(dmg)})`, 'bad');
        }
      }
    }
    sim.traffic.onBlast(x, y, z, reach, team, byPlayer);
    // 블록
    let broken = 0;
    const R = Math.ceil(radius);
    // 블록은 거리에 따라 줄어드는 피해를 받는다. 다른 피해와 같이 강도 → 경도 → 체력 순서로 계산하고 (구조물은 강도가 낮다),
    // 경도 이하로 약해진 가장자리는 상처도 안 난다
    const tryBreak = (kind: 'world' | 'ship', ship: Ship | undefined, bx: number, by: number, bz: number, d: number) => {
      if (broken >= MAX_BREAK) return;
      const body = ship ? ship.body : sim.world;
      const id = body.getBlock(bx, by, bz);
      if (id <= 0 || id === Block.Water || !MATERIAL[id]) return;
      const raw = damage * BLOCK_BLAST * (1 - d / (radius + 0.6));
      const fraction = blockDamageFraction(id, raw, kind === 'ship');
      if (fraction <= 0) return;
      const t: Target = { kind, ship, x: bx, y: by, z: bz, nx: 0, ny: 1, nz: 0, dist: 0, id };
      if (sim.mining.hurt(t, fraction).broken) {
        sim.effects.push('break', bx + 0.5, by + 0.5, bz + 0.5, 1);
        broken++;
      }
    };
    for (let dy = -R; dy <= R; dy++)
      for (let dz = -R; dz <= R; dz++)
        for (let dx = -R; dx <= R; dx++) {
          const d = Math.hypot(dx, dy, dz);
          if (d > radius) continue;
          tryBreak('world', undefined, Math.floor(x) + dx, Math.floor(y) + dy, Math.floor(z) + dz, d);
        }
    for (const s of [...sim.ships]) {
      if (Math.hypot(x - s.x, y - s.y, z - s.z) > s.radius + radius) continue;
      const l = s.worldToLocal(x, y, z, { x: 0, y: 0, z: 0 });
      for (let dy = -R; dy <= R; dy++)
        for (let dz = -R; dz <= R; dz++)
          for (let dx = -R; dx <= R; dx++) {
            const d = Math.hypot(dx, dy, dz);
            if (d > radius) continue;
            tryBreak('ship', s, Math.floor(l.x) + dx, Math.floor(l.y) + dy, Math.floor(l.z) + dz, d);
          }
    }
  }
}
