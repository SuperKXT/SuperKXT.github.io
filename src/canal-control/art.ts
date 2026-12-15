/**
 * SVG markup for tiles, drawn on a 100 × 100 box. A pipe is a tube: an ink
 * outline, the metal, and a highlight down its middle. Water fills the
 * whole tube; the game runs it in with a dash animation.
 */
import { CHANNELS, OPPOSITE, type TCell, type TPiece, type TSide } from "./game.ts";

type TPoint = readonly [number, number];

/** Where a route meets a side, `offset` units up or left of the middle. */
const edgePoint = (side: TSide, offset: number): TPoint => {
  const at = 50 - offset;
  if (side === "n") return [at, 0];
  if (side === "s") return [at, 100];
  if (side === "w") return [0, at];
  return [100, at];
};

const CORNER: Record<string, TPoint> = {
  nw: [0, 0],
  ne: [100, 0],
  sw: [0, 100],
  se: [100, 100],
};

/** Where an arc of radius `radius` around `corner` meets a side. */
const arcPoint = (side: TSide, corner: TPoint, radius: number): TPoint => {
  const [cx, cy] = corner;
  const along = (c: number) => (c === 0 ? radius : 100 - radius);
  if (side === "n") return [along(cx), 0];
  if (side === "s") return [along(cx), 100];
  if (side === "w") return [0, along(cy)];
  return [100, along(cy)];
};

/**
 * The path from side `from` to side `to`: a straight line, or a quarter
 * circle around the corner the two sides share. `offset` draws a parallel
 * line, for the highlight.
 */
export const routePath = (from: TSide, to: TSide, offset = 0) => {
  if (OPPOSITE[from] === to) {
    const [ax, ay] = edgePoint(from, offset);
    const [bx, by] = edgePoint(to, offset);
    return `M${ax} ${ay}L${bx} ${by}`;
  }
  const vertical = from === "n" || from === "s" ? from : to;
  const horizontal = from === "n" || from === "s" ? to : from;
  const corner = CORNER[vertical + horizontal] ?? [0, 0];
  const radius = 50 - Math.abs(offset);
  const [ax, ay] = arcPoint(from, corner, radius);
  const [bx, by] = arcPoint(to, corner, radius);
  // Sweep clockwise when the turn from a to b around the corner is clockwise.
  const angle = (x: number, y: number) => Math.atan2(y - corner[1], x - corner[0]);
  const turn = (angle(bx, by) - angle(ax, ay) + 2 * Math.PI) % (2 * Math.PI);
  return `M${ax} ${ay}A${radius} ${radius} 0 0 ${turn < Math.PI ? 1 : 0} ${bx} ${by}`;
};

/** Between the middle of the tile and a side, for the valve and the drain;
 *  `inward` draws it from the side to the middle. */
const stubPath = (side: TSide, offset = 0, inward = false) => {
  const [x, y] = edgePoint(side, offset);
  const [mx, my] = side === "n" || side === "s" ? [50 - offset, 50] : [50, 50 - offset];
  return inward ? `M${x} ${y}L${mx} ${my}` : `M${mx} ${my}L${x} ${y}`;
};

/** The highlight runs down the middle of every tube: an off-center one
 *  would switch sides where some bends meet a straight. */
const HIGHLIGHT = 0;

/** One tube: its outline, metal, highlight, and empty water. */
const tube = (d: string, shine: string, channel: number) =>
  `<g class="tube">
    <path class="outline" d="${d}"/>
    <path class="metal" d="${d}"/>
    <path class="shine" d="${shine}"/>
    <path class="water" data-channel="${channel}" d="${d}" pathLength="1"/>
    <path class="water-shine" data-channel="${channel}" d="${shine}" pathLength="1"/>
  </g>`;

const svg = (inner: string) =>
  `<svg class="art" viewBox="0 0 100 100" aria-hidden="true">${inner}</svg>`;

/** A piece's tubes. In a cross the vertical tube passes over the other. */
export const pieceShapes = (piece: TPiece) =>
  CHANNELS[piece]
    .map(([a, b], i) => tube(routePath(a, b), routePath(a, b, HIGHLIGHT), i))
    .join("");

export const pieceSvg = (piece: TPiece) => svg(pieceShapes(piece));

export const cellSvg = (cell: TCell) => {
  switch (cell.kind) {
    case "empty":
      return "";
    case "pipe":
      return pieceSvg(cell.piece);
    case "start":
      // A round tank of water with a full pipe out of its open side.
      return svg(
        `<g class="tube full">
          <path class="outline" d="${stubPath(cell.side)}"/>
          <path class="water" d="${stubPath(cell.side)}"/>
          <path class="water-shine" d="${stubPath(cell.side, HIGHLIGHT)}"/>
        </g>
        <g class="tank-body">
          <circle class="tank" cx="50" cy="50" r="31"/>
          <clipPath id="tank-clip"><circle cx="50" cy="50" r="27"/></clipPath>
          <g clip-path="url(#tank-clip)">
            <path class="waves" d="M10 44q4.5-6 9 0t9 0 9 0 9 0 9 0 9 0 9 0 9 0 9 0M10 58q4.5-6 9 0t9 0 9 0 9 0 9 0 9 0 9 0 9 0 9 0"/>
          </g>
        </g>`,
      );
    case "end":
      // A square grate fed by a pipe from its open side.
      return svg(
        tube(stubPath(cell.side, 0, true), stubPath(cell.side, HIGHLIGHT, true), 0) +
          `<g class="drain-body">
            <rect class="drain" x="22" y="22" width="56" height="56" rx="10"/>
            <path class="grate" d="M34 38h32M34 50h32M34 62h32"/>
          </g>`,
      );
  }
};

/** The water's path across a tile, drawn from where it comes in. */
export const waterPaths = (from: TSide, to: TSide) => [
  routePath(from, to),
  routePath(from, to, HIGHLIGHT),
];

const SIDE_NAME: Record<TSide, string> = {
  n: "top",
  e: "right",
  s: "bottom",
  w: "left",
};

const PIECE_NAME: Record<TPiece, string> = {
  h: "straight pipe, left to right",
  v: "straight pipe, top to bottom",
  cross: "cross pipe",
  nw: "bend, top to left",
  ne: "bend, top to right",
  sw: "bend, bottom to left",
  se: "bend, bottom to right",
};

export const pieceName = (piece: TPiece) => PIECE_NAME[piece];

export const cellName = (cell: TCell) => {
  switch (cell.kind) {
    case "empty":
      return "empty";
    case "pipe":
      return cell.filled.some(Boolean)
        ? `${PIECE_NAME[cell.piece]}, has water`
        : PIECE_NAME[cell.piece];
    case "start":
      return `water tank, opens to the ${SIDE_NAME[cell.side]}`;
    case "end":
      return `drain, takes water from the ${SIDE_NAME[cell.side]}`;
  }
};
