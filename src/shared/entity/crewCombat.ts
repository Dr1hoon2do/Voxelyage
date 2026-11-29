/**
 * CrewCombat — 선원(플레이어의 선원·해적)의 전투 행동.
 *  가까우면(≈2m) 칼로 베고, 멀어도 시야가 트여 있으면 서서 총을 쏜다. 적이 같은 배 위에 있으면 갑판 길로 쫓아가고,
 *  다른 배·뭍에 있으면 그쪽에 가장 가까운 갑판 끝까지만 간다 (배 위에서 떨어지지 않는다).
 * 자리(조타·돛 …)를 맡은 선원은 적이 같은 배에 올라왔거나 아주 가까울 때만 자리를 떠난다.
 */
import { hash2 } from '../core/noise';
import { DeckNav, type Cell } from '../ships/deckNav';
import type { Foe } from '../systems/combat';
import type { EntityContext } from './entity';
import type { CrewMember } from './crewMember';
import type { Ship } from '../ships/ship';

const SIGHT = 30;
const SHOOT_RANGE = 26;
const MELEE_RANGE = 2.3;
const TURN = 9;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class CrewCombat {
  private foe: Foe | null = null;
  private scanT = 0;
  private meleeCd = 0;
  private shootCd = 1.2;
  private n = 0;

  constructor(private readonly crew: CrewMember) {}

  /** 싸우고 있으면 true (이번 틱의 이동·방향을 이쪽이 정했다) */
  update(dt: number, ctx: EntityContext, ship: Ship): boolean {
    const c = this.crew, sim = ctx.sim;
    this.meleeCd = Math.max(0, this.meleeCd - dt);
    this.shootCd = Math.max(0, this.shootCd - dt);
    this.scanT -= dt;
    const me = c.worldPos(sim);
    if (this.scanT <= 0) {
      this.scanT = 0.4;
      this.foe = sim.combat.nearestFoe(c.team, me.x, me.y, me.z, SIGHT, c.id);
    }
    const foe = this.foe;
    if (!foe) return false;
    if ((foe.kind === 'entity' && (foe.entity!.dead || foe.entity!.removed)) || (foe.kind === 'player' && foe.player!.dead)) {
      this.foe = null;
      return false;
    }
    // 대상 위치 갱신 (움직이는 상대를 따라간다)
    const fx = foe.kind === 'player' ? foe.player!.x : foe.entity!.worldPos(sim).x;
    const fy = foe.kind === 'player' ? foe.player!.y : foe.entity!.worldPos(sim).y;
    const fz = foe.kind === 'player' ? foe.player!.z : foe.entity!.worldPos(sim).z;
    const dx = fx - me.x, dz = fz - me.z, dy = fy - me.y;
    const dist = Math.hypot(dx, dy, dz);
    const onboard = foe.kind === 'player' ? foe.player!.groundShip === ship.id : foe.entity!.ship === ship.id;
    // 자리를 맡은 선원은 적이 같은 배에 올라오거나 아주 가까울 때만 싸우러 간다
    if (c.station && !onboard && dist > 7) return false;

    const face = Math.atan2(-dx, -dz);
    // 월드 방향을 이 선원의 로컬 yaw 로 (배 위: 배 로컬 기준)
    const faceLocal = this.localYaw(ship, dx, dz, face);
    c.yaw = wrap(c.yaw + Math.max(-TURN * dt, Math.min(TURN * dt, wrap(faceLocal - c.yaw))));

    if (dist < MELEE_RANGE) {
      ctx.body.step(c, dt, 0, 0);
      c.action = 'swing';
      if (this.meleeCd <= 0) {
        this.meleeCd = 0.95;
        const dmg = c.team === 'player' ? 14 : c.team === 'navy' || c.team === 'navy_h' ? 17 : 15;
        if (foe.kind === 'player') sim.vitals.damage(foe.player!, dmg, '칼');
        else foe.entity!.takeDamage(dmg, sim, c.team, c.owner);
        sim.effects.push('hit', fx, fy + 1.2, fz, 1);
      }
      return true;
    }
    // 사격: 시야가 트여 있으면 서서 쏜다
    if (c.ranged !== 'none' && dist < SHOOT_RANGE) {
      const ox = me.x, oy = me.y + 1.45, oz = me.z;
      const tx = fx, ty = fy + 1.2, tz = fz;
      const l = Math.hypot(tx - ox, ty - oy, tz - oz) || 1;
      const hit = sim.combat.rayTest(ox, oy, oz, (tx - ox) / l, (ty - oy) / l, (tz - oz) / l, l, { team: c.team, ignoreEntity: c.id, water: false });
      const clear = !hit || hit.kind === 'entity' || hit.kind === 'player';
      if (clear) {
        ctx.body.step(c, dt, 0, 0);
        c.action = 'aim';
        if (this.shootCd <= 0) {
          this.shootCd = (c.ranged === 'bow' ? 2.2 : 2.6) + hash2(c.id, this.n++, sim.seed) * 1.4;
          // 떨어지는 탄도를 조금 보정해 위로 겨눈다. 활은 느리고 약하고 더 흩어진다
          const gunDmg = c.team === 'player' || c.team === 'navy' || c.team === 'navy_h' ? 22 : 20;
          sim.combat.spawnBullet(c.ranged === 'bow' ? 12 : gunDmg, c.ranged === 'bow' ? 55 : 85, c.ranged === 'bow' ? 0.07 : 0.045, c.team, c.id, c.owner, ship.id, ox, oy, oz, (tx - ox) / l, (ty - oy) / l + l * 0.0006, (tz - oz) / l);
        }
        return true;
      }
    }
    // 가까이 가기: 같은 배면 적이 있는 칸까지, 아니면 적에게 가장 가까운 갑판 끝까지
    const nav = new DeckNav(ship);
    const lf = ship.worldToLocal(fx, fy, fz, { x: 0, y: 0, z: 0 });
    const goal: Cell | null = onboard ? nav.nearestWalkable(lf.x, lf.y, lf.z, 3) : nav.closestWalkable(lf.x, lf.y, lf.z);
    if (!goal) return false;
    c.moveTo(ctx, ship, goal, dt);
    return true;
  }

  /** 월드 방향(dx,dz)의 월드 yaw 를 선박 로컬 yaw 로 바꾼다 */
  private localYaw(ship: Ship, dx: number, dz: number, worldYaw: number): number {
    const l = ship.dirToLocal(dx, 0, dz, { x: 0, y: 0, z: 0 });
    return Math.hypot(l.x, l.z) > 1e-6 ? Math.atan2(-l.x, -l.z) : worldYaw;
  }
}
