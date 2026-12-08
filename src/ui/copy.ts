import {
  ADDRESS_HEX_CHARS,
  type AddressProblem,
  HEX_PREFIX,
  headline,
  LIFETIME_SECONDS,
  type LifetimeCode,
  NAME_MAX_CHARS,
  type NoticeReason,
  SECONDS_PER_DAY,
  SECONDS_PER_HOUR,
  type TextProblem,
} from "../protocol";
import { APP_NAME } from "./brand";

const UNKNOWN_WALLET_LABEL = "I don't know their wallet yet";

const openLine = (link: string) => `Open: ${link}`;

const askLine = (name: string) =>
  `${name} asks you to prove you control a wallet. Signing their short text is free and cannot move money.`;

function durationLabel(seconds: number): string {
  const days = seconds / SECONDS_PER_DAY;
  const count = days >= 1 ? days : seconds / SECONDS_PER_HOUR;
  const unit = days >= 1 ? "day" : "hour";
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

const lifetimeLabels = Object.fromEntries(
  (Object.keys(LIFETIME_SECONDS) as unknown as string[]).map((code) => [
    code,
    durationLabel(LIFETIME_SECONDS[Number(code) as LifetimeCode]),
  ]),
) as Record<LifetimeCode, string>;

const textProblems: Record<TextProblem["kind"], (max: number) => string> = {
  empty: () => "This cannot be empty.",
  "too-long": (max) => `Please use ${max} characters or fewer.`,
  "other-script": () => "Please write it in Latin letters.",
  "web-address": () => "Please leave out web addresses.",
  "looks-like-address": () => "That looks like a wallet address. Put it in the wallet box instead.",
  disallowed: () => "Please use letters, numbers and simple punctuation.",
  "no-letter": () => "Please include at least one letter.",
};

const MALFORMED_ADDRESS = `That does not look like a wallet address. It starts with ${HEX_PREFIX} and has ${ADDRESS_HEX_CHARS} more letters and numbers.`;

const addressProblems: Record<AddressProblem, string> = {
  empty: `Paste the wallet address, or tick "${UNKNOWN_WALLET_LABEL}".`,
  "bad-checksum":
    "The capital and small letters in that address do not match. Check the last characters and copy it again.",
  "name-not-supported": `Names like vitalik.eth are not supported yet. Paste the ${HEX_PREFIX} address.`,
  "not-hex": MALFORMED_ADDRESS,
  "bad-length": MALFORMED_ADDRESS,
};

/** The wording of the pages. Wording is part of the design; see the design notes. */
export const copy = {
  brand: APP_NAME,
  copied: "Copied",
  copyFailed: "Could not copy. Select the text and copy it yourself.",
  tooOld: "This browser is too old for this page. Please update it or try another one.",

  problems: {
    text: (problem: TextProblem, max: number): string => {
      const message = textProblems[problem.kind](max);
      return problem.suggestion ? `${message} ${problem.suggestion}` : message;
    },
    address: (problem: AddressProblem): string => addressProblems[problem],
  },

  create: {
    title: "Ask someone to prove they control a wallet",
    localApp: "Want a request this site can never see?",
    localAppLink: "Use the local app",
    localMode: `Local mode: this page runs from the ${APP_NAME} app on your computer, not from a website.`,
    intro:
      "They sign a short text with their own wallet. That is free and cannot move money. You see the result on this page.",
    nameLabel: "Your name or business",
    nameHint: `They will see this. Plain letters, up to ${NAME_MAX_CHARS}.`,
    reasonLabel: "Why are you asking?",
    reasonHint: "A few words, for example: Before a payment.",
    reasonChips: ["Before a payment", "To confirm an account", "To give you access"],
    walletLabel: "Which wallet should they prove?",
    walletHint: "Paste the address you expect. We check that they sign with exactly this wallet.",
    unknownWallet: UNKNOWN_WALLET_LABEL,
    walletPlaceholder: `${HEX_PREFIX}...`,
    lifetimeLabel: "How long should the request last?",
    lifetimes: lifetimeLabels,
    previewHeading: "What their wallet will show",
    previewNote:
      "A sample. The final text has the wallet's own address, this request's code and its exact times.",
    previewWaiting: "Fill in the form to see the text.",
    submit: "Create link",
    otherDevice: "Made a request in another app or on another device? Open your private link.",
    openPrivate: "Open",
    privateLinkLabel: "Your private link",
  },

  waiting: {
    title: "Send them this link",
    verifying: "Checking their answer.",
    cannotVerify:
      "This browser could not load the checker for their answer. Open this page in an up-to-date desktop browser.",
    shareText: (name: string, link: string) => `${askLine(name)} ${openLine(link)}`,
    shareTextLocal: (name: string, link: string, releases: string, sha256: string | null) =>
      `${askLine(name)} First start the ${APP_NAME} local app (get it at ${releases}${sha256 === null ? "" : `; its SHA-256 should be ${sha256}`}). ${openLine(link)} Then send back the answer file it gives you.`,
    share: "Share",
    copyLink: "Copy link",
    copyMessage: "Copy message",
    qrCaption: "Or let them scan this with a phone camera.",
    savePrivate: "Save my private link",
    saveWarning: "Anyone with this link can see the answer. Do not send it to the wallet owner.",
    notSaved:
      "This browser cannot keep your request. Save your private link now, or you will lose this page.",
    fileLabel: "If they send you an answer file, choose it or drop it here.",
    notFound: "We cannot find this request on this device. Open your private link.",
    unchecked: (count: number) =>
      count === 1 ? "1 answer could not be checked." : `${count} answers could not be checked.`,
    makeOwn: "Make my own request",
  },

  interstitial: {
    question: (name: string, reason: string, when: string) =>
      `Did you make this request? ${name}, ${reason}, made ${when}.`,
    yes: "Yes",
    no: "No, someone sent it to me",
    notForYou: "Then this result is not for you.",
  },

  link: {
    damaged: "This link is damaged. Ask them to use the Share button or show you the QR code.",
    openElsewhere: "Open this where you made the request, or open your private link first.",
    newerVersion: "This link was made with a newer version of this tool. Reload the page.",
    tooLong: "This link is too long to be one of ours.",
  },

  answerFile: {
    damaged: `This is not a ${APP_NAME} answer file, or it is damaged. Ask them to send it again.`,
    otherRequest: "This answer belongs to a different request.",
    newerVersion: "This answer file was made with a newer version of this tool. Reload the page.",
  },

  verdict: {
    signed: "Signed by the wallet you asked about",
    caveat:
      "Whoever had your link could have passed it to the real owner. This does not show who they are, that they are the person you are talking to, that nobody else can use this wallet, or that it holds money.",
    expertsHeading: "Details for experts",
    expertsIssued: (when: string) => `Issued At = request time: ${when}`,
    answered: "They answered with this wallet:",
    compareLabel: "Expected a specific wallet? Paste it to compare.",
    compareSame: "Same wallet.",
    compareDifferent: "Different wallet.",
    otherWallet: "A different wallet signed",
    asked: "You asked about",
    signedBy: "Signed by",
    lookAlike:
      "This wallet looks like the one you asked about but is a different wallet. Look-alike wallets are a common scam. Do not send money to it.",
    late: "This proof was checked after the request ran out. Ask them to send a new one.",
    unchecked: "We could not check this answer.",
    uncheckedHelp: "Ask them to try again, with a different wallet app or browser if needed.",
    unreadable: "This answer cannot be read here.",
    newerVersion: "This answer was made with a newer version of this tool. Reload the page.",
    notice: (reason: NoticeReason): string => {
      switch (reason) {
        case "smart-wallet":
          return "They tried, but their wallet cannot be checked here yet. Ask them to try another wallet app.";
        case "cannot-connect":
          return "They could not connect their wallet. Ask them to try another wallet app or browser.";
        case "wrong-account":
          return "They could not find the wallet you asked about. Ask them which wallet they have.";
        case "other":
          return "They sent a note but no proof. Ask them what went wrong.";
      }
    },
    copyAddress: "Copy",
  },

  sign: {
    title: "A request to prove you control a wallet",
    localMode: `Local mode: this page runs from the ${APP_NAME} app on your computer, so no website sees your wallet.`,
    theirMessage: (name: string, reason: string) =>
      `Their message (not checked by us): From ${name}. Why: ${reason}.`,
    wallet: "Wallet",
    validUntil: (when: string) => `This request is valid until ${when}.`,
    anyWallet: "Any wallet you choose",
    onlyIf: (name: string) =>
      `Only continue if ${name} itself sent you this link and you expected it.`,
    step1:
      "1. Your wallet asks to connect, sharing your address. It may say the site can suggest transactions; this page never will.",
    step2: "2. Your wallet asks you to sign a short text. That is free and cannot move money.",
    theyLearn:
      "They learn this wallet's address, so they can see its balance and history, and get a signed note they can show to others.",
    keyPrivacy:
      "Nobody, them included, learns your wallet's public key from this answer. It stays private only until this wallet sends a transaction or gives a signature to another site or app.",
    continue: "Continue with my wallet",
    noWallet: "I don't have my wallet on this device",
    expired:
      "This request has run out. If that seems wrong, the date on this device or theirs may be off. Ask for a new link.",
    future:
      "This request is dated in the future. The date on this device or theirs may be off. Ask for a new link.",
    computerTitle: "Open this link on a computer",
    useComputer:
      "Answering needs a computer: preparing the proof takes more than a phone or tablet can do. Copy this link and open it in a browser on a computer that has your wallet.",
    reachTitle: "Open this link where your wallet is",
    reachComputer: "Is your wallet in another browser? Copy this link and open it there.",
    reachPhone:
      "Use the app that already holds this wallet. A new wallet will not work. Open the app, find its Browser, and paste this link.",
    reachInApp: "Tap the menu, then Open in browser.",
    reachScan: "Or scan this code with your phone.",
    passkey: "Wallets made with a passkey cannot be checked here yet.",
    chooseWallet: "Which wallet do you want to use?",
    wrongAccountTitle: "Your wallet is using a different account",
    wrongAccountAsked: "They asked about",
    wrongAccountYours: "Your wallet is using",
    chooseAccount: "Choose account",
    chooseAccountHint: (short: string) =>
      `Your wallet will ask which accounts to share. Tick ${short}.`,
    secondMismatch:
      "Your wallet app may not support this kind of request. Try another wallet app or browser.",
    checkWallet: (host: string, name: string) =>
      `Your wallet should show ${host} and "${headline(name)}". It may call this a sign-in request; no account is made. Press Reject if it shows anything else, such as a transaction, a fee, a spending limit, approve or permit.`,
    waitingForWallet: "Waiting for your wallet",
    rejected: "You said no. Nothing was signed.",
    tryAgain: "Try again",
    unauthorized: "Your wallet did not let this page use that account.",
    locked: "Unlock your wallet, then try again.",
    unsupported:
      "Your wallet does not support this kind of request. Try another wallet app or browser.",
    smartWallet:
      "This wallet cannot be checked here yet. You can let them know, or try another wallet app or browser.",
    signatureMismatch: "Your wallet's signature did not match. Nothing was sent.",
    letKnow: (name: string) => `Let ${name} know`,
    noteReady: "Send this note to them. It contains no address.",
    handoffTitle: (name: string) =>
      `Almost done: send your answer to ${name} the way you got the request.`,
    handoffHint:
      "Send the answer file in the chat or email where you got their request. Nothing else is needed, and you can close this page afterwards.",
    disconnected: "We disconnected this page from your wallet.",
    scamWarning:
      "Anyone who now asks you to sign something else or type your recovery phrase is a scammer.",
    sendAnswer: "Send answer file",
    downloadAnswer: "Download answer file",
    disconnectManually: "You can disconnect this site in your wallet's settings.",
    lateAnswer: "The request ran out while you were signing. Ask for a new link.",
    preparingProof: "Preparing your answer. This takes a few seconds.",
    proofFailed:
      "This browser could not prepare your answer. Try again in an up-to-date desktop browser, or let them know.",
    lateDelivery: "The request ran out before your answer arrived. Ask for a new link.",
    doneTitle: (name: string) => `Done. Your answer is on its way to ${name}.`,
    doneProof: (name: string) => `${name} will be able to see that you control this wallet:`,
    doneNote: (name: string) => `${name} will receive your note. It contains no address.`,
  },
} as const;
