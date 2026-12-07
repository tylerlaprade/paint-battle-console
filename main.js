import { InputEngine } from "@textjs/core";
import {
  DEPLOY_IN_PROGRESS,
  guestSession,
  IDLE_MATCH_ENDED,
  IDLE_MATCH_ENDED_LINE,
  openGame,
  WAIT_LINES,
  waitDelayMs,
  waitReasonFor,
} from "./connection.js";
import { parseFrameHtml } from "./frame_cells.js";
import { yourSeatColor } from "./layout.js";
import { DIM, KEY, line, padded, run } from "./lines.js";
import { showPlaying } from "./presence.js";
import { CLIENT_MESSAGE } from "./protocol.js";
import { createScreen } from "./screen.js";
import { largestPageFrom } from "./side_chrome.js";
import { keysOnly, titleAndKeys } from "./welcome.js";

const SITE = new URL(import.meta.url).origin;
const GAME = "paint-battle";
const BOTS = 2;
const BOTS_IN_A_NEW_SOLO_ROOM = 1;
const STEPS = new Set(["up", "down", "left", "right"]);
const LETTER_STEPS = new Map([
  ["w", "up"],
  ["a", "left"],
  ["s", "down"],
  ["d", "right"],
]);
const SIZE_KEYS = new Map([
  ["-", -1],
  ["_", -1],
  ["=", 1],
  ["+", 1],
]);

function consoleTooSmall({ isTooNarrow, isTooShort }) {
  const grow =
    (isTooNarrow && isTooShort && "bigger") ||
    (isTooNarrow && "wider") ||
    "taller";
  return padded([line(run(`Make the console ${grow} to see the board.`))]);
}

const screen = createScreen({
  rowsWhenTooSmall: consoleTooSmall,
  largestPage: largestPageFrom(new URL(import.meta.url), globalThis),
});
const input = new InputEngine({ autoFocus: true, wheel: false }).attach();
let connection = null;
let session = null;
let waits = 0;
let hasMoved = false;
let frameRows = null;
let frameTimers = [];
let phase = { kind: "starting" };
let yourLastColor = null;

function yourColor(rows) {
  yourLastColor = yourSeatColor(rows) ?? yourLastColor;
  return yourLastColor;
}

function keyLine() {
  if (phase.kind === "over") {
    return line(
      run("play()", KEY),
      run(" then ", DIM),
      run("Enter", KEY),
      run(" plays again   More games at ", DIM),
      run("queenspawn.games", KEY),
      run(" or ", DIM),
      run("ssh queenspawn.games", KEY),
    );
  }
  return line(
    run("■", { fg: yourColor(frameRows) }),
    run(" you   ", DIM),
    run("w a s d", KEY),
    run(" then ", DIM),
    run("Enter", KEY),
    run(" to move   ", DIM),
    run("↑ Enter", KEY),
    run(" repeats   The bots move only when you do.   Play people: ", DIM),
    run("ssh queenspawn.games", KEY),
  );
}

function welcomeLine() {
  return line(
    run("■", { fg: yourColor(frameRows) }),
    run(" you   Play people: ", DIM),
    run("ssh queenspawn.games", KEY),
  );
}

function layouts() {
  const plain = { footer: keyLine() };
  if (hasMoved) {
    return [plain];
  }
  return [
    { header: titleAndKeys, footer: welcomeLine() },
    { header: keysOnly, footer: welcomeLine() },
    plain,
  ];
}

function comeBackLine() {
  return line(
    run("play()", KEY),
    run(" then ", DIM),
    run("Enter", KEY),
    run(" starts a new match", DIM),
  );
}

function render() {
  if (frameRows) {
    screen.showFrame(frameRows, layouts());
  } else {
    screen.showText(
      padded([
        line(run(phase.message ?? "Starting Paint Battle…", DIM)),
        ...(phase.kind === "away" ? [comeBackLine()] : []),
      ]),
    );
  }
}

