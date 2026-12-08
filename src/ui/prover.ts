import { OCTET_STREAM_MEDIA_TYPE } from "../media-types";
import {
  type Address,
  type Challenge,
  checkFreshness,
  compactSignature,
  compareAddresses,
  decodeLink,
  encodeReplyFile,
  expiresAt,
  extractCode,
  fromHex,
  HEX_PREFIX,
  HEX_RADIX,
  isExpired,
  isLocalSite,
  LOCAL_APP_RELEASES,
  MILLISECONDS_PER_SECOND,
  messageToSign,
  type NoticeReason,
  nowSeconds,
  type Plaintext,
  PROOF_NAMESPACE,
  type ProofVerifier,
  parseAddress,
  personalSignDigest,
  proofFreeOf,
  publicKeyOfSignature,
  recoverAddress,
  replyFileName,
  SIGNATURE_BYTES,
  type Site,
  sealReply,
  toHex,
  toPrefixedHex,
  verifyReply,
} from "../protocol";
import { fetchRelayNow, postReply } from "../relay/client";
import {
  discoverWallets,
  isPhoneOrTablet,
  type WalletInfo,
  type WalletProblem,
  walletRequest,
} from "../wallet";
import { fetchZk, type Zk } from "../zk";
import { copy } from "./copy";
import {
  addressBlock,
  button,
  checkIcon,
  copyButton,
  disclosure,
  el,
  siteOfPage,
  split,
  stageNames,
  stages,
} from "./dom";
import { showPage } from "./page";
import { formatWhen } from "./verifier";

const COINBASE_RDNS = "com.coinbase.wallet";
const SHORT_ADDRESS_EDGE = 4;
const DEFAULT_CHAIN_ID = 1;
const MISMATCHES_BEFORE_DEVICE_ADVICE = 1;

const deviceAdviceDue = (session: { mismatches: number }): boolean =>
  session.mismatches > MISMATCHES_BEFORE_DEVICE_ADVICE;
const ACCOUNTS_PERMISSION = [{ eth_accounts: {} }];
const FILE_ONLY_ID = "file-only";
const RELAY_CLOCK_WAIT_MS = 2000;

type Session = {
  root: HTMLElement;
  challenge: Challenge;
  site: Site;
  now: () => number;
  wallet: WalletInfo | null;
  mismatches: number;
  busy: boolean;
  fileOnly: boolean;
  zk: Promise<Zk | null>;
};

function shortAddress(address: string): string {
  return `${address.slice(0, HEX_PREFIX.length + SHORT_ADDRESS_EDGE)} ... ${address.slice(-SHORT_ADDRESS_EDGE)}`;
}

function problemMessage(problem: WalletProblem): string {
  switch (problem.kind) {
    case "rejected":
      return copy.sign.rejected;
    case "unauthorized":
      return copy.sign.unauthorized;
    case "locked":
      return copy.sign.locked;
    case "unsupported":
      return copy.sign.unsupported;
    case "other":
      return copy.sign.unsupported;
  }
}

async function requestClock(site: Site): Promise<() => number> {
  if (isLocalSite(site)) {
    return nowSeconds;
  }
  const relay = await Promise.race([
    fetchRelayNow(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), RELAY_CLOCK_WAIT_MS)),
  ]);
  if (relay === null || !relay.ok) {
    return nowSeconds;
  }
  const readAt = performance.now();
  const secondsSince = () => (performance.now() - readAt) / MILLISECONDS_PER_SECOND;
  return () => Math.floor(relay.value + secondsSince());
}

let proverPageVisits = 0;

