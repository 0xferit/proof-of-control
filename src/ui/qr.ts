import { fail, ok, type Result } from "../protocol";
import { SVG_NAMESPACE } from "./dom";

/*
 * QR Code model 2 encoder, byte mode, error correction level M, versions 1 to 20.
 * Follows ISO/IEC 18004:2015 (https://www.iso.org/standard/62021.html); tables are the level M rows of its capacity and alignment tables.
 * Penalty rules and the zigzag placement follow https://www.nayuki.io/page/creating-a-qr-code-step-by-step
 */

type Matrix = boolean[][];

/** Per version: EC codewords per block, then [block count, data codewords per block] groups. */
const BLOCK_TABLE: { ecPerBlock: number; groups: [number, number][]; alignment: number[] }[] = [
  { ecPerBlock: 10, groups: [[1, 16]], alignment: [] },
  { ecPerBlock: 16, groups: [[1, 28]], alignment: [6, 18] },
  { ecPerBlock: 26, groups: [[1, 44]], alignment: [6, 22] },
  { ecPerBlock: 18, groups: [[2, 32]], alignment: [6, 26] },
  { ecPerBlock: 24, groups: [[2, 43]], alignment: [6, 30] },
  { ecPerBlock: 16, groups: [[4, 27]], alignment: [6, 34] },
  { ecPerBlock: 18, groups: [[4, 31]], alignment: [6, 22, 38] },
  {
    ecPerBlock: 22,
    groups: [
      [2, 38],
      [2, 39],
    ],
    alignment: [6, 24, 42],
  },
  {
    ecPerBlock: 22,
    groups: [
      [3, 36],
      [2, 37],
    ],
    alignment: [6, 26, 46],
  },
  {
    ecPerBlock: 26,
    groups: [
      [4, 43],
      [1, 44],
    ],
    alignment: [6, 28, 50],
  },
  {
    ecPerBlock: 30,
    groups: [
      [1, 50],
      [4, 51],
    ],
    alignment: [6, 30, 54],
  },
  {
    ecPerBlock: 22,
    groups: [
      [6, 36],
      [2, 37],
    ],
    alignment: [6, 32, 58],
  },
  {
    ecPerBlock: 22,
    groups: [
      [8, 37],
      [1, 38],
    ],
    alignment: [6, 34, 62],
  },
  {
    ecPerBlock: 24,
    groups: [
      [4, 40],
      [5, 41],
    ],
    alignment: [6, 26, 46, 66],
  },
  {
    ecPerBlock: 24,
    groups: [
      [5, 41],
      [5, 42],
    ],
    alignment: [6, 26, 48, 70],
  },
  {
    ecPerBlock: 28,
    groups: [
      [7, 45],
      [3, 46],
    ],
    alignment: [6, 26, 50, 74],
  },
  {
    ecPerBlock: 28,
    groups: [
      [10, 46],
      [1, 47],
    ],
    alignment: [6, 30, 54, 78],
  },
  {
    ecPerBlock: 26,
    groups: [
      [9, 43],
      [4, 44],
    ],
    alignment: [6, 30, 56, 82],
  },
  {
    ecPerBlock: 26,
    groups: [
      [3, 44],
      [11, 45],
    ],
    alignment: [6, 30, 58, 86],
  },
  {
    ecPerBlock: 26,
    groups: [
      [3, 41],
      [13, 42],
    ],
    alignment: [6, 34, 62, 90],
  },
];

