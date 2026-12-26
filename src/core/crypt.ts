// The relays are open to anyone, so everything is encrypted before it leaves the device. The key
// comes from the board's secret, which only travels in invite links and through pairing.
import { randomId } from './doc.ts';

const enc = new TextEncoder(), dec = new TextDecoder();
export const utf8 = (s: string): Uint8Array => enc.encode(s);
export const fromUtf8 = (b: Uint8Array): string => dec.decode(b);
type Bytes = Uint8Array<ArrayBuffer>;
const own = (b: Uint8Array): Bytes => (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b : b.slice()) as Bytes;

const sha = (s: string): Promise<ArrayBuffer> => crypto.subtle.digest('SHA-256', own(utf8(s)));
const hex = (b: ArrayBuffer, n: number): string => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < n; i++) s += (u[i] < 16 ? '0' : '') + u[i].toString(16); return s; };
const aes = (raw: ArrayBuffer): Promise<CryptoKey> => crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);

export interface RoomKey { id: string; key: CryptoKey }
export const newSecret = (): string => randomId(24);
export const isSecret = (s: string): boolean => /^[a-z2-9]{24}$/.test(s);

export async function openRoom(secret: string): Promise<RoomKey> {
  const [a, b] = await Promise.all([sha('crime-board room ' + secret), sha('crime-board key ' + secret)]);
  return { id: hex(a, 12), key: await aes(b) };
}

/** The topic is part of the seal, so a message cannot be moved to another place. */
export async function seal(key: CryptoKey, topic: string, data: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: own(utf8(topic)) }, key, own(data)));
  const out = new Uint8Array(12 + c.length);
  out.set(iv); out.set(c, 12);
  return out;
}
export async function unseal(key: CryptoKey, topic: string, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: own(data.slice(0, 12)), additionalData: own(utf8(topic)) }, key, own(data.slice(12))));
}

// Pairing: the new screen shows a short code and publishes a public key under it. A phone that
// knows the code answers with the secret, encrypted for that key alone.
const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = (): string => randomId(5, CODE);
export const cleanCode = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
export const pairTopic = async (code: string): Promise<string> => 'cb1/pair/' + hex(await sha('crime-board pair ' + code), 12);

const EC = { name: 'ECDH', namedCurve: 'P-256' };
export const pairKeys = async (): Promise<CryptoKeyPair> => await crypto.subtle.generateKey(EC, false, ['deriveBits']) as CryptoKeyPair;
export const publicKey = async (k: CryptoKeyPair): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey));
async function shared(mine: CryptoKey, theirs: Uint8Array): Promise<CryptoKey> {
  const pub = await crypto.subtle.importKey('raw', own(theirs), EC, true, []);
  return aes(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine, 256));
}
/** The phone's answer: its own public key, then the sealed secret. */
export async function sealSecret(secret: string, theirs: Uint8Array, topic: string): Promise<Uint8Array> {
  const mine = await pairKeys(), pub = await publicKey(mine);
  const body = await seal(await shared(mine.privateKey, theirs), topic, utf8(secret));
  const out = new Uint8Array(pub.length + body.length);
  out.set(pub); out.set(body, pub.length);
  return out;
}
export async function unsealSecret(mine: CryptoKeyPair, answer: Uint8Array, topic: string): Promise<string> {
  return fromUtf8(await unseal(await shared(mine.privateKey, answer.slice(0, 65)), topic, answer.slice(65)));
}
