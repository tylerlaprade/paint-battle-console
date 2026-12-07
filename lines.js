import { BLANK_STYLE } from "./frame_cells.js";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export const DIM = { fg: "#8a8a8a" };
export const KEY = { bold: true };

export function run(text, style = {}) {
  return { text, style: { ...BLANK_STYLE, ...style } };
}

export function line(...runs) {
  return runs.flatMap(({ text, style }) =>
    Array.from(graphemes.segment(text), ({ segment }) => ({
      ...style,
      ch: segment,
    })),
  );
}

export function padded(rows, { left = 2, top = 1 } = {}) {
  const margin = line(run(" ".repeat(left)));
  return [
    ...Array.from({ length: top }, () => []),
    ...rows.map((row) => (row.length > 0 ? [...margin, ...row] : row)),
  ];
}
