import { showAnswerPage } from "./answer";
import { copy } from "./copy";
import { el, showPage } from "./dom";
import { showCreatePage, showRequestPage } from "./requester";
import { ROUTES } from "./routes";
import { showSignerPage } from "./signer";
import "./style.css";

const TRAILING_SLASHES = /\/+$/;

function browserIsSupported(): boolean {
  return (
    typeof crypto !== "undefined" &&
    typeof crypto.subtle !== "undefined" &&
    typeof BigInt === "function"
  );
}

function route(root: HTMLElement): void {
  if (!browserIsSupported()) {
    showPage(root, el("p", { role: "alert" }, copy.tooOld));
    return;
  }
  const path = location.pathname.replace(TRAILING_SLASHES, "") || ROUTES.create;
  switch (path) {
    case ROUTES.request:
      void showRequestPage(root);
      break;
    case ROUTES.sign:
      showSignerPage(root);
      break;
    case ROUTES.answer:
      void showAnswerPage(root);
      break;
    default:
      showCreatePage(root);
  }
}

route(document.body);
window.addEventListener("popstate", () => route(document.body));
