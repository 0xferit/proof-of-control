import { HEX_PREFIX, isLocalSite, type Site, SOURCE_REPOSITORY } from "../protocol";
import { copy } from "./copy";

export type Child = Node | string | false | null | undefined;

export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const CHECK_PATH_UNITS = "1";
const COPIED_FEEDBACK_MS = 2000;

/** Builds an element with attributes and children. Text is only ever added as text nodes. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value);
  }
  for (const child of children) {
    if (child !== false && child !== null && child !== undefined) {
      node.append(child);
    }
  }
  return node;
}

/** A button that runs `onClick` and can be switched off while work is in flight. */
export function button(
  label: string,
  onClick: () => void,
  attributes: Record<string, string> = {},
): HTMLButtonElement {
  const node = el("button", { type: "button", ...attributes }, label);
  node.addEventListener("click", onClick);
  return node;
}

/** The site the page is served from, which the signed text names. */
export function siteOfPage(): Site {
  return { host: location.host, origin: location.origin };
}

function howItWorks(): HTMLDialogElement {
  const dialog = el("dialog", { class: "how", "data-testid": "how" });
  dialog.append(
    el(
      "header",
      {},
      el("h2", {}, copy.how.title),
      button(copy.how.close, () => dialog.close(), { class: "secondary" }),
    ),
    el("p", {}, copy.how.lead),
    el(
      "ol",
      {},
      ...copy.how
        .steps(isLocalSite(siteOfPage()))
        .map((step) => el("li", {}, el("strong", {}, step.name), el("p", {}, step.detail))),
    ),
    el("p", {}, copy.how.limits),
    el("a", { href: SOURCE_REPOSITORY, rel: "noreferrer" }, copy.how.source),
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

/** The stages of a flow in their order. */
export function stageNames<Stage extends string>(labels: Record<Stage, string>): Stage[] {
  return Object.keys(labels) as Stage[];
}

/**
 * The stages of a flow as a numbered list, in the order `labels` lists them. Stages before
 * `current` are marked done and `current` is the current step; null means all are done.
 */
export function stages<Stage extends string>(
  labels: Record<Stage, string>,
  current: Stage | null,
): HTMLOListElement {
  const names = stageNames(labels);
  const currentIndex = current === null ? names.length : names.indexOf(current);
  return el(
    "ol",
    { class: "stages" },
    ...names.map((name, index) => {
      const label = labels[name];
      const state: Record<string, string> =
        index < currentIndex
          ? { class: "done" }
          : index === currentIndex
            ? { "aria-current": "step" }
            : {};
      return el("li", state, label);
    }),
  );
}

/** A bar standing for a value that was not sent; it reads as "not sent" to a screen reader. */
export function redacted(): HTMLSpanElement {
  return el("span", { class: "redacted" }, copy.disclosure.notSent);
}

/**
 * The same items as they exist on the signer's computer and as `name` receives them, with a bar
 * over each one that is not sent. `inked` marks the bars for their draw-in animation.
 */
export function disclosure(name: string, inked: boolean): HTMLTableElement {
  return el(
    "table",
    { class: inked ? "disclosure inked" : "disclosure", "data-testid": "disclosure" },
    el(
      "thead",
      {},
      el(
        "tr",
        {},
        el("td", {}),
        el("th", { scope: "col" }, copy.disclosure.here),
        el("th", { scope: "col" }, copy.disclosure.there(name)),
      ),
    ),
    el(
      "tbody",
      {},
      ...copy.disclosure.rows.map((row) =>
        el(
          "tr",
          {},
          el("th", { scope: "row" }, row.item),
          el("td", {}, row.here),
          el("td", {}, row.there ?? redacted()),
        ),
      ),
    ),
  );
}

/** Two columns side by side on a wide screen, stacked in order on a narrow one. */
export function split(first: Child[], second: Child[]): HTMLDivElement {
  return el("div", { class: "split" }, el("div", {}, ...first), el("div", {}, ...second));
}

/** Writes text to the clipboard; resolves false when the browser refuses. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A button that copies `text` and briefly says so. */
export function copyButton(label: string, text: string): HTMLButtonElement {
  const node = el("button", { type: "button", class: "secondary" }, label);
  node.addEventListener("click", async () => {
    const copied = await copyToClipboard(text);
    node.textContent = copied ? copy.copied : copy.copyFailed;
    setTimeout(() => {
      node.textContent = label;
    }, COPIED_FEEDBACK_MS);
  });
  return node;
}

/** A labelled text field. Returns the wrapper and the input. */
export function field(
  label: string,
  id: string,
  hint: string,
  attributes: Record<string, string> = {},
): { wrapper: HTMLDivElement; input: HTMLInputElement; problem: HTMLParagraphElement } {
  const input = el("input", {
    id,
    type: "text",
    autocomplete: "off",
    spellcheck: "false",
    ...attributes,
  });
  const problem = el("p", { class: "problem", role: "alert" });
  const wrapper = el(
    "div",
    { class: "field" },
    el("label", { for: id }, label),
    el("p", { class: "hint" }, hint),
    input,
    problem,
  );
  return { wrapper, input, problem };
}

/** A small round check mark drawn as SVG. */
export function checkIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "check");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NAMESPACE, "path");
  path.setAttribute("d", "M5 13l4 4L19 7");
  path.setAttribute("pathLength", CHECK_PATH_UNITS);
  svg.style.setProperty("--whole-path", CHECK_PATH_UNITS);
  svg.append(path);
  return svg;
}

const ADDRESS_GROUP_SIZE = 4;
const ADDRESS_PREFIX_LENGTH = HEX_PREFIX.length;

/** An address in groups of four characters, with differing characters marked when given. */
export function addressBlock(
  address: string,
  differingIndexes: readonly number[] = [],
): HTMLElement {
  const marked = new Set(differingIndexes);
  const block = el("span", { class: "address", "data-address": address });
  for (let start = ADDRESS_PREFIX_LENGTH; start < address.length; start += ADDRESS_GROUP_SIZE) {
    const group = el("span", { class: "group" });
    const first = start === ADDRESS_PREFIX_LENGTH;
    for (let index = first ? 0 : start; index < start + ADDRESS_GROUP_SIZE; index += 1) {
      const character = address.charAt(index);
      group.append(marked.has(index) ? el("span", { class: "diff" }, character) : character);
    }
    block.append(group, " ");
  }
  return block;
}
