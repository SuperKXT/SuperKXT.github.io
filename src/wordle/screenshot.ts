/**
 * Reads the guesses out of a screenshot of Wordle or Quordle, entirely
 * locally. Tiles are found by shape, not by colour: the image is split into
 * regions of similar colour, and a board's row is five equal boxes in a row.
 * Each tile's state then comes from its hue, so screenshots whose colours
 * were shifted by a colour profile, a display mode or a photo app still
 * read. Letters are recognised by
 * comparing each tile's glyph with a labelled alphabet: the screenshot's own
 * on-screen keyboard when it has Wordle's (its QWERTY layout is fixed, so it
 * gives the right font and scale), otherwise the alphabet drawn in similar
 * fonts on a canvas. Either way each guess is then snapped to the word list.
 */
import type { TTile, TTileState } from "./wordle.js";
import { WORDLE_WORDS } from "./word-list.js";

export class ScreenshotError extends Error {}

/** RGBA pixels, as in `ImageData`. */
export type TImage = {
  width: number;
  height: number;
  data: ArrayLike<number>;
};

/** Where a letter sits in an image, and the colour behind it. */
type TTileBox = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  bg: readonly [number, number, number];
};

const GLYPH_GRID = 16;

type TGlyph = { cells: Float32Array; aspect: number };

/**
 * The letter inside a tile or key, as a GLYPH_GRID² map of ink coverage
 * stretched to the letter's bounding box, plus that box's aspect ratio.
 */
const extractGlyph = (image: TImage, c: TTileBox): TGlyph | undefined => {
  const inset = Math.round(Math.min(width(c), height(c)) * 0.12);
  const x0 = c.x0 + inset;
  const y0 = c.y0 + inset;
  const rw = width(c) - inset * 2;
  const rh = height(c) - inset * 2;
  if (rw < 4 || rh < 4) return undefined;

  const [br, bg, bb] = c.bg;
  const ink = new Float32Array(rw * rh);
  let max = 0;
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const i = ((y0 + y) * image.width + x0 + x) * 4;
      const d = Math.hypot(
        image.data[i]! - br,
        image.data[i + 1]! - bg,
        image.data[i + 2]! - bb,
      );
      ink[y * rw + x] = d;
      if (d > max) max = d;
    }
  }
  if (max < 60) return undefined;

  let gx0 = rw;
  let gy0 = rh;
  let gx1 = -1;
  let gy1 = -1;
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const v = ink[y * rw + x]! / max;
      ink[y * rw + x] = Math.min(1, Math.max(0, (v - 0.2) / 0.6));
      if (v > 0.5) {
        if (x < gx0) gx0 = x;
        if (x > gx1) gx1 = x;
        if (y < gy0) gy0 = y;
        if (y > gy1) gy1 = y;
      }
    }
  }
  if (gx1 < 0) return undefined;

  const sample = (fx: number, fy: number): number => {
    const x = Math.min(Math.max(fx, 0), rw - 1);
    const y = Math.min(Math.max(fy, 0), rh - 1);
    const xi = Math.min(Math.floor(x), rw - 2);
    const yi = Math.min(Math.floor(y), rh - 2);
    const tx = x - xi;
    const ty = y - yi;
    const at = (xx: number, yy: number): number => ink[yy * rw + xx]!;
    return (
      at(xi, yi) * (1 - tx) * (1 - ty) +
      at(xi + 1, yi) * tx * (1 - ty) +
      at(xi, yi + 1) * (1 - tx) * ty +
      at(xi + 1, yi + 1) * tx * ty
    );
  };

  // Supersample each cell so small (keyboard) and large (tile) glyphs compare fairly.
  const gw = gx1 - gx0 + 1;
  const gh = gy1 - gy0 + 1;
  const SUB = 4;
  const cells = new Float32Array(GLYPH_GRID * GLYPH_GRID);
  for (let cy = 0; cy < GLYPH_GRID; cy++) {
    for (let cx = 0; cx < GLYPH_GRID; cx++) {
      let sum = 0;
      for (let sy = 0; sy < SUB; sy++) {
        for (let sx = 0; sx < SUB; sx++) {
          sum += sample(
            gx0 - 0.5 + ((cx + (sx + 0.5) / SUB) * gw) / GLYPH_GRID,
            gy0 - 0.5 + ((cy + (sy + 0.5) / SUB) * gh) / GLYPH_GRID,
          );
        }
      }
      cells[cy * GLYPH_GRID + cx] = sum / (SUB * SUB);
    }
  }
  return { cells, aspect: gh / gw };
};

