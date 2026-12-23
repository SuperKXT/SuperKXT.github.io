/**
 * Reads real screenshots from screenshot-fixtures/, plus variants of each:
 * cropped to some of its boards, shrunk, enlarged, saved as a lossy JPEG and
 * with its colours shifted the ways a phone or photo app might shift them.
 * The expected guesses were taken from each game's own accessibility labels.
 */
import { describe, expect, test } from "vitest";
import { readScreenshot, type TBoard } from "./screenshot.js";

type TRect = { x: number; y: number; width: number; height: number };

type TFixture = {
  file: string;
  /** Each board's rows as "WORDS state", a state per letter: a(bsent), p(resent) or c(orrect). */
  boards: string[][];
  /** Crops to test too, and the indexes of the boards each one shows. */
  crops?: { name: string; rect: TRect; boards: number[] }[];
};

// Tile states read as nonsense words. cspell:disable
const QUORDLE_LIGHT = [
  ["CLOUD paaaa", "MINES aaapa", "GARTH aacac", "CRISP ppaap", "PERCH ccccc"],
  ["CLOUD aaaaa", "MINES aapca", "GARTH acpaa", "CRISP apaaa", "PERCH appaa", "RAVEN ccccc"],
  ["CLOUD caaaa", "MINES apaap", "GARTH aapaa", "CRISP ccccc"],
  ["CLOUD appaa", "MINES aappa", "GARTH aaaaa", "CRISP aaaaa", "PERCH apaaa", "RAVEN aaapp"],
];

/** Quordle practice game played for the dark and colour-blind screenshots. */
const QUORDLE_PRACTICE = [
  ["CRANE aapaa", "SLOTH aaapa", "DUMPY pacaa", "GAWKY apaaa", "UNITY aappa"],
  ["CRANE aapaa", "SLOTH acaap", "DUMPY aaapa", "GAWKY apaaa", "UNITY aaaaa"],
  ["CRANE aaapp", "SLOTH aaaaa", "DUMPY acaaa", "GAWKY aaaaa", "UNITY ppaaa"],
  ["CRANE aaapa", "SLOTH aaaca", "DUMPY apaac", "GAWKY aaaac", "UNITY ccccc"],
];

const QUORDLE_PRACTICE_CROPS = [
  { name: "board 1", rect: { x: 5, y: 0, width: 280, height: 480 }, boards: [0] },
  { name: "board 4", rect: { x: 283, y: 488, width: 280, height: 485 }, boards: [3] },
];

/** A Daily Classic on Merriam-Webster's Quordle, whose tiles are over twice as wide as tall. */
const QUORDLE_MERRIAM_WEBSTER = [
  ["ADIEU aaapa", "CHEAT aapap", "CRATE aaacp", "CARRY aaaac"],
  ["ADIEU paaaa", "CHEAT caapa", "CRATE cppaa", "CARRY cpaca"],
  ["ADIEU paapa", "CHEAT cappa", "CRATE capac", "CARRY ccaaa"],
  ["ADIEU apcaa", "CHEAT aaaaa", "CRATE aaaaa", "CARRY aaaaa"],
];

const WORDLE = ["CRANE aapaa", "SLOTH apaaa", "DUMPY apapp", "PULLY pppap"];
const WORDLE_GRID = { name: "grid", rect: { x: 130, y: 580, width: 345, height: 280 }, boards: [0] };

const FIXTURES: TFixture[] = [
  {
    file: "wordle-cropped-light.png",
    boards: [["CLOUD apaca", "MINES aaaaa", "GARTH acaaa"]],
  },
  { file: "wordle-light.png", boards: [WORDLE], crops: [WORDLE_GRID] },
  { file: "wordle-dark.png", boards: [WORDLE], crops: [WORDLE_GRID] },
  { file: "wordle-dark-contrast.png", boards: [WORDLE], crops: [WORDLE_GRID] },
  { file: "quordle-board-light.png", boards: [QUORDLE_LIGHT[3]!] },
  {
    file: "quordle-light.png",
    boards: QUORDLE_LIGHT,
    crops: [
      { name: "board 1", rect: { x: 30, y: 5, width: 262, height: 300 }, boards: [0] },
      { name: "top boards", rect: { x: 0, y: 0, width: 600, height: 305 }, boards: [0, 1] },
    ],
  },
  {
    file: "quordle-dark.png",
    boards: QUORDLE_PRACTICE.map((rows) => rows.slice(0, 4)),
    crops: QUORDLE_PRACTICE_CROPS,
  },
  { file: "quordle-light-colorblind.png", boards: QUORDLE_PRACTICE, crops: QUORDLE_PRACTICE_CROPS },
  { file: "quordle-dark-colorblind.png", boards: QUORDLE_PRACTICE, crops: QUORDLE_PRACTICE_CROPS },
  {
    file: "quordle-dark-merriam-webster.png",
    boards: QUORDLE_MERRIAM_WEBSTER,
    crops: [{ name: "board 2", rect: { x: 505, y: 285, width: 475, height: 475 }, boards: [1] }],
  },
];
// cspell:enable