export async function showProverPage(root: HTMLElement): Promise<void> {
  const code = extractCode(location.hash);
  const link = code === null ? null : decodeLink(code);
  if (link === null || !link.ok || link.value.type !== "challenge") {
    showPage(root, el("p", { role: "alert" }, copy.link.damaged));
    return;
  }
  const { challenge } = link.value;
  const site = siteOfPage();
  proverPageVisits += 1;
  const thisVisit = proverPageVisits;
  const opened = location.href;
  showPage(root);
  const now = await requestClock(site);
  if (proverPageVisits !== thisVisit || location.href !== opened) {
    return;
  }
  const freshness = checkFreshness(challenge, now());
  if (freshness !== "ok") {
    showPage(
      root,
      el(
        "p",
        { role: "alert", "data-testid": freshness },
        freshness === "expired" ? copy.sign.expired : copy.sign.future,
      ),
    );
    return;
  }
  if (isPhoneOrTablet(navigator)) {
    showComputerPage(root);
    return;
  }
  const session: Session = {
    root,
    challenge,
    site,
    now,
    wallet: null,
    mismatches: 0,
    busy: false,
    fileOnly: false,
    zk: fetchZk(),
  };
  showIntro(session);
}

function showComputerPage(root: HTMLElement): void {
  showPage(
    root,
    el("h1", {}, copy.sign.computerTitle),
    el("p", { "data-testid": "use-computer" }, copy.sign.useComputer),
    copyButton(copy.waiting.copyLink, location.href),
  );
}

function fileOnlyChoice(session: Session): HTMLElement {
  const box = el("input", { id: FILE_ONLY_ID, type: "checkbox", "data-testid": FILE_ONLY_ID });
  box.checked = session.fileOnly;
  box.addEventListener("change", () => {
    session.fileOnly = box.checked;
  });
  return el(
    "div",
    { class: "check-row" },
    box,
    el("label", { for: FILE_ONLY_ID }, copy.sign.fileOnly),
  );
}

function showIntro(session: Session): void {
  const { challenge, root, site } = session;
  const row = (term: string, ...value: (Node | string)[]): HTMLElement[] => [
    el("dt", {}, term),
    el("dd", {}, ...value),
  ];
  const continueButton = button(
    copy.sign.continue,
    () => void onContinue(session, continueButton),
    {
      "data-testid": "continue",
    },
  );
  showPage(
    root,
    el("p", { class: "host", "data-testid": "host" }, site.host),
    isLocalSite(site) &&
      el("p", { class: "hint", "data-testid": "local-mode" }, copy.sign.localMode),
    el("h1", {}, copy.sign.title),
    split(
      [
        el(
          "dl",
          { class: "request", "data-testid": "their-message" },
          ...row(
            copy.sign.from,
            challenge.name,
            " ",
            el("span", { class: "tag" }, copy.sign.notChecked),
          ),
          ...row(copy.sign.why, challenge.reason),
          ...row(
            copy.sign.wallet,
            challenge.expected ? addressBlock(challenge.expected) : copy.sign.anyWallet,
          ),
          ...row(copy.sign.until, formatWhen(expiresAt(challenge))),
        ),
        el("p", { class: "warning" }, copy.sign.onlyIf(challenge.name)),
        el("div", { class: "actions" }, continueButton),
        !isLocalSite(site) && fileOnlyChoice(session),
        button(copy.sign.noWallet, () => showReachingWallet(session), { class: "link" }),
      ],
      [
        el("h2", {}, copy.sign.nextHeading),
        el(
          "ol",
          { class: "explain" },
          ...stageNames(copy.stages.prover).map((stage) => el("li", {}, copy.sign.steps[stage])),
        ),
        disclosure(challenge.name, false),
        el("p", { class: "hint" }, copy.sign.theyLearn),
        el("p", { class: "hint", "data-testid": "key-privacy" }, copy.sign.keyPrivacy),
      ],
    ),
  );
}

function showReachingWallet(session: Session): void {
  const { root, challenge } = session;
  const here = location.href;
  showPage(
    root,
    el("h1", {}, copy.sign.reachTitle),
    el("div", { "data-testid": "reach" }, el("p", {}, copy.sign.reachComputer)),
    copyButton(copy.waiting.copyLink, here),
    button(copy.sign.tryAgain, () => showIntro(session), { class: "secondary" }),
    el("p", { class: "hint" }, `${challenge.name}`),
  );
}

async function onContinue(session: Session, trigger: HTMLButtonElement): Promise<void> {
  if (session.busy) {
    return;
  }
  session.busy = true;
  trigger.disabled = true;
  try {
    await connectAndSign(session);
  } finally {
    session.busy = false;
    trigger.disabled = false;
  }
}

