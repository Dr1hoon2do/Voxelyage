/**
 * WebRTC 연결: 서버 없이 브라우저끼리 직접 잇는다. 처음 한 번 "방 코드"(연결 정보)를 서로 주고받는다.
 *  방장: createOffer() → 코드를 친구에게 보낸다 → 친구의 답 코드를 accept() 에 넣는다
 *  친구: answerOffer(방 코드) → 답 코드를 방장에게 보낸다 → link 가 열리면 접속
 * 한 번에 보낼 수 있는 크기가 작아서 큰 메시지는 조각내 보낸다 (shared/net/fragment.ts).
 */
import { Reassembler, split } from '../../shared/net/fragment';
import type { Link } from '../../shared/net/link';

const ICE: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

const toCode = (d: RTCSessionDescriptionInit): string => btoa(JSON.stringify({ t: d.type, s: d.sdp }));
const fromCode = (c: string): RTCSessionDescriptionInit => {
  const o = JSON.parse(atob(c.trim())) as { t: RTCSdpType; s: string };
  return { type: o.t, sdp: o.s };
};

/** ICE 후보 수집이 끝날 때까지 기다린다 (코드 한 번 주고받기로 끝내려고 후보를 SDP 에 모은다) */
function gathered(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const done = () => {
      if (pc.iceGatheringState === 'complete') {
        pc.removeEventListener('icegatheringstatechange', done);
        resolve();
      }
    };
    pc.addEventListener('icegatheringstatechange', done);
    setTimeout(resolve, 4000); // 일부 후보가 늦어도 4초 뒤에는 진행한다
  });
}

function channelLink(dc: RTCDataChannel, pc: RTCPeerConnection): Link {
  const re = new Reassembler();
  let nextId = 1;
  let handler: ((text: string) => void) | null = null;
  /** 받는 쪽이 아직 onMessage 를 달기 전에 도착한 메시지 (연결 직후 호스트가 바로 보내는 방 소개를 놓치지 않게) */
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
      if (dc.readyState !== 'open') return;
      for (const f of split(text, nextId)) dc.send(f);
      nextId++;
    },
    close: () => {
      dc.close();
      pc.close();
    },
  };
  dc.onmessage = (e) => {
    const full = re.push(String(e.data));
    if (full === null) return;
    if (handler) handler(full);
    else early.push(full);
  };
  dc.onclose = () => link.onClose?.();
  return link;
}

/** 방장: 방 코드를 만든다. accept(답 코드)가 끝나면 접속자 연결(Link)을 돌려준다 */
export async function createOffer(): Promise<{ code: string; accept(answerCode: string): Promise<Link> }> {
  const pc = new RTCPeerConnection(ICE);
  const dc = pc.createDataChannel('game', { ordered: true });
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  return {
    code: toCode(pc.localDescription!),
    accept: async (answerCode) => {
      await pc.setRemoteDescription(fromCode(answerCode));
      await new Promise<void>((resolve, reject) => {
        if (dc.readyState === 'open') return resolve();
        dc.onopen = () => resolve();
        setTimeout(() => reject(new Error('연결 시간 초과')), 20_000);
      });
      return channelLink(dc, pc);
    },
  };
}

/** 친구: 방 코드에 대한 답 코드를 만든다. link 는 연결이 열리면 완성된다 */
export async function answerOffer(offerCode: string): Promise<{ code: string; link: Promise<Link> }> {
  const pc = new RTCPeerConnection(ICE);
  const link = new Promise<Link>((resolve, reject) => {
    pc.ondatachannel = (e) => {
      const dc = e.channel;
      const ready = () => resolve(channelLink(dc, pc));
      if (dc.readyState === 'open') ready();
      else dc.onopen = ready;
    };
    setTimeout(() => reject(new Error('연결 시간 초과')), 60_000);
  });
  await pc.setRemoteDescription(fromCode(offerCode));
  await pc.setLocalDescription(await pc.createAnswer());
  await gathered(pc);
  return { code: toCode(pc.localDescription!), link };
}
