import {
  ADDRESS_HEX_CHARS,
  type Address,
  type Challenge,
  type ChallengeInput,
  cleanText,
  compareAddresses,
  createChallenge,
  decodeLink,
  decodeReplyFile,
  encodeLink,
  extractCode,
  HEX_DIGITS_ONLY,
  HEX_PREFIX,
  isLocalSite,
  KEY_BYTES,
  LIFETIME_SECONDS,
  type LifetimeCode,
  LOCAL_APP_RELEASES,
  MILLISECONDS_PER_SECOND,
  messageToSign,
  NAME_MAX_CHARS,
  nowSeconds,
  openReply,
  type ProofVerifier,
  parseAddress,
  REASON_MAX_CHARS,
  REPLY_FILE_MAX_BYTES,
  REQUEST_ID_BYTES,
  REQUEST_ID_HEX_CHARS,
  type ReplyFileProblem,
  readToken,
  type Site,
  toHex,
  type Verdict,
  verifyReply,
} from "../protocol";
import { fetchZk, type Zk } from "../zk";
import { copy } from "./copy";
import {
  addressBlock,
  button,
  checkIcon,
  copyButton,
  el,
  field,
  redacted,
  showPage,
  split,
  stages,
} from "./dom";
import { fetchLocalAbout } from "./local-app";
import { watchMailbox } from "./mailbox-watch";
import { fragmentOf, ROUTES, withFragment } from "./routes";
import {
  loadPrivateCode,
  loadRequest,
  loadVerdict,
  savePrivateCode,
  saveVerdict,
  storageIsAvailable,
} from "./store";

const ZERO_ADDRESS = `${HEX_PREFIX}${"0".repeat(ADDRESS_HEX_CHARS)}` as Address;
const DEFAULT_LIFETIME: LifetimeCode = 2;
const RAW_INPUT_LENGTH_FACTOR = 2;
const PREVIEW_CHAIN_ID = 1;
const UNKNOWN_WALLET_ID = "unknown-wallet";
const LIFETIME_ID = "lifetime";

export function siteOfPage(): Site {
  return { host: location.host, origin: location.origin };
}

export function formatWhen(unixSeconds: number): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(unixSeconds * MILLISECONDS_PER_SECOND));
}

