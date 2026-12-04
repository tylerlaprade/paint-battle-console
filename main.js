import { InputEngine } from "@textjs/core";
import { guestSession, openGame } from "./connection.js";
import { parseFrameHtml } from "./frame_cells.js";
import { line, padded, run } from "./lines.js";
import { showPlaying } from "./presence.js";
import { CLIENT_MESSAGE } from "./protocol.js";
import { createScreen } from "./screen.js";

const SITE = new URL(import.meta.url).origin;
const GAME = "paint-battle";
const BOTS = 2;
const DIM = { fg: "#8a8a8a" };
const KEY = { bold: true };
const STEPS = new Set(["up", "down", "left", "right"]);
const SIZE_KEYS = new Map([
  ["-", -1],
  ["_", -1],
  ["=", 1],
  ["+", 1],
]);
const YOU_TAG = "(you)";
const CLICK_THIS_PAGE = "Click this page, then use the arrow keys.";

function consoleTooSmall({ isTooNarrow, isTooShort }) {
  const grow =
    (isTooNarrow && isTooShort && "bigger") ||
    (isTooNarrow && "wider") ||
    "taller";
  return padded([line(run(`Make the console ${grow} to see the board.`))]);
}

const screen = createScreen({
  rowsWhenTooSmall: consoleTooSmall,
  rowsUntilMeasured: () => padded([line(run(CLICK_THIS_PAGE))]),
});
const input = new InputEngine({ autoFocus: true, wheel: false }).attach();
let connection = null;
let frameRows = null;
let frameTimers = [];
let phase = { kind: "starting" };
let yourLastColor = null;

function yourColor(rows) {
  for (const row of rows) {
    const at = row.findIndex(
      (_, index) =>
        YOU_TAG ===
        row
          .slice(index, index + YOU_TAG.length)
          .map((cell) => cell.ch)
          .join(""),
    );
    if (at !== -1) {
      yourLastColor = row[at].fg;
      break;
    }
  }
  return yourLastColor;
}

function keyLine() {
  if (!input.focused) {
    return line(run(CLICK_THIS_PAGE, DIM));
  }
  if (phase.kind === "over") {
    return line(
      run("Enter", KEY),
      run(" play again   More games at ", DIM),
      run("queenspawn.games", KEY),
      run(" or ", DIM),
      run("ssh queenspawn.games", KEY),
    );
  }
  return line(
    run("■", { fg: yourColor(frameRows) }),
    run(" you   ", DIM),
    run("← ↑ → ↓", KEY),
    run(" move   ", DIM),
    run("- +", KEY),
    run(" board size   The bots move only when you do.   Play people: ", DIM),
    run("ssh queenspawn.games", KEY),
  );
}

function render() {
  if (frameRows) {
    screen.showFrame(frameRows, keyLine());
  } else {
    screen.showText(
      padded([line(run(phase.message ?? "Starting Paint Battle…", DIM))]),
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

function fillTheRoom(lobby) {
  if (phase.kind !== "starting" || phase.isReady) {
    return;
  }
  if (lobby.bot_count < BOTS && lobby.can_add_bot) {
    if (phase.botsAsked !== lobby.bot_count) {
      phase.botsAsked = lobby.bot_count;
      connection.send(CLIENT_MESSAGE.addBot);
    }
  } else if (lobby.can_start) {
    phase.isReady = true;
    connection.send(CLIENT_MESSAGE.ready);
  }
}

function fail(message) {
  frameRows = null;
  phase = { kind: "closed", message };
  render();
}

function onMessage(message) {
  if (message.HelloAck) {
    connection.send(CLIENT_MESSAGE.createSoloRoom);
    connection.send(CLIENT_MESSAGE.gameAction, "step_mode");
  } else if (message.LobbyState) {
    fillTheRoom(message.LobbyState);
  } else if (message.MatchStarted || message.MatchResumed) {
    phase = { kind: "playing" };
    render();
  } else if (message.Animation) {
    playAnimation(message.Animation);
  } else if (message.GameOver) {
    phase = { kind: "over" };
    render();
  } else if (message.Error) {
    fail(message.Error.message);
  }
}

async function start() {
  render();
  try {
    const session = await guestSession(SITE);
    showPlaying({ site: SITE, game: GAME, userToken: session.user_token });
    connection = openGame({
      site: SITE,
      slug: GAME,
      session,
      onMessage,
      onError: (error) => fail(`Paint Battle stopped: ${error.message}`),
      onClose: () => fail("The game closed. Reload the page to play again."),
    });
  } catch (error) {
    fail(`Couldn't reach Queenspawn Games: ${error.message}`);
  }
}

input.on("focus", () => render());
input.on("key", (event) => {
  if (SIZE_KEYS.has(event.key)) {
    screen.resize(SIZE_KEYS.get(event.key));
  } else if (phase.kind === "over" && event.key === "return" && !event.repeat) {
    connection.send(CLIENT_MESSAGE.gameAction, "rematch");
  } else if (
    phase.kind === "playing" &&
    STEPS.has(event.key) &&
    screen.frameFits()
  ) {
    connection.send(CLIENT_MESSAGE.keyPress, event.key);
  }
});

start();
