/**
 * Reads the guesses out of a screenshot of the NYT Wordle page, entirely
 * locally. Tile colours are matched against Wordle's palette; letters are
 * recognised by comparing each tile's glyph with the glyphs on the
 * screenshot's own on-screen keyboard, whose QWERTY layout is fixed, so the
 * keyboard doubles as a labelled alphabet in the right font and scale.
 */
import { WORDLE_WORDS } from "./word-list.js";

export type TTileState = "absent" | "present" | "correct";

export type TGuess = {
  word: string;
  states: TTileState[];
};

/** RGBA pixels, as in `ImageData`. */
export type TImage = {
  width: number;
  height: number;
  data: ArrayLike<number>;
};

export type TConstraints = {
  /** Per position: the confirmed letter (if any) and letters known not to be there. */
  positions: { right: string; wrong: string }[];
  unavailable: string;
};

export class ScreenshotError extends Error {}

type TRgb = readonly [number, number, number];

// Pixel classes. 0 is "nothing we care about".
const ABSENT = 1;
const PRESENT = 2;
const CORRECT = 3;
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

// Both themes include the high-contrast (colour-blind) present/correct colours.
const PALETTES: Record<"light" | "dark", [number, TRgb][]> = {
  light: [
    [ABSENT, rgb("787c7e")],
    [PRESENT, rgb("c9b458")],
    [PRESENT, rgb("85c0f9")],
    [CORRECT, rgb("6aaa64")],
    [CORRECT, rgb("f5793a")],
    [UNUSED_KEY, rgb("d3d6da")],
  ],
  dark: [
    [ABSENT, rgb("3a3a3c")],
    [PRESENT, rgb("b59f3b")],
    [PRESENT, rgb("85c0f9")],
    [CORRECT, rgb("538d4e")],
    [CORRECT, rgb("f5793a")],
    [UNUSED_KEY, rgb("818384")],
  ],
};

/** Max squared RGB distance for a pixel to count as a palette colour (allows for JPEG noise). */
const COLOR_TOLERANCE = 30 ** 2;
const KEYBOARD_ROWS = ["QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"] as const;
const GLYPH_GRID = 16;

type TComponent = {
  cls: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  count: number;
  bg: TRgb;
};

const width = (c: TComponent): number => c.x1 - c.x0 + 1;
const height = (c: TComponent): number => c.y1 - c.y0 + 1;
const centerY = (c: TComponent): number => (c.y0 + c.y1) / 2;
const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const detectTheme = (image: TImage): "light" | "dark" => {
  const { data } = image;
  const pixels = image.width * image.height;
  const step = Math.max(1, Math.floor(pixels / 5000));
  let sum = 0;
  let samples = 0;
  for (let i = 0; i < pixels; i += step) {
    sum += (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!) / 3;
    samples++;
  }
  return sum / samples < 128 ? "dark" : "light";
};

