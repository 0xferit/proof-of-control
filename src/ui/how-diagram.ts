import { copy, type HowStep } from "./copy";
import { svg } from "./dom";

type Person = HowStep["by"];
type Sent = NonNullable<HowStep["sends"]>;
type Numbered = HowStep & { number: number };

const WIDTH = 360;
const PANEL_RADIUS = 10;
const PANEL_PADDING = 14;
const TITLE_Y = 22;
const FIRST_MARKER_Y = 50;
const MARKER_RADIUS = 11;
const TEXT_DROP = 4;
const LINE_GAP = 16;
const ROW_GAP = 30;
const LABEL_GAP = 20;
const TRAVEL_HEIGHT = 108;
const PACKAGE_WIDTH = 164;
const PACKAGE_HEIGHT = 44;
const ARROW_LENGTH = 9;
const ARROW_HALF_WIDTH = 4.5;
const GLYPH_INSET = 12;
const STAYS_HEIGHT = 28;
const KEY_GLYPH = "M8 5a4 4 0 1 1-8 0a4 4 0 0 1 8 0zh11m-3 0v4m-4-4v3";
const KEY_GLYPH_HEIGHT = 10;
const LOCK_GLYPH = "M1 6h10v8h-10zM3 6V4a3 3 0 0 1 6 0v2";
const LOCK_GLYPH_HEIGHT = 14;

function glyph(x: number, middleY: number, height: number, ...shapes: SVGElement[]): SVGElement {
  return svg(
    "g",
    { transform: `translate(${x} ${middleY - height / 2})`, class: "glyph" },
    ...shapes,
  );
}

function keyGlyph(x: number, middleY: number): SVGElement {
  return glyph(x, middleY, KEY_GLYPH_HEIGHT, svg("path", { d: KEY_GLYPH }));
}

function lockGlyph(x: number, middleY: number): SVGElement {
  return glyph(x, middleY, LOCK_GLYPH_HEIGHT, svg("path", { d: LOCK_GLYPH }));
}

function marker(x: number, y: number, number: number): SVGElement[] {
  return [
    svg("circle", { cx: x, cy: y, r: MARKER_RADIUS, class: "marker" }),
    svg("text", { x, y: y + TEXT_DROP, "text-anchor": "middle", class: "number" }, String(number)),
  ];
}

function lines(x: number, y: number, anchor: string, texts: readonly string[]): SVGElement[] {
  return texts.map((text, index) =>
    svg("text", { x, y: y + TEXT_DROP + index * LINE_GAP, "text-anchor": anchor }, text),
  );
}

function panel(person: Person, top: number, height: number): SVGElement[] {
  const { name, role } = copy.how.people[person];
  return [
    svg("rect", { x: 0, y: top, width: WIDTH, height, rx: PANEL_RADIUS, class: "panel" }),
    svg("text", { x: PANEL_PADDING, y: top + TITLE_Y, class: "name" }, name),
    svg("text", { x: WIDTH - PANEL_PADDING, y: top + TITLE_Y, "text-anchor": "end" }, role),
  ];
}

function travel(x: number, from: number, to: number, sent: Sent): SVGElement[] {
  const middle = (from + to) / 2;
  const back = Math.sign(from - to) * ARROW_LENGTH;
  const left = x - PACKAGE_WIDTH / 2;
  return [
    svg("line", { x1: x, y1: from, x2: x, y2: to, class: "flow" }),
    svg("path", {
      d: `M${x} ${to}l${-ARROW_HALF_WIDTH} ${back}h${2 * ARROW_HALF_WIDTH}z`,
      class: "flow-head",
    }),
    svg("rect", {
      x: left,
      y: middle - PACKAGE_HEIGHT / 2,
      width: PACKAGE_WIDTH,
      height: PACKAGE_HEIGHT,
      rx: PANEL_RADIUS,
      class: "package",
    }),
    ...(sent.locked ? [lockGlyph(left + GLYPH_INSET, middle - LINE_GAP / 2)] : []),
    svg(
      "text",
      { x, y: middle - LINE_GAP / 2 + TEXT_DROP, "text-anchor": "middle", class: "name" },
      sent.what,
    ),
    svg(
      "text",
      { x, y: middle + LINE_GAP / 2 + TEXT_DROP, "text-anchor": "middle", class: "small" },
      sent.how,
    ),
  ];
}

/**
 * The exchange as two boxes, the requester's side above the signer's, with what travels between
 * them drawn as packages. The requester's steps sit side by side, so the link leaves under the
 * first and the reply arrives under the next. The list beside the picture gives the full
 * account, so the picture is hidden from screen readers.
 */
export function howDiagram(steps: readonly HowStep[]): SVGSVGElement {
  const numbered: Numbered[] = steps.map((step, index) => ({ ...step, number: index + 1 }));
  const requesterSteps = numbered.filter((step) => step.by === "requester");
  const signerSteps = numbered.filter((step) => step.by === "signer");
  const columnX = (step: Numbered) =>
    (WIDTH * (requesterSteps.indexOf(step) + 1 / 2)) / requesterSteps.length;

  const tallestSketch = Math.max(0, ...requesterSteps.map((step) => step.sketch.length));
  const requesterHeight = FIRST_MARKER_Y + MARKER_RADIUS + tallestSketch * LINE_GAP + PANEL_PADDING;
  const signerTop = requesterHeight + TRAVEL_HEIGHT;
  const signerRowY = (row: number) => signerTop + FIRST_MARKER_Y + row * ROW_GAP;
  const staysTop = signerRowY(signerSteps.length - 1) + MARKER_RADIUS + PANEL_PADDING;
  const height = staysTop + STAYS_HEIGHT + PANEL_PADDING;

  const travels = numbered.flatMap((step, index) => {
    if (!step.sends) {
      return [];
    }
    const atRequester =
      step.by === "requester"
        ? step
        : (numbered.slice(index).find((later) => later.by === "requester") ?? requesterSteps[0]);
    const x = atRequester ? columnX(atRequester) : WIDTH / 2;
    return step.by === "requester"
      ? travel(x, requesterHeight, signerTop, step.sends)
      : travel(x, signerTop, requesterHeight, step.sends);
  });

  return svg(
    "svg",
    { viewBox: `0 0 ${WIDTH} ${height}`, class: "how-diagram", "aria-hidden": "true" },
    ...panel("requester", 0, requesterHeight),
    ...panel("signer", signerTop, height - signerTop),
    ...travels,
    ...requesterSteps.flatMap((step) => [
      ...marker(columnX(step), FIRST_MARKER_Y, step.number),
      ...(step.key ? [keyGlyph(columnX(step) + LABEL_GAP, FIRST_MARKER_Y)] : []),
      ...lines(columnX(step), FIRST_MARKER_Y + MARKER_RADIUS + LINE_GAP, "middle", step.sketch),
    ]),
    ...signerSteps.flatMap((step, row) => {
      const y = signerRowY(row);
      const x = PANEL_PADDING + MARKER_RADIUS;
      return [...marker(x, y, step.number), ...lines(x + LABEL_GAP, y, "start", step.sketch)];
    }),
    svg("rect", {
      x: PANEL_PADDING,
      y: staysTop,
      width: WIDTH - 2 * PANEL_PADDING,
      height: STAYS_HEIGHT,
      rx: PANEL_RADIUS,
      class: "stays",
    }),
    svg(
      "text",
      {
        x: WIDTH / 2,
        y: staysTop + STAYS_HEIGHT / 2 + TEXT_DROP,
        "text-anchor": "middle",
        class: "small",
      },
      copy.how.stays,
    ),
  );
}
