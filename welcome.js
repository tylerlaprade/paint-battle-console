import { DIM, KEY, line, padded, run } from "./lines.js";

const PAINT = ["#f27a1f", "#379df2", "#4fc94a", "#e04cb8", "#f2c033"];
const WORDS = ["PAINT", "BATTLE"];
const GLYPHS = new Map([
  ["P", ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."]],
  ["A", [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"]],
  ["I", ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"]],
  ["N", ["#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#", "#...#"]],
  ["T", ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."]],
  ["B", ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."]],
  ["L", ["#....", "#....", "#....", "#....", "#....", "#....", "#####"]],
  ["E", ["#####", "#....", "#....", "####.", "#....", "#....", "#####"]],
]);
const DRIP_COLUMNS = new Map([
  ["I", 1],
  ["L", 3],
  ["E", 2],
]);
const DRIP_GAP = 1;
const DRIP_ROWS = DRIP_GAP + 1;
const LETTER_GAP = 1;
const WORD_GAP = 3;
const LINE_GAP = 2;
const MARGIN = 1;
const SPARE_COLUMNS = 2;
const MAX_SCALE = 2;
const empty = (width) => Array.from({ length: width }, () => null);

function letterPixels(ch, color) {
  const glyph = GLYPHS.get(ch);
  const dripColumn = DRIP_COLUMNS.get(ch);
  const marks = glyph.map((row) =>
    [...row].map((mark) => (mark === "#" ? color : null)),
  );
  const drips = Array.from({ length: DRIP_ROWS }, (_row, y) =>
    Array.from({ length: glyph[0].length }, (_cell, x) =>
      dripColumn === x && y >= DRIP_GAP ? color : null,
    ),
  );
  return [...marks, ...drips];
}

function beside(blocks, gap) {
  return blocks[0].map((_row, y) =>
    blocks.flatMap((block, index) =>
      index === 0 ? block[y] : [...empty(gap), ...block[y]],
    ),
  );
}

function wordBlocks() {
  let painted = 0;
  return WORDS.map((word) =>
    beside(
      [...word].map((ch) => {
        const color = PAINT[painted % PAINT.length];
        painted += 1;
        return letterPixels(ch, color);
      }),
      LETTER_GAP,
    ),
  );
}

function centeredIn(block, width) {
  const left = Math.floor((width - block[0].length) / 2);
  return block.map((row) => [
    ...empty(left),
    ...row,
    ...empty(width - left - row.length),
  ]);
}

function stacked(blocks) {
  const width = Math.max(...blocks.map((block) => block[0].length));
  const gap = Array.from({ length: LINE_GAP }, () => empty(width));
  return blocks
    .map((block) => centeredIn(block, width))
    .flatMap((block, index) => (index === 0 ? block : [...gap, ...block]));
}

const BLOCKS = wordBlocks();
const ONE_LINE = beside(BLOCKS, WORD_GAP);
const TWO_LINES = stacked(BLOCKS);

function scaled(pixels, scale) {
  return pixels.flatMap((row) =>
    Array.from({ length: scale }, () =>
      row.flatMap((color) => Array.from({ length: scale }, () => color)),
    ),
  );
}

function pictureCells(pixels, scale) {
  const big = scaled(pixels, scale);
  const cells = [];
  for (let y = 0; y < big.length; y += 2) {
    cells.push(
      big[y].map((top, x) => ({ top, bottom: big[y + 1]?.[x] ?? null })),
    );
  }
  return cells;
}

function title(cols) {
  const room = cols - MARGIN - SPARE_COLUMNS;
  const oneLineScale = Math.min(
    MAX_SCALE,
    Math.floor(room / ONE_LINE[0].length),
  );
  if (oneLineScale > 0) {
    return pictureCells(ONE_LINE, oneLineScale);
  }
  return room >= TWO_LINES[0].length ? pictureCells(TWO_LINES, 1) : null;
}

const KEYS = [
  line(
    run("w a s d", KEY),
    run(" then ", DIM),
    run("Enter", KEY),
    run("   move one step", DIM),
  ),
  line(
    run("↑", KEY),
    run(" then ", DIM),
    run("Enter", KEY),
    run("         repeat your last move", DIM),
  ),
  line(run("The bots move only when you do.", DIM)),
];

const KEY_ROWS = [...padded(KEYS, { top: 0 }), []];

export function titleAndKeys({ cols, dock }) {
  const isSizeKnown = dock !== "undocked";
  const cells = isSizeKnown ? title(cols) : null;
  if (!cells) {
    return null;
  }
  const titleArea = Array.from({ length: cells.length + 2 }, () => []);
  return {
    rows: [...titleArea, ...KEY_ROWS],
    picture: { at: { x: MARGIN, y: 1 }, cells },
  };
}

export function keysOnly() {
  return { rows: KEY_ROWS, picture: null };
}
