# Architecture

Vite builds a static TypeScript site; `index.html` loads `src/ui/main.ts`.

- `src/protocol/`: pure protocol core behind `index.ts`; every constant lives in `policy.ts`.
- `src/relay/contract.ts`: the relay wire contract (paths, read-token header, reply bodies).
- `public/_headers`: the only security headers; `scripts/headers.ts` applies its `/*` rule to `vite preview`.
- `npm run check:dependencies`: exact pins, registry integrity, `.npmrc` age gate, no prereleases, OSV malicious reports, `npm audit`; exceptions only in `dependency-policy.json`.
