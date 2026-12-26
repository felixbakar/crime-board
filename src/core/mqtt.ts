// A small MQTT 3.1.1 client over WebSocket: just what the board needs (clean sessions,
// QoS 1 publish with acknowledgement, retained messages, subscribe and unsubscribe).

const enc = new TextEncoder();
const dec = new TextDecoder();

const str = (s: string): number[] => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };

function packet(head: number, body: ArrayLike<number>, tail?: Uint8Array): Uint8Array {
  let n = body.length + (tail ? tail.length : 0);
  const out = [head];
  do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; out.push(d); } while (n > 0);
  const all = new Uint8Array(out.length + body.length + (tail ? tail.length : 0));
  all.set(out, 0); all.set(body, out.length);
  if (tail) all.set(tail, out.length + body.length);
  return all;
}

export const encodeConnect = (clientId: string, keepalive: number) =>
  packet(0x10, [...str('MQTT'), 4, 2, keepalive >> 8, keepalive & 255, ...str(clientId)]);
export const encodePublish = (topic: string, payload: Uint8Array, id: number, retain: boolean) =>
  packet(0x32 | (retain ? 1 : 0), [...str(topic), id >> 8, id & 255], payload);
export const encodeSubscribe = (topics: string[], id: number) => {
  const b = [id >> 8, id & 255];
  for (const t of topics) b.push(...str(t), 1);
  return packet(0x82, b);
};
export const encodeUnsubscribe = (topics: string[], id: number) => {
  const b = [id >> 8, id & 255];
  for (const t of topics) b.push(...str(t));
  return packet(0xa2, b);
};
export const encodeAck = (id: number) => packet(0x40, [id >> 8, id & 255]);
export const PING = packet(0xc0, []);
export const BYE = packet(0xe0, []);

export type Packet =
  | { type: 'connack'; code: number }
  | { type: 'publish'; topic: string; payload: Uint8Array; id: number; qos: number; retain: boolean }
  | { type: 'puback' | 'suback' | 'unsuback'; id: number; failed: boolean }
  | { type: 'pong' }
  | { type: 'other' };

/** Splits a byte stream into packets. WebSocket frames need not line up with MQTT packets. */
export class Reader {
  private parts: Uint8Array[] = [];
  private size = 0;

  push(chunk: Uint8Array): Packet[] {
    this.parts.push(chunk); this.size += chunk.length;
    const out: Packet[] = [];
    for (;;) {
      const p = this.next();
      if (!p) return out;
      out.push(p);
    }
  }

  private head(n: number): Uint8Array {
    if (this.parts[0].length >= n || this.parts.length === 1) return this.parts[0];
    this.parts = [this.join()];
    return this.parts[0];
  }

  private join(): Uint8Array {
    const all = new Uint8Array(this.size);
    let o = 0;
    for (const p of this.parts) { all.set(p, o); o += p.length; }
    return all;
  }

  private next(): Packet | null {
    if (this.size < 2) return null;
    const h = this.head(5);
    let len = 0, mul = 1, i = 1;
    for (;;) {
      if (i >= h.length) return null;
      const b = h[i++];
      len += (b & 127) * mul; mul *= 128;
      if (!(b & 128)) break;
      if (i > 4) throw new Error('bad packet length');
    }
    if (this.size < i + len) return null;
    const all = this.parts.length > 1 ? this.join() : this.parts[0];
    const body = all.subarray(i, i + len);
    const rest = all.subarray(i + len);
    this.parts = rest.length ? [rest] : [];
    this.size = rest.length;
    return decode(all[0], body);
  }
}

function decode(head: number, b: Uint8Array): Packet {
  switch (head >> 4) {
    case 2: return { type: 'connack', code: b[1] };
    case 3: {
      const qos = (head >> 1) & 3;
      let o = 2 + (b[0] << 8 | b[1]);
      const topic = dec.decode(b.subarray(2, o));
      let id = 0;
      if (qos) { id = b[o] << 8 | b[o + 1]; o += 2; }
      return { type: 'publish', topic, payload: b.slice(o), id, qos, retain: (head & 1) === 1 };
    }
    case 4: return { type: 'puback', id: b[0] << 8 | b[1], failed: false };
    case 9: return { type: 'suback', id: b[0] << 8 | b[1], failed: b[2] === 0x80 };
    case 11: return { type: 'unsuback', id: b[0] << 8 | b[1], failed: false };
    case 13: return { type: 'pong' };
    default: return { type: 'other' };
  }
}

export interface MqttHooks {
  up(): void;
  down(reason: string): void;
  message(topic: string, payload: Uint8Array, retain: boolean): void;
}