export function showCreatePage(root: HTMLElement): void {
  const name = field(copy.create.nameLabel, "name", copy.create.nameHint, {
    maxlength: String(NAME_MAX_CHARS * RAW_INPUT_LENGTH_FACTOR),
  });
  const reason = field(copy.create.reasonLabel, "reason", copy.create.reasonHint, {
    maxlength: String(REASON_MAX_CHARS * RAW_INPUT_LENGTH_FACTOR),
  });
  const chips = el(
    "div",
    { class: "chips" },
    ...copy.create.reasonChips.map((chip) =>
      button(
        chip,
        () => {
          reason.input.value = chip;
          refreshPreview();
        },
        { class: "chip" },
      ),
    ),
  );
  const wallet = field(copy.create.walletLabel, "wallet", copy.create.walletHint, {
    placeholder: copy.create.walletPlaceholder,
  });
  const unknown = el("input", { id: UNKNOWN_WALLET_ID, type: "checkbox" });
  const unknownRow = el(
    "div",
    { class: "check-row" },
    unknown,
    el("label", { for: UNKNOWN_WALLET_ID }, copy.create.unknownWallet),
  );
  const lifetime = el(
    "select",
    { id: LIFETIME_ID },
    ...(Object.keys(LIFETIME_SECONDS) as unknown as string[]).map((code) =>
      el(
        "option",
        { value: code, ...(Number(code) === DEFAULT_LIFETIME ? { selected: "selected" } : {}) },
        copy.create.lifetimes[Number(code) as LifetimeCode],
      ),
    ),
  );
  const preview = el(
    "pre",
    { class: "preview", "data-testid": "preview" },
    copy.create.previewWaiting,
  );
  const submit = el("button", { type: "submit" }, copy.create.submit);
  const form = el(
    "form",
    { novalidate: "novalidate" },
    name.wrapper,
    reason.wrapper,
    chips,
    wallet.wrapper,
    unknownRow,
    el(
      "div",
      { class: "field" },
      el("label", { for: LIFETIME_ID }, copy.create.lifetimeLabel),
      lifetime,
    ),
    el(
      "details",
      {},
      el("summary", {}, copy.create.previewHeading),
      el("p", { class: "hint" }, copy.create.previewNote),
      preview,
    ),
    el("div", { class: "actions" }, submit),
  );

  const readControls = () => ({
    name: cleanText("name", name.input.value),
    reason: cleanText("reason", reason.input.value),
    wallet: unknown.checked ? null : parseAddress(wallet.input.value),
    lifetime: Number(lifetime.value) as LifetimeCode,
  });

  const readForm = (): ChallengeInput | null => {
    const controls = readControls();
    name.problem.textContent = controls.name.ok
      ? ""
      : copy.problems.text(controls.name.problem, NAME_MAX_CHARS);
    reason.problem.textContent = controls.reason.ok
      ? ""
      : copy.problems.text(controls.reason.problem, REASON_MAX_CHARS);
    wallet.problem.textContent =
      controls.wallet === null || controls.wallet.ok
        ? ""
        : copy.problems.address(controls.wallet.problem);
    if (
      !controls.name.ok ||
      !controls.reason.ok ||
      (controls.wallet !== null && !controls.wallet.ok)
    ) {
      return null;
    }
    return {
      name: controls.name.value,
      reason: controls.reason.value,
      expected: controls.wallet === null ? null : controls.wallet.value,
      lifetime: controls.lifetime,
    };
  };

  const refreshPreview = (): void => {
    const controls = readControls();
    if (!controls.name.ok || !controls.reason.ok) {
      preview.textContent = copy.create.previewWaiting;
      return;
    }
    const shown: Challenge = {
      createdAt: nowSeconds(),
      lifetime: controls.lifetime,
      requesterKey: new Uint8Array(KEY_BYTES),
      requestId: new Uint8Array(REQUEST_ID_BYTES),
      expected: controls.wallet?.ok ? controls.wallet.value : null,
      name: controls.name.value,
      reason: controls.reason.value,
    };
    const sample = messageToSign(
      shown,
      { address: shown.expected ?? ZERO_ADDRESS, chainId: PREVIEW_CHAIN_ID },
      siteOfPage(),
    );
    preview.textContent =
      shown.expected === null
        ? sample.replace(`\n${ZERO_ADDRESS}\n`, `\n${copy.create.previewAddress}\n`)
        : sample;
  };

  for (const control of [name.input, reason.input, wallet.input, unknown, lifetime]) {
    control.addEventListener("input", refreshPreview);
    control.addEventListener("change", refreshPreview);
  }
  unknown.addEventListener("change", () => {
    wallet.input.disabled = unknown.checked;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readForm();
    if (values === null) {
      return;
    }
    submit.disabled = true;
    const { challenge, secret } = createChallenge(values, nowSeconds());
    const idHex = toHex(challenge.requestId);
    savePrivateCode(idHex, encodeLink({ type: "private", challenge, secret }));
    history.pushState(null, "", withFragment(ROUTES.request, idHex));
    await showRequestPage(root);
  });

  const otherDevice = el("details", { class: "other-device" });
  const privateField = field(
    copy.create.privateLinkLabel,
    "private-link",
    copy.create.privateLinkWarning,
  );
  otherDevice.append(
    el("summary", {}, copy.create.otherDevice),
    el("p", {}, copy.create.otherDeviceWhy),
    el(
      "ol",
      { class: "explain" },
      ...copy.create.otherDeviceSteps.map((step) => el("li", {}, step)),
    ),
    privateField.wrapper,
    button(copy.create.openPrivate, () => {
      const code = extractCode(privateField.input.value);
      if (code === null) {
        privateField.problem.textContent = copy.link.damaged;
        return;
      }
      history.pushState(null, "", withFragment(ROUTES.request, code));
      void showRequestPage(root);
    }),
  );

  showPage(
    root,
    stages(copy.stages.requester, "send"),
    split(
      [
        el("h1", {}, copy.create.title),
        el("p", {}, copy.create.intro),
        isLocalSite(siteOfPage())
          ? el("p", { class: "hint", "data-testid": "local-mode" }, copy.create.localMode)
          : el(
              "p",
              { class: "hint" },
              `${copy.create.localApp} `,
              el("a", { href: LOCAL_APP_RELEASES }, copy.create.localAppLink),
            ),
        otherDevice,
      ],
      [form],
    ),
  );
}

function unreachable(root: HTMLElement, message: string, offerNew = true): void {
  showPage(
    root,
    el("p", { role: "alert" }, message),
    offerNew &&
      button(copy.waiting.makeOwn, () => {
        history.pushState(null, "", ROUTES.create);
        showCreatePage(root);
      }),
  );
}

