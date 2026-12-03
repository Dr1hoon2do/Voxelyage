/**
 * 닉네임과 비밀번호 인증 (원문 비밀번호는 저장하지도 네트워크로 보내지도 않는다).
 *  - 계정을 만들 때 접속자가 비밀번호로 검증값(PBKDF2)을 만들어 호스트에 맡긴다. 호스트는 소금(salt)과 검증값만 저장한다.
 *  - 접속할 때마다 호스트가 임의 값(nonce)을 주면 접속자는 검증값으로 HMAC 응답을 만든다. 호스트는 저장한 검증값으로 같은 계산을 해 비교한다.
 * 호스트의 저장 데이터를 가진 사람이 그 계정으로 들어올 수는 있지만(검증값이 곧 열쇠), 비밀번호 자체는 알아낼 수 없다.
 */
const enc = new TextEncoder();

export const KDF_ITERATIONS = 100_000;

const hex = (b: ArrayBuffer | Uint8Array): string => [...new Uint8Array(b instanceof Uint8Array ? b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) : b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string): Uint8Array => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));

export const randomHex = (bytes = 16): string => hex(crypto.getRandomValues(new Uint8Array(bytes)));

/** 비밀번호와 소금으로 검증값을 만든다 */
export async function makeVerifier(password: string, salt: string, iterations = KDF_ITERATIONS): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt) as BufferSource, iterations }, key, 256);
  return hex(bits);
}

/** 검증값과 nonce 로 접속 응답을 만든다 */
export async function makeProof(verifier: string, nonce: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', unhex(verifier) as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(nonce)));
}

/** 닉네임 규칙: 1~16자, 글자(한글 포함), 숫자, 밑줄 */
export const validNick = (nick: string): boolean => /^[\p{L}\p{N}_]{1,16}$/u.test(nick);
