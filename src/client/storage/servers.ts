/**
 * 접속한 서버(방장의 세계)별로 이 기기에 저장해 두는 계정: 다음에 접속할 때 닉네임과 비밀번호를 다시 치지 않아도 된다.
 * 비밀번호 원문은 저장하지 않고, 서버마다 소금이 다른 검증값(PBKDF2)만 저장한다.
 * 서버는 방장이 세계를 만들 때 정해진 고유 id 로 알아본다.
 */
export interface SavedLogin {
  world: string;
  /** 서버(세계) 이름 */
  name: string;
  nick: string;
  verifier: string;
  at: number;
}

const KEY = 'vox.logins';

function read(): SavedLogin[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? (v as SavedLogin[]) : [];
  } catch {
    return [];
  }
}

function write(list: SavedLogin[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* 저장 못 해도 접속은 된다 */
  }
}

export const logins = {
  /** 이 서버에 가장 최근에 쓴 계정 */
  find(world: string): SavedLogin | undefined {
    return read()
      .filter((l) => l.world === world)
      .sort((a, b) => b.at - a.at)[0];
  },
  /** 접속에 성공했을 때: 같은 서버의 같은 닉네임은 덮어쓴다 */
  save(entry: Omit<SavedLogin, 'at'>): void {
    const rest = read().filter((l) => !(l.world === entry.world && l.nick === entry.nick));
    write([{ ...entry, at: Date.now() }, ...rest]);
  },
  remove(world: string, nick: string): void {
    write(read().filter((l) => !(l.world === world && l.nick === nick)));
  },
};
