/**
 * 구조물 잠들기 결정.
 *
 * 가만히 있던 시간이 충분한 구조물을 재운다. 단,
 *  - 플레이어(또는 깨어 있는 아이템)가 올라선 구조물은 재우지 않는다 (내려서도 무게가 사라진 것에 맞춰 다시 움직여야 한다).
 *  - 닿아 있는 이웃이 깨어 있으면 함께 쉬게 될 때까지 기다린다.
 *    (이웃은 움직이는데 혼자 재우면 엔진이 그 접촉을 놓쳐서 이웃이 뚫고 떨어진다.)
 */
import type { Ship } from '../ships/ship';
import type { ShipBodies } from './shipBodies';

export class SleepManager {
  constructor(private readonly ships: ShipBodies) {}

  /** 이번 틱에 재울 구조물들. active = 이번 틱에 움직인 구조물, carrying = 무언가 올라서 있는 구조물 */
  decide(active: Ship[], carrying: Set<Ship>, dt: number): Set<Ship> {
    for (const s of carrying) s.wake(); // 쉬는 시간도 0 으로 되돌린다
    const due = new Set<Ship>();
    for (const s of active) if (s.restDue(dt) && !carrying.has(s)) due.add(s);
    for (let changed = true; changed && due.size; ) {
      changed = false;
      for (const s of due) {
        for (const n of this.ships.touching(s)) {
          if (!n.asleep && !n.pinned && !due.has(n)) {
            due.delete(s);
            changed = true;
            break;
          }
        }
      }
    }
    return due;
  }
}
