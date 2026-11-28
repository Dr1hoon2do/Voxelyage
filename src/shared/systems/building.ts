/**
 * 블록 놓기와 조타륜 조립: 놓을 수 있는 곳인지(지탱·겹침) 보고, 방향 있는 블록은 보는 쪽으로 놓는다.
 */
import { MATERIAL } from '../world/materials';
import { BLOCK_REPLACEABLE, BLOCK_SOLID, Block } from '../world/blocks';
import { FACING_VEC, facingFromDir, hasFacing, withFacing, type FacingId } from '../world/blockmodels';
import { ITEMS } from '../gameplay/items';
import { playerOverlapsBox, type PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import { assembleShip } from '../ships/shipBuilder';
import type { InteractResult, Sim, Target } from '../sim';
import { isStruct, findUnsupported } from '../world/structure';

export class BuildingSystem {
  /** 마지막 놓기가 실패한 이유 */
  placeReason: '' | 'unsupported' | 'blocked' = '';

  constructor(private readonly sim: Sim) {}

  /** 손에 든 재료로 조준한 면 바깥 칸에 블록을 놓는다 */
  placeHeld(p: PlayerState, t: Target): 'ok' | 'noitem' | 'short' | 'blocked' | 'unsupported' {
    const inv = this.sim.inventoryOf(p);
    const d = inv.held ? ITEMS[inv.held] : undefined;
    if (!d || d.kind !== 'material' || d.block === undefined) return 'noitem';
    if (!inv.has(d.id, d.perBlock!)) return 'short';
    if (!this.placeAt(t, d.block, p)) return this.placeReason === 'unsupported' ? 'unsupported' : 'blocked';
    inv.remove(d.id, d.perBlock!);
    return 'ok';
  }


  /** 놓는 사람이 보는 방향을 동서남북(선박 위에서는 선수·우현·선미·좌현)으로 */
  facingFor(player: PlayerState, ship?: Ship): FacingId {
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    if (ship) {
      const d = ship.dirToLocal(fx, 0, fz, { x: 0, y: 0, z: 0 });
      return facingFromDir(d.x, d.z);
    }
    return facingFromDir(fx, fz);
  }

  /** 조준한 면 바깥 칸에 블록을 놓는다 */
  placeAt(t: Target, baseId: number, player: PlayerState): boolean {
    this.placeReason = '';
    if (!t.nx && !t.ny && !t.nz) return false;
    // 식물(풀)을 조준했으면 그 칸에 대신 놓는다
    const replace = t.kind === 'world' && BLOCK_REPLACEABLE[this.sim.world.getBlock(t.x, t.y, t.z)] === 1;
    const x = replace ? t.x : t.x + t.nx, y = replace ? t.y : t.y + t.ny, z = replace ? t.z : t.z + t.nz;
    // 방향이 있는 블록은 놓는 사람이 보는 방향을 향한다 (선박 위에서는 선박 기준 방향)
    const id = hasFacing(baseId) ? withFacing(baseId, this.facingFor(player, t.kind === 'ship' ? t.ship : undefined)) : baseId;
    if (t.kind === 'world') {
      const b = this.sim.world.getBlock(x, y, z);
      if (b !== Block.Air && b !== Block.Water && BLOCK_REPLACEABLE[b] !== 1) return false;
      if (BLOCK_SOLID[id] && playerOverlapsBox(player, x, y, z, x + 1, y + 1, z + 1)) return false;
      const ok = this.sim.world.setBlock(x, y, z, id);
      if (ok && MATERIAL[id]?.stepDrops?.some((d) => d.natural)) this.sim.world.placed.add(`${x},${y},${z}`);
      // 구조 블록은 땅이나 다른 지탱된 구조에 이어져 있어야 놓을 수 있다 (배 위에서는 해당 없음)
      if (ok && isStruct(id) && findUnsupported(this.sim.world, [[x, y, z]]).length) {
        this.sim.world.setBlock(x, y, z, b);
        this.placeReason = 'unsupported';
        return false;
      }
      return ok;
    }
    const ship = t.ship!;
    if (ship.body.getBlock(x, y, z) !== 0) return false;
    // 칸의 월드 상 AABB 와 플레이어 몸이 겹치면 놓지 못한다
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    const tmp = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 8; i++) {
      const w = ship.localToWorld(x + (i & 1), y + ((i >> 1) & 1), z + ((i >> 2) & 1), tmp);
      x0 = Math.min(x0, w.x); x1 = Math.max(x1, w.x);
      y0 = Math.min(y0, w.y); y1 = Math.max(y1, w.y);
      z0 = Math.min(z0, w.z); z1 = Math.max(z1, w.z);
    }
    if (BLOCK_SOLID[id] && playerOverlapsBox(player, x0 + 0.05, y0 + 0.05, z0 + 0.05, x1 - 0.05, y1 - 0.05, z1 - 0.05)) return false;
    return ship.body.setBlock(x, y, z, id);
  }

  /** 조타륜을 눌렀을 때: 선박 위 조타륜이면 탑승, 월드의 조타륜이면 연결된 블록을 선박으로 조립 */
  interactHelm(player: PlayerState, t: Target): InteractResult {
    if (t.kind === 'ship') {
      const ship = t.ship!;
      player.mounted = ship.id;
      // 조타륜이 보는 방향(선수 쪽)으로 시선을 돌린다
      const [fx, fz] = FACING_VEC[ship.helmFacing];
      const v = ship.dirToWorld(fx, 0, fz, { x: 0, y: 0, z: 0 });
      player.yaw = Math.atan2(-v.x, -v.z);
      player.pitch = -0.1;
      return { type: 'mounted', text: '조타륜을 잡았다' };
    }
    const ship = assembleShip(this.sim.world, this.sim.nextShipId, t.x, t.y, t.z);
    if (!ship) return { type: 'failed', text: '너무 커서 조립할 수 없다' };
    this.sim.nextShipId++;
    this.sim.ships.push(ship);
    const n = ship.solid.length / 3;
    return { type: 'assembled', text: `배로 조립했다 (블록 ${n}개)` };
  }
}