const BITS_PER_BYTE = 8;
const LAST_BIT_OF_BYTE = BITS_PER_BYTE - 1;
const MODE_BYTE = 0b0100;
const MODE_BITS = 4;
const TERMINATOR_BITS = 4;
const COUNT_BITS_SMALL = 8;
const COUNT_BITS_LARGE = 16;
const FIRST_LARGE_COUNT_VERSION = 10;
const FIRST_VERSION_WITH_VERSION_INFO = 7;
const PAD_BYTES = [0xec, 0x11];
const GF_POLYNOMIAL = 0x11d;
const GF_GENERATOR = 2;
const FORMAT_GENERATOR = 0x537;
const FORMAT_MASK = 0x5412;
const FORMAT_LEVEL_M = 0;
const MASK_FIELD_BITS = 3;
const MASK_COUNT = 1 << MASK_FIELD_BITS;
const MASK_PERIOD = 3;
const MASK_ROW_PERIOD = 2;
const FORMAT_REMAINDER_BITS = 10;
const EC_LEVEL_BITS = 2;
const FORMAT_BITS = EC_LEVEL_BITS + MASK_FIELD_BITS + FORMAT_REMAINDER_BITS;
const VERSION_GENERATOR = 0x1f25;
const VERSION_REMAINDER_BITS = 12;
const VERSION_BITS = 18;
const VERSION_BLOCK_ROWS = 3;
const QUIET_ZONE = 4;
const BASE_SIZE = 17;
const MODULES_PER_VERSION = 4;
const TIMING_LINE = 6;
const FORMAT_LINE = 8;
const VERSION_BLOCK_OFFSET = FORMAT_LINE + VERSION_BLOCK_ROWS;
const FINDER_CENTER = 3;
const FINDER_RADIUS = 4;
const FINDER_RING = 2;
const ALIGNMENT_RADIUS = 2;
const ALIGNMENT_RING = 1;
const COLUMN_PAIR = 2;
const PENALTY_RUN_MIN = 5;
const PENALTY_RUN = 3;
const PENALTY_BLOCK = 3;
const PENALTY_FINDER = 40;
const PENALTY_BALANCE = 10;
const BALANCE_STEPS = 20;
const FINDER_LIKE_MARGIN = 4;
const PARITY_MODULUS = 2;
const FINDER_RATIO = [1, 1, 3, 1, 1];
const FINDER_CROSS_SECTION = FINDER_RATIO.flatMap((length, index) =>
  new Array<boolean>(length).fill(index % PARITY_MODULUS === 0),
);
const FINDER_LIKE_FORWARD = [
  ...new Array<boolean>(FINDER_LIKE_MARGIN).fill(false),
  ...FINDER_CROSS_SECTION,
];
const FINDER_LIKE = [FINDER_LIKE_FORWARD, [...FINDER_LIKE_FORWARD].reverse()];
const FINDER_LIKE_LENGTH = FINDER_LIKE_FORWARD.length;

const textEncoder = new TextEncoder();

function parityOf(value: number): number {
  return value % PARITY_MODULUS;
}

function isEven(value: number): boolean {
  return parityOf(value) === 0;
}

function dataCodewords(version: number): number {
  const row = BLOCK_TABLE[version - 1];
  return (row?.groups ?? []).reduce((total, [count, size]) => total + count * size, 0);
}

function countBitsOf(version: number): number {
  return version < FIRST_LARGE_COUNT_VERSION ? COUNT_BITS_SMALL : COUNT_BITS_LARGE;
}

function byteCapacity(version: number): number {
  const countBits = countBitsOf(version);
  return Math.floor(
    (dataCodewords(version) * BITS_PER_BYTE - MODE_BITS - countBits) / BITS_PER_BYTE,
  );
}

function multiply(x: number, y: number): number {
  let product = 0;
  for (let bit = LAST_BIT_OF_BYTE; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >>> LAST_BIT_OF_BYTE) * GF_POLYNOMIAL);
    product ^= ((y >>> bit) & 1) * x;
  }
  return product;
}

function reedSolomonDivisor(degree: number): number[] {
  const result = new Array<number>(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let round = 0; round < degree; round += 1) {
    for (let index = 0; index < degree; index += 1) {
      result[index] = multiply(result[index] ?? 0, root);
      if (index + 1 < degree) {
        result[index] = (result[index] ?? 0) ^ (result[index + 1] ?? 0);
      }
    }
    root = multiply(root, GF_GENERATOR);
  }
  return result;
}

function reedSolomonRemainder(data: number[], divisor: number[]): number[] {
  const result = new Array<number>(divisor.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ (result.shift() ?? 0);
    result.push(0);
    for (let index = 0; index < divisor.length; index += 1) {
      result[index] = (result[index] ?? 0) ^ multiply(divisor[index] ?? 0, factor);
    }
  }
  return result;
}

function dataBits(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number): void => {
    for (let bit = length - 1; bit >= 0; bit -= 1) {
      bits.push((value >>> bit) & 1);
    }
  };
  push(MODE_BYTE, MODE_BITS);
  push(bytes.length, countBitsOf(version));
  for (const byte of bytes) {
    push(byte, BITS_PER_BYTE);
  }
  const capacityBits = dataCodewords(version) * BITS_PER_BYTE;
  push(0, Math.min(TERMINATOR_BITS, capacityBits - bits.length));
  push(0, (BITS_PER_BYTE - (bits.length % BITS_PER_BYTE)) % BITS_PER_BYTE);
  for (let pad = 0; bits.length < capacityBits; pad += 1) {
    push(PAD_BYTES[pad % PAD_BYTES.length] ?? 0, BITS_PER_BYTE);
  }
  return bits;
}

