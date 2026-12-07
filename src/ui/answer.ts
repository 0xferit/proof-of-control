import { decodeLink, extractCode, toHex } from "../protocol";
import { copy } from "./copy";
import { button, el, showPage } from "./dom";
import { judgeAnswerLink, renderVerdict, showCreatePage } from "./requester";
import { ROUTES, withFragment } from "./routes";
import { loadRequest, saveVerdict } from "./store";

/** The page behind a sealed answer link: judges it when this device holds the request. */
export async function showAnswerPage(root: HTMLElement): Promise<void> {
  const code = extractCode(location.hash);
  const link = code === null ? null : decodeLink(code);
  if (code === null || link === null || !link.ok || link.value.type !== "answer") {
    showPage(root, el("p", { role: "alert" }, copy.link.damaged));
    return;
  }
  const idHex = toHex(link.value.requestId);
  const request = loadRequest(idHex);
  if (request === null) {
    showPage(
      root,
      el("p", { role: "alert", "data-testid": "open-elsewhere" }, copy.link.openElsewhere),
      button(copy.waiting.makeOwn, () => {
        history.pushState(null, "", ROUTES.create);
        showCreatePage(root);
      }),
    );
    return;
  }
  const { challenge, secret } = request;
  const judged = await judgeAnswerLink(code, challenge, secret);
  if ("message" in judged) {
    showPage(root, el("p", { role: "alert" }, judged.message));
    return;
  }
  saveVerdict(idHex, judged.verdict);
  showPage(
    root,
    renderVerdict(judged.verdict, challenge),
    button(
      copy.waiting.title,
      () => {
        history.pushState(null, "", withFragment(ROUTES.request, idHex));
        window.dispatchEvent(new PopStateEvent("popstate"));
      },
      { class: "secondary" },
    ),
  );
}
