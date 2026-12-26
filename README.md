# Crime board

A shared crime board for murder mystery games. Phones add victims, suspects, witnesses, clues, places and times; the tv shows the board live.

- Phone: https://felixbakar.github.io/crime-board/
- Tv: https://felixbakar.github.io/crime-board/tv/

## Project rules

- GitHub Pages is the only hosting. No backend of our own, no accounts, no keys in the repository.
- Data lives in IndexedDB on the devices. A new version must never lose it, and backup and restore must keep working.
- The app opens offline and catches up when the connection returns.
- `main` is published only when types, unit tests and browser tests (Chromium and WebKit) pass.
- User-facing text is Swedish. Everything else (comments, docs, commits) is English.

## How the devices stay in sync

Every record (case, card, event, thread) is a set of fields, each with the time and device of its last change (`src/core/doc.ts`). Merging keeps the newest of every field, so two people can edit at once, offline or not.

`src/data/sync.ts` sends each record as one retained message to three free public MQTT relays (`src/core/relays.ts`). Any one of them is enough. Everything is encrypted with AES-GCM before it leaves the device; the key comes from a secret that only travels in invite links and through pairing. The relays see random topic names, sizes and times, nothing else. Since they are public test servers without guarantees, the devices themselves are the real storage and refill a relay that has forgotten.

Photos are shrunk to at most 1600 pixels and 230 kB, and are fetched only by devices that lack them.

Pairing: a new screen shows a five-character code and publishes a one-time public key under it. A phone that knows the code answers with the secret, encrypted for that key.

## The tv page

`src/tv/` is built separately for browsers from about 2018 (Chrome 53, Safari 12), without grid, flex gap or other newer features. It draws on a 1920 by 1080 stage scaled to the screen. The arrow keys on the remote switch between the board, the suspects and the timeline.

## Development

```
npm ci
npm test
node scripts/probe-relays.mjs   # are the public relays up, and do they keep messages?
```
