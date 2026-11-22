/** 항구 이름: 항구 표식(섬 위치)에서 결정적으로 만든다. 서버와 클라이언트가 같은 이름을 쓴다. */
import { hash2 } from '../core/noise';

const A = ['붉은', '푸른', '조용한', '바람', '안개', '고래', '산호', '은빛', '황금', '폭풍', '갈매기', '해달', '등대', '진주', '소금', '새벽'];
const B = ['항', '만', '포구', '곶', '나루', '섬 마을'];

export function harborName(key: string): string {
  // 'harbor:x,z'
  const m = /(-?\d+),(-?\d+)/.exec(key);
  const x = m ? Number(m[1]) : 0, z = m ? Number(m[2]) : 0;
  return `${A[Math.floor(hash2(x, z, 11) * A.length)]} ${B[Math.floor(hash2(x, z, 12) * B.length)]}`;
}
