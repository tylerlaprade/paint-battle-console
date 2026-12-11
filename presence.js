const RETRY_MS = 3000;
const REFUSED = 4001;

const ENV_BY_HOST = new Map([
  ["queenspawn.games", "prod"],
  ["qa.queenspawn.games", "qa"],
  ["review.queenspawn.games", "review"],
]);

export function showPlaying({ site, game, userToken }) {
  const portal = new URL("/portal/web", site);
  portal.protocol = portal.protocol === "https:" ? "wss:" : "ws:";
  const hello = JSON.stringify(
    Object.fromEntries([
      [
        "Hello",
        {
          env: ENV_BY_HOST.get(portal.hostname) ?? "dev",
          client_kind: "web",
          party_proposals: false,
          party_setups: false,
          presence: { kind: "Playing", game },
          user_token: userToken,
        },
      ],
    ]),
  );
  const connect = () => {
    const ws = new WebSocket(portal);
    ws.onopen = () => ws.send(hello);
    ws.onclose = ({ code }) => {
      if (code !== REFUSED) {
        setTimeout(connect, RETRY_MS);
      }
    };
  };
  connect();
}
