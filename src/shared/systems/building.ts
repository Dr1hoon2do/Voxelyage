/**
 * 블록 놓기와 조타륜 조립: 놓을 수 있는 곳인지(지탱·겹침) 보고, 방향 있는 블록은 보는 쪽으로 놓는다.
 */
import { CONFIG } from '../core/config';
import { MATERIAL } from '../world/materials';
import { BLOCK_BASE, BLOCK_REPLACEABLE, BLOCK_SOLID, Block, isSaplingBlock, saplingGround } from '../world/blocks';
import { FACING_VEC, facingFromDir, hasFacing, rotateFacing, withFacing, type FacingId } from '../world/blockmodels';
import { ITEMS } from '../gameplay/items';
import { playerOverlapsBox, type PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import { assembleShip, groupInfo } from '../ships/shipBuilder';
import type { InteractResult, Sim, Target } from '../sim';
import { isStruct, findUnsupported } from '../world/structure';

/** 이어 붙은 수레 상자 덩어리가 가로 3 x 세로 3 x 높이 1 안에 드나 (한 층, 최대 3x3) */
export function cartBoxGroupOk(body: { getBlock(x: number, y: number, z: number): number }, x: number, y: number, z: number): boolean {
  const seen = new Set<string>([`${x},${y},${z}`]);
  const stack: [number, number, number][] = [[x, y, z]];
  let x0 = x, x1 = x, y0 = y, y1 = y, z0 = z, z1 = z;
  while (stack.length) {
    const [cx, cy, cz] = stack.pop()!;
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = cx + dx, ny = cy + dy, nz = cz + dz;
      const k = `${nx},${ny},${nz}`;
      if (seen.has(k) || BLOCK_BASE[body.getBlock(nx, ny, nz)] !== Block.CartBox) continue;
      seen.add(k);
      stack.push([nx, ny, nz]);
      x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny); z0 = Math.min(z0, nz); z1 = Math.max(z1, nz);
    }
  }
  return x1 - x0 <= 2 && z1 - z0 <= 2 && y1 === y0;
}

export class BuildingSystem {
  /** 마지막 놓기가 실패한 이유 */
  placeReason: '' | 'unsupported' | 'blocked' | 'cartlimit' = '';

  constructor(private readonly sim: Sim) {}

