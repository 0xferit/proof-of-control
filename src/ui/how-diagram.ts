import { copy, type HowStep } from "./copy";
import { svg } from "./dom";

type Lane = HowStep["by"];
type Sent = NonNullable<HowStep["sends"]>;

const WIDTH = 360;
const LANE_X: Record<Lane, number> = { requester: 50, signer: 310 };
const TITLE_Y = 22;
const FIRST_ROW_Y = 62;
const ROW_GAP = 52;
const MARKER_RADIUS = 11;
const LABEL_GAP = 18;
const TEXT_DROP = 4;
const LINE_GAP = 16;
const ARROW_LENGTH = 9;
const ARROW_HALF_WIDTH = 4.5;
const CARRIER_WIDTH = 96;
const CARRIER_HEIGHT = 28;
const MIDDLE_X = (LANE_X.requester + LANE_X.signer) / 2;

const rowY = (row: number) => FIRST_ROW_Y + row * ROW_GAP;
const other = (lane: Lane): Lane => (lane === "requester" ? "signer" : "requester");

function middleText(y: number, text: string, attributes: Record<string, string> = {}) {
  return svg("text", { x: MIDDLE_X, y, "text-anchor": "middle", ...attributes }, text);
}

function marker(lane: Lane, y: number, number: number, sketch: readonly string[]): SVGElement[] {
  const towardsOther = Math.sign(LANE_X[other(lane)] - LANE_X[lane]);
  return [
    svg("circle", { cx: LANE_X[lane], cy: y, r: MARKER_RADIUS, class: "marker" }),
    svg(
      "text",
      { x: LANE_X[lane], y: y + TEXT_DROP, "text-anchor": "middle", class: "number" },
      String(number),
    ),
    ...sketch.map((line, index) =>
      svg(
        "text",
        {
          x: LANE_X[lane] + towardsOther * LABEL_GAP,
          y: y + TEXT_DROP + index * LINE_GAP,
          "text-anchor": towardsOther > 0 ? "start" : "end",
          ...(index === 0 ? {} : { class: "aside" }),
        },
        line,
      ),
    ),
  ];
}

function transfer(from: Lane, y: number, sent: Sent): SVGElement[] {
  const start = LANE_X[from];
  const end = LANE_X[other(from)];
  const back = Math.sign(start - end) * ARROW_LENGTH;
  const arrow = [
    svg("line", { x1: start, y1: y, x2: end, y2: y, class: "flow" }),
    svg("path", {
      d: `M${end} ${y}l${back} ${-ARROW_HALF_WIDTH}v${2 * ARROW_HALF_WIDTH}z`,
      class: "flow-head",
    }),
  ];
  if ("caption" in sent) {
    return [...arrow, middleText(y - LINE_GAP / 2, sent.caption)];
  }
  return [
    ...arrow,
    svg("rect", {
      x: MIDDLE_X - CARRIER_WIDTH / 2,
      y: y - CARRIER_HEIGHT / 2,
      width: CARRIER_WIDTH,
      height: CARRIER_HEIGHT,
      rx: CARRIER_HEIGHT / 2,
      class: "carrier",
    }),
    middleText(y + TEXT_DROP, sent.through, { class: "lane" }),
    middleText(y + CARRIER_HEIGHT / 2 + LINE_GAP, sent.note, { class: "aside" }),
  ];
}

/**
 * The steps as two lanes, one per person, with an arrow for what each step sends across. A
 * marker carries its step's number in the list, which says everything the picture does, so the
 * picture is hidden from screen readers.
 */
export function howDiagram(steps: readonly HowStep[]): SVGSVGElement {
  let rows = 0;
  const drawn = steps.flatMap((step, index) => {
    const parts = marker(step.by, rowY(rows), index + 1, step.sketch);
    rows += 1;
    if (step.sends) {
      parts.push(...transfer(step.by, rowY(rows), step.sends));
      rows += 1;
    }
    return parts;
  });
  const height = rowY(rows - 1) + MARKER_RADIUS + LINE_GAP;
  const lanes = (Object.keys(LANE_X) as Lane[]).flatMap((lane) => [
    svg("line", { x1: LANE_X[lane], y1: FIRST_ROW_Y, x2: LANE_X[lane], y2: height, class: "rail" }),
    svg(
      "text",
      { x: LANE_X[lane], y: TITLE_Y, "text-anchor": "middle", class: "lane" },
      copy.how.lanes[lane],
    ),
  ]);
  return svg(
    "svg",
    { viewBox: `0 0 ${WIDTH} ${height}`, class: "how-diagram", "aria-hidden": "true" },
    ...lanes,
    ...drawn,
  );
}
