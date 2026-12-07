/**
 * VitalsSystem — 체력·기력·숨, 피해와 사망.
 *  기력: 달리기·점프·헤엄·휘두르기에 쓰이고, 가만히 있거나 걸으면 찬다. 바닥나면 달리기와 점프를 못 한다.
 *  체력: 배부르고 기력이 있으면 천천히 찬다. 낙하·익사·굶주림·전투로 줄고, 0 이 되면 죽는다.
 *  숨: 머리가 물속이면 줄고, 다하면 익사 피해를 입는다.
 * 모든 피해는 damage() 한 곳을 지난다 (원인 표시, 화면 번쩍임, 사망 처리가 한 군데에 있게).
 */
import { CONFIG } from '../core/config';
import type { PlayerInput, PlayerState } from '../player';
import type { Sim } from '../sim';

const V = CONFIG.vitals;

export class VitalsSystem {
  /** 직전 틱의 수직 속도와 지면 여부 (낙하 피해 판정용) */
  private readonly last = new Map<number, { vy: number; ground: boolean }>();

  constructor(private readonly sim: Sim) {}

  /** 기력이 바닥났으면 달리기·점프를 막은 입력을 돌려준다. 죽은 플레이어는 아무 입력도 못 한다 */
  filterInput(p: PlayerState, input: PlayerInput): PlayerInput {
    if (p.dead) return { ...input, moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false };
    const heavy = this.sim.inventoryOf(p).overloadTier() >= 2; // 짐이 너무 무거우면 달리기·점프 불가
    const carting = !!p.cart; // 수레를 끌면 달리기만 못 한다 (점프로 턱을 오를 수 있다)
    if (!p.exhausted && !heavy && !carting) return input;
    return { ...input, sprint: false, jump: p.exhausted || heavy ? false : input.jump };
  }

  /** 힘든 일에 기력을 쓴다. 모자라면 false (그래도 가진 만큼은 쓴다) */
  spend(p: PlayerState, amount: number): boolean {
    const ok = p.stamina >= amount;
    p.stamina = Math.max(0, p.stamina - amount);
    return ok;
  }

  /** 기력이 남아 있어 제 힘으로 일할 수 있나 */
  canWork(p: PlayerState): boolean {
    return !p.exhausted;
  }

  /** 피해를 준다. 이미 죽었으면 무시. 죽으면 true */
  damage(p: PlayerState, amount: number, cause: string): boolean {
    if (p.dead || amount <= 0 || this.sim.creative) return false; // 크리에이티브는 다치지 않는다
    p.health = Math.max(0, p.health - amount);
    p.hurtAt = this.sim.time;
    p.hurtCause = cause;
    if (p.health <= 0) {
      this.die(p, cause);
      return true;
    }
    return false;
  }

  heal(p: PlayerState, amount: number): void {
    if (!p.dead) p.health = Math.min(V.maxHealth, p.health + amount);
  }

  private die(p: PlayerState, cause: string): void {
    p.dead = true;
    p.health = 0;
    // 손에 쥔 것을 모두 놓는다
    p.mounted = p.rope = p.oar = p.cart = 0;
    p.fly = false;
    // 사망 벌칙: 가진 것을 전부 그 자리에 떨어뜨린다
    this.sim.skills.onDeath(p);
    const n = this.sim.dropSystem.dropAllOnDeath(p);
    this.sim.events.push(p.id, `${cause}(으)로 쓰러졌다` + (n > 0 ? ' — 가진 것을 모두 그 자리에 떨어뜨렸다' : ''), 'bad');
  }

  /** 부활: 가까운 항구(없으면 시작 지점)에서 다시 일어난다. 금화 일부를 잃는다 */
  respawn(p: PlayerState): void {
    if (!p.dead) return;
    const where = this.sim.respawnPoint(p);
    p.x = p.px = where.x;
    p.y = p.py = where.y;
    p.z = p.pz = where.z;
    p.vx = p.vy = p.vz = 0;
    p.groundShip = where.ship;
    p.dead = false;
    p.health = V.maxHealth * 0.6;
    p.stamina = V.maxStamina * 0.5;
    p.exhausted = false;
    p.breath = 1;
    p.hunger = Math.max(p.hunger, 0.5);
    p.thirst = Math.max(p.thirst, 0.5);
    p.saltStage = 0;
    p.saltT = 0;
    this.sim.events.push(p.id, '다시 깨어났다 (쓰러진 자리에 짐이 남아 있다)');
  }

  /** 물리 한 틱 뒤에: 기력·숨·체력 변화와 낙하·굶주림·익사 피해 */
  update(dt: number, entries: { p: PlayerState; input: PlayerInput }[]): void {
    for (const { p, input } of entries) {
      if (p.dead) continue;
      const prev = this.last.get(p.id);
      const moving = Math.abs(input.moveX) + Math.abs(input.moveZ) > 0.1;
      // 기력
      let st = p.stamina;
      if (p.inWater && !p.fly) {
        st -= V.swimDrain * dt * (moving ? 1 : 0.4) * this.sim.skills.cost(p, 'swimming');
        if (moving) this.sim.skills.gain(p, 'swimming', dt * 0.5);
      } else if (input.sprint && moving && p.onGround) {
        st -= V.sprintDrain * dt * this.sim.skills.cost(p, 'running');
        this.sim.skills.gain(p, 'running', dt * 0.5);
      }
      else st += (moving ? V.staminaRegen.walk : V.staminaRegen.rest) * dt * (p.inWater ? 0 : 1) * this.sim.thirst.debuffMul(p);
      if (input.jump && prev?.ground && !p.onGround && !p.inWater) st -= V.jumpCost;
      p.stamina = Math.max(0, Math.min(V.maxStamina, st));
      if (p.stamina < V.exhaustedBelow) p.exhausted = true;
      else if (p.stamina >= V.recoverAt) p.exhausted = false;

      // 숨
      if (p.headUnder) p.breath = Math.max(0, p.breath - dt / V.breathSeconds);
      else p.breath = Math.min(1, p.breath + dt * 0.6);
      if (p.breath <= 0) this.damage(p, V.drownDamage * dt, '익사');

      // 낙하: 허공에서 떨어지다 땅에 닿은 틱의 속도
      if (prev && !prev.ground && p.onGround && !p.inWater && prev.vy < -V.fallSafeSpeed) this.damage(p, (-prev.vy - V.fallSafeSpeed) * V.fallDamagePerSpeed, '추락');

      // 짓눌리는 짐: 체력이 초당 2% 깎인다
      if (this.sim.inventoryOf(p).overloadTier() >= 3) this.damage(p, V.maxHealth * CONFIG.inventory.drainPerSec * dt, '무거운 짐');

      // 굶주림과 회복
      const starve = (CONFIG.survival.starveDayDamage / this.sim.clock.dayLength) * dt; // 0%에서 게임 하루에 100
      if (p.hunger <= 0) this.damage(p, starve, '굶주림');
      if (p.thirst <= 0) this.damage(p, starve, '갈증');
      if (p.hunger <= 0 || p.thirst <= 0) {
        /* 회복 없음 */
      } else if (p.hunger > 0.3 && p.thirst > 0.3 && p.stamina > 10 && p.health < V.maxHealth) p.health = Math.min(V.maxHealth, p.health + V.healthRegen * dt * (p.hunger > 0.8 ? 1.5 : 1));

      this.last.set(p.id, { vy: p.vy, ground: p.onGround });
    }
  }
}