function codewordsWithErrorCorrection(bytes: Uint8Array, version: number): number[] {
  const row = BLOCK_TABLE[version - 1];
  if (row === undefined) {
    throw new RangeError("unsupported QR version");
  }
  const bits = dataBits(bytes, version);
  const data = Array.from({ length: bits.length / BITS_PER_BYTE }, (_, index) =>
    bits
      .slice(index * BITS_PER_BYTE, (index + 1) * BITS_PER_BYTE)
      .reduce((byte, bit) => (byte << 1) | bit, 0),
  );
  const divisor = reedSolomonDivisor(row.ecPerBlock);
  const blocks: { data: number[]; ec: number[] }[] = [];
  let offset = 0;
  for (const [count, size] of row.groups) {
    for (let block = 0; block < count; block += 1) {
      const part = data.slice(offset, offset + size);
      offset += size;
      blocks.push({ data: part, ec: reedSolomonRemainder(part, divisor) });
    }
  }
  const longest = Math.max(...blocks.map((block) => block.data.length));
  const result: number[] = [];
  for (let index = 0; index < longest; index += 1) {
    for (const block of blocks) {
      if (index < block.data.length) {
        result.push(block.data[index] ?? 0);
      }
    }
  }
  for (let index = 0; index < row.ecPerBlock; index += 1) {
    for (const block of blocks) {
      result.push(block.ec[index] ?? 0);
    }
  }
  return result;
}

function bitAt(value: number, index: number): boolean {
  return ((value >>> index) & 1) !== 0;
}

const MASK_PREDICATES: ((x: number, y: number) => boolean)[] = [
  (x, y) => isEven(x + y),
  (_x, y) => isEven(y),
  (x) => x % MASK_PERIOD === 0,
  (x, y) => (x + y) % MASK_PERIOD === 0,
  (x, y) => isEven(Math.floor(x / MASK_PERIOD) + Math.floor(y / MASK_ROW_PERIOD)),
  (x, y) => parityOf(x * y) + ((x * y) % MASK_PERIOD) === 0,
  (x, y) => isEven(parityOf(x * y) + ((x * y) % MASK_PERIOD)),
  (x, y) => isEven(parityOf(x + y) + ((x * y) % MASK_PERIOD)),
];

function maskApplies(mask: number, x: number, y: number): boolean {
  return MASK_PREDICATES[mask]?.(x, y) ?? false;
}

type Canvas = { size: number; modules: Matrix; reserved: boolean[][] };

function drawFunction(canvas: Canvas, x: number, y: number, dark: boolean): void {
  const row = canvas.modules[y];
  const reservedRow = canvas.reserved[y];
  if (row !== undefined && reservedRow !== undefined && x >= 0 && x < canvas.size) {
    row[x] = dark;
    reservedRow[x] = true;
  }
}

function drawFormat(canvas: Canvas, mask: number): void {
  const { size } = canvas;
  const data = (FORMAT_LEVEL_M << MASK_FIELD_BITS) | mask;
  let remainder = data;
  for (let index = 0; index < FORMAT_REMAINDER_BITS; index += 1) {
    remainder = (remainder << 1) ^ ((remainder >>> (FORMAT_REMAINDER_BITS - 1)) * FORMAT_GENERATOR);
  }
  const bits = ((data << FORMAT_REMAINDER_BITS) | remainder) ^ FORMAT_MASK;
  const afterTiming = TIMING_LINE + 1;
  for (let index = 0; index < TIMING_LINE; index += 1) {
    drawFunction(canvas, FORMAT_LINE, index, bitAt(bits, index));
  }
  drawFunction(canvas, FORMAT_LINE, afterTiming, bitAt(bits, TIMING_LINE));
  drawFunction(canvas, FORMAT_LINE, FORMAT_LINE, bitAt(bits, afterTiming));
  drawFunction(canvas, afterTiming, FORMAT_LINE, bitAt(bits, FORMAT_LINE));
  for (let index = FORMAT_LINE + 1; index < FORMAT_BITS; index += 1) {
    drawFunction(canvas, FORMAT_BITS - 1 - index, FORMAT_LINE, bitAt(bits, index));
  }
  for (let index = 0; index < FORMAT_LINE; index += 1) {
    drawFunction(canvas, size - 1 - index, FORMAT_LINE, bitAt(bits, index));
  }
  for (let index = FORMAT_LINE; index < FORMAT_BITS; index += 1) {
    drawFunction(canvas, FORMAT_LINE, size - FORMAT_BITS + index, bitAt(bits, index));
  }
  drawFunction(canvas, FORMAT_LINE, size - FORMAT_LINE, true);
}

