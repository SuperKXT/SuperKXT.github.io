/**
 * Reads the guesses out of a screenshot of Wordle or Quordle, entirely
 * locally. Tile colours are matched against each game's palette, and the
 * palette that finds the most guesses wins. Letters are recognised by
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

// Pixel classes. 0 is "nothing we care about".
const ABSENT = 1;
const PRESENT = 2;
const CORRECT = 3;
/** Wordle's unused keys, or an empty tile: never a guess. */
const UNUSED_KEY = 4;

const STATE_BY_CLASS: Record<number, TTileState> = {
  [ABSENT]: "absent",
  [PRESENT]: "present",
  [CORRECT]: "correct",
};

const rgb = (hex: string): TRgb => [
  Number.parseInt(hex.slice(0, 2), 16),
  Number.parseInt(hex.slice(2, 4), 16),
  Number.parseInt(hex.slice(4, 6), 16),
];

// Each palette lists the colours that matter in one game and theme, plus the
// page's background and letters as class 0, so a pixel takes the class of the
// nearest listed colour. Each palette includes its game's colour-blind
// (high-contrast) present/correct colours.
const PALETTES: [number, TRgb][][] = [
  // Wordle, light.
  [
    [0, rgb("ffffff")],
    [ABSENT, rgb("787c7e")],
    [PRESENT, rgb("c9b458")],
    [PRESENT, rgb("85c0f9")],
    [CORRECT, rgb("6aaa64")],
    [CORRECT, rgb("f5793a")],
    [UNUSED_KEY, rgb("d3d6da")],
  ],
  // Wordle, dark.
  [
    [0, rgb("121213")],
    [0, rgb("ffffff")],
    [ABSENT, rgb("3a3a3c")],
    [PRESENT, rgb("b59f3b")],
    [PRESENT, rgb("85c0f9")],
    [CORRECT, rgb("538d4e")],
    [CORRECT, rgb("f5793a")],
    [UNUSED_KEY, rgb("818384")],
  ],
  // Quordle, light. Its absent grey is close to its empty tiles, the row
  // being typed and its keyboard, so those are listed to keep them apart.
  [
    [0, rgb("ffffff")],
    [0, rgb("000000")],
    [ABSENT, rgb("e4e4e7")],
    [PRESENT, rgb("ffcc00")],
    [PRESENT, rgb("60a5fa")],
    [CORRECT, rgb("00cc88")],
    [CORRECT, rgb("fb923c")],
    [UNUSED_KEY, rgb("f4f4f5")],
    [UNUSED_KEY, rgb("d4d4d8")],
    [UNUSED_KEY, rgb("d1d5db")],
    [UNUSED_KEY, rgb("dbeafe")],
  ],
  // Quordle, dark.
  [
    [0, rgb("000000")],
    [0, rgb("1f2937")],
    [0, rgb("111827")],
    [0, rgb("18181b")],
    [0, rgb("131824")],
    [ABSENT, rgb("3f3f46")],
    [PRESENT, rgb("ffcc00")],
    [PRESENT, rgb("60a5fa")],
    [CORRECT, rgb("00cc88")],
    [CORRECT, rgb("fb923c")],
    [UNUSED_KEY, rgb("6b7280")],
    [UNUSED_KEY, rgb("9ca3af")],
    [UNUSED_KEY, rgb("155e75")],
  ],
];

/** Max squared RGB distance for a pixel to count as a palette colour (allows for JPEG noise). */
const COLOR_TOLERANCE = 30 ** 2;
const KEYBOARD_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"] as const;

type TComponent = {
  cls: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  count: number;
  bg: TRgb;
};

const width = (c: TTileBox): number => c.x1 - c.x0 + 1;
const height = (c: TTileBox): number => c.y1 - c.y0 + 1;
const centerY = (c: TComponent): number => (c.y0 + c.y1) / 2;
const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const classifyPixels = (image: TImage, palette: [number, TRgb][]): Uint8Array => {
  const { data } = image;
  const classes = new Uint8Array(image.width * image.height);
  for (let i = 0; i < classes.length; i++) {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    let best = COLOR_TOLERANCE;
    for (const [cls, [pr, pg, pb]] of palette) {
      const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
      if (d <= best) {
        best = d;
        classes[i] = cls;
      }
    }
  }
  return classes;
};

