// Free public MQTT relays. The board is sent to all of them at once, so one can be down
// without anyone noticing. They only ever see encrypted bytes.
export const RELAYS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];
