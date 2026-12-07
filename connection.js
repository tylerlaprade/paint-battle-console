import {
  CLIENT_MESSAGE,
  encodeClientMessage,
  inWireOrder,
  PROTOCOL_VERSION,
} from "./protocol.js";

const HTTP_SCHEME = /^http/u;
const CONNECT_TIMEOUT_MS = 10_000;
const UNREACHABLE_STATUSES = new Set([502, 503, 504]);
const WAIT_DELAYS_MS = [1000, 2000, 4000, 8000];
const STEADY_WAIT_MS = 10_000;
export const DEPLOY_IN_PROGRESS = "deploy in progress; try again shortly";
export const IDLE_MATCH_ENDED = "deploy in progress; idle match ended";
export const IDLE_MATCH_ENDED_LINE =
  "Your match ended for an update while you were away.";
export const WAIT_LINES = new Map([
  [
    "updating",
    "Online play is updating. Your game starts as soon as it's back.",
  ],
  ["unreachable", "Can't reach Queenspawn right now. Trying again..."],
]);
const JSON_HEADERS = new Headers([
  ["Accept", "application/json"],
  ["Content-Type", "application/json"],
]);

async function postJson(url, entries) {
  const response = await fetch(url, {
    method: "POST",
    headers: JSON_HEADERS,
    body: JSON.stringify(Object.fromEntries(entries)),
  });
  if (!response.ok) {
    const body = await response.text();
    throw Object.assign(new Error(`${url}: ${response.status} ${body}`), {
      status: response.status,
      body,
    });
  }
  return response.json();
}

export function waitReasonFor(error) {
  if (error instanceof TypeError) {
    return "unreachable";
  }
  if (error.status === 503 && error.body === DEPLOY_IN_PROGRESS) {
    return "updating";
  }
  return UNREACHABLE_STATUSES.has(error.status) ? "unreachable" : null;
}

export function waitDelayMs(attempt) {
  return WAIT_DELAYS_MS[attempt] ?? STEADY_WAIT_MS;
}

export function guestSession(site) {
  const isAutomated = globalThis.navigator?.webdriver === true;
  return postJson(
    `${site}/api/auth/anonymous`,
    isAutomated ? [["automated", true]] : [],
  );
}

function helloFor(gameToken) {
  return JSON.stringify(
    Object.fromEntries([
      ["client_kind", "web"],
      ["platform_version", PROTOCOL_VERSION],
      ["resume_token", ""],
      ["game_token", gameToken],
      ["background_layers", false],
      ["how_to_play_guard", false],
    ]),
  );
}

function requestGameToken(site, slug, session) {
  return postJson(`${site}/api/auth/game-token`, [
    ["game_id", slug],
    ["user_token", session.user_token],
    ["allow_reconnect", false],
  ]);
}

function greetingWatch(ws, { onUnavailable, onError, onClose }) {
  let isGreeted = false;
  let isDone = false;
  const finish = () => {
    isDone = true;
    clearTimeout(timer);
    ws.close();
  };
  const giveUp = (reason) => {
    if (!isDone) {
      finish();
      onUnavailable(reason);
    }
  };
  const timer = setTimeout(() => giveUp("unreachable"), CONNECT_TIMEOUT_MS);
  return {
    finish,
    greeted() {
      isGreeted = true;
      clearTimeout(timer);
    },
    failed(error) {
      const reason = waitReasonFor(error);
      if (reason) {
        giveUp(reason);
      } else if (!isDone) {
        finish();
        onError(error);
      }
    },
    closed() {
      if (isDone) {
        return;
      }
      if (isGreeted) {
        isDone = true;
        onClose();
      } else {
        giveUp("unreachable");
      }
    },
  };
}

export function openGame({ site, slug, session, onMessage, ...outcomes }) {
  const ws = new WebSocket(`${site.replace(HTTP_SCHEME, "ws")}/${slug}/ws`);
  ws.binaryType = "arraybuffer";
  const watch = greetingWatch(ws, outcomes);
  const send = (type, data = "") => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(encodeClientMessage(type, data));
    }
  };
  const receive = inWireOrder((message) => {
    if (message === "Ping") {
      send(CLIENT_MESSAGE.pong);
      return;
    }
    if (message.HelloAck) {
      watch.greeted();
    }
    onMessage(message);
  }, outcomes.onError);
  const opened = new Promise((resolve) => {
    ws.onopen = resolve;
  });
  Promise.all([requestGameToken(site, slug, session), opened]).then(
    ([{ game_token: gameToken }]) =>
      send(CLIENT_MESSAGE.hello, helloFor(gameToken)),
    watch.failed,
  );
  ws.onmessage = ({ data }) => receive(data);
  ws.onclose = watch.closed;
  return { send, close: watch.finish };
}