async function chooseWallet(session: Session): Promise<WalletInfo | null> {
  const wallets = await discoverWallets();
  const only = wallets[0];
  if (only !== undefined && wallets.length === 1) {
    return only;
  }
  if (wallets.length === 0) {
    return null;
  }
  return new Promise((resolve) => {
    showPage(
      session.root,
      el("h1", {}, copy.sign.chooseWallet),
      ...wallets.map((wallet) =>
        button(wallet.name, () => resolve(wallet), {
          class: "wallet-choice",
          "data-testid": "wallet-choice",
        }),
      ),
    );
  });
}

function parseChainId(value: unknown): number {
  if (typeof value !== "string") {
    return DEFAULT_CHAIN_ID;
  }
  const parsed = Number.parseInt(value, HEX_RADIX);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_CHAIN_ID;
}

async function readAccount(wallet: WalletInfo, method: "eth_requestAccounts" | "eth_accounts") {
  const result = await walletRequest(wallet.provider, method);
  if (!result.ok) {
    return result;
  }
  const first = Array.isArray(result.value) ? result.value[0] : undefined;
  const parsed = typeof first === "string" ? parseAddress(first) : null;
  if (parsed === null || !parsed.ok) {
    return { ok: false as const, problem: { kind: "locked" as const } };
  }
  return { ok: true as const, value: parsed.value };
}

async function connectAndSign(session: Session): Promise<void> {
  const wallet = session.wallet ?? (await chooseWallet(session));
  if (wallet === null) {
    showReachingWallet(session);
    return;
  }
  session.wallet = wallet;
  const account = await readAccount(wallet, "eth_requestAccounts");
  if (!account.ok) {
    showProblem(session, problemMessage(account.problem), "cannot-connect");
    return;
  }
  await continueWithAccount(session, wallet, account.value);
}

async function continueWithAccount(
  session: Session,
  wallet: WalletInfo,
  address: Address,
): Promise<void> {
  const { challenge } = session;
  if (challenge.expected !== null && !compareAddresses(challenge.expected, address).same) {
    showWrongAccount(session, wallet, challenge.expected, address);
    return;
  }
  const chain = await walletRequest(wallet.provider, "eth_chainId");
  const chainId = chain.ok ? parseChainId(chain.value) : DEFAULT_CHAIN_ID;
  const text = messageToSign(challenge, { address, chainId }, session.site);
  showPage(
    session.root,
    stages(copy.stages.prover, "sign"),
    el("h1", {}, copy.sign.waitingForWallet),
    el(
      "p",
      { "data-testid": "check-wallet" },
      copy.sign.checkWallet(session.site.host, challenge.name),
    ),
    wallet.rdns === COINBASE_RDNS && el("p", { class: "hint" }, copy.sign.passkey),
  );
  const signed = await walletRequest(wallet.provider, "personal_sign", [
    toPrefixedHex(new TextEncoder().encode(text)),
    address,
  ]);
  if (!signed.ok) {
    showProblem(
      session,
      problemMessage(signed.problem),
      "other",
      signed.problem.kind === "rejected",
    );
    return;
  }
  const signature = typeof signed.value === "string" ? fromHex(signed.value) : null;
  if (signature === null || signature.length !== SIGNATURE_BYTES) {
    showProblem(session, copy.sign.smartWallet, "smart-wallet");
    return;
  }
  const recovered = recoverAddress(text, signature);
  if (!recovered.ok || recovered.value !== address) {
    session.mismatches += 1;
    showProblem(
      session,
      deviceAdviceDue(session) ? copy.sign.secondMismatch : copy.sign.signatureMismatch,
      "other",
      true,
    );
    return;
  }
  if (isExpired(challenge, session.now())) {
    showProblem(session, copy.sign.lateReply, "other");
    return;
  }
  const proved = await proveSignature(session, text, signature, address);
  if (proved === null) {
    showProblem(session, copy.sign.proofFailed, "other", false);
    return;
  }
  const plaintext: Plaintext = {
    kind: "proof",
    namespace: PROOF_NAMESPACE,
    chainId,
    address,
    proof: proved.proof,
  };
  const verifyOrRefuse: ProofVerifier = (input) => {
    try {
      return proved.zk.verify(input);
    } catch {
      return false;
    }
  };
  const verdict = verifyReply(challenge, plaintext, session.site, session.now(), verifyOrRefuse);
  if (verdict.kind === "late") {
    showProblem(session, copy.sign.lateReply, "other");
    return;
  }
  if (verdict.kind !== "signed" && verdict.kind !== "answered") {
    showProblem(session, copy.sign.proofFailed, "other", false);
    return;
  }
  await deliver(session, plaintext);
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
}

