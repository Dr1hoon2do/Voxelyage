/** 선박 물리용 최소 수학. Three.js에 의존하지 않는다 (서버에서도 쓴다). */
export interface V3 {
  x: number;
  y: number;
  z: number;
}

export class Quat {
  constructor(
    public x = 0,
    public y = 0,
    public z = 0,
    public w = 1,
  ) {}

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  copy(o: Quat): this {
    return this.set(o.x, o.y, o.z, o.w);
  }
  clone(): Quat {
    return new Quat(this.x, this.y, this.z, this.w);
  }
  normalize(): this {
    const l = Math.hypot(this.x, this.y, this.z, this.w) || 1;
    this.x /= l;
    this.y /= l;
    this.z /= l;
    this.w /= l;
    return this;
  }

  /** 월드 각속도 ω 로 h 초 적분 */
  integrate(wx: number, wy: number, wz: number, h: number): this {
    const { x: qx, y: qy, z: qz, w: qw } = this;
    const rx = wx * qw + wy * qz - wz * qy;
    const ry = -wx * qz + wy * qw + wz * qx;
    const rz = wx * qy - wy * qx + wz * qw;
    const rw = -wx * qx - wy * qy - wz * qz;
    this.x += 0.5 * h * rx;
    this.y += 0.5 * h * ry;
    this.z += 0.5 * h * rz;
    this.w += 0.5 * h * rw;
    return this.normalize();
  }

  rotate(vx: number, vy: number, vz: number, out: V3): V3 {
    const { x: ux, y: uy, z: uz, w } = this;
    const tx = 2 * (uy * vz - uz * vy);
    const ty = 2 * (uz * vx - ux * vz);
    const tz = 2 * (ux * vy - uy * vx);
    out.x = vx + w * tx + (uy * tz - uz * ty);
    out.y = vy + w * ty + (uz * tx - ux * tz);
    out.z = vz + w * tz + (ux * ty - uy * tx);
    return out;
  }

  rotateInv(vx: number, vy: number, vz: number, out: V3): V3 {
    const ux = -this.x;
    const uy = -this.y;
    const uz = -this.z;
    const w = this.w;
    const tx = 2 * (uy * vz - uz * vy);
    const ty = 2 * (uz * vx - ux * vz);
    const tz = 2 * (ux * vy - uy * vx);
    out.x = vx + w * tx + (uy * tz - uz * ty);
    out.y = vy + w * ty + (uz * tx - ux * tz);
    out.z = vz + w * tz + (ux * ty - uy * tx);
    return out;
  }

  /** 행 우선 3×3 회전 행렬 */
  toMatrix(m: Float64Array): void {
    const { x, y, z, w } = this;
    const xx = x * x, yy = y * y, zz = z * z;
    const xy = x * y, xz = x * z, yz = y * z;
    const wx = w * x, wy = w * y, wz = w * z;
    m[0] = 1 - 2 * (yy + zz);
    m[1] = 2 * (xy - wz);
    m[2] = 2 * (xz + wy);
    m[3] = 2 * (xy + wz);
    m[4] = 1 - 2 * (xx + zz);
    m[5] = 2 * (yz - wx);
    m[6] = 2 * (xz - wy);
    m[7] = 2 * (yz + wx);
    m[8] = 1 - 2 * (xx + yy);
  }

  /** +Y 축을 중심으로 yaw(rad)만큼 회전한 쿼터니언 */
  static fromYaw(yaw: number): Quat {
    return new Quat(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
  }
}

/** 선수 방향(-Z)을 월드로 돌렸을 때의 방위각. 카메라 yaw 규약과 같다 (앞 = (-sin, -cos)). */
export function headingOf(q: Quat): number {
  const v = q.rotate(0, 0, -1, { x: 0, y: 0, z: 0 });
  return Math.atan2(-v.x, -v.z);
}

/**
 * 똑바로 선 캡슐(발 바닥 (px,py,pz), 반지름 r, 높이 h)의 중심축 선분에서 단위 칸 [cx,cx+1]×[cy,cy+1]×[cz,cz+1] 까지의 거리 제곱.
 * 칸에 닿으면 r² 보다 작다. 높이가 지름보다 작은 얇은 판(h < 2r, 바닥 검사용)은 반구 없이 납작한 원기둥으로 본다.
 */
export function capsuleCellDist2(px: number, py: number, pz: number, r: number, h: number, cx: number, cy: number, cz: number): number {
  const dx = px - Math.min(Math.max(px, cx), cx + 1);
  const dz = pz - Math.min(Math.max(pz, cz), cz + 1);
  const ya = h >= 2 * r ? py + r : py;
  const yb = h >= 2 * r ? py + h - r : py + h;
  const dy = yb < cy ? cy - yb : ya > cy + 1 ? ya - (cy + 1) : 0;
  return dx * dx + dz * dz + dy * dy;
}

/**
 * 회전 q 가 이전 회전 pq 에서 월드 수직축(Y) 둘레로 얼마나 더 돌았는가 (swing-twist 분해의 twist 각).
 * 선수 방향의 방위각 차이(headingOf)와 달리, 구조물이 가로축으로 구르거나 기울어 선수 축이 수직에 가까워져도 튀지 않는다.
 */
export function yawTwist(q: Quat, pq: Quat): number {
  // dq = q ⊗ conj(pq)
  const w = q.w * pq.w + q.x * pq.x + q.y * pq.y + q.z * pq.z;
  const y = q.y * pq.w - q.w * pq.y + q.x * pq.z - q.z * pq.x;
  if (w * w + y * y < 1e-12) return 0; // 거의 뒤집힌 순간: 방향이 정해지지 않는다
  return wrapAngle(2 * Math.atan2(y, w));
}

export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** 대칭 3×3 행렬의 역행렬 (행 우선). 특이하면 단위행렬 */
export function invert3(m: Float64Array, out: Float64Array): void {
  const a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5], g = m[6], h = m[7], i = m[8];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-9) {
    out.fill(0);
    out[0] = out[4] = out[8] = 1;
    return;
  }
  const s = 1 / det;
  out[0] = A * s;
  out[1] = -(b * i - c * h) * s;
  out[2] = (b * f - c * e) * s;
  out[3] = B * s;
  out[4] = (a * i - c * g) * s;
  out[5] = -(a * f - c * d) * s;
  out[6] = C * s;
  out[7] = -(a * h - b * g) * s;
  out[8] = (a * e - b * d) * s;
}
