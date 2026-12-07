const CONSOLE_CELL = Object.freeze({ width: 0.602 * 12, height: 14 });
const CELL_WIDTH_PER_HEIGHT = CONSOLE_CELL.width / CONSOLE_CELL.height;
const PANEL_GAP = 2;
export const FOOTER_ROWS = 3;
const CONSOLE_PROMPT_ROWS = 1;
const MIN_BOARD_COLS = 12;
const MAX_BOARD_SCALE = 2;
const SIZE_STEP = 1.15;
const YOUR_SEAT = "You";
export const MAX_SIZE_STEPS = 8;
export const NARROW_SIDE_DOCK = Object.freeze({ cols: 47, rows: 50 });
export const NO_HEADER = Object.freeze({ rows: [], picture: null });

function baseBackground(rows) {
  const counts = new Map();
  for (const cell of rows.flat()) {
    counts.set(cell.bg, (counts.get(cell.bg) ?? 0) + 1);
  }
  let base = null;
  let most = 0;
  for (const [bg, count] of counts) {
    if (count <= most) {
      continue;
    }
    base = bg;
    most = count;
  }
  return base;
}

const blankOn = (background) => (cell) =>
  cell.ch.trim() === "" && (!cell.bg || cell.bg === background);

function trimRows(rows, isBlank) {
  const trimmed = rows.map((row) => {
    let end = row.length;
    while (end > 0 && isBlank(row[end - 1])) {
      end -= 1;
    }
    return row.slice(0, end);
  });
  const first = trimmed.findIndex((row) => row.length > 0);
  if (first === -1) {
    return [];
  }
  const last = trimmed.findLastIndex((row) => row.length > 0);
  return trimmed.slice(first, last + 1);
}

function trimPanel(rows) {
  const background = baseBackground(rows);
  const isBlank = blankOn(background);
  const kept = trimRows(rows, isBlank);
  const indent = Math.min(
    ...kept.map((row) => {
      const index = row.findIndex((cell) => !isBlank(cell));
      return index === -1 ? Number.POSITIVE_INFINITY : index;
    }),
  );
  const panel = Number.isFinite(indent)
    ? kept.map((row) => row.slice(indent))
    : [];
  return { panel, panelBg: background };
}

function boardBounds(rows) {
  const bounds = {
    top: -1,
    bottom: -1,
    left: Number.POSITIVE_INFINITY,
    right: -1,
  };
  for (const [y, row] of rows.entries()) {
    for (const [x, cell] of row.entries()) {
      if (!cell.halfBlock) {
        continue;
      }
      bounds.top = bounds.top < 0 ? y : bounds.top;
      bounds.bottom = y;
      bounds.left = Math.min(bounds.left, x);
      bounds.right = Math.max(bounds.right, x);
    }
  }
  return bounds.top < 0 ? null : bounds;
}

export function yourSeatColor(rows) {
  for (const row of rows) {
    const at = row.findIndex(
      (_, index) =>
        YOUR_SEAT ===
        row
          .slice(index, index + YOUR_SEAT.length)
          .map((cell) => cell.ch)
          .join(""),
    );
    if (at !== -1) {
      return row[at].fg;
    }
  }
  return null;
}

export function splitFrame(rows) {
  const bounds = boardBounds(rows);
  if (!bounds) {
    return { board: null, ...trimPanel(rows) };
  }
  const board = rows.slice(bounds.top, bounds.bottom + 1).map((row) =>
    Array.from({ length: bounds.right - bounds.left + 1 }, (_, offset) => {
      const cell = row[bounds.left + offset];
      if (!cell) {
        return { top: null, bottom: null };
      }
      return { top: cell.halfBlock ? cell.fg : cell.bg, bottom: cell.bg };
    }),
  );
  return {
    board,
    ...trimPanel(rows.map((row) => row.slice(bounds.right + 1))),
  };
}

const widthOf = (rows) => Math.max(0, ...rows.map((row) => row.length));

function boardRowsFor(cols, board) {
  const pixelWidth = board[0].length;
  const pixelHeight = board.length * 2;
  return Math.max(
    1,
    Math.round((cols * CELL_WIDTH_PER_HEIGHT * pixelHeight) / pixelWidth),
  );
}

