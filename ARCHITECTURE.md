# Architecture

A static TypeScript site built by Vite; `index.html` loads the client entry point `src/ui/main.ts`.

- `public/_headers` is the only definition of the security headers; `scripts/headers.ts` reads its `/*` rule for `vite preview`.
- `npm run check:dependencies` gates the lockfile: exact pins, registry integrity, the `.npmrc` age gate, no prereleases, OSV malicious-package reports and `npm audit`. Exceptions live only in `dependency-policy.json`.
