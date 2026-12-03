/**
 * 메시지 직렬화: JSON 에 타입 배열(Uint8Array, Float32Array)을 문자열로 바꿔 싣는다.
 * 연결(WebRTC 데이터 채널 등)은 문자열만 나르고, 시험용 가상 연결도 이 코덱을 거쳐 직렬화 가능한 값만 쓰게 한다.
 */
const toB64 = (u: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (b: string): Uint8Array => {
  const s = atob(b);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
};

export function encode(msg: unknown): string {
  return JSON.stringify(msg, (_k, v) => {
    if (v instanceof Uint8Array) return { $u8: toB64(v) };
    if (v instanceof Float32Array) return { $f32: toB64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
    return v;
  });
}

export function decode<T = unknown>(text: string): T {
  return JSON.parse(text, (_k, v) => {
    if (v && typeof v === 'object') {
      if (typeof v.$u8 === 'string') return fromB64(v.$u8);
      if (typeof v.$f32 === 'string') {
        const u = fromB64(v.$f32);
        return new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4);
      }
    }
    return v;
  }) as T;
}
