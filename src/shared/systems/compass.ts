/** 나침반: 시선(yaw)을 북쪽에서 시계 방향으로 잰 방위각(도)으로 바꾼다. 북 = -z, 동 = +x */
export function bearingOf(yaw: number): number {
  const deg = (-yaw * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}
