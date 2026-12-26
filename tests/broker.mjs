// A small MQTT broker in memory. Written apart from src/core/mqtt.ts, so that the two check each
// other. Used by the unit tests (fake WebSocket) and the browser tests (routed WebSockets).
const field = (b, o) => { const n = b.readUInt16BE(o); return [b.subarray(o + 2, o + 2 + n), o + 2 + n]; };
const frame = (head, body) => { const len = []; let n = body.length; do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; len.push(d); } while (n); return Buffer.concat([Buffer.from([head, ...len]), body]); };
const u16 = (n) => Buffer.from([n >> 8, n & 255]);
const match = (filter, topic) => { const f = filter.split('/'), t = topic.split('/'); return f.length === t.length && f.every((x, i) => x === '+' || x === t[i]); };

export class Broker {
  constructor({ keeps = true } = {}) { this.keeps = keeps; this.kept = new Map(); this.clients = new Set(); this.down = false; this.log = []; }

  /** `send` delivers bytes to the client. Returns what to call for bytes from it and when it leaves. */
  attach(send, kick) {
    const c = { subs: new Set(), send, kick, id: 1, buf: Buffer.alloc(0) };
    this.clients.add(c);
    return { data: (x) => { c.buf = Buffer.concat([c.buf, Buffer.from(x)]); this.read(c); }, end: () => this.clients.delete(c) };
  }

  deliver(c, topic, payload, retain) { const t = Buffer.from(topic); c.send(frame(0x32 | (retain ? 1 : 0), Buffer.concat([u16(t.length), t, u16(c.id = c.id % 65535 + 1), payload]))); }

  read(c) {
    for (;;) {
      let n = 0, i = 1, m = 1;
      for (;;) { if (i >= c.buf.length) return; const b = c.buf[i++]; n += (b & 127) * m; m *= 128; if (!(b & 128)) break; }
      if (c.buf.length < i + n) return;
      const head = c.buf[0], b = c.buf.subarray(i, i + n);
      c.buf = c.buf.subarray(i + n);
      const type = head >> 4;
      if (type === 1) { const [name] = field(b, 0); if (name.toString() !== 'MQTT' || b[6] !== 4) throw new Error('bad connect'); c.send(frame(0x20, Buffer.from([0, 0]))); }
      else if (type === 3) {
        const [t, o] = field(b, 0), topic = t.toString(), payload = Buffer.from(b.subarray(o + 2));
        if (((head >> 1) & 3) !== 1) throw new Error('expected qos 1');
        this.log.push([topic, payload.length]);
        if (head & 1 && this.keeps) { if (payload.length) this.kept.set(topic, payload); else this.kept.delete(topic); }
        c.send(frame(0x40, b.subarray(o, o + 2)));
        for (const x of this.clients) if ([...x.subs].some((f) => match(f, topic))) this.deliver(x, topic, payload, false);
      } else if (type === 8) {
        const got = [];
        for (let o = 2; o < b.length;) { const [f, e] = field(b, o); c.subs.add(f.toString()); got.push(f.toString()); o = e + 1; }
        c.send(frame(0x90, Buffer.concat([b.subarray(0, 2), Buffer.from(got.map(() => 1))])));
        for (const [topic, p] of this.kept) if (got.some((f) => match(f, topic))) this.deliver(c, topic, p, true);
      } else if (type === 10) { for (let o = 2; o < b.length;) { const [f, e] = field(b, o); c.subs.delete(f.toString()); o = e; } c.send(frame(0xb0, b.subarray(0, 2))); }
      else if (type === 12) c.send(frame(0xd0, Buffer.alloc(0)));
      else if (type === 14) { this.clients.delete(c); c.kick(); }
    }
  }

  dropAll() { for (const c of [...this.clients]) { this.clients.delete(c); c.kick(); } }
}

/** The three relays the app knows, the first without memory, as in reality. */
export const relays = () => ({ 'broker.emqx.io': new Broker({ keeps: false }), 'broker.hivemq.com': new Broker(), 'test.mosquitto.org': new Broker() });
