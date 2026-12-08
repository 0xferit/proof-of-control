import { copy, type HowStep } from "./copy";
import { svg } from "./dom";

type Person = HowStep["by"];
type Sent = NonNullable<HowStep["sends"]>;
type Numbered = HowStep & { number: number };

const WIDTH = 420;
const BAND_RADIUS = 12;
const BAND_PADDING = 16;
const TITLE_Y = 26;
const SCENE_Y = 74;
const CAPTION_Y = 112;
const LINE_GAP = 15;
const TEXT_DROP = 4;
const MARKER_RADIUS = 9;
const MARKER_OFFSET = { x: -44, y: -22 };
const ROAD_HEIGHT = 128;
const ROAD_CAPTION_GAP = 30;
const CHEST_ALONG_ROAD = 0.36;
const ARROW_LENGTH = 9;
const ARROW_HALF_WIDTH = 4.5;
const STAYS_HEIGHT = 30;

const KEY = "M-6 0a8 8 0 1 1-16 0a8 8 0 0 1 16 0zh28m-6 0v8m-8-8v6";
const WALLET = {
  body: { x: -30, y: -13, width: 38, height: 27, rx: 5 },
  flap: "M8 -4h-9a4.5 4.5 0 0 0 0 9h9",
  pen: "M8 12c3-9 6 9 9 0s5-8 8 0 5 5 7-3",
};
const SIGNATURE = "M-42 3c3-13 6 13 9 0s6-12 9 0 6 11 9 0 5-6 8-3";
const STRIKE = { x: -36, y: -3, width: 22, height: 6, rx: 1.5 };
const BECOMES = "M-2 0h10m-4-4l4 4-4 4";
const SHEET = {
  page: { x: -10, y: -14, width: 20, height: 28, rx: 2 },
  lines: "M-6 -7h12M-6 -1h12M-6 5h7",
  check: "M-5 1l4 4 7-9",
};
const CHEST_HINGE = { x: -20, y: -2 };
const CHEST = {
  body: { ...CHEST_HINGE, width: 40, height: 19, rx: 2.5 },
  lid: `M${CHEST_HINGE.x} ${CHEST_HINGE.y}v-5a9 9 0 0 1 9-9h22a9 9 0 0 1 9 9v5z`,
  raised: `rotate(-32 ${CHEST_HINGE.x} ${CHEST_HINGE.y})`,
  padlock: { x: -3.5, y: -6, width: 7, height: 8, rx: 1.5 },
};
const SHEET_IN_CHEST = { x: 0, y: -14 };
const SHEET_BESIDE = { x: 16, y: 0 };

function at(x: number, y: number, ...shapes: SVGElement[]): SVGElement {
  return svg("g", { transform: `translate(${x} ${y})` }, ...shapes);
}

function sheet(checked: boolean): SVGElement[] {
  return [
    svg("rect", { ...SHEET.page, class: "sheet" }),
    checked
      ? svg("path", { d: SHEET.check, class: "check-mark" })
      : svg("path", { d: SHEET.lines, class: "ink" }),
  ];
}

function chestLid(open: boolean): SVGElement {
  return svg("path", { d: CHEST.lid, class: "wood", ...(open ? { transform: CHEST.raised } : {}) });
}

function chestBody(): SVGElement {
  return svg("rect", { ...CHEST.body, class: "wood" });
}

function travellingChest(state: Sent["chest"]): SVGElement[] {
  return state === "open"
    ? [chestLid(true), chestBody()]
    : [chestLid(false), chestBody(), svg("rect", { ...CHEST.padlock, class: "padlock" })];
}

const SCENES: Record<HowStep["scene"], () => SVGElement[]> = {
  key: () => [svg("path", { d: KEY, class: "key" })],
  sign: () => [
    svg("rect", { ...WALLET.body, class: "leather" }),
    svg("path", { d: WALLET.flap, class: "leather" }),
    svg("path", { d: WALLET.pen, class: "ink" }),
  ],
  prove: () => [
    svg("path", { d: SIGNATURE, class: "ink" }),
    svg("rect", { ...STRIKE, class: "strike" }),
    svg("path", { d: BECOMES, class: "ink" }),
    at(SHEET_BESIDE.x + SHEET.page.width / 2, SHEET_BESIDE.y, ...sheet(false)),
  ],
  pack: () => [
    chestLid(true),
    at(SHEET_IN_CHEST.x, SHEET_IN_CHEST.y, ...sheet(false)),
    chestBody(),
  ],
  open: () => [chestLid(true), at(SHEET_IN_CHEST.x, SHEET_IN_CHEST.y, ...sheet(true)), chestBody()],
};

