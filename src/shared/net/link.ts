/**
 * 연결 하나 (호스트와 접속자 사이). 실제 전송(WebRTC 데이터 채널)과 시험용 가상 연결이 같은 모양을 쓴다.
 * 메시지는 문자열이다 (codec.ts 로 직렬화한 것).
 */
export interface Link {
  send(text: string): void;
  onMessage: ((text: string) => void) | null;
  onClose: (() => void) | null;
  close(): void;
}

/** 같은 프로세스 안의 두 끝: 한쪽이 보낸 것이 다음 마이크로태스크에 다른 쪽에 도착한다 (단일 플레이의 방장 자신과 시험이 쓴다) */
export function loopbackPair(): [Link, Link] {
  let closed = false;
  const make = (): Link => ({
    send: () => {},
    onMessage: null,
    onClose: null,
    close: () => {},
  });
  const a = make(), b = make();
  const wire = (from: Link, to: Link) => {
    from.send = (text) => {
      if (closed) return;
      queueMicrotask(() => to.onMessage?.(text));
    };
    from.close = () => {
      if (closed) return;
      closed = true;
      queueMicrotask(() => {
        a.onClose?.();
        b.onClose?.();
      });
    };
  };
  wire(a, b);
  wire(b, a);
  return [a, b];
}