const classifyPixels = (image: TImage): Uint8Array => {
  const palette = PALETTES[detectTheme(image)];
  const { data } = image;
  const classes = new Uint8Array(image.width * image.height);
  for (let i = 0; i < classes.length; i++) {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    for (const [cls, [pr, pg, pb]] of palette) {
      if ((r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2 <= COLOR_TOLERANCE) {
        classes[i] = cls;
        break;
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
  // Drop regions enclosed by another, such as the hole in a key's "O" on a
  // high-density screenshot, which is big enough to pass for a key itself.
  return components.filter(
    (c) =>
      !components.some(
        (o) =>
          o !== c && o.x0 < c.x0 && o.y0 < c.y0 && o.x1 > c.x1 && o.y1 > c.y1,
      ),
  );
};

/** Groups components into horizontal rows, each sorted left to right. */
const groupRows = (components: TComponent[]): TComponent[][] => {
  const rows: TComponent[][] = [];
  for (const c of [...components].sort((a, b) => centerY(a) - centerY(b))) {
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

/** Finds five evenly spaced, equally sized tiles in a row. */
const findTileRun = (row: TComponent[]): TComponent[] | undefined => {
  for (let i = 0; i + 5 <= row.length; i++) {
    const run = row.slice(i, i + 5);
    const size = median(run.map(width));
    const sameSize = run.every((c) => Math.abs(width(c) - size) < size * 0.12);
    const adjacent = run.every(
      (c, j) => j === 0 || c.x0 - run[j - 1]!.x1 < size * 0.4,
    );
    if (sameSize && adjacent) return run;
  }
  return undefined;
};

const findGrid = (components: TComponent[]): TComponent[][] => {
  const tiles = components.filter((c) => {
    const aspect = height(c) / width(c);
    return c.cls !== UNUSED_KEY && aspect > 0.85 && aspect < 1.18 && isFilled(c);
  });
  const runs = groupRows(tiles)
    .map(findTileRun)
    .filter((run) => run !== undefined);
  if (runs.length === 0) return [];
  // Keep the rows that line up with the majority, dropping stray matches.
  const left = median(runs.map((run) => run[0]!.x0));
  const size = median(runs.map((run) => width(run[0]!)));
  return runs.filter(
    (run) =>
      Math.abs(run[0]!.x0 - left) < size * 0.3 &&
      Math.abs(width(run[0]!) - size) < size * 0.12,
  );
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

type TGlyph = { cells: Float32Array; aspect: number };

/**
 * The letter inside a tile or key, as a GLYPH_GRID² map of ink coverage
 * stretched to the letter's bounding box, plus that box's aspect ratio.
 */
const extractGlyph = (image: TImage, c: TComponent): TGlyph | undefined => {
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

/** Reads the submitted guesses from a Wordle screenshot, top to bottom. */
export const readWordleScreenshot = (image: TImage): TGuess[] => {
  const components = findComponents(image, classifyPixels(image));

  const grid = findGrid(components);
  if (grid.length === 0) {
    throw new ScreenshotError("Couldn't find any submitted guesses in the image.");
  }

  const keyboard = findKeyboard(components);
  if (!keyboard) {
    throw new ScreenshotError(
      "Couldn't find Wordle's on-screen keyboard. Include it in the screenshot: it's used to read the letters.",
    );
  }
  const templates = [...ALPHABET].map((letter) => {
    const glyph = extractGlyph(image, keyboard.get(letter)!);
    if (!glyph) throw new ScreenshotError(`Couldn't read the ${letter} key.`);
    return glyph;
  });

  return grid.map((row) => {
    const costs = row.map((tile) => {
      const glyph = extractGlyph(image, tile);
      if (!glyph) throw new ScreenshotError("Couldn't read a letter in the grid.");
      return templates.map((template) => glyphDistance(glyph, template));
    });
    return {
      word: readWord(costs),
      states: row.map((tile) => STATE_BY_CLASS[tile.cls]!),
    };
  });
};

/** Turns guesses into what the finder form holds: per-position letters and unavailable letters. */
export const guessesToConstraints = (guesses: TGuess[]): TConstraints => {
  const right: string[] = Array.from({ length: 5 }, () => "");
  const wrong = Array.from({ length: 5 }, () => new Set<string>());
  const inWord = new Set<string>();

  for (const { word, states } of guesses) {
    states.forEach((state, i) => {
      const letter = word[i]!.toUpperCase();
      if (state === "correct") right[i] = letter;
      if (state === "present") wrong[i]!.add(letter);
      if (state !== "absent") inWord.add(letter);
    });
  }

  const unavailable = new Set<string>();
  for (const { word, states } of guesses) {
    states.forEach((state, i) => {
      if (state !== "absent") return;
      const letter = word[i]!.toUpperCase();
      // A grey copy of a letter that is in the word means only "not here".
      if (inWord.has(letter)) wrong[i]!.add(letter);
      else unavailable.add(letter);
    });
  }

  return {
    positions: right.map((letter, i) => ({
      right: letter,
      wrong: [...wrong[i]!].filter((ch) => ch !== letter).join(""),
    })),
    unavailable: [...unavailable].join(""),
  };
};