async function proveSignature(
  session: Session,
  text: string,
  signature: Uint8Array,
  address: Address,
): Promise<{ zk: Zk; proof: Uint8Array } | null> {
  showPage(
    session.root,
    stages(copy.stages.prover, "prepare"),
    el("h1", { "data-testid": "preparing-proof" }, copy.sign.preparingProof),
    el("div", { class: "working", role: "progressbar" }),
  );
  await nextPaint();
  const zk = await session.zk;
  const publicKey = publicKeyOfSignature(text, signature);
  const addressBytes = fromHex(address);
  if (zk === null || !publicKey.ok || addressBytes === null) {
    return null;
  }
  try {
    const secrets = { publicKey: publicKey.value, signature: compactSignature(signature) };
    const made = zk.prove({
      digest: personalSignDigest(text),
      address: addressBytes,
      ...secrets,
    });
    const proof = made === null ? null : proofFreeOf(made, Object.values(secrets));
    return proof === null ? null : { zk, proof };
  } catch {
    return null;
  }
}

function showWrongAccount(
  session: Session,
  wallet: WalletInfo,
  expected: Address,
  current: Address,
): void {
  session.mismatches += 1;
  const retry = async (): Promise<void> => {
    await walletRequest(wallet.provider, "wallet_requestPermissions", ACCOUNTS_PERMISSION);
    const account = await readAccount(wallet, "eth_accounts");
    if (!account.ok) {
      showProblem(session, problemMessage(account.problem), "cannot-connect");
      return;
    }
    await continueWithAccount(session, wallet, account.value);
  };
  showPage(
    session.root,
    el("h1", {}, copy.sign.wrongAccountTitle),
    el("p", {}, copy.sign.wrongAccountAsked),
    addressBlock(expected, compareAddresses(expected, current).differingIndexes),
    el("p", {}, copy.sign.wrongAccountYours),
    addressBlock(current, compareAddresses(expected, current).differingIndexes),
    el("p", { class: "hint" }, copy.sign.chooseAccountHint(shortAddress(expected))),
    deviceAdviceDue(session)
      ? el("p", { class: "warning" }, copy.sign.secondMismatch)
      : button(copy.sign.chooseAccount, () => void retry(), { "data-testid": "choose-account" }),
    letKnowButton(session, "wrong-account"),
  );
}

function showProblem(
  session: Session,
  message: string,
  notice: NoticeReason,
  offerRetry = true,
): void {
  showPage(
    session.root,
    el("p", { role: "alert", "data-testid": "problem" }, message),
    offerRetry && button(copy.sign.tryAgain, () => showIntro(session)),
    letKnowButton(session, notice),
  );
}

function letKnowButton(session: Session, reason: NoticeReason): HTMLButtonElement {
  return button(
    copy.sign.letKnow(session.challenge.name),
    () => {
      void deliver(session, { kind: "notice", reason });
    },
    { class: "secondary", "data-testid": "let-know" },
  );
}

async function deliver(session: Session, plaintext: Plaintext): Promise<void> {
  const { challenge } = session;
  const sealed = await sealReply(challenge, plaintext);
  const sent =
    isLocalSite(session.site) || session.fileOnly
      ? undefined
      : await postReply(toHex(challenge.requestId), sealed);
  const disconnected = await revokeBestEffort(session);
  if (sent === undefined || !sent.ok) {
    const file = new File(
      [encodeReplyFile(challenge.requestId, sealed)],
      replyFileName(challenge.requestId),
      { type: OCTET_STREAM_MEDIA_TYPE },
    );
    showHandoff(session, file, plaintext.kind === "notice", disconnected);
  } else if (plaintext.kind === "proof" && isExpired(challenge, sent.value.receivedAt)) {
    showProblem(session, copy.sign.lateDelivery, "other");
  } else {
    showDone(session, plaintext, disconnected, sealed.length);
  }
}

