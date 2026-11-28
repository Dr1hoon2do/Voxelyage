/**
 * LivingEntity — 체력이 있는 엔티티(사람, 동물 …)의 기본 클래스. 피해를 받고 죽을 수 있다.
 * 죽으면 onDeath 가 불리고(기본: 월드에서 사라진다) 전리품은 하위 클래스가 정한다.
 * team 은 편(player, pirate, merchant, wild …)이라서 누가 누구를 적으로 보는지 정할 때 쓴다.
 */
import { CONFIG } from '../core/config';
import type { Sim } from '../sim';
import { Entity, type EntitySnapshot } from './entity';

export abstract class LivingEntity extends Entity {
  maxHealth = 50;
  health = 50;
  /** 편: 같은 편끼리는 서로 공격하지 않는다 */
  team = 'neutral';
  /** 마지막으로 맞은 월드 시간(초) — 맞는 몸짓·번쩍임용 */
  hurtAt = -99;
  /** 마지막으로 때린 플레이어 (0 = 없음). 죽을 때 전리품 판정에 쓴다 */
  lastHitBy = 0;
  /** 경도: 충돌 같은 약한 충격은 이 값만큼 무뎌진다 (이 이하는 피해 0) */
  hardness = 15;
  /** 몸무게 (kg): 부딪힐 때 에너지 계산에 쓴다 */
  bodyMass = 70;

  /** 밀려나는 중인 속도 (m/s) */
  kbx = 0;
  kbz = 0;

  /** 맞은 방향(dx, dz)으로 밀린다: 가벼울수록 많이, 힘(power)이 클수록 많이 */
  knockback(dx: number, dz: number, power = 1): void {
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) return;
    const K = CONFIG.knockback;
    const k = K.speed * power * Math.max(0.35, Math.min(2, K.refMass / this.bodyMass));
    this.kbx = (dx / l) * k;
    this.kbz = (dz / l) * k;
  }

  /** 밀려나는 동안의 이동. 밀리는 중이면 true (그동안 스스로 움직이지 않는다) */
  protected knocked(dt: number, move: (vx: number, vz: number) => void): boolean {
    if (Math.hypot(this.kbx, this.kbz) < 0.3) {
      this.kbx = this.kbz = 0;
      return false;
    }
    move(this.kbx, this.kbz);
    const f = Math.exp(-dt / CONFIG.knockback.tau);
    this.kbx *= f;
    this.kbz *= f;
    return true;
  }

  get dead(): boolean {
    return this.health <= 0;
  }

  /** 피해를 받는다. 이 피해로 죽었으면 true. byTeam: 때린 쪽 편 (반응에 쓰인다) */
  takeDamage(amount: number, sim: Sim, byTeam = '', byPlayer = 0): boolean {
    if (this.dead || amount <= 0) return false;
    this.health = Math.max(0, this.health - amount);
    this.hurtAt = sim.time;
    if (byPlayer) this.lastHitBy = byPlayer;
    this.onHurt(sim, byTeam);
    if (this.health <= 0) {
      this.onDeath(sim);
      // 누가 죽였는지에 따라 평판·의뢰가 움직인다
      sim.reputation.onKill(this, byPlayer);
      sim.quests.onKill(this, byPlayer);
      return true;
    }
    return false;
  }

  /** 조준했을 때 덧붙일 체력 문구 */
  healthText(): string {
    return this.health < this.maxHealth ? ` — 체력 ${Math.ceil(this.health)}/${this.maxHealth}` : '';
  }

  heal(amount: number): void {
    if (!this.dead) this.health = Math.min(this.maxHealth, this.health + amount);
  }

  /** 맞았을 때 (반격하게 하는 등) */
  protected onHurt(_sim: Sim, _byTeam: string): void {}

  /** 죽었을 때 (기본: 월드에서 치운다) */
  protected onDeath(_sim: Sim): void {
    this.removed = true;
  }

  snapshot(): EntitySnapshot {
    return { ...super.snapshot(), health: this.health, maxHealth: this.maxHealth, team: this.team };
  }

  protected restoreLiving(s: EntitySnapshot): void {
    if (typeof s.maxHealth === 'number') this.maxHealth = s.maxHealth;
    if (typeof s.health === 'number') this.health = s.health;
    if (typeof s.team === 'string') this.team = s.team;
  }
}
