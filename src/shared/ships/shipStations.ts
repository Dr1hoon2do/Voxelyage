/**
 * 배의 자리(스테이션): 선원이 서서 일하는 곳들. 조타륜, 돛마다 하나(할야드·시트), 노마다 하나, 닻.
 * 각 자리는 선박 로컬 칸(발 칸)과 바라볼 방향을 가진다. 배의 블록이 바뀌면 다시 계산한다.
 */
import { MAST_FACE } from './sailRig';
import { DeckNav, type Cell } from './deckNav';
import type { Ship } from './ship';

export type StationKind = 'helm' | 'sail' | 'oar' | 'anchor' | 'cannon';

export interface Station {
  /** 'helm' | 'sail:<그룹 id>' | 'oar:x,y,z' | 'anchor' */
  id: string;
  kind: StationKind;
  /** 서는 칸 (발 칸) */
  stand: Cell;
  /** 바라볼 곳 (로컬 칸 중심 x,z) */
  look: [number, number];
  /** 돛 그룹 id / 노 칸 */
  group?: number;
  cell?: Cell;
}

const cache = new WeakMap<Ship, { version: number; list: Station[] }>();

/** 이 배의 자리 목록 (캐시) */
export function stationsOf(ship: Ship): Station[] {
  const hit = cache.get(ship);
  if (hit && hit.version === ship.version) return hit.list;
  const nav = new DeckNav(ship);
  const list: Station[] = [];

  if (ship.helm) {
    const seat = ship.helmSeat({ x: 0, y: 0, z: 0 });
    if (seat) list.push({ id: 'helm', kind: 'helm', stand: [Math.floor(seat.x), Math.floor(seat.y), Math.floor(seat.z)], look: [ship.helm[0] + 0.5, ship.helm[2] + 0.5] });
  }
  for (const g of ship.sailGroups) {
    const st = nav.nearestWalkable(g.px - MAST_FACE - 0.4, g.deck, g.pz + 0.2, 3);
    if (st) list.push({ id: `sail:${g.id}`, kind: 'sail', stand: st, look: [g.px, g.pz], group: g.id });
  }
  for (let i = 0; i < ship.oars.length; i += 3) {
    const cell: Cell = [ship.oars[i], ship.oars[i + 1], ship.oars[i + 2]];
    const st = nav.nearestWalkable(cell[0] + 0.5, cell[1] - 1, cell[2] + 0.5, 2);
    if (st) list.push({ id: `oar:${cell.join(',')}`, kind: 'oar', stand: st, look: [cell[0] + 0.5, cell[2] + 0.5], cell });
  }
  for (let i = 0; i < ship.cannonCells.length; i += 3) {
    const cell: Cell = [ship.cannonCells[i], ship.cannonCells[i + 1], ship.cannonCells[i + 2]];
    const st = nav.nearestWalkable(cell[0] + 0.5, cell[1], cell[2] + 0.5, 2);
    if (st) list.push({ id: `cannon:${cell.join(',')}`, kind: 'cannon', stand: st, look: [cell[0] + 0.5, cell[2] + 0.5], cell });
  }
  if (ship.anchorCells.length) {
    const c: Cell = [ship.anchorCells[0], ship.anchorCells[1], ship.anchorCells[2]];
    const st = nav.nearestWalkable(c[0] + 0.5, c[1], c[2] + 0.5, 2);
    if (st) list.push({ id: 'anchor', kind: 'anchor', stand: st, look: [c[0] + 0.5, c[2] + 0.5], cell: c });
  }
  cache.set(ship, { version: ship.version, list });
  return list;
}
