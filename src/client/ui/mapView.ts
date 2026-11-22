/**
 * MapView — 탐험 지도를 캔버스에 그린다. 지나간 곳만 보이고(안개), 탐험한 칸은 지형 높이로 색을 칠한다:
 * 바다는 깊을수록 어둡고, 뭍은 해변·풀·바위 색. 발견한 항구, 의뢰 목적지, 보물 자리, 내 위치와 방향도 표시한다.
 */
import { SEA_LEVEL } from '../../shared/core/constants';
import { EXPLORE_CELL, cellKey } from '../../shared/systems/exploration';
import type { Sim } from '../../shared/sim';
import type { PlayerState } from '../../shared/player';

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class MapView {
  /** 칸 한 변의 픽셀 수 (확대 정도) */
  scale = 4;
  private readonly cache = new Map<number, string>();
  private cacheSeed = -1;

  constructor(private readonly canvas: HTMLCanvasElement) {}

  zoom(d: number): void {
    this.scale = clamp(this.scale * (d > 0 ? 1.5 : 1 / 1.5), 1.5, 16);
  }

  private colorOf(sim: Sim, cx: number, cz: number): string {
    const key = cellKey(cx, cz);
    let c = this.cache.get(key);
    if (c) return c;
    const h = sim.gen.surfaceAt(cx * EXPLORE_CELL + 16, cz * EXPLORE_CELL + 16);
    if (h < SEA_LEVEL) {
      const d = clamp((SEA_LEVEL - h) / 34, 0, 1);
      c = `rgb(${Math.round(70 - 45 * d)},${Math.round(130 - 70 * d)},${Math.round(175 - 60 * d)})`;
    } else if (h <= SEA_LEVEL + 1) c = '#d8c98a';
    else if (h >= SEA_LEVEL + 20) c = '#8a8a8f';
    else c = `rgb(${Math.round(70 + h - SEA_LEVEL)},${Math.round(140 - (h - SEA_LEVEL) * 1.5)},60)`;
    this.cache.set(key, c);
    return c;
  }

  draw(sim: Sim, p: PlayerState): void {
    if (this.cacheSeed !== sim.seed) {
      this.cache.clear();
      this.cacheSeed = sim.seed;
    }
    const cv = this.canvas;
    const ctx = cv.getContext('2d')!;
    const W = cv.width, H = cv.height, S = this.scale;
    ctx.fillStyle = '#0b1b27';
    ctx.fillRect(0, 0, W, H);
    const pr = sim.progress.of(p.id);
    const ox = W / 2 - (p.x / EXPLORE_CELL) * S, oz = H / 2 - (p.z / EXPLORE_CELL) * S;
    const toX = (x: number) => ox + (x / EXPLORE_CELL) * S;
    const toZ = (z: number) => oz + (z / EXPLORE_CELL) * S;
    // 탐험한 칸
    const c0x = Math.floor((-ox) / S) - 1, c1x = Math.ceil((W - ox) / S) + 1, c0z = Math.floor((-oz) / S) - 1, c1z = Math.ceil((H - oz) / S) + 1;
    for (let cz = c0z; cz <= c1z; cz++)
      for (let cx = c0x; cx <= c1x; cx++) {
        if (!pr.explored.has(cellKey(cx, cz))) continue;
        ctx.fillStyle = this.colorOf(sim, cx, cz);
        ctx.fillRect(Math.floor(ox + cx * S), Math.floor(oz + cz * S), Math.ceil(S) + 0.5, Math.ceil(S) + 0.5);
      }
    // 항구
    ctx.font = '11px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const [key, name] of Object.entries(pr.harbors)) {
      const m = /(-?\d+),(-?\d+)/.exec(key);
      if (!m) continue;
      // 항구 표식은 섬 중심: 실제 가판 위치는 가까우므로 섬 중심 근처에 점을 찍는다
      const h = sim.gen.harborSites(Number(m[1]) - 300, Number(m[2]) - 300, Number(m[1]) + 300, Number(m[2]) + 300).find((s) => s.key === key);
      const hx = h ? h.x : Number(m[1]), hz = h ? h.z : Number(m[2]);
      const x = toX(hx), z = toZ(hz);
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.arc(x, z, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#000';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(name, x + 7, z);
    }
    // 의뢰 목적지
    for (const q of pr.quests) {
      if (!q.dest) continue;
      const x = toX(q.dest.x), z = toZ(q.dest.z);
      ctx.strokeStyle = '#ff8a2a';
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 6, z - 6, 12, 12);
      ctx.lineWidth = 1;
    }
    // 보물
    if (pr.treasure) {
      const x = toX(pr.treasure.x), z = toZ(pr.treasure.z);
      ctx.strokeStyle = '#ff3b3b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x - 6, z - 6); ctx.lineTo(x + 6, z + 6);
      ctx.moveTo(x + 6, z - 6); ctx.lineTo(x - 6, z + 6);
      ctx.stroke();
      ctx.lineWidth = 1;
    }
    // 내 배의 목적지
    const ship = sim.crew.shipOf(p);
    const goal = ship ? sim.crew.ordersOf(ship.id).goto : null;
    if (goal) {
      ctx.strokeStyle = '#ffd23f';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(W / 2, H / 2);
      ctx.lineTo(toX(goal.x), toZ(goal.z));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // 나: 방향 화살표 (위 = 북 = −z)
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-p.yaw);
    ctx.fillStyle = '#ff5050';
    ctx.strokeStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // 북쪽 표시
    ctx.fillStyle = '#9fb6c4';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('북 ↑', W - 40, 14);
    ctx.fillText(`${Math.round(EXPLORE_CELL / S * 100)}m/100px`, 8, H - 10);
  }
}
