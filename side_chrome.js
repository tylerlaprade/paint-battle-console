import { analyzeDock, MAX_CHROME_PX } from "@textjs/core";

const SIDE_DOCK_MIN_PX = 100;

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

export function windowWithoutLeftChrome(win) {
  let leftChrome = leftChromeAtLoad(win);
  const view = {
    get innerWidth() {
      return win.innerWidth;
    },
    get innerHeight() {
      return win.innerHeight;
    },
    get outerHeight() {
      return win.outerHeight;
    },
    get devicePixelRatio() {
      return win.devicePixelRatio;
    },
    get outerWidth() {
      const known = leftChrome ?? 0;
      return isDevtoolsLeftOfPage(win, known)
        ? win.outerWidth
        : win.outerWidth - known;
    },
    addEventListener: (...args) => win.addEventListener(...args),
    removeEventListener: (...args) => win.removeEventListener(...args),
  };
  return {
    view,
    isMeasured() {
      return leftChrome !== null;
    },
    measure(event) {
      const measured = leftChromeOf(event, win);
      const isChanged = measured !== leftChrome;
      leftChrome = measured;
      return isChanged;
    },
  };
}
