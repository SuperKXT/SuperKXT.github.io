/**
 * Reads real screenshots from screenshot-fixtures/, plus variants of each:
 * cropped to some of its boards, shrunk, enlarged and saved as a lossy JPEG.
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
];
// cspell:enable

/** Each way a screenshot is altered before reading it. */
const VARIANTS: { name: string; scale: number; jpeg?: number }[] = [
  { name: "as is", scale: 1 },
  { name: "shrunk", scale: 0.6 },
  { name: "enlarged", scale: 2 },
  { name: "as a JPEG", scale: 1, jpeg: 0.6 },
];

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