type TRgbShift = (r: number, g: number, b: number) => [number, number, number];

const toLinear = (v: number): number => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (c: number): number => {
  const v = Math.min(1, Math.max(0, c));
  return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
};

/**
 * sRGB colours stored as Display P3 values and read back as sRGB, as when a
 * phone saves a screenshot in its display's colour space and the tag is lost
 * on the way. Greys keep their place; saturated colours move the most.
 */
const p3MixUp: TRgbShift = (r, g, b) => {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  return [
    fromLinear(0.8225 * lr + 0.1774 * lg),
    fromLinear(0.0332 * lr + 0.9669 * lg),
    fromLinear(0.0171 * lr + 0.0724 * lg + 0.9108 * lb),
  ];
};

/** A gamma curve, as from a photo app's brightness or contrast edit. */
const darker: TRgbShift = (r, g, b) =>
  [r, g, b].map((v) => 255 * (v / 255) ** 1.3) as [number, number, number];

/** A saturation boost, as from a "vivid" display mode or photo filter. */
const vivid: TRgbShift = (r, g, b) => {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return [r, g, b].map((v) => luma + (v - luma) * 1.4) as [number, number, number];
};

/** Each way a screenshot is altered before reading it. */
const VARIANTS: { name: string; scale: number; jpeg?: number; shift?: TRgbShift }[] = [
  { name: "as is", scale: 1 },
  { name: "shrunk", scale: 0.6 },
  { name: "enlarged", scale: 2 },
  { name: "as a JPEG", scale: 1, jpeg: 0.6 },
  { name: "with a P3 colour mix-up", scale: 1, shift: p3MixUp },
  { name: "with a P3 colour mix-up, as a JPEG", scale: 1, jpeg: 0.6, shift: p3MixUp },
  { name: "darkened", scale: 1, shift: darker },
  { name: "more saturated", scale: 1, shift: vivid },
];

const shiftColours = (image: ImageData, shift: TRgbShift): void => {
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = shift(data[i]!, data[i + 1]!, data[i + 2]!);
    data[i] = Math.round(r);
    data[i + 1] = Math.round(g);
    data[i + 2] = Math.round(b);
  }
};

const loadBitmap = async (file: string): Promise<ImageBitmap> => {
  const response = await fetch(new URL(`./screenshot-fixtures/${file}`, import.meta.url));
  if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
  return createImageBitmap(await response.blob());
};

const render = async (
  bitmap: ImageBitmap,
  rect: TRect,
  variant: (typeof VARIANTS)[number],
): Promise<ImageData> => {
  const width = Math.round(rect.width * variant.scale);
  const height = Math.round(rect.height * variant.scale);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, rect.x, rect.y, rect.width, rect.height, 0, 0, width, height);
  if (variant.shift) {
    const image = context.getImageData(0, 0, width, height);
    shiftColours(image, variant.shift);
    context.putImageData(image, 0, 0);
  }
  if (variant.jpeg !== undefined) {
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: variant.jpeg });
    context.drawImage(await createImageBitmap(blob), 0, 0);
  }
  return context.getImageData(0, 0, width, height);
};

const STATE_CODES = { absent: "a", present: "p", correct: "c" } as const;

const describeBoards = (boards: TBoard[]) =>
  boards.map((board) => ({
    rows: board.rows.map(
      (row) =>
        `${row.map((tile) => tile.letter).join("")} ${row
          .map((tile) => STATE_CODES[tile.state as keyof typeof STATE_CODES])
          .join("")}`,
    ),
    solved: board.solved,
  }));

const expected = (boards: string[][]) =>
  boards.map((rows) => ({ rows, solved: rows.at(-1)!.endsWith(" ccccc") }));

describe.each(FIXTURES)("$file", ({ file, boards, crops = [] }) => {
  const sources = [
    { name: "whole", rect: undefined, boards: boards.map((_, i) => i) },
    ...crops,
  ];
  describe.each(sources)("$name", (source) => {
    test.each(VARIANTS)("$name", async (variant) => {
      const bitmap = await loadBitmap(file);
      const rect = source.rect ?? { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
      const image = await render(bitmap, rect, variant);
      expect(describeBoards(readScreenshot(image))).toEqual(
        expected(source.boards.map((i) => boards[i]!)),
      );
    });
  });
});

test("a picture without a game in it is refused", async () => {
  const canvas = new OffscreenCanvas(200, 200);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#3366cc";
  context.fillRect(0, 0, 200, 200);
  expect(() => readScreenshot(context.getImageData(0, 0, 200, 200))).toThrow(
    "Couldn't find any submitted guesses",
  );
});