  /** 손에 든 재료로 조준한 면 바깥 칸에 블록을 놓는다 */
  placeHeld(p: PlayerState, t: Target): 'ok' | 'noitem' | 'short' | 'blocked' | 'unsupported' | 'cartlimit' {
    const inv = this.sim.inventoryOf(p);
    const d = inv.held ? ITEMS[inv.held] : undefined;
    if (!d || d.kind !== 'material' || d.block === undefined) return 'noitem';
    const creative = this.sim.creative;
    if (!creative && !inv.has(d.id, d.perBlock!)) return 'short';
    if (!this.placeAt(t, d.block, p)) return this.placeReason === 'unsupported' ? 'unsupported' : this.placeReason === 'cartlimit' ? 'cartlimit' : 'blocked';
    if (!creative) {
      if (!this.sim.skills.roll(p, 'building', 0.03)) inv.remove(d.id, d.perBlock!); // 건축 숙련: 가끔 재료가 안 든다
      this.sim.skills.gain(p, 'building', 0.5);
    }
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
    let facing = this.facingFor(player, t.kind === 'ship' ? t.ship : undefined);
    // 수레 바퀴는 누른 면에 붙는다: 옆면을 눌렀으면 그 면의 바깥쪽을 향하고, 위·아래면이면 보는 방향의 옆(굴러갈 방향)을 향한다
    // 손잡이도 같다 (위·아래 면에 놓으면 보는 쪽의 반대, 곧 플레이어 쪽으로 뻗는다)
    if (BLOCK_BASE[baseId] === Block.CartWheel || BLOCK_BASE[baseId] === Block.CartHandle) {
      const side = !replace && (t.nx || t.nz);
      facing = side ? facingFromDir(t.nx, t.nz) : rotateFacing(facing, BLOCK_BASE[baseId] === Block.CartWheel ? 1 : 2);
    }
    const id = hasFacing(baseId) ? withFacing(baseId, facing) : baseId;
    if (t.kind === 'world') {
      const b = this.sim.world.getBlock(x, y, z);
      if (b !== Block.Air && b !== Block.Water && BLOCK_REPLACEABLE[b] !== 1) return false;
      if (BLOCK_SOLID[id] && playerOverlapsBox(player, x, y, z, x + 1, y + 1, z + 1)) return false;
      if (isSaplingBlock(id) && !saplingGround(id, this.sim.world.getBlock(x, y - 1, z))) return false;
      const ok = this.sim.world.setBlock(x, y, z, id);
      if (ok && MATERIAL[id]?.stepDrops?.some((d) => d.natural)) this.sim.world.placed.add(`${x},${y},${z}`);
      // 구조 블록은 땅이나 다른 지탱된 구조에 이어져 있어야 놓을 수 있다 (배 위에서는 해당 없음)
      if (ok && isStruct(id) && findUnsupported(this.sim.world, [[x, y, z]]).length) {
        this.sim.world.setBlock(x, y, z, b);
        this.placeReason = 'unsupported';
        return false;
      }
      if (ok && BLOCK_BASE[id] === Block.CartBox && !cartBoxGroupOk(this.sim.world, x, y, z)) {
        this.sim.world.setBlock(x, y, z, b);
        this.placeReason = 'cartlimit';
        return false;
      }
      // 구조물 전용 블록(바퀴, 손잡이)을 이어 붙이면 이어진 블록이 알아서 구조물로 조립된다 (바퀴가 하나라도 있는 덩어리일 때)
      if (ok && (BLOCK_BASE[id] === Block.CartWheel || BLOCK_BASE[id] === Block.CartHandle)) this.autoAssemble(x, y, z);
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
    const placed = ship.body.setBlock(x, y, z, id);
    if (placed && BLOCK_BASE[id] === Block.CartBox && !cartBoxGroupOk(ship.body, x, y, z)) {
      ship.body.setBlock(x, y, z, Block.Air);
      this.placeReason = 'cartlimit';
      return false;
    }
    return placed;
  }

  /**
   * 수레 손잡이를 눌렀을 때: 땅 위의 수레면 연결된 블록을 구조물로 조립하고 바로 잡고, 이미 구조물이면 잡는다.
   * 이미 잡고 있으면 놓는다.
   */
  interactCartHandle(player: PlayerState, t: Target): InteractResult {
    if (player.cart) {
      const s = this.sim.getShip(player.cart);
      this.sim.cart.release(player, s);
      return { type: 'cartOff', text: '손잡이를 놓았다' };
    }
    if (player.mounted || player.rope || player.oar) return { type: 'failed', text: '손에 쥔 것을 먼저 놓아야 한다' };
    const h = t.kind === 'ship' ? t.ship!.localToWorld(t.x + 0.5, t.y + 0.5, t.z + 0.5, { x: 0, y: 0, z: 0 }) : { x: t.x + 0.5, y: t.y + 0.5, z: t.z + 0.5 };
    if (Math.hypot(player.x - h.x, player.y + 0.9 - h.y, player.z - h.z) > CONFIG.cart.grabReach) return { type: 'failed', text: '손잡이에 한 칸 거리까지 가까이 가야 잡을 수 있다' };
    if (t.kind === 'ship') {
      this.sim.cart.grab(player, t.ship!, t.x, t.y, t.z);
      return { type: 'carted', text: '손잡이를 잡았다' };
    }
    const ship = assembleShip(this.sim.world, this.sim.nextShipId, t.x, t.y, t.z);
    if (!ship) return { type: 'failed', text: '너무 커서 조립할 수 없다' };
    this.sim.nextShipId++;
    this.sim.ships.push(ship);
    this.sim.cart.grab(player, ship, 0, 0, 0); // 손잡이 칸이 로컬 (0,0,0)
    return { type: 'carted', text: `수레로 조립하고 손잡이를 잡았다 (블록 ${ship.solid.length / 3}개)` };
  }

  /** 마지막 자동 조립 알림 (클라이언트가 읽고 비운다) */
  assembledNote = '';

  /** (x,y,z) 에 놓은 구조물 전용 블록을 기준으로 이어진 덩어리를 조립한다: 다른 블록과 이어져 있고 바퀴가 있을 때만 */
  private autoAssemble(x: number, y: number, z: number): void {
    const g = groupInfo(this.sim.world, x, y, z);
    if (g.count < 2 || g.wheels < 1 || g.count > CONFIG.ship.assembleMax) return;
    const ship = assembleShip(this.sim.world, this.sim.nextShipId, x, y, z);
    if (!ship) return;
    this.sim.nextShipId++;
    this.sim.ships.push(ship);
    this.assembledNote = `구조물로 조립했다 (블록 ${ship.solid.length / 3}개)`;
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
