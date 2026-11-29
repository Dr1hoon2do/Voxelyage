/**
 * 월드 지형(복셀 청크)의 물리: 청크마다 고체 칸을 직육면체로 합친 고정 콜라이더.
 *
 * 움직이는 물체가 가까이 있는 청크만 만들고, 오래 쓰이지 않으면 지운다.
 * 블록이 바뀌면 그 청크만 다시 만든다. 지형 콜라이더는 재질을 구분하지 않는다.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { BLOCK_SOLID } from '../world/blocks';
import { BLOCK_COLLIDER, BLOCK_HULL } from '../world/blockmodels';
import { isLeafBlock } from '../world/blocks';
import { LEAF_GROUPS } from './groups';
import { CONFIG } from '../core/config';
import { chunkKey, type Chunk, type World } from '../world/world';
import { mergeBoxes } from './boxes';
import type { ColliderRegistry } from './registry';

interface TerrainRec {
  body: RAPIER.RigidBody;
  used: number;
}

/** 한 물체가 어느 청크 범위를 보고 있는지 (같은 범위는 자주 다시 훑지 않으려는 기록) */
export interface WatchSlot {
  /** 마지막에 본 청크 범위 x0,y0,z0,x1,y1,z1 */
  r: [number, number, number, number, number, number];
  tick: number;
}
export const newWatchSlot = (): WatchSlot => ({ r: [1e9, 0, 0, 0, 0, 0], tick: -1e9 });

const REFRESH_TICKS = 10; // 같은 범위를 이만큼 틱마다 한 번만 다시 확인한다
const SWEEP_EVERY = 120; // 틱
const SWEEP_AGE = 240; // 이만큼 안 쓰였으면 지운다

export class TerrainColliders {
  private readonly recs = new Map<number, TerrainRec>();
  private readonly dirty = new Set<number>();
  private tick = 0;

  constructor(
    private readonly world: RAPIER.World,
    private readonly game: World,
    private readonly registry: ColliderRegistry,
  ) {}

  get size(): number {
    return this.recs.size;
  }

  beginTick(): void {
    this.tick++;
  }

  /** 월드 블록이 바뀌었다: 그 청크의 콜라이더를 다음 틱에 다시 만든다 */
  markDirty(x: number, y: number, z: number): void {
    this.dirty.add(chunkKey(x >> 4, y >> 4, z >> 4));
  }

  /**
   * (x,y,z) 주변 반경 r 안의 청크 콜라이더를 만들어 두고 "쓰는 중"으로 표시한다.
   * slot 이 있으면 같은 범위를 REFRESH_TICKS 동안 다시 훑지 않는다.
   * touchOnly 면 이미 있는 것만 표시한다 (잠든 구조물 밑 지형을 지우지 않으려고).
   */
  watch(x: number, y: number, z: number, r: number, slot?: WatchSlot, touchOnly = false): void {
    const x0 = Math.floor((x - r) / 16), x1 = Math.floor((x + r) / 16);
    const y0 = Math.floor((y - r) / 16), y1 = Math.floor((y + r) / 16);
    const z0 = Math.floor((z - r) / 16), z1 = Math.floor((z + r) / 16);
    if (slot) {
      const r = slot.r;
      if (r[0] === x0 && r[1] === y0 && r[2] === z0 && r[3] === x1 && r[4] === y1 && r[5] === z1 && this.tick - slot.tick < REFRESH_TICKS) return;
      r[0] = x0; r[1] = y0; r[2] = z0; r[3] = x1; r[4] = y1; r[5] = z1;
      slot.tick = this.tick;
    }
    for (let cy = y0; cy <= y1; cy++)
      for (let cz = z0; cz <= z1; cz++)
        for (let cx = x0; cx <= x1; cx++) {
          const k = chunkKey(cx, cy, cz);
          const rec = this.recs.get(k);
          if (rec) {
            rec.used = this.tick;
            continue;
          }
          if (touchOnly) continue;
          const c = this.game.getChunk(cx, cy, cz);
          if (c) this.build(c);
        }
  }

  /** 바뀐 청크의 콜라이더를 다시 만든다 */
  rebuildDirty(): void {
    if (!this.dirty.size) return;
    for (const k of this.dirty) {
      const rec = this.recs.get(k);
      if (!rec) continue; // 아직 만들지 않은 곳은 필요할 때 새로 만든다
      const c = this.game.chunks.get(k);
      if (c) this.build(c);
      else this.remove(k, rec);
    }
    this.dirty.clear();
  }

