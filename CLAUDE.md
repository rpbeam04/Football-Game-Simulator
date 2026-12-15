# Football Game Simulator

Roadmap and code standards: `features.md`. Model notes: `docs/model.md`.

## Rules

- Keep code simple and readable; features should be modules that can be swapped in.
- `src/engine/` is pure: no file, network, console or DOM access. Logic and UI never depend on each other.
- All randomness goes through `src/engine/rng.ts` so seeds replay exactly.
- Only `scripts/cfbd_fetch.py` calls the CFBD API. The API is capped: cache everything, request broadly.
- The API key comes from the `cfbd_key` environment variable. Never print or commit it.
- TypeScript runs directly in Node: erasable syntax only, `.ts` import extensions.
- Betting lines and third-party ratings grade the model; they are never inputs.
- Prefer numbers fitted from data over hand-set constants.
- The play questions in `scripts/playdata.py` and `src/engine/outcomes.ts` must match.

## Checks

`npm run typecheck && npm test`. After any model change also run `npm run validate`
(stays near real FBS averages) and `npm run matrix` (mismatches still make sense), and `scripts/evaluate.py` (predictions did not get worse).
