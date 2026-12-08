# Wallet Proof

Ask someone to prove they control a wallet. They sign a short text with their own wallet, which is free and cannot move money; their browser turns the signature into a zero-knowledge proof, and you see the result in yours.

## How it works

1. **You** open the site, enter your name, why you are asking and, ideally, the wallet address you expect. You get a link to send.
2. **They** open the link on a computer, press Continue and approve a signing request in their wallet. Their page proves the signature and sends you that proof instead of the signature; if that fails they get a reply file to send back.
3. **You** see the reply arrive on your waiting page, or choose or drop the reply file if the relay was unreachable. The page checks the proof and says "Signed by the wallet you asked about" with the full address, or explains what went wrong. If you did not name a wallet, it shows the address they used, without a check mark, and offers a box to compare it with the one you expected.

There is no account. The reply is sealed so only you can read it; a small relay holds the sealed bytes, their digest and arrival times for a limited time and counts requests per address in memory; nothing else is stored outside your browsers.

## What it proves, and what it does not

It proves that someone with the private key of that wallet signed a text naming this site and this request. You learn the address and chain id, never the signature or the public key; the key stays private only until that wallet sends a transaction or gives a signature to another site. Phones and tablets are asked to open the link on a computer, since proving needs one. It does not prove who they are, that the person you are talking to is the owner, or that nobody else can use the wallet. Smart contract wallets cannot be checked yet: the prover is told so and can send you a note.

## Run it

Needs the Node version in `package.json`.

```
npm ci
npm run dev        # local site
npm run verify     # typecheck, lint, tests, build, browser tests, dependency checks
```

`npm run verify` needs a Chromium for Playwright (`npx playwright install chromium`). The browser tests use an injected wallet that signs with a real local key.

## Local mode

For a request that no website, relay or Cloudflare can see, both people run the local app: one file that serves this same site on `http://127.0.0.1:38547` and never uses the relay. The request link and the reply file travel over whatever chat the two people already use. Desktop only.

1. Install Node 22.18 or later and download `wallet-proof-local.mjs` from the [releases](https://github.com/0xferit/proof-of-control/releases).
2. Check it: `shasum -a 256 wallet-proof-local.mjs` must match the release notes and, for the prover (the person asked to prove), the hash in the message from the verifier (the person asking). Or rebuild it from the release's tag (`git checkout v<version>`, then `npm ci && npm run build`); that build gives the same file and hash.
3. Run the file with `node`, giving its path (the downloaded file, or the one the rebuild prints), and open the address it prints.
4. The verifier creates a link there and sends the message the page suggests. The prover opens the link in their own local app, signs, and sends back the reply file it gives them. The verifier drops that file on their request page, which checks it and shows the result.

## Supply chain

Runtime dependencies are `@noble/curves` and `@noble/hashes` only. The proof circuit builds on vendored Longfellow-zk into a committed WebAssembly module that CI rebuilds byte for byte. Versions are exact, install scripts are blocked and new packages must pass the age gate in `.npmrc`.

## Deploy

One Cloudflare Worker named `wallet-proof` serves the site and the relay, so it lives at `https://wallet-proof.<account subdomain>.workers.dev` until a custom domain is chosen. `scripts/deploy.mjs` uploads it through the Cloudflare API (no `wrangler`) and fails unless the live site replies with the relay clock and every header of `public/_headers`.

One-time setup:

1. Create a Cloudflare API token with the Workers Scripts edit permission on the account, and note the account id.
2. In the GitHub repository create an environment named `production` holding the secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, and restrict its deployment branches to `main`. Only that environment rule protects the token, since any branch can edit its own workflow copy.
3. Push to `main`: the `Deploy` workflow runs the `CI` workflow first, and only its deploy job sees the secrets. `Release` publishes the local app when `package.json` has a version with no tag yet.

To deploy from a machine: `npm run build`, then `CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... npm run deploy`. `node scripts/deploy.mjs --dry-run` prints the plan without calling Cloudflare.

A limit on requests across all mailboxes needs a firewall rule on a zone, which a `workers.dev` address does not have; until a custom domain is attached only the per-mailbox limits apply.

## Status

Both return paths are built and tested, and the site is live at https://wallet-proof.0xferit.workers.dev. Local mode is released. It has no custom domain yet, so there is no limit across all mailboxes.

## Licence

GPL-3.0-or-later.
