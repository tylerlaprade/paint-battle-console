import {
  ATTR_BOLD,
  ATTR_DIM,
  ATTR_ITALIC,
  ATTR_UNDERLINE,
  CellBuffer,
  CssConsoleDriver,
  detectConsoleBrowser,
  parseColor,
  ViewportController,
} from "@textjs/core";
import { drawPixels } from "@textjs/core/experimental";

import {
  FOOTER_ROWS,
  MAX_SIZE_STEPS,
  NARROW_SIDE_DOCK,
  planFrame,
  splitFrame,
  wrapCells,
} from "./layout.js";
import { windowWithoutLeftChrome } from "./side_chrome.js";

const MIN_MS_BETWEEN_LOGS = 66;
const MIN_MS_AFTER_CLEAR = 110;
const FIREFOX_161_CONSOLE_PADDING_PX = 164;

const GAME_BG = parseColor("#000000");
const TEXT_FG = parseColor("#e0e0e0");

const ATTRS = [
  ["bold", ATTR_BOLD],
  ["dim", ATTR_DIM],
  ["italic", ATTR_ITALIC],
  ["underline", ATTR_UNDERLINE],
];

function attrsOf(cell) {
  let attrs = 0;
  for (const [name, flag] of ATTRS) {
    attrs += cell[name] ? flag : 0;
  }
  return attrs;
}

const colorOf = (css, fallback) => (css ? parseColor(css) : fallback);

const widthOf = (rows) => Math.max(1, ...rows.map((row) => row.length));

function paintCells(buffer, cells, at) {
  let { x } = at;
  for (const cell of cells) {
    if (x >= buffer.width) {
      return;
    }
    const fg = colorOf(cell.fg, TEXT_FG);
    const bg = colorOf(cell.bg, GAME_BG);
    x += Math.max(buffer.setCell(x, at.y, cell.ch, fg, bg, attrsOf(cell)), 1);
  }
}

function drawBoard(buffer, board, plan) {
  const width = board[0].length;
  const data = new Uint32Array(width * board.length * 2);
  for (const [row, cells] of board.entries()) {
    for (const [column, { top, bottom }] of cells.entries()) {
      data[2 * row * width + column] = colorOf(top, GAME_BG);
      data[(2 * row + 1) * width + column] = colorOf(bottom, GAME_BG);
    }
  }
  drawPixels(buffer, {
    x: 0,
    y: 0,
    width: plan.cols,
    height: plan.rows,
    source: { width, height: board.length * 2, data },
    fit: "fill",
  });
}

function textBuffer(rows) {
  const buffer = new CellBuffer(widthOf(rows), Math.max(1, rows.length));
  buffer.clear(GAME_BG, TEXT_FG);
  for (const [y, row] of rows.entries()) {
    paintCells(buffer, row, { x: 0, y });
  }
  return buffer;
}

function fillPanel(buffer, panel, panelBg, at) {
  const bg = colorOf(panelBg, GAME_BG);
  const width = Math.max(0, ...panel.map((row) => row.length));
  for (let y = 0; y < panel.length; y += 1) {
    for (let x = 0; x < width; x += 1) {
      buffer.setCell(at.x + x, at.y + y, " ", TEXT_FG, bg, 0);
    }
  }
}

function frameBuffer({ board, panel, panelBg }, plan, footer, consoleCols) {
  const width = Math.max(plan.width, Math.min(consoleCols, footer.length));
  const footerRows = wrapCells(footer, width).slice(0, FOOTER_ROWS);
  const buffer = new CellBuffer(width, plan.height + footerRows.length);
  buffer.clear(GAME_BG, TEXT_FG);
  fillPanel(buffer, panel, panelBg, plan.panelAt);
  for (const [y, row] of panel.entries()) {
    paintCells(buffer, row, { x: plan.panelAt.x, y: plan.panelAt.y + y });
  }
  for (const [y, row] of footerRows.entries()) {
    paintCells(buffer, row, { x: 0, y: plan.height + y });
  }
  if (board) {
    drawBoard(buffer, board, plan);
  }
  return buffer;
}

function createPainter(page, { rowsWhenTooSmall, rowsUntilMeasured }) {
  const driver = new CssConsoleDriver();
  const state = { sizeSteps: 0, frameFits: true };
  const { viewport } = page;
  const bufferFor = (content) => {
    if (content.kind === "text") {
      return textBuffer(content.rows);
    }
    if (!page.isMeasured()) {
      state.frameFits = false;
      return textBuffer(rowsUntilMeasured());
    }
    const split = splitFrame(content.rows);
    const grid = viewport.getSize();
    const plan = planFrame(split, grid, {
      sizeSteps: state.sizeSteps,
      footerLength: content.footer.length,
    });
    state.frameFits = plan.fits;
    return plan.fits
      ? frameBuffer(split, plan, content.footer, grid.cols)
      : textBuffer(rowsWhenTooSmall(plan));
  };
  return { state, render: (content) => driver.render(bufferFor(content)) };
}

const POINTER_EVENTS = ["pointermove", "pointerdown"];

function createViewport() {
  const page = windowWithoutLeftChrome(globalThis);
  const viewport = new ViewportController({
    responsive: true,
    window: page.view,
    fallbackCols: NARROW_SIDE_DOCK.cols,
    fallbackRows: NARROW_SIDE_DOCK.rows,
    ...(detectConsoleBrowser() === "firefox" && {
      consolePaddingX: FIREFOX_161_CONSOLE_PADDING_PX,
    }),
  });
  const onPointer = (event) => {
    if (page.measure(event)) {
      viewport.refresh(true);
    }
  };
  for (const type of POINTER_EVENTS) {
    globalThis.addEventListener(type, onPointer, { passive: true });
  }
  return {
    viewport,
    isMeasured: () => page.isMeasured(),
    dispose() {
      for (const type of POINTER_EVENTS) {
        globalThis.removeEventListener(type, onPointer);
      }
      viewport.dispose();
    },
  };
}

export function createScreen({
  rowsWhenTooSmall,
  rowsUntilMeasured,
  now = () => performance.now(),
}) {
  const page = createViewport();
  const { viewport } = page;
  const painter = createPainter(page, { rowsWhenTooSmall, rowsUntilMeasured });
  let pending = null;
  let shown = null;
  let timer = null;
  let nextPaintAt = 0;

  const paint = () => {
    timer = null;
    if (!pending) {
      return;
    }
    shown = pending;
    pending = null;
    const result = painter.render(shown);
    nextPaintAt =
      now() + (result.cleared ? MIN_MS_AFTER_CLEAR : MIN_MS_BETWEEN_LOGS);
  };

  const schedule = () => {
    if (timer === null) {
      timer = setTimeout(paint, Math.max(0, nextPaintAt - now()));
    }
  };

  const repaint = () => {
    pending ??= shown;
    schedule();
  };

  const unsubscribe = viewport.subscribe(repaint);

  return {
    showText(rows) {
      pending = { kind: "text", rows };
      schedule();
    },
    showFrame(rows, footer) {
      pending = { kind: "frame", rows, footer };
      schedule();
    },
    resize(delta) {
      painter.state.sizeSteps = Math.max(
        -MAX_SIZE_STEPS,
        Math.min(MAX_SIZE_STEPS, painter.state.sizeSteps + delta),
      );
      repaint();
    },
    frameFits() {
      return painter.state.frameFits;
    },
    dispose() {
      clearTimeout(timer);
      unsubscribe();
      page.dispose();
    },
  };
}