function drawVersion(canvas: Canvas, version: number): void {
  if (version < FIRST_VERSION_WITH_VERSION_INFO) {
    return;
  }
  let remainder = version;
  for (let index = 0; index < VERSION_REMAINDER_BITS; index += 1) {
    remainder =
      (remainder << 1) ^ ((remainder >>> (VERSION_REMAINDER_BITS - 1)) * VERSION_GENERATOR);
  }
  const bits = (version << VERSION_REMAINDER_BITS) | remainder;
  for (let index = 0; index < VERSION_BITS; index += 1) {
    const a = canvas.size - VERSION_BLOCK_OFFSET + (index % VERSION_BLOCK_ROWS);
    const b = Math.floor(index / VERSION_BLOCK_ROWS);
    drawFunction(canvas, a, b, bitAt(bits, index));
    drawFunction(canvas, b, a, bitAt(bits, index));
  }
}

function drawFinder(canvas: Canvas, centerX: number, centerY: number): void {
  for (let dy = -FINDER_RADIUS; dy <= FINDER_RADIUS; dy += 1) {
    for (let dx = -FINDER_RADIUS; dx <= FINDER_RADIUS; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      drawFunction(
        canvas,
        centerX + dx,
        centerY + dy,
        distance !== FINDER_RING && distance !== FINDER_RADIUS,
      );
    }
  }
}

function drawAlignment(canvas: Canvas, centerX: number, centerY: number): void {
  for (let dy = -ALIGNMENT_RADIUS; dy <= ALIGNMENT_RADIUS; dy += 1) {
    for (let dx = -ALIGNMENT_RADIUS; dx <= ALIGNMENT_RADIUS; dx += 1) {
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      drawFunction(canvas, centerX + dx, centerY + dy, distance !== ALIGNMENT_RING);
    }
  }
}

function drawFunctionPatterns(canvas: Canvas, version: number): void {
  const { size } = canvas;
  for (let index = 0; index < size; index += 1) {
    drawFunction(canvas, TIMING_LINE, index, isEven(index));
    drawFunction(canvas, index, TIMING_LINE, isEven(index));
  }
  drawFinder(canvas, FINDER_CENTER, FINDER_CENTER);
  drawFinder(canvas, size - 1 - FINDER_CENTER, FINDER_CENTER);
  drawFinder(canvas, FINDER_CENTER, size - 1 - FINDER_CENTER);
  const positions = BLOCK_TABLE[version - 1]?.alignment ?? [];
  const last = positions.length - 1;
  for (let row = 0; row < positions.length; row += 1) {
    for (let column = 0; column < positions.length; column += 1) {
      const onFinder =
        (row === 0 && column === 0) ||
        (row === 0 && column === last) ||
        (row === last && column === 0);
      if (!onFinder) {
        drawAlignment(canvas, positions[column] ?? 0, positions[row] ?? 0);
      }
    }
  }
  drawFormat(canvas, 0);
  drawVersion(canvas, version);
}

function placeCodewords(canvas: Canvas, codewords: number[]): void {
  const { size } = canvas;
  const totalBits = codewords.length * BITS_PER_BYTE;
  let bitIndex = 0;
  let right = size - 1;
  while (right >= 1) {
    if (right === TIMING_LINE) {
      right = TIMING_LINE - 1;
    }
    const upward = ((right + 1) & COLUMN_PAIR) === 0;
    for (let vertical = 0; vertical < size; vertical += 1) {
      for (let offset = 0; offset < COLUMN_PAIR; offset += 1) {
        const x = right - offset;
        const y = upward ? size - 1 - vertical : vertical;
        const row = canvas.modules[y];
        if (row !== undefined && canvas.reserved[y]?.[x] !== true && bitIndex < totalBits) {
          const codeword = codewords[Math.floor(bitIndex / BITS_PER_BYTE)] ?? 0;
          row[x] = bitAt(codeword, LAST_BIT_OF_BYTE - (bitIndex % BITS_PER_BYTE));
          bitIndex += 1;
        }
      }
    }
    right -= COLUMN_PAIR;
  }
}

