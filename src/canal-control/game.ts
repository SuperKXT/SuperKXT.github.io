/**
 * Canal Control's rules, free of the DOM. Every wave the water moves one tile
 * on from the valve, through the pipes the player places, and must reach the
 * drain after passing through enough of them. The board's edges wrap around.
 */

export const SIZE = 10;
export const QUEUE_LENGTH = 5;
/** Time between waves while sped up, the same on every level. */
export const FAST_WAVE_MS = 250;

export type TSide = "n" | "e" | "s" | "w";
/** Straights, a cross, and elbows named by the two sides they join. */
export type TPiece = "h" | "v" | "cross" | "nw" | "ne" | "sw" | "se";

export const OPPOSITE: Record<TSide, TSide> = { n: "s", e: "w", s: "n", w: "e" };
const SIDES: readonly TSide[] = ["n", "e", "s", "w"];
const STEP: Record<TSide, readonly [number, number]> = {
  n: [0, -1],
  e: [1, 0],
  s: [0, 1],
  w: [-1, 0],
};

/** Each piece's channels: a cross has two, every other piece one. */
export const CHANNELS: Record<TPiece, readonly (readonly [TSide, TSide])[]> = {
  h: [["w", "e"]],
  v: [["n", "s"]],
  cross: [
    ["w", "e"],
    ["n", "s"],
  ],
  nw: [["n", "w"]],
  ne: [["n", "e"]],
  sw: [["s", "w"]],
  se: [["s", "e"]],
};

/** Straights come up twice as often as anything else. */
const BAG: readonly TPiece[] = ["h", "h", "v", "v", "cross", "nw", "ne", "sw", "se"];

export const POINTS = {
  pipe: 50,
  /** Extra for sending water through both halves of a cross. */
  crossBonus: 100,
  replace: -40,
  clearPerLevel: 100,
} as const;

export const levelRules = (level: number) => ({
  /** Pipes the water must pass through before it reaches the drain; capped
   *  well under what the board can hold, so no level is out of reach. */
  required: Math.min(level + 4, 40),
  /** Time between waves: 50 seconds on level one, 5 less each level after. */
  waveMs: Math.max(5, 55 - level * 5) * 1_000,
});

export type TCell =
  | { kind: "empty" }
  | { kind: "pipe"; piece: TPiece; filled: boolean[] }
  /** The valve, and the side it opens to. */
  | { kind: "start"; side: TSide }
  /** The drain, and the side it takes water from. */
  | { kind: "end"; side: TSide };

export type TPhase = "ready" | "playing" | "cleared" | "over";

export type TEvent =
  | {
      type: "flow";
      index: number;
      channel: number;
      from: TSide;
      to: TSide;
      points: number;
    }
  | { type: "cleared"; bonus: number }
  | { type: "spill"; index: number }
  | { type: "short"; missing: number };

export type TPlaceResult =
  | { ok: true; replaced: boolean; piece: TPiece }
  | { ok: false };

type TRandom = () => number;

export const indexOf = (x: number, y: number) => y * SIZE + x;
export const pointOf = (index: number) =>
  [index % SIZE, Math.floor(index / SIZE)] as const;

const wrap = (value: number) => (value + SIZE) % SIZE;

/** Whether a side of a tile is on the board's outer edge. */
export const facesEdge = (index: number, side: TSide) => {
  const [x, y] = pointOf(index);
  return (
    (side === "n" && y === 0) ||
    (side === "s" && y === SIZE - 1) ||
    (side === "w" && x === 0) ||
    (side === "e" && x === SIZE - 1)
  );
};

/**
 * Whether a tank and a drain make a fair level: both open onto the board,
 * not over its edge; the tiles they open onto are different, free, and a few
 * steps apart, so the level is always winnable with the pipes it asks for.
 */
export const fairLayout = (
  start: number,
  startSide: TSide,
  end: number,
  endSide: TSide,
) => {
  if (start === end) return false;
  if (facesEdge(start, startSide) || facesEdge(end, endSide)) return false;
  const out = neighbor(start, startSide);
  const into = neighbor(end, endSide);
  if (out === end || into === start || out === into) return false;
  const [ox, oy] = pointOf(out);
  const [ix, iy] = pointOf(into);
  return Math.abs(ox - ix) + Math.abs(oy - iy) >= 3;
};

export const neighbor = (index: number, side: TSide) => {
  const [x, y] = pointOf(index);
  const [dx, dy] = STEP[side];
  return indexOf(wrap(x + dx), wrap(y + dy));
};

export class CanalGame {
  level = 1;
  score = 0;
  phase: TPhase = "ready";
  grid: TCell[] = [];
  queue: TPiece[] = [];
  filled = 0;
  startIndex = 0;
  endIndex = 0;
  /** Time until the next wave, in normal-speed milliseconds. */
  waveLeft = 0;
  fast = false;