const KEEPALIVE = 30;
const WINDOW = 8;

/** One connection. It is thrown away when it closes; the caller decides when to make a new one. */
export class Mqtt {
  private ws: WebSocket;
  private reader = new Reader();
  private nextId = 1;
  private waiting = new Map<number, { ok: () => void; no: (e: Error) => void }>();
  private queue: { topic: string; payload: Uint8Array; retain: boolean; ok: () => void; no: (e: Error) => void }[] = [];
  private inflight = 0;
  private lastHeard = Date.now();
  private timer: ReturnType<typeof setInterval> | undefined;
  private guard: ReturnType<typeof setTimeout>;
  private closed = false;
  ready = false;

  private hooks: MqttHooks;

  constructor(url: string, clientId: string, hooks: MqttHooks) {
    this.hooks = hooks;
    this.ws = new WebSocket(url, 'mqtt');
    this.ws.binaryType = 'arraybuffer';
    this.guard = setTimeout(() => this.fail('timeout'), 12000);
    this.ws.onopen = () => this.send(encodeConnect(clientId, KEEPALIVE));
    this.ws.onmessage = (e) => {
      this.lastHeard = Date.now();
      let list: Packet[];
      try { list = this.reader.push(new Uint8Array(e.data as ArrayBuffer)); } catch (err) { this.fail(String(err)); return; }
      for (const p of list) this.handle(p);
    };
    this.ws.onclose = () => this.fail('closed');
    this.ws.onerror = () => this.fail('error');
  }

  private send(b: Uint8Array) { if (this.ws.readyState === 1) this.ws.send(b as Uint8Array<ArrayBuffer>); }

  private handle(p: Packet) {
    if (p.type === 'connack') {
      if (p.code !== 0) { this.fail('refused ' + p.code); return; }
      clearTimeout(this.guard);
      this.ready = true;
      this.timer = setInterval(() => {
        if (Date.now() - this.lastHeard > KEEPALIVE * 1500) this.fail('silent');
        else this.send(PING);
      }, KEEPALIVE * 500);
      this.hooks.up();
      this.pump();
    } else if (p.type === 'publish') {
      if (p.qos) this.send(encodeAck(p.id));
      this.hooks.message(p.topic, p.payload, p.retain);
    } else if (p.type === 'puback' || p.type === 'suback' || p.type === 'unsuback') {
      const w = this.waiting.get(p.id);
      this.waiting.delete(p.id);
      if (w) { if (p.failed) w.no(new Error('refused')); else w.ok(); }
      if (p.type === 'puback') { this.inflight--; this.pump(); }
    }
  }

  private id(): number {
    do { this.nextId = this.nextId >= 65535 ? 1 : this.nextId + 1; } while (this.waiting.has(this.nextId));
    return this.nextId;
  }

  private pump() {
    while (this.ready && this.inflight < WINDOW && this.queue.length) {
      const q = this.queue.shift()!;
      const id = this.id();
      this.waiting.set(id, q);
      this.inflight++;
      this.send(encodePublish(q.topic, q.payload, id, q.retain));
    }
  }

  /** Resolves when the relay has confirmed that it has the message. */
  publish(topic: string, payload: Uint8Array, retain: boolean): Promise<void> {
    if (this.closed) return Promise.reject(new Error('closed'));
    return new Promise((ok, no) => { this.queue.push({ topic, payload, retain, ok, no }); this.pump(); });
  }

  subscribe(topics: string[]): Promise<void> {
    if (this.closed) return Promise.reject(new Error('closed'));
    return new Promise((ok, no) => { const id = this.id(); this.waiting.set(id, { ok, no }); this.send(encodeSubscribe(topics, id)); });
  }

  unsubscribe(topics: string[]): Promise<void> {
    if (this.closed) return Promise.reject(new Error('closed'));
    return new Promise((ok, no) => { const id = this.id(); this.waiting.set(id, { ok, no }); this.send(encodeUnsubscribe(topics, id)); });
  }

  close() { this.send(BYE); this.fail('bye'); }

  private fail(reason: string) {
    if (this.closed) return;
    this.closed = true; this.ready = false;
    clearTimeout(this.guard); clearInterval(this.timer);
    this.ws.onopen = this.ws.onmessage = this.ws.onclose = this.ws.onerror = null;
    try { this.ws.close(); } catch { /* already gone */ }
    const err = new Error(reason);
    this.waiting.forEach((w) => w.no(err));
    for (const q of this.queue) q.no(err);
    this.waiting.clear(); this.queue = [];
    this.hooks.down(reason);
  }
}