const glyphDistance = (a: TGlyph, b: TGlyph): number => {
  let sum = 0;
  for (let i = 0; i < a.cells.length; i++) {
    sum += Math.abs(a.cells[i]! - b.cells[i]!);
  }
  return sum / a.cells.length + 0.25 * Math.abs(Math.log(a.aspect / b.aspect));
};

/**
 * Fonts to draw A-Z in for screenshots without Wordle's keyboard: Wordle's
 * tiles are a bold Helvetica-style face and Quordle's are Roboto. A font the
 * device lacks falls back to the next, which is close enough to tell letters
 * apart, since each guess is snapped to the word list anyway.
 */
const DRAWN_FONTS = [
  'bold 96px "Helvetica Neue", Helvetica, Arial, sans-serif',
  "96px Roboto, Arial, sans-serif",
  "bold 96px Roboto, Arial, sans-serif",
];

let drawnAlphabet: TGlyph[][] | undefined;

/** Each letter's glyph in every DRAWN_FONTS font, A first, drawn on first use. */
const getDrawnAlphabet = (): TGlyph[][] => {
  if (drawnAlphabet) return drawnAlphabet;
  const size = 160;
  const context = new OffscreenCanvas(size, size).getContext("2d", {
    willReadFrequently: true,
  });
  if (!context) throw new ScreenshotError("Couldn't draw the alphabet to compare with.");
  context.textAlign = "center";
  context.textBaseline = "middle";
  const box: TTileBox = { x0: 0, y0: 0, x1: size - 1, y1: size - 1, bg: [255, 255, 255] };
  drawnAlphabet = [...ALPHABET].map((letter) =>
    DRAWN_FONTS.map((font) => {
      context.fillStyle = "#fff";
      context.fillRect(0, 0, size, size);
      context.fillStyle = "#000";
      context.font = font;
      context.fillText(letter, size / 2, size / 2);
      const glyph = extractGlyph(context.getImageData(0, 0, size, size), box);
      if (!glyph) throw new ScreenshotError(`Couldn't draw the letter ${letter}.`);
      return glyph;
    }),
  );
  return drawnAlphabet;
};

type TRgb = readonly [number, number, number];

const KEYBOARD_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"] as const;

/**
 * Max squared RGB distance from a pixel to the average colour of the region
 * it joins. Wide enough for JPEG noise, narrow enough to keep Quordle's pale
 * grey tiles apart from its white page.
 */
const SAME_REGION = 22 ** 2;

/** A region of similar colour: its bounding box, pixel count and average colour. */
type TComponent = {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  count: number;
  bg: TRgb;
};

type TBox = { x0: number; y0: number; x1: number; y1: number };

const width = (c: TBox): number => c.x1 - c.x0 + 1;
const height = (c: TBox): number => c.y1 - c.y0 + 1;
const centerY = (c: TComponent): number => (c.y0 + c.y1) / 2;
const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};
const colorDistance = (a: TRgb, b: TRgb): number =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const isFilled = (c: TComponent): boolean =>
  c.count / (width(c) * height(c)) > 0.5;

const encloses = (o: TComponent, c: TComponent): boolean =>
  o.x0 <= c.x0 && o.y0 <= c.y0 && o.x1 >= c.x1 && o.y1 >= c.y1;

/**
 * Joins regions of one colour whose boxes partly overlap: one tile that JPEG
 * noise around its letter cut in two. Not one inside the other, which would
 * join a white key to a white page.
 */