function boardColsFor(rows, board) {
  const pixelWidth = board[0].length;
  const pixelHeight = board.length * 2;
  return Math.floor(
    (rows * pixelWidth) / (CELL_WIDTH_PER_HEIGHT * pixelHeight),
  );
}

function footerRowsAt(width, footerLength) {
  if (footerLength === 0) {
    return 0;
  }
  return Math.min(
    FOOTER_ROWS,
    Math.ceil((footerLength * 1.15) / Math.max(1, width)),
  );
}

function placements(board, panel, grid, footerLength) {
  const panelWidth = widthOf(panel);
  const panelHeight = panel.length;
  const roomAbove =
    grid.rows - CONSOLE_PROMPT_ROWS - footerRowsAt(grid.cols, footerLength);
  const beside = {
    placement: "beside",
    byWidth: grid.cols - PANEL_GAP - panelWidth,
    byHeight: panelHeight <= roomAbove ? boardColsFor(roomAbove, board) : 0,
  };
  const below = {
    placement: "below",
    byWidth: panelWidth <= grid.cols ? grid.cols : 0,
    byHeight: boardColsFor(roomAbove - 1 - panelHeight, board),
  };
  return [beside, below].map((option) => ({
    ...option,
    cols: Math.min(option.byWidth, option.byHeight),
  }));
}

function tooSmall(options) {
  const isTooNarrow = options.every(
    (option) => option.byWidth < MIN_BOARD_COLS,
  );
  const isTooShort = options.every(
    (option) => option.byHeight < MIN_BOARD_COLS,
  );
  const isTooSmallBoth = !(isTooNarrow || isTooShort);
  return {
    fits: false,
    isTooNarrow: isTooNarrow || isTooSmallBoth,
    isTooShort: isTooShort || isTooSmallBoth,
  };
}

export function planFrame(
  { board, panel },
  grid,
  { sizeSteps = 0, footerLength = 0 } = {},
) {
  const panelWidth = widthOf(panel);
  if (!board) {
    return {
      fits: true,
      placement: "beside",
      cols: 0,
      rows: 0,
      width: panelWidth,
      height: panel.length,
      panelAt: { x: 0, y: 0 },
    };
  }
  const options = placements(board, panel, grid, footerLength);
  const [best] = options.toSorted((a, b) => b.cols - a.cols);
  const naturalCols = board[0].length;
  const fitted = Math.min(best.cols, naturalCols * MAX_BOARD_SCALE);
  if (fitted < MIN_BOARD_COLS) {
    return tooSmall(options);
  }
  const cols = Math.max(
    MIN_BOARD_COLS,
    Math.min(
      naturalCols * MAX_BOARD_SCALE,
      Math.round(fitted * SIZE_STEP ** sizeSteps),
    ),
  );
  const rows = boardRowsFor(cols, board);
  if (best.placement === "beside") {
    return {
      fits: true,
      placement: "beside",
      cols,
      rows,
      width: cols + PANEL_GAP + panelWidth,
      height: Math.max(rows, panel.length),
      panelAt: { x: cols + PANEL_GAP, y: 0 },
    };
  }
  return {
    fits: true,
    placement: "below",
    cols,
    rows,
    width: Math.max(cols, panelWidth),
    height: rows + 1 + panel.length,
    panelAt: { x: 0, y: rows + 1 },
  };
}

export function chooseLayout(split, grid, layouts, { sizeSteps = 0 } = {}) {
  for (const layout of layouts) {
    const header = layout.header ? layout.header(grid) : NO_HEADER;
    const plan =
      header &&
      planFrame(
        split,
        { ...grid, rows: grid.rows - header.rows.length },
        { sizeSteps, footerLength: layout.footer.length },
      );
    if (plan?.fits) {
      return { plan, header, footer: layout.footer, consoleCols: grid.cols };
    }
  }
  return {
    plan: planFrame(split, grid, {
      sizeSteps,
      footerLength: layouts.at(-1).footer.length,
    }),
  };
}

export function wrapCells(cells, width) {
  const lines = [];
  let rest = cells;
  while (rest.length > width) {
    const space = rest
      .slice(0, width + 1)
      .findLastIndex((cell) => cell.ch === " ");
    const end = space > 0 ? space : width;
    lines.push(rest.slice(0, end));
    rest = rest.slice(end);
    while (rest[0]?.ch === " ") {
      rest = rest.slice(1);
    }
  }
  lines.push(rest);
  return lines;
}
