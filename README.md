# Wallet Proof

Ask someone to prove they control a wallet. They sign a short text with their own wallet, which is free and cannot move money, and you see the result in your browser.

## How it works

1. **You** open the site, enter your name, why you are asking and, ideally, the wallet address you expect. You get a link and a QR code to send.
2. **They** open the link, press Continue, and approve a signing request in their wallet. They get an answer link to send back.
3. **You** paste the answer link. The page checks the signature and says "Signed by the wallet you asked about" with the full address, or explains what went wrong. If you did not name a wallet, it shows the address they used, without a check mark, and offers a box to compare it with the one you expected.

There is no account and no server. Everything travels in links and stays in your browsers.

## What it proves, and what it does not

It proves that someone with the private key of that wallet signed a text naming this site and this request. It does not prove who they are, that the person you are talking to is the owner, or that nobody else can use the wallet. Smart contract wallets cannot be checked yet: the signer is told so and can send you a note.

## Run it

Needs the Node version in `package.json`.

```
npm ci
npm run dev        # local site
npm run verify     # typecheck, lint, tests, build, browser tests, dependency checks
```

`npm run verify` needs a Chromium for Playwright (`npx playwright install chromium`). The browser tests use an injected wallet that signs with a real local key; single specs also block browser storage or move the page clock.

## Supply chain

Runtime dependencies are `@noble/curves` and `@noble/hashes` only. Versions are exact, install scripts are blocked and new packages must pass the age gate in `.npmrc`.

## Status

The answer-link path is complete. A relay that carries answers back automatically is designed but not built; the wire contract is in `src/relay/contract.ts`.

## Licence

GPL-3.0-or-later.
