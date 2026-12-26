// Free public MQTT relays. The board goes to all of them at once, so one can be down without
// anyone noticing. They only ever see encrypted bytes. `keeps` says whether the relay stores the
// last message of a topic for devices that connect later (measured with scripts/probe-relays.mjs).
export interface Relay { url: string; keeps: boolean }
export const RELAYS: Relay[] = [
  { url: 'wss://broker.emqx.io:8084/mqtt', keeps: false },
  { url: 'wss://broker.hivemq.com:8884/mqtt', keeps: true },
  { url: 'wss://test.mosquitto.org:8081/mqtt', keeps: true },
];
