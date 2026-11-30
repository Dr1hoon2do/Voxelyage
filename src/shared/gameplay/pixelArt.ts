/**
 * 16x16 도트 그림 그리기 도구. 아이템 아이콘을 코드로 그릴 때 쓴다 (gameplay/content/icons.ts).
 * 왼쪽 위가 (0, 0). 색은 0xRRGGBB, 투명은 그리지 않은 점이다.
 */
export const ICON = 16;

export const shadeColor = (c: number, k: number): number => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};

export class Sprite {
  /** RGBA, 16x16 */
  readonly data = new Uint8ClampedArray(ICON * ICON * 4);

  set(x: number, y: number, c: number): this {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= ICON || y >= ICON || c < 0) return this;
    const i = (y * ICON + x) * 4;
    this.data[i] = (c >> 16) & 255;
    this.data[i + 1] = (c >> 8) & 255;
    this.data[i + 2] = c & 255;
    this.data[i + 3] = 255;
    return this;
  }

  get(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= ICON || y >= ICON) return -1;
    const i = (y * ICON + x) * 4;
    return this.data[i + 3] ? (this.data[i] << 16) | (this.data[i + 1] << 8) | this.data[i + 2] : -1;
  }

  rect(x: number, y: number, w: number, h: number, c: number): this {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
    return this;
  }

  /** 굵기 1 도트의 선 (브레젠햄) */
  line(x0: number, y0: number, x1: number, y1: number, c: number): this {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 64; guard++) {
      this.set(x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    return this;
  }

  /** 채운 타원 */
  ellipse(cx: number, cy: number, rx: number, ry: number, c: number): this {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / (rx + 0.25), dy = (y - cy) / (ry + 0.25);
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
    return this;
  }

  disc(cx: number, cy: number, r: number, c: number): this {
    return this.ellipse(cx, cy, r, r, c);
  }

  /** 겹쳐 그리기: 같은 모양을 한 줄로 */
  pts(c: number, ...p: [number, number][]): this {
    for (const [x, y] of p) this.set(x, y, c);
    return this;
  }

  /** 그림 둘레에 1 도트 외곽선 (투명한 점 중 위·아래·옆에 그림이 있는 점) */
  outline(c: number): this {
    const marks: [number, number][] = [];
    for (let y = 0; y < ICON; y++)
      for (let x = 0; x < ICON; x++) {
        if (this.get(x, y) >= 0) continue;
        if (this.get(x - 1, y) >= 0 || this.get(x + 1, y) >= 0 || this.get(x, y - 1) >= 0 || this.get(x, y + 1) >= 0) marks.push([x, y]);
      }
    for (const [x, y] of marks) this.set(x, y, c);
    return this;
  }

  /** 모든 점을 밝게/어둡게 */
  tone(k: number): this {
    for (let i = 0; i < this.data.length; i += 4) {
      this.data[i] = Math.min(255, this.data[i] * k);
      this.data[i + 1] = Math.min(255, this.data[i + 1] * k);
      this.data[i + 2] = Math.min(255, this.data[i + 2] * k);
    }
    return this;
  }
}
