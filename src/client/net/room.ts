/**
 * 방 코드로 만나는 연결 (PeerJS). 방장은 5글자 방 코드를 받아 방을 열고, 친구는 그 코드만 입력하면 붙는다.
 * 코드 교환 대신 PeerJS 의 중개 서버가 서로를 찾아 주고, 이후 데이터는 브라우저끼리 직접 오간다 (WebRTC).
 * 큰 메시지는 PeerJS 가 조각내 보낸다.
 *
 * 개발용: 주소에 ?peer=호스트:포트 를 붙이면 그 PeerServer 를 쓴다 (기본은 PeerJS 공용 서버).
 */
import { Peer, type DataConnection, type PeerOptions } from 'peerjs';
import type { Link } from '../../shared/net/link';

/** 헷갈리는 글자(I, O, 0, 1)를 뺀 32글자: 5글자면 약 3천3백만 가지 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;
const PREFIX = 'voxelyage-';

export function newCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return [...r].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** 사람이 친 방 코드를 정리한다 (공백, 소문자 허용) */
export const normalizeCode = (s: string): string => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

function peerOptions(): PeerOptions {
  const o: PeerOptions = { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } };
  const dev = new URLSearchParams(location.search).get('peer');
  if (dev) {
    const [host, port] = dev.split(':');
    Object.assign(o, { host, port: Number(port) || 9000, path: '/', secure: false });
  }
  return o;
}

/** PeerJS 연결을 게임의 Link 모양으로 감싼다. 받는 쪽이 onMessage 를 달기 전에 온 메시지는 보관했다가 전달한다 */
function connLink(conn: DataConnection): Link {
  let handler: ((text: string) => void) | null = null;
  const early: string[] = [];
  const link: Link = {
    get onMessage() {
      return handler;
    },
    set onMessage(f) {
      handler = f;
      while (f && early.length) f(early.shift()!);
    },
    onClose: null,
    send: (text) => {
      if (conn.open) conn.send(text);
    },
    close: () => conn.close(),
  };
  conn.on('data', (d) => {
    const t = String(d);
    if (handler) handler(t);
    else early.push(t);
  });
  conn.on('close', () => link.onClose?.());
  conn.on('error', () => link.onClose?.());
  return link;
}

export interface Room {
  /** 친구에게 알려 줄 5글자 코드 */
  code: string;
  close(): void;
}

/** 방을 연다. 친구가 붙을 때마다 onGuest 가 불린다. 코드가 이미 쓰이고 있으면 다른 코드로 다시 시도한다 */
export async function openRoom(onGuest: (link: Link) => void): Promise<Room> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = newCode();
    const peer = new Peer(PREFIX + code, peerOptions());
    let ok: boolean;
    try {
      ok = await new Promise<boolean>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('방 서버에 연결하지 못했다')), 15000);
        peer.on('open', () => {
          clearTimeout(timer);
          resolve(true);
        });
        peer.on('error', (e) => {
          clearTimeout(timer);
          if ((e as { type?: string }).type === 'unavailable-id') resolve(false);
          else reject(new Error('방 서버에 연결하지 못했다'));
        });
      });
    } catch (e) {
      peer.destroy();
      throw e;
    }
    if (!ok) {
      peer.destroy();
      continue;
    }
    peer.on('connection', (conn) => {
      const link = connLink(conn);
      if (conn.open) onGuest(link);
      else conn.on('open', () => onGuest(link));
    });
    peer.on('disconnected', () => peer.reconnect()); // 중개 서버와 끊겨도 방은 유지한다
    peer.on('error', () => undefined);
    return { code, close: () => peer.destroy() };
  }
  throw new Error('방 코드를 만들지 못했다');
}

export type JoinRoomError = 'notfound' | 'server' | 'timeout';

export class JoinRoomFailed extends Error {
  constructor(readonly reason: JoinRoomError) {
    super(`방에 붙지 못했다: ${reason}`);
  }
}

/** 방 코드로 방장에게 붙는다. 열리면 Link 를 돌려준다 */
export function joinRoom(rawCode: string): Promise<Link> {
  const code = normalizeCode(rawCode);
  return new Promise((resolve, reject) => {
    const peer = new Peer(peerOptions());
    const fail = (r: JoinRoomError) => {
      clearTimeout(timer);
      peer.destroy();
      reject(new JoinRoomFailed(r));
    };
    const timer = setTimeout(() => fail('timeout'), 20000);
    peer.on('error', (e) => fail((e as { type?: string }).type === 'peer-unavailable' ? 'notfound' : 'server'));
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + code, { reliable: true });
      const link = connLink(conn);
      const origClose = link.close;
      link.close = () => {
        origClose();
        peer.destroy();
      };
      conn.on('open', () => {
        clearTimeout(timer);
        resolve(link);
      });
    });
  });
}
