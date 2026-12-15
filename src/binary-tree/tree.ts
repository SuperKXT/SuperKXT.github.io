/** A full binary tree whose leaves are split as evenly as possible. */
export type TTreeNode = {
  leaves: number;
  depth: number;
  left?: TTreeNode;
  right?: TTreeNode;
};

export const MIN_LEAVES = 1;
export const MAX_LEAVES = 512;

export const clampLeaves = (value: number): number =>
  Number.isFinite(value)
    ? Math.min(MAX_LEAVES, Math.max(MIN_LEAVES, Math.round(value)))
    : MIN_LEAVES;

/** Builds the tree: every node gives half its leaves (rounded up) to the left. */
export const buildTree = (leaves: number, depth = 0): TTreeNode => {
  if (leaves <= 1) return { leaves: 1, depth };
  const leftLeaves = Math.ceil(leaves / 2);
  return {
    leaves,
    depth,
    left: buildTree(leftLeaves, depth + 1),
    right: buildTree(leaves - leftLeaves, depth + 1),
  };
};

/** The number of edges from the root to the deepest leaf. */
export const treeDepth = (leaves: number): number =>
  Math.ceil(Math.log2(Math.max(1, leaves)));

/**
 * Draws the tree with slashes. Each node owns a column range of a perfect
 * tree's layout; its branches start at the middle of the range and spread for
 * a quarter of its width, so they land on its children's joints.
 */
export const asciiTree = (leaves: number): string => {
  const depth = treeDepth(leaves);
  if (depth === 0) return "o";

  const width = 2 ** depth;
  const rows: string[][] = [];
  const put = (row: number, col: number, char: string) => {
    rows[row] ??= Array.from({ length: width }, () => " ");
    rows[row][col] = char;
  };

  const draw = (node: TTreeNode, start: number, span: number, top: number) => {
    if (!node.left || !node.right) return;
    const middle = start + span / 2;
    const height = Math.max(1, span / 4);
    for (let step = 0; step < height; step++) {
      put(top + step, middle - 1 - step, "/");
      put(top + step, middle + step, "\\");
    }
    draw(node.left, start, span / 2, top + height);
    draw(node.right, middle, span / 2, top + height);
  };

  draw(buildTree(leaves), 0, width, 0);
  return rows.map((row) => row.join("").trimEnd()).join("\n");
};

export type TLayoutNode = {
  x: number;
  y: number;
  leaves: number;
  parent?: { x: number; y: number };
};

/**
 * Positions every node for a drawing: leaves are spaced evenly from left to
 * right one unit apart, a parent sits above the middle of its children, and
 * each level is one unit down.
 */
export const layoutTree = (leaves: number): TLayoutNode[] => {
  const nodes: TLayoutNode[] = [];
  let nextLeaf = 0;

  const place = (node: TTreeNode, parent?: TLayoutNode): TLayoutNode => {
    const placed: TLayoutNode = { x: 0, y: node.depth, leaves: node.leaves };
    if (parent) placed.parent = { x: parent.x, y: parent.y };
    nodes.push(placed);
    if (!node.left || !node.right) {
      placed.x = nextLeaf++;
      return placed;
    }
    // Children need the parent's position for their edges: place them
    // first, then fix the parent and point the children back at it.
    const left = place(node.left, placed);
    const right = place(node.right, placed);
    placed.x = (left.x + right.x) / 2;
    left.parent = { x: placed.x, y: placed.y };
    right.parent = { x: placed.x, y: placed.y };
    return placed;
  };

  place(buildTree(leaves));
  return nodes;
};
