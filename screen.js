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
  chooseLayout,
  FOOTER_ROWS,
  MAX_SIZE_STEPS,
  SMALLEST_CONSOLE,
  splitFrame,
  wrapCells,
} from "./layout.js";
import { measuredWindow } from "./side_chrome.js";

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

function drawPicture(buffer, picture, area) {
  const width = picture[0].length;
  const data = new Uint32Array(width * picture.length * 2);
  for (const [row, cells] of picture.entries()) {
    for (const [column, { top, bottom }] of cells.entries()) {
      data[2 * row * width + column] = colorOf(top, GAME_BG);
      data[(2 * row + 1) * width + column] = colorOf(bottom, GAME_BG);
    }
  }
  drawPixels(buffer, {
    ...area,
    source: { width, height: picture.length * 2, data },
    fit: "fill",
  });
}

function headerWidth({ rows, picture }) {
  const pictureEnd = picture ? picture.at.x + picture.cells[0].length : 0;
  return Math.max(pictureEnd, ...rows.map((row) => row.length)) + 1;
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

function frameBuffer(
  { board, panel, panelBg },
  { plan, footer, consoleCols, header },
) {
  const top = header.rows.length;
  const width = Math.max(
    plan.width,
    Math.min(consoleCols, footer.length),
    headerWidth(header),
  );
  const footerRows = wrapCells(footer, width).slice(0, FOOTER_ROWS);
  const buffer = new CellBuffer(width, top + plan.height + footerRows.length);
  buffer.clear(GAME_BG, TEXT_FG);
  for (const [y, row] of header.rows.entries()) {
    paintCells(buffer, row, { x: 0, y });
  }
  if (header.picture) {
    const { at, cells } = header.picture;
    drawPicture(buffer, cells, {
      ...at,
      width: cells[0].length,
      height: cells.length,
    });
  }
  const panelAt = { x: plan.panelAt.x, y: plan.panelAt.y + top };
  fillPanel(buffer, panel, panelBg, panelAt);
  for (const [y, row] of panel.entries()) {
    paintCells(buffer, row, { x: panelAt.x, y: panelAt.y + y });
  }
  for (const [y, row] of footerRows.entries()) {
    paintCells(buffer, row, { x: 0, y: top + plan.height + y });
  }
  if (board) {
    drawPicture(buffer, board, {
      x: 0,
      y: top,
      width: plan.cols,
      height: plan.rows,
    });
  }
  return buffer;
}

function createPainter(page, { rowsWhenTooSmall }) {
  const state = { sizeSteps: 0, frameFits: true };
  const { viewport } = page;
  const driver = new CssConsoleDriver();
  const bufferFor = (content) => {
    if (content.kind === "text") {
      return textBuffer(content.rows);
    }
    const split = splitFrame(content.rows);
    const choice = chooseLayout(split, viewport.getSize(), content.layouts, {
      sizeSteps: state.sizeSteps,
    });
    state.frameFits = choice.plan.fits;
    return choice.plan.fits
      ? frameBuffer(split, choice)
      : textBuffer(rowsWhenTooSmall(choice.plan));
  };
  return { state, render: (content) => driver.render(bufferFor(content)) };
}

const POINTER_EVENTS = ["pointermove", "pointerdown"];

function createViewport(largestPage) {
  const page = measuredWindow(globalThis, largestPage);
  const viewport = new ViewportController({
    responsive: true,
    window: page.view,
    fallbackCols: SMALLEST_CONSOLE.cols,
    fallbackRows: SMALLEST_CONSOLE.rows,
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
  largestPage,
  now = () => performance.now(),
}) {
  const page = createViewport(largestPage);
  const { viewport } = page;
  const painter = createPainter(page, { rowsWhenTooSmall });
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
    showFrame(rows, layouts) {
      pending = { kind: "frame", rows, layouts };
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
