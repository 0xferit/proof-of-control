import {
  ADDRESS_HEX_CHARS,
  type AddressProblem,
  FRAGMENT_MARKER,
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

const COPY_PRIVATE_LINK = "Copy my private link";
const PRIVATE_LINK_WARNING =
  "Keep this link to yourself: anyone who has it can read the reply. Do not send it to the wallet owner.";
const SIGNER_STAGES = { connect: "Connect", sign: "Sign", prepare: "Prepare", send: "Send" };
type SignerStage = keyof typeof SIGNER_STAGES;

const HOW_PEOPLE = {
  requester: { name: "Verifier", role: "asks for the proof" },
  signer: { name: "Prover", role: "controls the wallet" },
};

/**
 * One step of the exchange: its heading and account for the detailed list, and for the picture
 * who does it (`by`), the drawing that shows it (`scene`), its caption (`sketch`) and what it
 * then sends to the other person: the chest only the verifier's key opens, still open and empty
 * or locked with the proof inside (`chest`), with a caption saying how it travels.
 */
export type HowStep = {
  name: string;
  detail: string;
  by: keyof typeof HOW_PEOPLE;
  scene: "key" | "sign" | "prove" | "pack" | "open";
  sketch: string[];
  sends?: { chest: "open" | "locked"; how: string[] };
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
    localApp:
      "Proofs are encrypted in the browser before they are sent, so the relay cannot read them. Prefer code that runs from your own computer, not from a web app?",
    localAppLink: "Use the local app",
    localMode: `Local mode: this page runs from the ${APP_NAME} app on your computer, not from a web app.`,
    intro:
      "They sign a short text with their own wallet. That is free and cannot move money. You see the result on this page.",
    nameLabel: "Your name or business",
    nameHint: `They will see this. Plain letters, up to ${NAME_MAX_CHARS}.`,
    reasonLabel: "Why are you asking?",
    reasonHint: "A few words, for example: Before a payment.",
    reasonChips: ["Before a payment", "To confirm an account", "To give you access"],
    walletLabel: "Which wallet should they prove?",
    walletHint: "Paste the address you expect. They must sign with exactly this one.",
    unknownWallet: UNKNOWN_WALLET_LABEL,
    walletPlaceholder: `${HEX_PREFIX}...`,
    lifetimeLabel: "How long should the request last?",
    lifetimes: lifetimeLabels,
    previewHeading: "See what their wallet will show",
    previewNote:
      "A sample. The final text has the wallet's own address, this request's code and its exact times.",
    previewAddress: "(their wallet's address)",
    previewWaiting: "Fill in the form to see the text.",
    submit: "Create link",
    otherDevice: "See a request you made on another device",
    otherDeviceWhy:
      "Only the device that made a request can read its reply by itself. To see the request here:",
    otherDeviceSteps: [
      `On the device where you made the request, open its page and press "${COPY_PRIVATE_LINK}".`,
      "Paste that link below.",
    ],
    openPrivate: "Show my request",
    privateLinkLabel: "Your private link",
    privateLinkWarning: PRIVATE_LINK_WARNING,
  },

  stages: {
    requester: {
      send: "You send a link",
      reply: "They reply",
      result: "You see the result",
    },
    signer: SIGNER_STAGES,
  },
  how: {
    open: "How it works",
    title: `How ${APP_NAME} works`,
    lead: "No account. No server decides. The keys stay in the wallet.",
    steps: (local: boolean): HowStep[] => {
      const delivery = local
        ? {
            detail:
              "The prover's browser encrypts the proof with the verifier's public key and saves it as a file, which the prover sends over their own chat. The app uploads nothing.",
            how: ["sent as a file,", "over their own chat"],
          }
        : {
            detail:
              "The prover's browser encrypts the proof with the verifier's public key and sends it to the relay, a small server the verifier's page fetches it from; the prover can take a file instead and send it themselves. The relay cannot read it: it stores the encrypted bytes, a fingerprint of them and when they arrived, for a limited time, and counts requests per network address to limit abuse.",
            how: ["the relay carries it", "and cannot open it"],
          };
      return [
        {
          name: "The request is a link",
          by: "requester",
          scene: "key",
          sketch: ["keeps a key"],
          sends: { chest: "open", how: ["a link carries", "an open chest"] },
          detail: `The verifier's browser makes a secret key for the request and keeps it. The link, which they send over their own chat, holds their name, their reason, the wallet they expect if they named one, and the matching public key, all after the ${FRAGMENT_MARKER} sign: the part of a link that browsers do not send to servers.`,
        },
        {
          name: "The wallet signs a short text",
          by: "signer",
          scene: "sign",
          sketch: ["the wallet signs", "a short text"],
          detail:
            "The text names this web app, the verifier and when the request runs out. Signing it is not a transaction: it is free and cannot move money.",
        },
        {
          name: "The signature becomes a proof",
          by: "signer",
          scene: "prove",
          sketch: ["the signature", "becomes a proof"],
          detail:
            "The prover's browser turns the signature into a zero-knowledge proof: data showing that the wallet's key signed exactly that text, without holding the signature or the wallet's public key. The page checks the proof and searches it for both before letting it go.",
        },
        {
          name: "The proof travels encrypted",
          by: "signer",
          scene: "pack",
          sketch: ["the proof goes in,", "the chest locks"],
          detail: delivery.detail,
          sends: { chest: "locked", how: delivery.how },
        },
        {
          name: "The verifier's browser decides",
          by: "requester",
          scene: "open",
          sketch: ["the key opens it,", "the proof checks out"],
          detail:
            "It decrypts the reply with the secret key it kept, rebuilds the text from its own copy of the request and checks the proof against it. The result is worked out on the verifier's computer, not reported by a server.",
        },
      ];
    },
    people: HOW_PEOPLE,
    stays: "never leave the prover: wallet keys, signature",
    details: "Each step in detail",
    limits: "What it cannot show: who the person is, or that nobody else also controls the wallet.",
    source: "Read the source code",
    close: "Close",
  },
  disclosure: {
    here: "On this computer",
    there: (name: string) => `What ${name} receives`,
    notSent: "not sent",
    rows: [
      { item: "Private key", here: "in your wallet", there: null },
      { item: "Signature", here: "made here", there: null },
      { item: "Public key", here: "worked out here", there: null },
      { item: "Address, network", here: "in the text you sign", there: "the same" },
      { item: "Proof", here: "made here", there: "that this wallet signed" },
    ],
  },
  waiting: {
    title: "Send them this link",
    watching: "Waiting for their reply. This page checks by itself, so keep it open.",
    watchingLocal: "Waiting for their reply file. Choose or drop it below when they send it.",
    sendAgain: "Send the link again",
    keepHeading: "See this request on another device",
    keepHint:
      "Copy your private link and open it on the other device. It carries what that device needs to read the reply.",
    verifying: "Checking their reply.",
    cannotVerify:
      "This browser could not load or run the checker for their reply. Open this page in an up-to-date desktop browser.",
    shareText: (name: string, link: string) => `${askLine(name)} ${openLine(link)}`,
    shareTextLocal: (name: string, link: string, releases: string, sha256: string | null) =>
      `${askLine(name)} First start the ${APP_NAME} local app (get it at ${releases}${sha256 === null ? "" : `; its SHA-256 should be ${sha256}`}). ${openLine(link)} Then send back the file it gives you.`,
    share: "Share",
    copyLink: "Copy link",
    copyMessage: "Copy message",
    savePrivate: COPY_PRIVATE_LINK,
    saveWarning: PRIVATE_LINK_WARNING,
    notSaved:
      "This browser cannot keep your request. Copy your private link now and keep it somewhere safe, or you will lose this page.",
    fileLabel: "If they send you a reply file, choose it or drop it here.",
    notFound: "We cannot find this request on this device. Open your private link.",
    unchecked: (count: number) =>
      count === 1 ? "1 reply could not be checked." : `${count} replies could not be checked.`,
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
    damaged: "This link is damaged. Ask them to send it again with the Share or Copy link button.",
    openElsewhere: "Open this where you made the request, or open your private link first.",
    newerVersion: "This link was made with a newer version of this tool. Reload the page.",
    tooLong: "This link is too long to be one of ours.",
  },

  replyFile: {
    damaged: `This is not a ${APP_NAME} reply file, or it is damaged. Ask them to send it again.`,
    otherRequest: "This reply belongs to a different request.",
    newerVersion: "This reply file was made with a newer version of this tool. Reload the page.",
  },

  verdict: {
    signed: "Signed by the wallet you asked about",
    caveat:
      "Whoever had your link could have passed it to the real owner. This does not show who they are, that they are the person you are talking to, that nobody else can use this wallet, or that it holds money.",
    expertsProof:
      "This shows that whoever replied could make the key behind this address sign your request. You received a zero-knowledge proof: their signature and public key were never sent to this page or to the relay.",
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
    unchecked: "We could not check this reply.",
    uncheckedHelp: "Ask them to try again, with a different wallet app or browser if needed.",
    unreadable: "This reply cannot be read here.",
    newerVersion: "This reply was made with a newer version of this tool. Reload the page.",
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
    localMode: `Local mode: this page runs from the ${APP_NAME} app on your computer, so no web app sees your wallet.`,
    from: "From",
    notChecked: "not checked by us",
    why: "Why",
    wallet: "Wallet",
    until: "Valid until",
    nextHeading: "What happens when you continue",
    receiptHeading: "What was sent",
    receiptFileHeading: "What is in the file",
    carriers: { upload: "upload", file: "file" },
    receiptSent: (carrier: string, bytes: string) =>
      `One ${carrier} of ${bytes} bytes. It holds, encrypted, your proof of wallet control, your wallet address and the network named in the text you signed.`,
    receiptNote: (carrier: string, bytes: string) =>
      `One ${carrier} of ${bytes} bytes. It holds your note, encrypted, and no address, signature or key.`,
    receiptChecked:
      "Before sending, this page searched the proof for each half of your signature and of your public key. None is in it.",
    verifyHeading: "Check it yourself",
    verifySteps: [
      "Open your browser's developer tools on the Network tab before you continue. The only thing this page uploads is what is described here, at the size shown; it is sent again if the connection drops.",
      "The upload is encrypted for the person who asked, so its contents look random.",
    ],
    verifyLocal: "Or use the local app: nothing is uploaded, and you send the file yourself.",
    verifyLocalLink: "Get the local app",
    anyWallet: "Any wallet you choose",
    onlyIf: (name: string) =>
      `Only continue if ${name} itself sent you this link and you expected it.`,
    steps: {
      connect:
        "Your wallet asks to connect, sharing your address. It may say the site can suggest transactions; this page never will.",
      sign: "Your wallet asks you to sign a short text. That is free and cannot move money.",
      prepare:
        "This page turns your signature into a proof. That takes a few seconds, and the signature itself never leaves this page.",
      send: "Of yours, only the proof, your wallet address and the network named in that text are sent to them, encrypted.",
    } satisfies Record<SignerStage, string>,
    theyLearn:
      "They learn this wallet's address, so they can see its balance and history, and get a proof they can show to others.",
    keyPrivacy:
      "Nobody, them included, learns your wallet's public key from this proof. It stays private only until this wallet sends a transaction or gives a signature to another site or app.",
    continue: "Continue with my wallet",
    fileOnly: "Don't upload my proof. Give me a file to send myself.",
    noWallet: "I don't have my wallet on this device",
    expired:
      "This request has run out. If that seems wrong, the date on this device or theirs may be off. Ask for a new link.",
    future:
      "This request is dated in the future. The date on this device or theirs may be off. Ask for a new link.",
    computerTitle: "Open this link on a computer",
    useComputer:
      "This needs a computer: preparing the proof of wallet control takes more than a phone or tablet can do. Copy this link and open it in a browser on a computer that has your wallet.",
    reachTitle: "Open this link where your wallet is",
    reachComputer:
      "Is your wallet in another browser or on another computer? Copy this link and open it in a browser on a computer that has your wallet.",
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
      `Almost done: send the file to ${name} the way you got the request.`,
    handoffHint:
      "Send the file in the chat or email where you got their request. Nothing else is needed, and you can close this page afterwards.",
    disconnected: "We disconnected this page from your wallet.",
    scamWarning:
      "Anyone who now asks you to sign something else or type your recovery phrase is a scammer.",
    sendReply: "Send the file",
    downloadReply: "Download the file",
    disconnectManually: "You can disconnect this site in your wallet's settings.",
    lateReply: "The request ran out while you were signing. Ask for a new link.",
    preparingProof: "Preparing your proof of wallet control. This takes a few seconds.",
    proofFailed:
      "This browser could not prepare your proof. Try again in an up-to-date desktop browser, or let them know.",
    lateDelivery: "The request ran out before your proof arrived. Ask for a new link.",
    doneTitle: (name: string) => `Done. Your proof of wallet control is on its way to ${name}.`,
    doneNoteTitle: (name: string) => `Done. Your note is on its way to ${name}.`,
    doneProof: (name: string) => `${name} will be able to see that you control this wallet:`,
    doneNote: (name: string) => `${name} will receive your note. It contains no address.`,
  },
} as const;