const mergeSplitRegions = (components: TComponent[]): void => {
  for (let i = 0; i < components.length; i++) {
    for (let j = i + 1; j < components.length; j++) {
      const a = components[i]!;
      const b = components[j]!;
      const overlap = a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
      if (
        !overlap ||
        encloses(a, b) ||
        encloses(b, a) ||
        colorDistance(a.bg, b.bg) ** 2 > SAME_REGION
      ) {
        continue;
      }
      const count = a.count + b.count;
      components[i] = {
        x0: Math.min(a.x0, b.x0),
        y0: Math.min(a.y0, b.y0),
        x1: Math.max(a.x1, b.x1),
        y1: Math.max(a.y1, b.y1),
        count,
        bg: [0, 1, 2].map((ch) => (a.bg[ch]! * a.count + b.bg[ch]! * b.count) / count) as [
          number,
          number,
          number,
        ],
      };
      components.splice(j, 1);
      // The grown box may now overlap a region already passed over.
      j = i;
    }
  }
};

/**
 * Splits the image into 4-connected regions of similar colour, whatever the
 * colours are, ignoring specks. Each region grows while a neighbour is close
 * to the region's average so far, so antialiased edges don't bridge a tile
 * into the page around it.
 */
const findComponents = (image: TImage): TComponent[] => {
  const { width: w, height: h, data } = image;
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const components: TComponent[] = [];

  for (let start = 0; start < seen.length; start++) {
    if (seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    let count = 0;
    let r = 0;
    let g = 0;
    let b = 0;
    while (top > 0) {
      const i = stack[--top]!;
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      count++;
      r += data[i * 4]!;
      g += data[i * 4 + 1]!;
      b += data[i * 4 + 2]!;
      const mr = r / count;
      const mg = g / count;
      const mb = b / count;
      const visit = (n: number): void => {
        if (seen[n]) return;
        const d =
          (data[n * 4]! - mr) ** 2 +
          (data[n * 4 + 1]! - mg) ** 2 +
          (data[n * 4 + 2]! - mb) ** 2;
        if (d <= SAME_REGION) {
          seen[n] = 1;
          stack[top++] = n;
        }
      };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    // A pixel a region turned down can still start or join another region.
    if (x1 - x0 < 10 || y1 - y0 < 10) {
      continue;
    }
    components.push({ x0, y0, x1, y1, count, bg: [r / count, g / count, b / count] });
  }
  mergeSplitRegions(components);

  // Drop regions inside a filled box not much bigger, such as a key's letter
  // or the hole in its "O", which would otherwise count as keys themselves.
  // Not inside anything bigger: a Quordle board, or the page, can be one
  // region that encloses every tile.
  const boxes = components.filter(isFilled);
  return components.filter(
    (c) =>
      !boxes.some(
        (o) =>
          o !== c &&
          o.x0 < c.x0 &&
          o.y0 < c.y0 &&
          o.x1 > c.x1 &&
          o.y1 > c.y1 &&
          width(o) < width(c) * 4 &&
          height(o) < height(c) * 4,
      ),
  );
};

/** Groups components into horizontal rows, each sorted left to right. */
const groupRows = <T extends TComponent>(components: T[]): T[][] => {
  const rows: T[][] = [];
  for (const c of components.toSorted((a, b) => centerY(a) - centerY(b))) {
    const row = rows.at(-1);
    if (row && Math.abs(centerY(c) - centerY(row[0]!)) < height(c) * 0.4) {
      row.push(c);
    } else {
      rows.push([c]);
    }
  }
  for (const row of rows) row.sort((a, b) => a.x0 - b.x0);
  return rows;
};

/**
 * A box's typical colour: the median of each channel over its middle, so a
 * letter covering less than half of it doesn't count.
 */
const medianColor = (image: TImage, box: TBox): TRgb => {
  const inset = Math.round(Math.min(width(box), height(box)) * 0.15);
  const channels: number[][] = [[], [], []];
  for (let y = box.y0 + inset; y <= box.y1 - inset; y++) {
    for (let x = box.x0 + inset; x <= box.x1 - inset; x++) {
      const i = (y * image.width + x) * 4;
      for (let ch = 0; ch < 3; ch++) channels[ch]!.push(image.data[i + ch]!);
    }
  }
  return channels.map(median) as [number, number, number];
};

/**
 * Every chain of exactly five evenly spaced, equally sized boxes in a row: a
 * row of one board. Quordle's boards sit further apart than their tiles, and
 * a chain of more is a keyboard row. Anything else in between, such as a
 * letter's hole or a speck of JPEG noise, is skipped. One tile missing from
 * the middle of a chain, such as one JPEG noise cut in two around its letter,
 * is put back where its neighbours say it is.
 */
const findTileRuns = (image: TImage, row: TComponent[]): TComponent[][] => {
  const runs: TComponent[][] = [];
  const used = new Set<TComponent>();
  // Height is looser: JPEG noise can eat a short Quordle tile's top and bottom.
  const similar = (a: number, b: number, tolerance: number): boolean =>
    Math.abs(a - b) < b * tolerance;
  for (const first of row) {
    if (used.has(first)) continue;
    const chain = [first];
    let filled = false;
    for (;;) {
      const prev = chain.at(-1)!;
      // The widest so far: noise can shave a tile's edge, never add to it.
      const size = Math.max(...chain.map(width));
      const sameShape = (c: TComponent): boolean =>
        !used.has(c) &&
        c.x0 > prev.x1 &&
        similar(width(c), size, 0.15) &&
        similar(height(c), height(prev), 0.25);
      const next = row.find((c) => sameShape(c) && c.x0 - prev.x1 < size * 0.4);
      if (next) {
        chain.push(next);
        continue;
      }
      // A gap of one tile and two of the chain's spaces: one tile missing.
      const spacing = chain.length > 1 ? chain[1]!.x0 - chain[0]!.x1 - 1 : undefined;
      const spaceBefore = (c: TComponent): number => (c.x0 - prev.x1 - 1 - size) / 2;
      const after =
        filled || chain.length > 3
          ? undefined
          : row.find(
              (c) =>
                sameShape(c) &&
                spaceBefore(c) >= 0 &&
                spaceBefore(c) < size * 0.4 &&
                (spacing === undefined ||
                  Math.abs(spaceBefore(c) - spacing) <= Math.max(2, size * 0.1)),
            );
      if (!after) break;
      const space = Math.round(spaceBefore(after));
      const box = {
        x0: prev.x1 + 1 + space,
        x1: prev.x1 + space + size,
        y0: Math.min(prev.y0, after.y0),
        y1: Math.max(prev.y1, after.y1),
      };
      chain.push({ ...box, count: width(box) * height(box), bg: medianColor(image, box) }, after);
      filled = true;
    }
    if (chain.length < 2) continue;
    for (const c of chain) used.add(c);
    if (chain.length === 5) runs.push(chain);
  }
  return runs;
};

/** The hue of a colour in degrees, and its chroma (0 for a grey). */
const hueOf = ([r, g, b]: TRgb): { hue: number; chroma: number } => {
  const max = Math.max(r, g, b);
  const chroma = max - Math.min(r, g, b);
  if (chroma === 0) return { hue: 0, chroma };
  const sector =
    max === r ? (g - b) / chroma : max === g ? 2 + (b - r) / chroma : 4 + (r - g) / chroma;
  return { hue: (sector * 60 + 360) % 360, chroma };
};

/** Least chroma for a tile to count as coloured rather than grey. */
const MIN_CHROMA = 40;

/**
 * A coloured tile's state from its hue alone, so a shift in the screenshot's
 * colours doesn't matter: green or (colour-blind) orange is correct, yellow
 * or (colour-blind) blue is present. Undefined for greys and other colours.
 */
const stateByHue = (color: TRgb): TTileState | undefined => {
  const { hue, chroma } = hueOf(color);
  if (chroma < MIN_CHROMA) return undefined;
  if (hue >= 8 && hue < 38) return "correct";
  if (hue >= 38 && hue < 70) return "present";
  if (hue >= 70 && hue < 180) return "correct";
  if (hue >= 180 && hue < 260) return "present";
  return undefined;
};

/** A tile in a row of five, with its letter if it has one. */
type TFoundTile = TComponent & { glyph: TGlyph | undefined; state: TTileState | undefined };

/** How far a grey tile may be from the absent grey learned from the screenshot. */
const ABSENT_TOLERANCE = 14;

/**
 * Decides each tile's state. Coloured tiles go by hue. A grey tile is absent
 * if it has a letter and is the screenshot's absent grey: every absent tile
 * shares one colour, however the screenshot's colours were shifted, so that
 * grey is read off the rows that also have coloured tiles. That keeps out
 * Wordle's typed but unsubmitted row, which is the page's colour, and
 * Quordle's empty tiles, which have no letter.
 */
const classifyTiles = (runs: TFoundTile[][], page: TRgb): void => {
  for (const tile of runs.flat()) {
    tile.state = tile.glyph ? stateByHue(tile.bg) : undefined;
  }
  const isGreyLetter = (tile: TFoundTile): boolean =>
    tile.glyph !== undefined && hueOf(tile.bg).chroma < MIN_CHROMA;
  let greys = runs
    .filter((run) => run.some((tile) => tile.state))
    .flat()
    .filter(isGreyLetter);
  // A screenshot whose every guess is all grey: any grey unlike the page.
  if (greys.length === 0) {
    greys = runs
      .flat()
      .filter((tile) => isGreyLetter(tile) && colorDistance(tile.bg, page) > ABSENT_TOLERANCE);
  }
  if (greys.length === 0) return;
  const absent: TRgb = [0, 1, 2].map((ch) => median(greys.map((tile) => tile.bg[ch]!))) as [
    number,
    number,
    number,
  ];
  for (const tile of runs.flat()) {
    if (!tile.state && isGreyLetter(tile) && colorDistance(tile.bg, absent) <= ABSENT_TOLERANCE) {
      tile.state = "absent";
    }
  }
};

/**
 * The boards of submitted guesses, in reading order: one for Wordle, up to
 * four for Quordle. Each is its rows of five tiles, top to bottom.
 */
const findBoards = (image: TImage, components: TComponent[]): TFoundTile[][][] => {
  const candidates = components.filter((c) => {
    const aspect = height(c) / width(c);
    // Wordle's tiles are square; Quordle's are wider than they are tall,
    // over twice as wide on Merriam-Webster's site.
    return aspect > 0.35 && aspect < 1.18 && isFilled(c);
  });
  const allRuns: TFoundTile[][] = groupRows(candidates)
    .flatMap((row) => findTileRuns(image, row))
    .map((run) =>
      run.map((c) => ({ ...c, glyph: extractGlyph(image, c), state: undefined })),
    );
  const page = components.reduce((a, b) => (b.count > a.count ? b : a)).bg;
  classifyTiles(allRuns, page);
  const runs = allRuns.filter((run) => run.every((tile) => tile.state));
  if (runs.length === 0) return [];
  const size = median(runs.map((run) => width(run[0]!)));
  // Drop runs of another size, such as stray matches in the page around.
  const sized = runs.filter((run) => Math.abs(width(run[0]!) - size) < size * 0.12);

  // Runs that start at the same x form a column of boards; a gap of more
  // than a row splits a column into boards.
  const columns: TFoundTile[][][] = [];
  for (const run of sized.toSorted((a, b) => a[0]!.x0 - b[0]!.x0)) {
    const column = columns.find((col) => Math.abs(col[0]![0]!.x0 - run[0]!.x0) < size * 0.3);
    if (column) column.push(run);
    else columns.push([run]);
  }
  const boards: TFoundTile[][][] = [];
  for (const column of columns) {
    column.sort((a, b) => a[0]!.y0 - b[0]!.y0);
    let board: TFoundTile[][] = [];
    for (const run of column) {
      const last = board.at(-1);
      if (last && run[0]!.y0 - last[0]!.y0 > size * 1.6) {
        boards.push(board);
        board = [];
      }
      board.push(run);
    }
    boards.push(board);
  }
  // Reading order: boards whose tops line up form a band, left to right.
  return boards.toSorted((a, b) => {
    const dy = a[0]![0]!.y0 - b[0]![0]!.y0;
    return Math.abs(dy) > size ? dy : a[0]![0]!.x0 - b[0]![0]!.x0;
  });
};

/** Drops ENTER / backspace from the bottom keyboard row if they were picked up. */
const trimBottomRow = (row: TComponent[]): TComponent[] => {
  const trimmed = [...row];
  while (trimmed.length > 7) {
    const keyWidth = median(trimmed.map(width));
    if (width(trimmed[0]!) > keyWidth * 1.25) trimmed.shift();
    else if (width(trimmed.at(-1)!) > keyWidth * 1.25) trimmed.pop();
    else break;
  }
  return trimmed;
};

const findKeyboard = (
  components: TComponent[],
): Map<string, TComponent> | undefined => {
  const keys = components.filter((c) => {
    const aspect = height(c) / width(c);
    return aspect > 1.15 && aspect < 2.4 && isFilled(c);
  });
  const rows = groupRows(keys);
  for (let i = 0; i + 2 < rows.length; i++) {
    const found = [rows[i]!, rows[i + 1]!, trimBottomRow(rows[i + 2]!)];
    if (found.every((row, r) => row.length === KEYBOARD_ROWS[r]!.length)) {
      const map = new Map<string, TComponent>();
      found.forEach((row, r) =>
        row.forEach((key, k) => map.set(KEYBOARD_ROWS[r]![k]!, key)),
      );
      return map;
    }
  }
  return undefined;
};

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const WORD_SET: ReadonlySet<string> = new Set(WORDLE_WORDS);

/**
 * Picks the word for a row from per-position letter costs. If the best
 * letters don't spell a valid word, falls back to the cheapest valid word,
 * unless that is much worse (the word list could be missing the guess).
 */
const readWord = (costs: number[][]): string => {
  const raw = costs
    .map((row) => ALPHABET[row.indexOf(Math.min(...row))]!)
    .join("")
    .toLowerCase();
  if (WORD_SET.has(raw)) return raw;
  const cost = (word: string): number =>
    [...word].reduce((sum, ch, i) => sum + costs[i]![ch.charCodeAt(0) - 97]!, 0);
  let best = raw;
  let bestCost = Infinity;
  for (const word of WORDLE_WORDS) {
    const c = cost(word);
    if (c < bestCost) {
      best = word;
      bestCost = c;
    }
  }
  return bestCost <= cost(raw) * 1.5 ? best : raw;
};

/** One board of guesses, top to bottom, and whether its last guess was all green. */
export type TBoard = { rows: TTile[][]; solved: boolean };

/**
 * Reads the submitted guesses from a screenshot: one board for Wordle, one
 * per board shown for Quordle, in reading order.
 */
export const readScreenshot = (image: TImage): TBoard[] => {
  const components = findComponents(image);
  const boards = components.length > 0 ? findBoards(image, components) : [];
  if (boards.length === 0) {
    throw new ScreenshotError("Couldn't find any submitted guesses in the image.");
  }

  // Each letter's labelled glyphs: the keyboard's one, or one per font.
  const keyboard = findKeyboard(components);
  const templates: TGlyph[][] = keyboard
    ? [...ALPHABET].map((letter) => {
        const glyph = extractGlyph(image, keyboard.get(letter)!);
        if (!glyph) throw new ScreenshotError(`Couldn't read the ${letter} key.`);
        return [glyph];
      })
    : getDrawnAlphabet();

  // Every submitted tile has a glyph: findBoards only keeps those.
  const tileCosts = (tile: TFoundTile): number[] =>
    templates.map((glyphs) =>
      Math.min(...glyphs.map((template) => glyphDistance(tile.glyph!, template))),
    );

  // Every Quordle board shows the same guesses until it is solved, so row r
  // of each board is the same word: read it from all of them at once.
  const costs = boards.map((board) => board.map((row) => row.map(tileCosts)));
  const rowCount = Math.max(...boards.map((board) => board.length));
  const words = Array.from({ length: rowCount }, (_, r) => {
    const rowCosts = Array.from({ length: 5 }, (_, i) =>
      ALPHABET.split("").map((_, l) =>
        costs.reduce((sum, board) => sum + (board[r]?.[i]?.[l] ?? 0), 0),
      ),
    );
    return readWord(rowCosts).toUpperCase();
  });

  return boards.map((board) => {
    const rows = board.map((row, r) =>
      row.map((tile, i) => ({ letter: words[r]![i]!, state: tile.state! })),
    );
    return {
      rows,
      solved: rows.at(-1)!.every((tile) => tile.state === "correct"),
    };
  });
};
