# Architecture

Wallet Proof is a static single-page site. A requester makes a link; a signer opens it, signs a short text in their own wallet and sends an answer link back; the requester's browser decides the verdict. There is no server: all state lives in link fragments and in each person's own browser storage (page memory when the browser blocks it).

## Parts

- **Protocol (`src/protocol/`)**: functions behind `index.ts` with no DOM and no network; the only randomness is key and nonce generation in `seal.ts`. `policy.ts` owns the tunable limits, `wire.ts` the byte widths shared across formats and `types.ts` the shared domain types (each module exports its own problem types); each format module owns the widths and tags of its own layout. `siwe.ts` owns the signed text and is the only definition of it. `links.ts` owns the compact link codes. `seal.ts` encrypts answers to the requester. `verify.ts` turns an opened answer into a verdict. `text.ts` and `address.ts` own input cleaning. Only `evm.ts` (keccak, secp256k1 recovery, checksums) and `seal.ts` (X25519, key derivation) import noble; the build guard enforces it.
- **Wallet layer (`src/wallet/`)**: EIP-6963 discovery, in-app browser detection, and `walletRequest`, the only place the page talks to a wallet. It allows six methods (accounts, chain id, `personal_sign`, permission request and revoke), so no transaction or approval request can be made without editing that list. Only this directory may call `.request(`.
- **Pages (`src/ui/`)**: `main.ts` routes on the path (`/` create, `/request` waiting and result, `/sign`, `/answer`). `requester.ts`, `signer.ts` and `answer.ts` are the page flows; `copy.ts` holds the wording of the pages; `dom.ts` builds elements and adds strings only as text nodes (no HTML sinks anywhere); `store.ts` wraps browser storage with an in-memory fallback; `qr.ts` is an in-house QR encoder (byte mode, level M, versions 1 to 20).
- **Relay contract (`src/relay/contract.ts`)**: the wire contract for a future answer mailbox. No relay exists yet; the answer link is the only return path.
- **Gates**: `scripts/check-build.mjs` (best-effort syntactic guard over `src`, plus the gzip size budget), `scripts/check-dependencies.mjs` (exact pins, registry age and integrity, no prereleases, malicious-publish reports; exceptions only in `dependency-policy.json`), and `public/_headers`, the single definition of the security headers, which `vite preview` also serves in tests.

## Links and state

A link is a base58 code: version, type, body and a four byte keccak checksum. Three types exist: **challenge** (what the signer opens), **private** (challenge plus the requester's secret; only the requester keeps it) and **answer** (sealed proof or note). Codes ride in the URL fragment, which browsers do not send to servers. The requester's secret and the last conclusive verdict sit in `localStorage`, or in page memory when the browser blocks it; opening a private link on another device asks first, and the waiting page offers an explicit save step because some browsers drop storage.

## Guarantees at the boundaries

- The verifier rebuilds the signed text from its own copy of the challenge, the page's own host and origin, and the address and chain id the answer claims. A signature over any other text or site is `unchecked`, and a copy of the site on another host signs different text. The chain id is taken from the answer and carries no security: the proof is control of the address.
- A request id is derived from the requester's secret and cannot be reversed into it. Answer contents are encrypted to the requester's public key with a one-time key of the signer, so the requester's secret opens them; an answer link shows the request id, the sender's one-time public key and nonce, and the encrypted payload.
- The wallet decides what is signed. The signer page names the host and the headline the wallet should show and tells the signer to reject anything else; the full text is visible in the wallet, and the requester's preview shows a sample with placeholder values.
- Lateness is judged when the requester checks the answer, with five minutes of clock tolerance; a proof that checks out is `signed` or `answered` until expiry plus that tolerance and `late` after it; notices and proofs that fail checks are judged the same at any time. The signer page runs the same verification before sealing, so a proof that would not pass, including one that ran out while the wallet was open, is refused there. In open mode (no wallet named) a matching proof is `answered`, which carries no check mark.
- What it cannot prove: who signed or that nobody else controls the wallet. A signature that is not 65 bytes long is treated as a possible smart contract wallet: the signer is told and can send a note, and no on-chain check is made.

## Trade-offs

- The text is an EIP-4361 sign-in message signed with `personal_sign`: wallets such as MetaMask check its domain against the page, at the cost of a "sign-in" label that the page explains.
- Crypto primitives come from the audited noble libraries. Hex, base58, QR encoding and link codes are written in house because they are small. The QR encoder is checked against an independent encoder, signatures and the signed text against ethers and the reference SIWE parser; hex, base58 and the link format are covered by round trips and malformed-input cases.
- Tests replace only what the browser provides: an injected wallet that signs with a real local key, and, in single specs, blocked storage and a moved page clock.
