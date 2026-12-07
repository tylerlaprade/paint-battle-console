import {
  CLIENT_MESSAGE,
  encodeClientMessage,
  inWireOrder,
  PROTOCOL_VERSION,
} from "./protocol.js";

const HTTP_SCHEME = /^http/u;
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
    throw new Error(`${url}: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

export function guestSession(site) {
  const isAutomated = globalThis.navigator?.webdriver === true;
  return postJson(
    `${site}/api/auth/anonymous`,
    isAutomated ? [["automated", true]] : [],
  );
}

export function openGame({ site, slug, session, onMessage, onError, onClose }) {
  const ws = new WebSocket(`${site.replace(HTTP_SCHEME, "ws")}/${slug}/ws`);
  ws.binaryType = "arraybuffer";
  const send = (type, data = "") => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(encodeClientMessage(type, data));
    }
  };
  const receive = inWireOrder((message) => {
    if (message === "Ping") {
      send(CLIENT_MESSAGE.pong);
    } else {
      onMessage(message);
    }
  }, onError);
  ws.onopen = async () => {
    try {
      const token = await postJson(`${site}/api/auth/game-token`, [
        ["game_id", slug],
        ["user_token", session.user_token],
        ["allow_reconnect", false],
      ]);
      const hello = Object.fromEntries([
        ["client_kind", "web"],
        ["platform_version", PROTOCOL_VERSION],
        ["resume_token", ""],
        ["game_token", token.game_token],
        ["background_layers", false],
        ["how_to_play_guard", false],
      ]);
      send(CLIENT_MESSAGE.hello, JSON.stringify(hello));
    } catch (error) {
      onError(error);
    }
  };
  ws.onmessage = ({ data }) => receive(data);
  ws.onclose = () => onClose();
  return { send };
}