function closingNotes(disconnected: boolean): HTMLElement[] {
  return [
    el(
      "p",
      { class: "hint" },
      disconnected ? copy.sign.disconnected : copy.sign.disconnectManually,
    ),
    el("p", { class: "hint" }, copy.sign.scamWarning),
  ];
}

function receipt(
  name: string,
  heading: string,
  isNote: boolean,
  bytes: number,
  wasUploaded: boolean,
): HTMLElement {
  return el(
    "section",
    { class: "receipt", "data-testid": "receipt" },
    el("h2", {}, heading),
    !isNote && disclosure(name, true),
    el(
      "p",
      {},
      (isNote ? copy.sign.receiptNote : copy.sign.receiptSent)(
        wasUploaded ? copy.sign.carriers.upload : copy.sign.carriers.file,
        bytes.toLocaleString("en"),
      ),
    ),
    !isNote && el("p", { class: "checked" }, checkIcon(), copy.sign.receiptChecked),
    wasUploaded &&
      el(
        "details",
        {},
        el("summary", {}, copy.sign.verifyHeading),
        el("ol", { class: "explain" }, ...copy.sign.verifySteps.map((step) => el("li", {}, step))),
        el(
          "p",
          {},
          `${copy.sign.verifyLocal} `,
          el("a", { href: LOCAL_APP_RELEASES }, copy.sign.verifyLocalLink),
        ),
      ),
  );
}

function showDone(
  session: Session,
  plaintext: Plaintext,
  disconnected: boolean,
  sealedBytes: number,
): void {
  const { challenge } = session;
  showPage(
    session.root,
    plaintext.kind === "proof" && stages(copy.stages.prover, null),
    el(
      "h1",
      { class: "sealed", "data-testid": "done" },
      checkIcon(),
      (plaintext.kind === "proof" ? copy.sign.doneTitle : copy.sign.doneNoteTitle)(challenge.name),
    ),
    split(
      [
        plaintext.kind === "proof"
          ? el(
              "div",
              {},
              el("p", {}, copy.sign.doneProof(challenge.name)),
              addressBlock(plaintext.address),
            )
          : el("p", {}, copy.sign.doneNote(challenge.name)),
        ...closingNotes(disconnected),
      ],
      [
        receipt(
          challenge.name,
          copy.sign.receiptHeading,
          plaintext.kind === "notice",
          sealedBytes,
          true,
        ),
      ],
    ),
  );
}

async function revokeBestEffort(session: Session): Promise<boolean> {
  if (session.wallet === null) {
    return false;
  }
  const revoked = await walletRequest(
    session.wallet.provider,
    "wallet_revokePermissions",
    ACCOUNTS_PERMISSION,
  );
  return revoked.ok;
}

function showHandoff(session: Session, file: File, isNote: boolean, disconnected: boolean): void {
  const { challenge } = session;
  const shared: ShareData = { files: [file] };
  const canShareFile = navigator.canShare?.(shared) === true;
  showPage(
    session.root,
    !isNote && stages(copy.stages.prover, "send"),
    el("h1", { "data-testid": "handoff" }, copy.sign.handoffTitle(challenge.name)),
    isNote && el("p", {}, copy.sign.noteReady),
    el("p", {}, copy.sign.handoffHint),
    el(
      "div",
      { class: "actions" },
      canShareFile &&
        button(copy.sign.sendReply, () => {
          void navigator.share(shared);
        }),
      el(
        "a",
        {
          class: "button",
          href: URL.createObjectURL(file),
          download: file.name,
          "data-testid": "reply-file",
        },
        copy.sign.downloadReply,
      ),
    ),
    receipt(challenge.name, copy.sign.receiptFileHeading, isNote, file.size, false),
    ...closingNotes(disconnected),
  );
}
