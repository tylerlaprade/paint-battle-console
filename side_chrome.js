import { analyzeDock, MAX_CHROME_PX } from "@textjs/core";

const SIDE_DOCK_MIN_PX = 100;
const HIDDEN_CHROME_MAX_PX = 24;

export function leftChromeOf(event, win) {
  const { zoom } = analyzeDock(win);
  return Math.max(
    0,
    Math.round(event.screenX - event.clientX * zoom - win.screenX),
  );
}

export function leftChromeAtLoad(win) {
  if (typeof win.mozInnerScreenX !== "number") {
    return null;
  }
  return Math.max(0, Math.round(win.mozInnerScreenX - win.screenX));
}

function isDevtoolsLeftOfPage(win, leftChrome) {
  const isBottomDock = win.outerHeight - win.innerHeight > MAX_CHROME_PX;
  const widthRightOfPage = win.outerWidth - win.innerWidth - leftChrome;
  return !isBottomDock && widthRightOfPage <= SIDE_DOCK_MIN_PX;
}

export function largestPageFrom(url, win) {
  const reported = (name) => Number(url.searchParams.get(name)) || 0;
  return {
    width: Math.max(win.innerWidth, reported("pageWidth")),
    height: Math.max(win.innerHeight, reported("pageHeight")),
  };
}

function isOuterSizeHidden(win) {
  return (
    win.outerWidth - win.innerWidth < HIDDEN_CHROME_MAX_PX &&
    win.outerHeight - win.innerHeight < HIDDEN_CHROME_MAX_PX
  );
}

function outerSizeOf(win, largestPage) {
  const isHidden = isOuterSizeHidden(win);
  const shrunk = (largest, now) => (isHidden ? Math.max(0, largest - now) : 0);
  return {
    outerWidth: win.outerWidth + shrunk(largestPage.width, win.innerWidth),
    outerHeight: win.outerHeight + shrunk(largestPage.height, win.innerHeight),
    innerWidth: win.innerWidth,
    innerHeight: win.innerHeight,
  };
}

export function measuredWindow(win, largestPage = { width: 0, height: 0 }) {
  let leftChrome = leftChromeAtLoad(win);
  const view = {
    get innerWidth() {
      return win.innerWidth;
    },
    get innerHeight() {
      return win.innerHeight;
    },
    get outerHeight() {
      return outerSizeOf(win, largestPage).outerHeight;
    },
    get devicePixelRatio() {
      return win.devicePixelRatio;
    },
    get outerWidth() {
      const known = leftChrome ?? 0;
      const sized = outerSizeOf(win, largestPage);
      return isDevtoolsLeftOfPage(sized, known)
        ? sized.outerWidth
        : sized.outerWidth - known;
    },
    addEventListener: (...args) => win.addEventListener(...args),
    removeEventListener: (...args) => win.removeEventListener(...args),
  };
  return {
    view,
    measure(event) {
      const measured = leftChromeOf(event, win);
      const isChanged = measured !== leftChrome;
      leftChrome = measured;
      return isChanged;
    },
  };
}