function playAnimation({ frames, frame_delays_ms: delays = [] }) {
  for (const timer of frameTimers) {
    clearTimeout(timer);
  }
  let at = 0;
  frameTimers = frames.map((html, index) => {
    const timer = setTimeout(() => {
      frameRows = parseFrameHtml(html);
      render();
    }, at);
    at += delays[index] ?? 0;
    return timer;
  });
}

function startTheMatch() {
  connection.send(CLIENT_MESSAGE.createSoloRoom);
  connection.send(CLIENT_MESSAGE.gameAction, "step_mode");
  for (let bot = BOTS_IN_A_NEW_SOLO_ROOM; bot < BOTS; bot += 1) {
    connection.send(CLIENT_MESSAGE.addBot);
  }
  connection.send(CLIENT_MESSAGE.ready);
}

function comeBack() {
  phase = { kind: "starting" };
  render();
  connect();
}

function step(direction) {
  if (phase.kind === "away") {
    comeBack();
  } else if (phase.kind === "playing" && screen.frameFits()) {
    connection.send(CLIENT_MESSAGE.keyPress, direction);
    hasMoved = true;
  }
}

function playAgain() {
  if (phase.kind === "away") {
    comeBack();
  } else if (phase.kind === "over") {
    connection.send(CLIENT_MESSAGE.gameAction, "rematch");
  }
}

function waitThenRetry(reason, retry) {
  frameRows = null;
  phase = { kind: "waiting", message: WAIT_LINES.get(reason) };
  render();
  setTimeout(retry, waitDelayMs(waits));
  waits += 1;
}

function endWhileAway() {
  connection.close();
  frameRows = null;
  phase = { kind: "away", message: IDLE_MATCH_ENDED_LINE };
  render();
}

function fail(message) {
  frameRows = null;
  phase = { kind: "closed", message };
  render();
}

function onMessage(message) {
  if (message.HelloAck) {
    startTheMatch();
  } else if (message.LobbyState) {
    waits = 0;
  } else if (message.MatchStarted || message.MatchResumed) {
    waits = 0;
    phase = { kind: "playing" };
    render();
  } else if (message.Animation) {
    playAnimation(message.Animation);
  } else if (message.GameOver) {
    phase = { kind: "over" };
    render();
  } else if (message.Error?.message === IDLE_MATCH_ENDED) {
    endWhileAway();
  } else if (message.Error?.message === DEPLOY_IN_PROGRESS) {
    connection.close();
    waitThenRetry("updating", connect);
  } else if (message.Error && phase.kind !== "waiting") {
    fail(message.Error.message);
  }
}

function connect() {
  connection = openGame({
    site: SITE,
    slug: GAME,
    session,
    onMessage,
    onUnavailable: (reason) => waitThenRetry(reason, connect),
    onError: (error) => fail(`Paint Battle stopped: ${error.message}`),
    onClose: () => fail("The game closed. Reload the page to play again."),
  });
}

async function start() {
  render();
  try {
    session = await guestSession(SITE);
  } catch (error) {
    const reason = waitReasonFor(error);
    if (reason) {
      waitThenRetry(reason, start);
    } else {
      fail(`Couldn't reach Queenspawn Games: ${error.message}`);
    }
    return;
  }
  showPlaying({ site: SITE, game: GAME, userToken: session.user_token });
  connect();
}

input.on("key", (event) => {
  if (SIZE_KEYS.has(event.key)) {
    screen.resize(SIZE_KEYS.get(event.key));
  } else if (event.key === "return" && !event.repeat) {
    playAgain();
  } else if (STEPS.has(event.key)) {
    step(event.key);
  }
});

for (const [letter, direction] of LETTER_STEPS) {
  Object.defineProperty(globalThis, letter, {
    configurable: true,
    get: () => step(direction),
  });
}
globalThis.play = playAgain;

start();
