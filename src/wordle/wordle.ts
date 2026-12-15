import { z } from "astro/zod";

import { WORDLE_WORDS } from "./word-list.js";

const REGEX = {
  available: /^[a-z]{0,26}$/iu,
  known: /^[a-z]{0,5}$/iu,
  pattern: /((\([a-z]+\))|[a-z*]){5}/iu,
  unavailable: /^[a-z]{0,26}$/iu,
  exclude: /\(([a-z]+)\)/giu,
  duplicate: /(.).*\1/iu,
};
const ALPHABETS = "abcdefghijklmnopqrstuvxwyz"; // cSpell: disable-line

const ARGUMENT_SCHEMA = z.object({
  available: z.string().regex(REGEX.available).default(ALPHABETS),
  known: z.string().regex(REGEX.known).default(""),
  pattern: z.string().regex(REGEX.pattern).default("*****"),
  distinct: z.boolean().default(false),
  unavailable: z.string().regex(REGEX.unavailable).default(""),
});

export type TArguments = z.input<typeof ARGUMENT_SCHEMA>;

export const findWordle = (parameters: TArguments): string[] => {
  const parse = ARGUMENT_SCHEMA.safeParse(parameters);
  if (!parse.success) throw new Error(z.prettifyError(parse.error));
  const { available, unavailable, pattern, known, distinct } = parse.data;

  const availableCharacters = unavailable
    ? available.replace(new RegExp(`[${unavailable}]`, "giu"), "")
    : available;

  const regex = new RegExp(
    pattern
      .replace(/\*/gu, `[${availableCharacters}]`)
      .replace(
        REGEX.exclude,
        (_, p1: string) =>
          `[${availableCharacters.replace(new RegExp(`[${p1}]`, "giu"), "")}]`,
      ),
    "iu",
  );

  const matches = WORDLE_WORDS.filter(
    (word) =>
      (!distinct || !REGEX.duplicate.test(word)) &&
      known.split("").every((character) => word.includes(character)) &&
      regex.test(word),
  );

  return matches;
};

export type TTileState = "absent" | "present" | "correct";

/** One tile of a guess: an uppercase letter and the color Wordle gave it. */
export type TTile = { letter: string; state: TTileState };

type TConstraints = {
  /** Per position: the confirmed letter (if any) and letters known not to be there. */
  positions: { right: string; wrong: string }[];
  unavailable: string;
};

/** Turns guesses (rows of tiles, possibly unfinished) into per-position and unavailable letters. */
const guessesToConstraints = (guesses: TTile[][]): TConstraints => {
  const right: string[] = Array.from({ length: 5 }, () => "");
  const wrong = Array.from({ length: 5 }, () => new Set<string>());
  const inWord = new Set<string>();

  for (const row of guesses) {
    row.forEach(({ letter, state }, i) => {
      if (state === "correct") right[i] = letter;
      if (state === "present") wrong[i]!.add(letter);
      if (state !== "absent") inWord.add(letter);
    });
  }

  const unavailable = new Set<string>();
  for (const row of guesses) {
    row.forEach(({ letter, state }, i) => {
      if (state !== "absent") return;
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

/** Words that fit the colors Wordle gave a set of guesses. */
export const findFromGuesses = (guesses: TTile[][]): string[] => {
  const { positions, unavailable } = guessesToConstraints(guesses);
  const known = new Set<string>();
  let pattern = "";
  for (const { right, wrong } of positions) {
    for (const ch of wrong) known.add(ch);
    if (right) pattern += right;
    else if (wrong) pattern += `(${wrong})`;
    else pattern += "*";
  }
  // More than five letters "in the word" can't all fit: the colours contradict each other.
  if (known.size > 5) return [];
  return findWordle({
    pattern: pattern.toLowerCase(),
    known: [...known].join("").toLowerCase(),
    unavailable: unavailable.toLowerCase(),
  });
};
