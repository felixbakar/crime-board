declare module '*/broker.mjs' {
  export class Broker {
    constructor(o?: { keeps?: boolean });
    kept: Map<string, Uint8Array>;
    down: boolean;
    attach(send: (b: Buffer) => void, kick: () => void): { data(b: Uint8Array): void; end(): void };
    dropAll(): void;
  }
  export function relays(): { 'broker.emqx.io': Broker; 'broker.hivemq.com': Broker; 'test.mosquitto.org': Broker };
}