/** 4-connected regions of a single pixel class, ignoring specks. */
const findComponents = (image: TImage, classes: Uint8Array): TComponent[] => {
  const { width: w, height: h, data } = image;
  const seen = new Uint8Array(classes.length);
  const stack = new Int32Array(classes.length);
  const components: TComponent[] = [];

  for (let start = 0; start < classes.length; start++) {
    const cls = classes[start]!;
    if (cls === 0 || seen[start]) continue;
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
      const visit = (n: number): void => {
        if (!seen[n] && classes[n] === cls) {
          seen[n] = 1;
          stack[top++] = n;
        }
      };
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (y > 0) visit(i - w);
      if (y < h - 1) visit(i + w);
    }
    if (x1 - x0 < 10 || y1 - y0 < 10) continue;
    components.push({
      cls,
      x0,
      y0,
      x1,
      y1,
      count,
      bg: [r / count, g / count, b / count],
    });
  }
  // Drop regions enclosed by another of the same colour, such as the hole in
  // a key's "O" on a high-density screenshot, which is big enough to pass for
  // a key itself. Only the same colour: an enlarged screenshot blurs each
  // tile's edge into a thin ring of another colour around it.
  return components.filter(
    (c) =>
      !components.some(
        (o) =>
          o !== c &&
          o.cls === c.cls &&
          o.x0 < c.x0 &&
          o.y0 < c.y0 &&
          o.x1 > c.x1 &&
          o.y1 > c.y1,
      ),
  );
};

/** Groups components into horizontal rows, each sorted left to right. */
const groupRows = (components: TComponent[]): TComponent[][] => {
  const rows: TComponent[][] = [];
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

const isFilled = (c: TComponent): boolean =>
  c.count / (width(c) * height(c)) > 0.5;

/** Finds every run of five evenly spaced, equally sized tiles in a row. */
const findTileRuns = (row: TComponent[]): TComponent[][] => {
  const runs: TComponent[][] = [];
  for (let i = 0; i + 5 <= row.length; ) {
    const run = row.slice(i, i + 5);
    const size = median(run.map(width));
    const sameSize = run.every((c) => Math.abs(width(c) - size) < size * 0.12);
    const adjacent = run.every(
      (c, j) => j === 0 || c.x0 - run[j - 1]!.x1 < size * 0.4,
    );
    if (sameSize && adjacent) {
      runs.push(run);
      i += 5;
    } else {
      i++;
    }
  }
  return runs;
};

/**
 * The boards of guesses, in reading order: one for Wordle, up to four for
 * Quordle. Each is its rows of five tiles, top to bottom.
 */
const findBoards = (components: TComponent[]): TComponent[][][] => {
  const tiles = components.filter((c) => {
    const aspect = height(c) / width(c);
    // Wordle's tiles are square; Quordle's are wider than they are tall.
    return c.cls !== UNUSED_KEY && aspect > 0.45 && aspect < 1.18 && isFilled(c);
  });
  const runs = groupRows(tiles).flatMap(findTileRuns);
  if (runs.length === 0) return [];
  const size = median(runs.map((run) => width(run[0]!)));
  // Drop runs of another size, such as stray matches in the page around.
  const sized = runs.filter((run) => Math.abs(width(run[0]!) - size) < size * 0.12);

  // Runs that start at the same x form a column of boards; a gap of more
  // than a row splits a column into boards.
  const columns: TComponent[][][] = [];
  for (const run of sized.toSorted((a, b) => a[0]!.x0 - b[0]!.x0)) {
    const column = columns.find((col) => Math.abs(col[0]![0]!.x0 - run[0]!.x0) < size * 0.3);
    if (column) column.push(run);
    else columns.push([run]);
  }
  const boards: TComponent[][][] = [];
  for (const column of columns) {
    column.sort((a, b) => a[0]!.y0 - b[0]!.y0);
    let board: TComponent[][] = [];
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
  let found: { components: TComponent[]; boards: TComponent[][][] } | undefined;
  let foundRows = 0;
  for (const palette of PALETTES) {
    const components = findComponents(image, classifyPixels(image, palette));
    const boards = findBoards(components);
    const rows = boards.reduce((sum, board) => sum + board.length, 0);
    if (rows > foundRows) {
      found = { components, boards };
      foundRows = rows;
    }
  }
  if (!found) {
    throw new ScreenshotError("Couldn't find any submitted guesses in the image.");
  }
  const { components, boards } = found;

  // Each letter's labelled glyphs: the keyboard's one, or one per font.
  const keyboard = findKeyboard(components);
  const templates: TGlyph[][] = keyboard
    ? [...ALPHABET].map((letter) => {
        const glyph = extractGlyph(image, keyboard.get(letter)!);
        if (!glyph) throw new ScreenshotError(`Couldn't read the ${letter} key.`);
        return [glyph];
      })
    : getDrawnAlphabet();

  const tileCosts = (tile: TComponent): number[] => {
    const glyph = extractGlyph(image, tile);
    if (!glyph) throw new ScreenshotError("Couldn't read a letter in the grid.");
    return templates.map((glyphs) =>
      Math.min(...glyphs.map((template) => glyphDistance(glyph, template))),
    );
  };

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
      row.map((tile, i) => ({ letter: words[r]![i]!, state: STATE_BY_CLASS[tile.cls]! })),
    );
    return {
      rows,
      solved: rows.at(-1)!.every((tile) => tile.state === "correct"),
    };
  });
};
