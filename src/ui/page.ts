import { isLocalSite, SOURCE_REPOSITORY } from "../protocol";
import { copy } from "./copy";
import { button, type Child, el, siteOfPage } from "./dom";
import { howDiagram } from "./how-diagram";

function howItWorks(): HTMLDialogElement {
  const steps = copy.how.steps(isLocalSite(siteOfPage()));
  const dialog = el("dialog", { class: "how", "data-testid": "how" });
  dialog.append(
    el(
      "header",
      {},
      el("h2", {}, copy.how.title),
      button(copy.how.close, () => dialog.close(), { class: "secondary" }),
    ),
    el("p", {}, copy.how.lead),
    el("figure", { "aria-hidden": "true" }, howDiagram(steps)),
    el(
      "p",
      {},
      copy.how.limits,
      " ",
      el("a", { href: SOURCE_REPOSITORY, rel: "noreferrer" }, copy.how.source),
    ),
    el(
      "details",
      {},
      el("summary", {}, copy.how.details),
      el(
        "ol",
        {},
        ...steps.map((step) => el("li", {}, el("strong", {}, step.name), el("p", {}, step.detail))),
      ),
    ),
  );
  return dialog;
}

/** Replaces the page content with the shared header and the given children. */
export function showPage(root: HTMLElement, ...children: Child[]): void {
  const how = howItWorks();
  root.replaceChildren(
    el(
      "main",
      { class: "page" },
      el(
        "p",
        { class: "brand" },
        copy.brand,
        button(copy.how.open, () => how.showModal(), { class: "link", "data-testid": "how-open" }),
      ),
      ...children,
      how,
    ),
  );
}