function applyMask(canvas: Canvas, mask: number): void {
  for (let y = 0; y < canvas.size; y += 1) {
    for (let x = 0; x < canvas.size; x += 1) {
      const row = canvas.modules[y];
      if (row !== undefined && canvas.reserved[y]?.[x] !== true && maskApplies(mask, x, y)) {
        row[x] = !row[x];
      }
    }
  }
}

function runsPenalty(line: boolean[]): number {
  let penalty = 0;
  let run = 1;
  for (let index = 1; index <= line.length; index += 1) {
    if (index < line.length && line[index] === line[index - 1]) {
      run += 1;
    } else {
      if (run >= PENALTY_RUN_MIN) {
        penalty += PENALTY_RUN + run - PENALTY_RUN_MIN;
      }
      run = 1;
    }
  }
  const margin = new Array<boolean>(FINDER_LIKE_MARGIN).fill(false);
  const padded = [...margin, ...line, ...margin];
  for (let start = 0; start + FINDER_LIKE_LENGTH <= padded.length; start += 1) {
    const window = padded.slice(start, start + FINDER_LIKE_LENGTH);
    if (FINDER_LIKE.some((pattern) => pattern.every((cell, index) => cell === window[index]))) {
      penalty += PENALTY_FINDER;
    }
  }
  return penalty;
}

function penaltyOf(modules: Matrix): number {
  const size = modules.length;
  let penalty = 0;
  let dark = 0;
  for (let index = 0; index < size; index += 1) {
    penalty += runsPenalty(modules[index] ?? []);
    penalty += runsPenalty(modules.map((row) => row[index] ?? false));
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = modules[y]?.[x];
      dark += cell ? 1 : 0;
      const same =
        cell === modules[y]?.[x + 1] &&
        cell === modules[y + 1]?.[x] &&
        cell === modules[y + 1]?.[x + 1];
      if (x + 1 < size && y + 1 < size && same) {
        penalty += PENALTY_BLOCK;
      }
    }
  }
  const total = size * size;
  const steps = Math.ceil(Math.abs(dark * BALANCE_STEPS - total * (BALANCE_STEPS / 2)) / total) - 1;
  return penalty + Math.max(steps, 0) * PENALTY_BALANCE;
}

/**
 * Encodes UTF-8 text as a QR code (byte mode, level M, versions 1 to 20). The mask is the one
 * with the lowest penalty unless `forcedMask` (0 to 7) is given. `true` is a dark module.
 */
export function encodeQr(text: string, forcedMask?: number): Result<Matrix, "too-long"> {
  const bytes = textEncoder.encode(text);
  const version = BLOCK_TABLE.findIndex((_, index) => byteCapacity(index + 1) >= bytes.length) + 1;
  if (version === 0) {
    return fail("too-long");
  }
  const size = BASE_SIZE + MODULES_PER_VERSION * version;
  const canvas: Canvas = {
    size,
    modules: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
    reserved: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
  };
  drawFunctionPatterns(canvas, version);
  placeCodewords(canvas, codewordsWithErrorCorrection(bytes, version));
  const masks =
    forcedMask === undefined ? Array.from({ length: MASK_COUNT }, (_, mask) => mask) : [forcedMask];
  let best: { mask: number; penalty: number } | undefined;
  for (const mask of masks) {
    applyMask(canvas, mask);
    drawFormat(canvas, mask);
    const penalty = penaltyOf(canvas.modules);
    if (best === undefined || penalty < best.penalty) {
      best = { mask, penalty };
    }
    applyMask(canvas, mask);
  }
  const chosen = best?.mask ?? 0;
  applyMask(canvas, chosen);
  drawFormat(canvas, chosen);
  return ok(canvas.modules);
}

/** Draws a matrix as dark modules on a light square with a four module quiet zone. */
export function qrSvg(matrix: Matrix): SVGSVGElement {
  const side = matrix.length + 2 * QUIET_ZONE;
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("viewBox", `0 0 ${side} ${side}`);
  svg.setAttribute("shape-rendering", "crispEdges");
  svg.setAttribute("role", "img");
  const background = document.createElementNS(SVG_NAMESPACE, "rect");
  background.setAttribute("width", String(side));
  background.setAttribute("height", String(side));
  background.setAttribute("fill", "#ffffff");
  const path = document.createElementNS(SVG_NAMESPACE, "path");
  path.setAttribute("fill", "#000000");
  path.setAttribute(
    "d",
    matrix
      .flatMap((row, y) =>
        row.flatMap((dark, x) => (dark ? [`M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`] : [])),
      )
      .join(""),
  );
  svg.append(background, path);
  return svg;
}