  /** Where the water is and the side it will leave by. */
  private water = { index: 0, exit: "e" as TSide };
  private readonly random: TRandom;

  constructor(random: TRandom = Math.random) {
    this.random = random;
    this.layOut(1);
  }

  get rules() {
    return levelRules(this.level);
  }

  get remaining() {
    return Math.max(0, this.rules.required - this.filled);
  }

  /** How many times faster than normal the waves are coming. */
  private get pace() {
    return this.fast ? this.rules.waveMs / FAST_WAVE_MS : 1;
  }

  /** Real seconds until the next wave, at the current speed. */
  get secondsToWave() {
    return Math.max(0, Math.ceil(this.waveLeft / this.pace / 1_000));
  }

  newGame() {
    this.score = 0;
    this.layOut(1);
    this.phase = "playing";
  }

  nextLevel() {
    this.layOut(this.level + 1);
    this.phase = "playing";
  }

  /** Whether a tile can take the next piece, and what placing it would do. */
  placement(index: number): "place" | "replace" | "blocked" {
    const cell = this.grid[index];
    if (!cell || this.phase !== "playing") return "blocked";
    if (cell.kind === "empty") return "place";
    if (cell.kind === "pipe" && !cell.filled.includes(true)) return "replace";
    return "blocked";
  }

  place(index: number): TPlaceResult {
    const action = this.placement(index);
    const piece = this.queue[0];
    if (action === "blocked" || !piece) return { ok: false };

    this.grid[index] = {
      kind: "pipe",
      piece,
      filled: CHANNELS[piece].map(() => false),
    };
    this.queue = [...this.queue.slice(1), this.draw()];
    if (action === "replace") {
      this.score = Math.max(0, this.score + POINTS.replace);
    }
    return { ok: true, replaced: action === "replace", piece };
  }

  /** Toggles fast waves, as Space did in the original. */
  toggleFast() {
    if (this.phase === "playing") this.fast = !this.fast;
  }

  /** Advances time by `ms` of real time, and reports what the water did. */
  tick(ms: number): TEvent[] {
    const events: TEvent[] = [];
    if (this.phase !== "playing") return events;
    this.waveLeft -= ms * this.pace;
    while (this.phase === "playing" && this.waveLeft <= 0) {
      events.push(this.advance());
      this.waveLeft += this.rules.waveMs;
    }
    return events;
  }

  /** Moves the water into the next tile. */
  private advance(): TEvent {
    const index = neighbor(this.water.index, this.water.exit);
    const entry = OPPOSITE[this.water.exit];
    const cell = this.grid[index];

    if (cell?.kind === "end" && entry === cell.side) {
      if (this.remaining > 0) {
        this.phase = "over";
        return { type: "short", missing: this.remaining };
      }
      this.phase = "cleared";
      const bonus = POINTS.clearPerLevel * this.level;
      this.score += bonus;
      return { type: "cleared", bonus };
    }

    if (cell?.kind === "pipe") {
      const channel = CHANNELS[cell.piece].findIndex(
        ([a, b], i) => (a === entry || b === entry) && !cell.filled[i],
      );
      const sides = CHANNELS[cell.piece][channel];
      if (sides) {
        const exit = sides[0] === entry ? sides[1] : sides[0];
        cell.filled[channel] = true;
        const points =
          POINTS.pipe +
          (cell.filled.length > 1 && cell.filled.every(Boolean)
            ? POINTS.crossBonus
            : 0);
        this.score += points;
        this.filled += 1;
        this.water = { index, exit };
        return { type: "flow", index, channel, from: entry, to: exit, points };
      }
    }

    this.phase = "over";
    return { type: "spill", index };
  }

  private pick<T>(items: readonly T[]): T {
    const item = items[Math.floor(this.random() * items.length)];
    if (item === undefined) throw new Error("Nothing to pick from");
    return item;
  }

  private draw(): TPiece {
    return BAG[Math.floor(this.random() * BAG.length)] ?? "h";
  }

  /** Lays out an empty board with a valve and a drain far enough apart. */
  private layOut(level: number) {
    this.level = level;
    this.filled = 0;
    this.fast = false;
    this.waveLeft = this.rules.waveMs;
    this.queue = Array.from({ length: QUEUE_LENGTH }, () => this.draw());

    const cellCount = SIZE * SIZE;
    for (;;) {
      const start = Math.floor(this.random() * cellCount);
      const end = Math.floor(this.random() * cellCount);
      const startSide = this.pick(SIDES);
      const endSide = this.pick(SIDES);
      if (!fairLayout(start, startSide, end, endSide)) continue;

      this.grid = Array.from({ length: cellCount }, (): TCell => ({ kind: "empty" }));
      this.grid[start] = { kind: "start", side: startSide };
      this.grid[end] = { kind: "end", side: endSide };
      this.startIndex = start;
      this.endIndex = end;
      this.water = { index: start, exit: startSide };
      return;
    }
  }
}
