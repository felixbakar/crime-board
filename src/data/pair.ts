// Connecting a new screen: it shows a code, and a phone that already has the board answers.
import { cleanCode, isSecret, pairKeys, pairTopic, publicKey, sealSecret, unsealSecret } from '../core/crypt.ts';
import { randomId } from '../core/doc.ts';
import { Mqtt } from '../core/mqtt.ts';
import { RELAYS } from '../core/relays.ts';

/** Connects to every relay and keeps trying until stopped. */
function everywhere(up: (m: Mqtt) => void, message: (m: Mqtt, topic: string, b: Uint8Array) => void): () => void {
  let on = true;
  const open = new Set<Mqtt>();
  for (const r of RELAYS) {
    const go = () => {
      if (!on) return;
      const m: Mqtt = new Mqtt(r.url, 'cb' + randomId(14), { up: () => up(m), down: () => { open.delete(m); if (on) setTimeout(go, 3000); }, message: (t, b) => message(m, t, b) });
      open.add(m);
    };
    go();
  }
  return () => { on = false; open.forEach((m) => m.close()); };
}

/** Run by the new screen. Sends its public key again and again, for relays that keep nothing. */
export async function waitForPairing(code: string, done: (secret: string) => void, status: (up: boolean) => void): Promise<() => void> {
  const [keys, topic] = await Promise.all([pairKeys(), pairTopic(code)]);
  const pub = await publicKey(keys);
  const live = new Set<Mqtt>();
  let over = false;
  const say = (m: Mqtt) => { if (m.ready) m.publish(topic + '/k', pub, true).catch(() => undefined); };
  const close = everywhere((m) => { live.add(m); status(true); m.subscribe([topic + '/s']).then(() => say(m)).catch(() => undefined); }, (_, t, b) => {
    if (t !== topic + '/s' || !b.length || over) return;
    unsealSecret(keys, b, topic).then((secret) => { if (over || !isSecret(secret)) return; stop(true); done(secret); }).catch(() => undefined);
  });
  const timer = setInterval(() => { live.forEach((m) => { if (!m.ready) live.delete(m); else say(m); }); status(live.size > 0); }, 4000);
  function stop(clean: boolean) {
    if (over) return;
    over = true; clearInterval(timer);
    if (clean) live.forEach((m) => { if (m.ready) { m.publish(topic + '/k', new Uint8Array(0), true).catch(() => undefined); m.publish(topic + '/s', new Uint8Array(0), true).catch(() => undefined); } });
    setTimeout(close, clean ? 1500 : 0);
  }
  return () => stop(true);
}

/** Run by the phone. Resolves when the board has been handed over, or rejects after a while. */
export async function answerPairing(input: string, secret: string): Promise<void> {
  const code = cleanCode(input), topic = await pairTopic(code);
  return new Promise((ok, no) => {
    const answered = new Set<Mqtt>();
    let sent = false;
    const close = everywhere((m) => { m.subscribe([topic + '/k']).catch(() => undefined); }, (m, t, b) => {
      if (t !== topic + '/k' || b.length !== 65 || answered.has(m)) return;
      answered.add(m);
      sealSecret(secret, b, topic).then((x) => m.publish(topic + '/s', x, false)).then(() => {
        if (sent) return;
        sent = true; clearTimeout(timer);
        setTimeout(close, 1500); ok();
      }).catch(() => answered.delete(m));
    });
    const timer = setTimeout(() => { close(); no(new Error('no answer')); }, 14000);
  });
}