  /** 오래 쓰이지 않은 콜라이더를 지운다 */
  sweep(): void {
    if (this.tick % SWEEP_EVERY !== 0) return;
    for (const [k, rec] of this.recs) if (this.tick - rec.used > SWEEP_AGE) this.remove(k, rec);
  }

  private remove(k: number, rec: TerrainRec): void {
    for (let i = 0; i < rec.body.numColliders(); i++) this.registry.delete(rec.body.collider(i).handle);
    this.world.removeRigidBody(rec.body);
    this.recs.delete(k);
  }

  private build(c: Chunk): void {
    const old = this.recs.get(c.k);
    if (old) this.remove(c.k, old);
    const ids = new Uint16Array(4096);
    const leafIds = new Uint16Array(4096); // 잎은 따로 합친다 (구조물과는 부딪히지 않는 그룹)
    let anyLeaf = false;
    let any = false;
    const small: number[] = []; // 칸보다 작은 충돌 모양을 가진 블록의 칸 번호
    const hulls: number[] = []; // 경사처럼 볼록한 모양(껍질)으로 충돌하는 블록의 칸 번호
    const d = c.data;
    for (let i = 0; i < 4096; i++) {
      const id = d[i];
      if (id && BLOCK_SOLID[id] === 1) {
        if (BLOCK_HULL[id]) {
          hulls.push(i);
          any = true;
          continue;
        }
        if (BLOCK_COLLIDER[id]) {
          small.push(i);
          any = true;
          continue;
        }
        if (isLeafBlock(id)) {
          leafIds[i] = 1;
          anyLeaf = true;
        } else ids[i] = 1; // 재질을 구분하지 않고 합친다
        any = true;
      }
    }
    const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.cx * 16, c.cy * 16, c.cz * 16));
    if (any) {
      const friction = CONFIG.ship.friction;
      for (const [x, y, z, dx, dy, dz] of mergeBoxes(ids, 16, 16, 16)) {
        const col = this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(dx / 2, dy / 2, dz / 2)
            .setTranslation(x + dx / 2, y + dy / 2, z + dz / 2)
            .setFriction(friction)
            .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
            .setRestitution(0)
            .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min),
          body,
        );
        this.registry.set(col.handle, { kind: 'terrain', key: c.k });
      }
    }
    if (anyLeaf) {
      for (const [x, y, z, dx, dy, dz] of mergeBoxes(leafIds, 16, 16, 16)) {
        const col = this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(dx / 2, dy / 2, dz / 2)
            .setTranslation(x + dx / 2, y + dy / 2, z + dz / 2)
            .setFriction(CONFIG.ship.friction)
            .setRestitution(0)
            .setCollisionGroups(LEAF_GROUPS),
          body,
        );
        this.registry.set(col.handle, { kind: 'terrain', key: c.k });
      }
    }
    if (small.length) {
      for (const i of small) {
        const bx = i & 15, bz = (i >> 4) & 15, by = i >> 8;
        for (const [x0, y0, z0, x1, y1, z1] of BLOCK_COLLIDER[d[i]]!) {
          const col = this.world.createCollider(
            RAPIER.ColliderDesc.cuboid((x1 - x0) / 32, (y1 - y0) / 32, (z1 - z0) / 32)
              .setTranslation(bx + (x0 + x1) / 32, by + (y0 + y1) / 32, bz + (z0 + z1) / 32)
              .setFriction(CONFIG.ship.friction)
              .setRestitution(0),
            body,
          );
          this.registry.set(col.handle, { kind: 'terrain', key: c.k });
        }
      }
    }
    for (const i of hulls) {
      const bx = i & 15, bz = (i >> 4) & 15, by = i >> 8;
      const hull = BLOCK_HULL[d[i]]!;
      const pts = new Float32Array(hull.length);
      for (let k = 0; k < hull.length; k += 3) {
        pts[k] = bx + hull[k];
        pts[k + 1] = by + hull[k + 1];
        pts[k + 2] = bz + hull[k + 2];
      }
      const shape = RAPIER.ColliderDesc.convexHull(pts);
      if (!shape) continue;
      const col = this.world.createCollider(shape.setFriction(CONFIG.ship.friction).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitution(0).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min), body);
      this.registry.set(col.handle, { kind: 'terrain', key: c.k });
    }
    this.recs.set(c.k, { body, used: this.tick });
  }
}