export async function showRequestPage(root: HTMLElement): Promise<void> {
  const fragment = fragmentOf(location.hash);
  if (fragment.length === REQUEST_ID_HEX_CHARS && HEX_DIGITS_ONLY.test(fragment)) {
    const request = loadRequest(fragment);
    if (request !== null) {
      showWaitingPage(root, request.challenge, request.secret);
      return;
    }
    unreachable(root, copy.waiting.notFound);
    return;
  }
  const link = decodeLink(fragment);
  if (!link.ok || link.value.type !== "private") {
    unreachable(root, copy.link.damaged);
    return;
  }
  const { challenge, secret } = link.value;
  const idHex = toHex(challenge.requestId);
  if (loadPrivateCode(idHex) !== null) {
    history.replaceState(null, "", withFragment(ROUTES.request, idHex));
    showWaitingPage(root, challenge, secret);
    return;
  }
  showPage(
    root,
    el(
      "p",
      {},
      copy.interstitial.question(challenge.name, challenge.reason, formatWhen(challenge.createdAt)),
    ),
    button(copy.interstitial.yes, () => {
      savePrivateCode(idHex, fragment);
      history.replaceState(null, "", withFragment(ROUTES.request, idHex));
      showWaitingPage(root, challenge, secret);
    }),
    button(copy.interstitial.no, () => unreachable(root, copy.interstitial.notForYou), {
      class: "secondary",
    }),
  );
}

/** Opens a reply file for this request and judges it; a message says why a file cannot be used. */
export async function judgeReplyFile(
  file: File,
  challenge: Challenge,
  secret: Uint8Array,
): Promise<{ verdict: Verdict } | { message: string }> {
  const observedAt = nowSeconds();
  if (file.size > REPLY_FILE_MAX_BYTES) {
    return { message: copy.replyFile.damaged };
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { message: copy.replyFile.damaged };
  }
  const decoded = decodeReplyFile(bytes, challenge.requestId);
  if (!decoded.ok) {
    return { message: REPLY_FILE_MESSAGES[decoded.problem] };
  }
  const verdict = await judgeEnvelope(decoded.value, challenge, secret, observedAt);
  return verdict === null ? { message: copy.waiting.cannotVerify } : { verdict };
}

const REPLY_FILE_INPUT_ID = "reply-file";

const REPLY_FILE_MESSAGES: Record<ReplyFileProblem, string> = {
  damaged: copy.replyFile.damaged,
  "newer-version": copy.replyFile.newerVersion,
  "other-request": copy.replyFile.otherRequest,
};

let zkLoading: Promise<Zk | null> | undefined;
const NOTICES_CARRY_NO_PROOF: ProofVerifier = () => false;

async function judgeEnvelope(
  envelope: Uint8Array,
  challenge: Challenge,
  secret: Uint8Array,
  observedAt: number,
): Promise<Verdict | null> {
  const opened = await openReply(envelope, challenge, secret);
  if (!opened.ok) {
    return { kind: opened.problem === "newer-version" ? "newer-version" : "unreadable" };
  }
  const site = siteOfPage();
  if (opened.value.kind === "notice") {
    return verifyReply(challenge, opened.value, site, observedAt, NOTICES_CARRY_NO_PROOF);
  }
  zkLoading ??= fetchZk();
  const zk = await zkLoading;
  if (zk !== null) {
    try {
      return verifyReply(challenge, opened.value, site, observedAt, zk.verify);
    } catch {}
  }
  zkLoading = undefined;
  return null;
}

function compareBox(shown: Address): HTMLElement {
  const input = field(copy.verdict.compareLabel, "compare", "", {
    placeholder: copy.create.walletPlaceholder,
  });
  const outcome = el("div", { "data-testid": "compare-outcome", "aria-live": "polite" });
  input.input.addEventListener("input", () => {
    const parsed = parseAddress(input.input.value);
    input.problem.textContent = "";
    outcome.replaceChildren();
    if (input.input.value.trim() === "") {
      return;
    }
    if (!parsed.ok) {
      input.problem.textContent = copy.problems.address(parsed.problem);
      return;
    }
    const comparison = compareAddresses(parsed.value, shown);
    outcome.append(
      el(
        "div",
        {},
        el("p", {}, comparison.same ? copy.verdict.compareSame : copy.verdict.compareDifferent),
        !comparison.same && addressBlock(parsed.value, comparison.differingIndexes),
        !comparison.same &&
          comparison.lookAlike &&
          el("p", { class: "warning" }, copy.verdict.lookAlike),
      ),
    );
  });
  return el("div", {}, input.wrapper, outcome);
}

