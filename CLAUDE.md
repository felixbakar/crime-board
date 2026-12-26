# Working in this repository

- Read `README.md` first; its project rules are hard requirements.
- Run `npm test` before pushing to `main`.
- User-facing text is Swedish, short and plain. No em dashes, no exclamation marks. Everything else is English.
- New features need a test. New stored fields need a default in `src/core/model.ts`, since old records lack them.
- `src/shared/` and `src/tv/` must work in browsers from 2018: no CSS grid, flex gap, inset or aspect-ratio there, and no newer JavaScript library functions.
- Update `CHANGELOG.md` and the version in `package.json` with every release.
