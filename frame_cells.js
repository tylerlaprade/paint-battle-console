const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
const UPPER_HALF_BLOCK = "▀";
const CSS_COLOR = /rgba?\([^)]*\)|#[0-9a-f]{3,8}\b|transparent/giu;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export const BLANK_STYLE = Object.freeze({
  fg: null,
  bg: null,
  halfBlock: false,
  bold: false,
  dim: false,
  italic: false,
  underline: false,
});

function cssColor(value) {
  return !value || value === "transparent" ? null : value;
}

function halfBlockColors(backgroundImage) {
  if (!backgroundImage?.includes("linear-gradient")) {
    return null;
  }
  const [top, bottom] = backgroundImage.match(CSS_COLOR) ?? [];
  return { top: cssColor(top), bottom: cssColor(bottom) };
}

function isBold(fontWeight) {
  return fontWeight === "bold" || Number(fontWeight) >= 600;
}

export function cellStyle(style, inherited) {
  const halves = halfBlockColors(style.backgroundImage);
  const decoration = `${style.textDecoration ?? ""} ${style.textDecorationLine ?? ""}`;
  return {
    fg: halves ? halves.top : (cssColor(style.color) ?? inherited.fg),
    bg: halves
      ? halves.bottom
      : (cssColor(style.backgroundColor) ?? inherited.bg),
    halfBlock: Boolean(halves) || inherited.halfBlock,
    bold: inherited.bold || isBold(style.fontWeight),
    dim: inherited.dim || style.opacity === "0.5",
    italic: inherited.italic || style.fontStyle === "italic",
    underline: inherited.underline || decoration.includes("underline"),
  };
}

function appendText(rows, data, style) {
  for (const { segment } of graphemes.segment(data)) {
    if (segment === "\n") {
      rows.push([]);
    } else {
      rows
        .at(-1)
        .push({ ...style, ch: style.halfBlock ? UPPER_HALF_BLOCK : segment });
    }
  }
}

function appendNode(rows, node, style) {
  for (const child of node.childNodes) {
    if (child.nodeType === ELEMENT_NODE) {
      appendNode(rows, child, cellStyle(child.style, style));
    } else if (child.nodeType === TEXT_NODE) {
      appendText(rows, child.data, style);
    }
  }
}

export function frameCells(root) {
  const rows = [[]];
  appendNode(rows, root, BLANK_STYLE);
  return rows;
}

export function parseFrameHtml(html, documentRef = globalThis.document) {
  const template = documentRef.createElement("template");
  template.innerHTML = html.endsWith("\n") ? html.slice(0, -1) : html;
  return frameCells(template.content);
}