/** Draws the verdict card for one reply. */
export function renderVerdict(verdict: Verdict, challenge: Challenge): HTMLElement {
  const card = el("section", {
    class: `verdict ${verdict.kind}`,
    "data-testid": "verdict",
    "data-kind": verdict.kind,
  });
  switch (verdict.kind) {
    case "signed":
      card.append(
        el("h2", {}, checkIcon(), copy.verdict.signed),
        addressBlock(verdict.address),
        copyButton(copy.verdict.copyAddress, verdict.address),
        el("p", { class: "caveat" }, copy.verdict.caveat),
        el(
          "details",
          {},
          el("summary", {}, copy.verdict.expertsHeading),
          el("p", {}, copy.verdict.expertsIssued(formatWhen(challenge.createdAt))),
          el("p", {}, copy.verdict.expertsProof),
          el(
            "ul",
            { class: "withheld" },
            ...copy.disclosure.rows
              .filter((row) => row.there === null)
              .map((row) => el("li", {}, `${row.item} `, redacted())),
          ),
        ),
      );
      break;
    case "answered":
      card.append(
        el("h2", {}, copy.verdict.answered),
        addressBlock(verdict.address),
        copyButton(copy.verdict.copyAddress, verdict.address),
        el("p", { class: "caveat" }, copy.verdict.caveat),
        compareBox(verdict.address),
      );
      break;
    case "other-wallet": {
      const comparison = compareAddresses(verdict.expected, verdict.actual);
      card.append(
        el("h2", {}, copy.verdict.otherWallet),
        el("p", {}, copy.verdict.asked),
        addressBlock(verdict.expected, comparison.differingIndexes),
        el("p", {}, copy.verdict.signedBy),
        addressBlock(verdict.actual, comparison.differingIndexes),
        el("p", { class: "warning" }, verdict.lookAlike ? copy.verdict.lookAlike : ""),
      );
      break;
    }
    case "late":
      card.append(el("h2", {}, copy.verdict.late));
      break;
    case "notice":
      card.append(el("p", {}, copy.verdict.notice(verdict.reason)));
      break;
    case "unchecked":
      card.append(el("p", {}, copy.verdict.unchecked), el("p", {}, copy.verdict.uncheckedHelp));
      break;
    case "unreadable":
      card.append(el("p", {}, copy.verdict.unreadable), el("p", {}, copy.link.openElsewhere));
      break;
    case "newer-version":
      card.append(el("p", {}, copy.verdict.newerVersion));
      break;
  }
  return card;
}

let waitingPageRequests = 0;

function showWaitingPage(root: HTMLElement, challenge: Challenge, secret: Uint8Array): void {
  waitingPageRequests += 1;
  if (isLocalSite(siteOfPage())) {
    const thisRequest = waitingPageRequests;
    const requestedAt = location.href;
    void fetchLocalAbout().then((about) => {
      const stillTheLatestRequest =
        waitingPageRequests === thisRequest && location.href === requestedAt;
      if (stillTheLatestRequest) {
        renderWaitingPage(root, challenge, secret, {
          kind: "local",
          sha256: about?.sha256 ?? null,
        });
      }
    });
  } else {
    renderWaitingPage(root, challenge, secret, { kind: "hosted" });
  }
}

type WaitingMode = { kind: "hosted" } | { kind: "local"; sha256: string | null };

