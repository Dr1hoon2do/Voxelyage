/**
 * 휘두르기(공격 모션) 상태 머신.
 * 버튼을 누르면(또는 누르고 있으면) 한 번 휘두르는 모션이 시작되고, 모션의 타격 지점(IMPACT)에서
 * 그 순간 조준하고 있는 블록에 한 번 내려친다. 빗나가면 헛스윙이다.
 */
import type { HitClaim } from '../shared/systems/combat';
import * as THREE from 'three';
import { BLOCK_INFO } from '../shared/world/blocks';
import { MATERIAL, SWING_TIME } from '../shared/world/materials';
import type { PlayerState } from '../shared/player';
import type { Sim, Target } from '../shared/sim';
import { targetToRef, type ClientCommand } from '../shared/protocol';
import { IMPACT, type Particles } from './render/effects';
import type { Controls } from './input/input';

export class SwingController {
  /** 휘두르는 중이면 진행 상태 (t: 경과 시간, hit: 타격이 이미 일어났는가) */
  state: { t: number; dur: number; hit: boolean } | null = null;
  /** 누르고 있으면 이어서 휘두른다 (설정에서 끈다) */
  auto = true;
  /** 타격 순간의 반응: 조준 상자 번쩍임(0~1)과 화면이 살짝 숙는 정도(rad) */
  hitFlash = 0;
  kick = 0;
  /** 접속자: 공격과 채굴을 호스트로 보내는 곳 (있으면 로컬 시뮬레이션을 직접 건드리지 않는다). 결과는 호스트가 정하고 화면 반응은 맞았다고 보고 낸다 */
  remote: ((c: ClientCommand) => void) | null = null;

  constructor(private readonly controls: Controls, private readonly fx: Particles) {}

  cancel(): void {
    this.state = null;
  }

  /** 모션의 진행(0~1). 휘두르지 않으면 -1 */
  progress(): number {
    const s = this.state;
    return s ? Math.min(1, s.t / s.dur) : -1;
  }

  /** 프레임마다. dir 은 시선 방향 */
  update(dt: number, sim: Sim, p: PlayerState, target: Target | null, eye: THREE.Vector3, dir: THREE.Vector3): void {
    const c = this.controls;
    const edge = c.attackEdge;
    c.attackEdge = false;
    this.kick *= Math.exp(-dt * 16); // 타격 반응은 빠르게 가라앉는다
    if (p.mounted || p.rope || p.oar) {
      this.state = null; // 조타·줄 당기는 중에는 휘두르지 않는다
      return;
    }
    // 총: 누를 때마다 한 번 쏜다 (휘두르는 모션 없이 반동만)
    const weapon = sim.combat.weaponOf(p);
    if (weapon?.def.kind === 'ranged') {
      this.state = null;
      if (edge) {
        if (this.remote) {
          this.remote({ type: 'attack', dir: [dir.x, dir.y, dir.z] });
          this.kick = -0.035;
        } else if (sim.attack(p, dir.x, dir.y, dir.z).ok) this.kick = -0.035;
      }
      return;
    }
    if (!this.state && (edge || (c.mining && this.auto))) {
      this.state = { t: 0, dur: SWING_TIME[sim.inventoryOf(p).tool().cls], hit: false };
    }
    const s = this.state;
    if (!s) return;
    s.t += dt;
    if (!s.hit && s.t >= s.dur * IMPACT) {
      s.hit = true;
      this.hit(sim, p, target, eye, dir);
    }
    if (s.t >= s.dur) this.state = null;
  }

  /** 타격 순간: 조준한 블록에 피해를 주고 반응(파편, 번쩍임, 화면 흔들림)을 낸다 */
  private hit(sim: Sim, p: PlayerState, t: Target | null, eye: THREE.Vector3, d: THREE.Vector3): void {
    // 전투: 칼 같은 무기를 들었거나 생명체를 조준했으면 공격이다 (블록 캐기 대신)
    const weapon = sim.combat.weaponOf(p);
    const foe = sim.room.pvp ? sim.combat.meleeTarget(eye.x, eye.y, eye.z, d.x, d.y, d.z, sim.combat.reachOf(p), p.id) : null;
    if (weapon?.def.kind === 'melee' || t?.kind === 'entity' || foe?.kind === 'player') {
      if (this.remote) {
        // 맞았는지는 때리는 쪽 화면이 보는 대로 정해 알린다 (호스트는 거리만 확인한다)
        const h = foe ?? sim.combat.meleeTarget(eye.x, eye.y, eye.z, d.x, d.y, d.z, sim.combat.reachOf(p), p.id);
        const claim: HitClaim | undefined = h?.kind === 'entity' ? { kind: 'entity', id: h.entity.id } : h?.kind === 'player' ? { kind: 'player', id: h.player.id } : undefined;
        this.remote({ type: 'attack', dir: [d.x, d.y, d.z], hit: claim });
        this.kick = claim ? -0.03 : -0.008;
        if (claim) this.hitFlash = 1;
        return;
      }
      const r = sim.attack(p, d.x, d.y, d.z);
      if (r.ok) this.kick = r.hit ? -0.03 : -0.008;
      if (r.hit || t?.kind === 'entity' || weapon?.def.kind === 'melee') {
        if (r.hit) this.hitFlash = 1;
        if (r.hit || t?.kind === 'entity') return;
      }
    }
    const m = t ? MATERIAL[t.id] : undefined;
    if (!t || !m) {
      this.kick = -0.006; // 헛스윙: 손맛이 약하다
      return;
    }
    const color = BLOCK_INFO[t.id].hex;
    if (this.remote) {
      sim.mining.previewSwing(p, t);
      this.remote({ type: 'swing', target: targetToRef(t) });
      this.fx.burst(eye.x + d.x * t.dist, eye.y + d.y * t.dist, eye.z + d.z * t.dist, color, -d.x, -d.y, -d.z, 6);
      this.hitFlash = 1;
      this.kick = -0.014;
      return;
    }
    const r = sim.swingHit(p, t);
    if (!r.ok) return;
    this.fx.burst(eye.x + d.x * t.dist, eye.y + d.y * t.dist, eye.z + d.z * t.dist, color, -d.x, -d.y, -d.z, r.broken ? 12 : 6);
    this.hitFlash = 1;
    this.kick = r.broken ? -0.03 : -0.014;
  }
}
