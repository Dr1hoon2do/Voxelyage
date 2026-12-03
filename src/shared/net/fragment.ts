/**
 * 큰 메시지 쪼개기: 데이터 채널은 한 번에 보낼 수 있는 크기가 작아서(약 256KB, 안전하게 16KB) 문자열을 조각내 보내고 다시 합친다.
 * 조각 모양: "<메시지번호>|<순번>|<전체 조각 수>|<내용>"
 */
export const FRAGMENT_SIZE = 16_000;

export function split(text: string, id: number, size = FRAGMENT_SIZE): string[] {
  const n = Math.max(1, Math.ceil(text.length / size));
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(`${id}|${i}|${n}|${text.slice(i * size, (i + 1) * size)}`);
  return out;
}

export class Reassembler {
  private readonly parts = new Map<number, { got: number; n: number; chunks: string[] }>();

  /** 조각 하나를 받는다. 메시지가 다 모이면 그 문자열을, 아니면 null */
  push(frame: string): string | null {
    const a = frame.indexOf('|'), b = frame.indexOf('|', a + 1), c = frame.indexOf('|', b + 1);
    if (a < 0 || b < 0 || c < 0) return null;
    const id = Number(frame.slice(0, a)), i = Number(frame.slice(a + 1, b)), n = Number(frame.slice(b + 1, c));
    if (!Number.isInteger(id) || !Number.isInteger(i) || !Number.isInteger(n) || n < 1 || i < 0 || i >= n || n > 100_000) return null;
    const body = frame.slice(c + 1);
    if (n === 1) return body;
    let p = this.parts.get(id);
    if (!p) this.parts.set(id, (p = { got: 0, n, chunks: new Array<string>(n) }));
    if (p.chunks[i] === undefined) {
      p.chunks[i] = body;
      p.got++;
    }
    if (p.got < p.n) return null;
    this.parts.delete(id);
    return p.chunks.join('');
  }
}