function renderWaitingPage(
  root: HTMLElement,
  challenge: Challenge,
  secret: Uint8Array,
  mode: WaitingMode,
): void {
  const idHex = toHex(challenge.requestId);
  const privateCode = loadPrivateCode(idHex) ?? encodeLink({ type: "private", challenge, secret });
  const origin = location.origin;
  const signerLink = `${origin}${withFragment(ROUTES.sign, encodeLink({ type: "challenge", challenge }))}`;
  const privateLink = `${origin}${withFragment(ROUTES.request, privateCode)}`;

  const result = el("div", { "aria-live": "polite", "data-testid": "result" });
  let uncheckedCount = 0;
  const uncheckedNote = el("p", { class: "hint", "data-testid": "unchecked-count" });
  const checkerProblem = el("p", {
    class: "warning",
    role: "alert",
    "data-testid": "checker-problem",
  });
  const verifyingNote = el("p", {
    class: "hint",
    "aria-live": "polite",
    "data-testid": "verifying",
  });
  let checksPending = 0;
  const whileChecking = async <T>(judging: Promise<T>): Promise<T> => {
    checksPending += 1;
    verifyingNote.textContent = copy.waiting.verifying;
    try {
      return await judging;
    } finally {
      checksPending -= 1;
      if (checksPending === 0) {
        verifyingNote.textContent = "";
      }
    }
  };
  const showVerdict = (verdict: Verdict): void => {
    if (verdict.kind === "unchecked" || verdict.kind === "unreadable") {
      uncheckedCount += 1;
      uncheckedNote.textContent = copy.waiting.unchecked(uncheckedCount);
      return;
    }
    saveVerdict(idHex, verdict);
    result.replaceChildren(renderVerdict(verdict, challenge));
    showReplied();
  };

  const progress = el("div", {}, stages(copy.stages.requester, "reply"));
  const status = el(
    "p",
    { class: "status", "data-testid": "waiting-status" },
    mode.kind === "local" ? copy.waiting.watchingLocal : copy.waiting.watching,
  );
  const sharing = el("details", { class: "sharing", open: "open" });
  const showReplied = (): void => {
    progress.replaceChildren(stages(copy.stages.requester, null));
    status.remove();
    sharing.removeAttribute("open");
  };

  const stored = loadVerdict(idHex);
  if (stored !== null) {
    result.append(renderVerdict(stored, challenge));
  }

  const fileProblem = el("p", {
    class: "problem",
    role: "alert",
    "data-testid": "reply-file-problem",
  });
  const fileInput = el("input", {
    id: REPLY_FILE_INPUT_ID,
    type: "file",
    "data-testid": "reply-file-input",
  });
  const checkFile = async (file: File | undefined): Promise<void> => {
    fileProblem.textContent = "";
    if (file === undefined) {
      return;
    }
    const judged = await whileChecking(judgeReplyFile(file, challenge, secret));
    if ("message" in judged) {
      fileProblem.textContent = judged.message;
      return;
    }
    showVerdict(judged.verdict);
  };
  fileInput.addEventListener("change", () => {
    void checkFile(fileInput.files?.[0]).finally(() => {
      fileInput.value = "";
    });
  });
  const dropZone = el(
    "div",
    { class: "field drop-zone", "data-testid": "drop-zone" },
    el("label", { for: REPLY_FILE_INPUT_ID }, copy.waiting.fileLabel),
    fileInput,
    fileProblem,
  );
  dropZone.addEventListener("dragover", (event) => event.preventDefault());
  dropZone.addEventListener("drop", (event) => {
    event.preventDefault();
    void checkFile(event.dataTransfer?.files[0]);
  });

  const shareText =
    mode.kind === "hosted"
      ? copy.waiting.shareText(challenge.name, signerLink)
      : copy.waiting.shareTextLocal(challenge.name, signerLink, LOCAL_APP_RELEASES, mode.sha256);
  const fileBlock = [verifyingNote, checkerProblem, uncheckedNote, dropZone];
  const [fileFirst, fileLast] = mode.kind === "local" ? [fileBlock, []] : [[], fileBlock];
  const sharePart =
    typeof navigator.share === "function"
      ? button(copy.waiting.share, () => {
          void navigator.share({
            text: shareText,
          });
        })
      : null;

  sharing.append(
    el("summary", {}, copy.waiting.sendAgain),
    el("h1", {}, copy.waiting.title),
    el("p", { class: "message", "data-testid": "share-text" }, shareText),
    el(
      "div",
      { class: "actions" },
      sharePart,
      copyButton(copy.waiting.copyLink, signerLink),
      copyButton(copy.waiting.copyMessage, shareText),
    ),
  );
  showPage(
    root,
    progress,
    split(
      [result, status, ...fileFirst, sharing],
      [
        ...fileLast,
        !storageIsAvailable() &&
          el("p", { class: "warning", role: "alert" }, copy.waiting.notSaved),
        el(
          "details",
          { class: "save" },
          el("summary", {}, copy.waiting.keepHeading),
          el("p", {}, copy.waiting.keepHint),
          copyButton(copy.waiting.savePrivate, privateLink),
          el("p", { class: "hint" }, copy.waiting.saveWarning),
        ),
      ],
    ),
  );

  if (stored !== null) {
    showReplied();
  }
  if (mode.kind === "local") {
    return;
  }
  watchMailbox({
    requestIdHex: idHex,
    readToken: readToken(secret),
    isShown: () => result.isConnected,
    onReplies: async (fresh) => {
      for (const reply of fresh) {
        const verdict = await whileChecking(
          judgeEnvelope(reply.sealed, challenge, secret, reply.receivedAt),
        );
        if (verdict === null) {
          checkerProblem.textContent = copy.waiting.cannotVerify;
        } else {
          showVerdict(verdict);
        }
      }
    },
  });
}