function lines(x: number, y: number, anchor: string, texts: readonly string[]): SVGElement[] {
  return texts.map((text, index) =>
    svg("text", { x, y: y + index * LINE_GAP, "text-anchor": anchor }, text),
  );
}

function band(person: Person, top: number, height: number): SVGElement[] {
  const { name, role } = copy.how.people[person];
  return [
    svg("rect", { x: 0, y: top, width: WIDTH, height, rx: BAND_RADIUS, class: "band" }),
    svg("text", { x: BAND_PADDING, y: top + TITLE_Y, class: "name" }, name),
    svg("text", { x: WIDTH - BAND_PADDING, y: top + TITLE_Y, "text-anchor": "end" }, role),
  ];
}

function scene(step: Numbered, x: number, top: number): SVGElement[] {
  const marker = { x: x + MARKER_OFFSET.x, y: top + SCENE_Y + MARKER_OFFSET.y };
  return [
    at(x, top + SCENE_Y, ...SCENES[step.scene]()),
    svg("circle", { cx: marker.x, cy: marker.y, r: MARKER_RADIUS, class: "marker" }),
    svg(
      "text",
      { x: marker.x, y: marker.y + TEXT_DROP, "text-anchor": "middle", class: "number" },
      String(step.number),
    ),
    ...lines(x, top + CAPTION_Y, "middle", step.sketch),
  ];
}

function road(x: number, from: number, to: number, sent: Sent): SVGElement[] {
  const chestY = from + (to - from) * CHEST_ALONG_ROAD;
  const back = Math.sign(from - to) * ARROW_LENGTH;
  const inward = Math.sign(WIDTH / 2 - x);
  return [
    svg("line", { x1: x, y1: from, x2: x, y2: to, class: "flow" }),
    svg("path", {
      d: `M${x} ${to}l${-ARROW_HALF_WIDTH} ${back}h${2 * ARROW_HALF_WIDTH}z`,
      class: "flow-head",
    }),
    at(x, chestY, svg("g", { class: `trip ${sent.chest}` }, ...travellingChest(sent.chest))),
    ...lines(
      x + inward * ROAD_CAPTION_GAP,
      chestY - ((sent.how.length - 1) * LINE_GAP) / 2 + TEXT_DROP,
      inward > 0 ? "start" : "end",
      sent.how,
    ),
  ];
}

/**
 * The exchange as a sheet of drawn steps: the verifier's side above the prover's, each step a
 * small scene, and the chest travelling between them. Each side's steps sit side by side, so
 * the open chest leaves under the verifier's first step and the locked one arrives under the
 * next. The detailed list gives the full account, so the picture is hidden from screen readers.
 */
export function howDiagram(steps: readonly HowStep[]): SVGSVGElement {
  const numbered: Numbered[] = steps.map((step, index) => ({ ...step, number: index + 1 }));
  const stepsOf = (person: Person) => numbered.filter((step) => step.by === person);
  const columnX = (step: Numbered) => {
    const beside = stepsOf(step.by);
    return (WIDTH * (beside.indexOf(step) + 1 / 2)) / beside.length;
  };
  const captionLines = Math.max(0, ...numbered.map((step) => step.sketch.length));
  const bandHeight = CAPTION_Y + captionLines * LINE_GAP;
  const proverTop = bandHeight + ROAD_HEIGHT;
  const staysTop = proverTop + bandHeight;
  const height = staysTop + STAYS_HEIGHT + BAND_PADDING;
  const bandTop: Record<Person, number> = { requester: 0, signer: proverTop };

  const roads = numbered.flatMap((step, index) => {
    if (!step.sends) {
      return [];
    }
    const atVerifier =
      step.by === "requester"
        ? step
        : numbered.slice(index).find((later) => later.by === "requester");
    const x = atVerifier ? columnX(atVerifier) : WIDTH / 2;
    return step.by === "requester"
      ? road(x, bandHeight, proverTop, step.sends)
      : road(x, proverTop, bandHeight, step.sends);
  });

  return svg(
    "svg",
    { viewBox: `0 0 ${WIDTH} ${height}`, class: "how-diagram" },
    ...band("requester", bandTop.requester, bandHeight),
    ...band("signer", bandTop.signer, height - bandTop.signer),
    ...roads,
    ...numbered.flatMap((step) => scene(step, columnX(step), bandTop[step.by])),
    svg("rect", {
      x: BAND_PADDING,
      y: staysTop,
      width: WIDTH - 2 * BAND_PADDING,
      height: STAYS_HEIGHT,
      rx: BAND_RADIUS,
      class: "stays",
    }),
    svg(
      "text",
      { x: WIDTH / 2, y: staysTop + STAYS_HEIGHT / 2 + TEXT_DROP, "text-anchor": "middle" },
      copy.how.stays,
    ),
  );
}
