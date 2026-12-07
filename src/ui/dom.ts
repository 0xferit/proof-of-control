import { HEX_PREFIX } from "../protocol";
import { copy } from "./copy";

export type Child = Node | string | false | null | undefined;

export const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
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

/** Replaces the page content with the shared header and the given children. */
export function showPage(root: HTMLElement, ...children: Child[]): void {
  root.replaceChildren(
    el("main", { class: "page" }, el("p", { class: "brand" }, copy.brand), ...children),
  );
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
