export const PROTOCOL_VERSION = 6;

export const CLIENT_MESSAGE = Object.freeze({
  keyPress: 1,
  ready: 3,
  pong: 7,
  addBot: 9,
  gameAction: 11,
  hello: 12,
  createSoloRoom: 14,
});

const GZIP_FRAME = "data:application/gzip;base64,";
const HEADER_BYTES = 12;
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

export function encodeClientMessage(type, data = "") {
  const text = utf8.encode(data);
  const message = new Uint8Array(HEADER_BYTES + text.length);
  const header = new DataView(message.buffer);
  header.setUint32(0, type, true);
  header.setBigUint64(4, BigInt(text.length), true);
  message.set(text, HEADER_BYTES);
  return message;
}

function inflate(frame) {
  if (!frame.startsWith(GZIP_FRAME)) {
    return frame;
  }
  const compressed = Uint8Array.from(
    atob(frame.slice(GZIP_FRAME.length)),
    (char) => char.charCodeAt(0),
  );
  const inflated = new Blob([compressed])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Response(inflated).text();
}

export async function decodeServerMessage(data) {
  const message = JSON.parse(
    typeof data === "string" ? data : fromUtf8.decode(data),
  );
  if (message?.Animation) {
    message.Animation.frames = await Promise.all(
      message.Animation.frames.map(inflate),
    );
  }
  return message;
}

export function inWireOrder(handle, onError) {
  let delivered = Promise.resolve();
  return (data) => {
    const decoded = decodeServerMessage(data);
    delivered = delivered
      .then(() => decoded)
      .then(handle)
      .catch(onError);
  };
}
