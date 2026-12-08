import { copy } from "./copy";
import { el } from "./dom";
import { showPage } from "./page";
import { showProverPage } from "./prover";
import { ROUTES } from "./routes";
import { showCreatePage, showRequestPage } from "./verifier";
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
      void showProverPage(root);
      break;
    default:
      showCreatePage(root);
  }
}

route(document.body);
window.addEventListener("popstate", () => route(document.body));
