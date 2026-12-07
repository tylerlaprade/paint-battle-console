# Paint Battle in the console

This is the console client for Paint Battle, a game from Queenspawn Games. It plays the game inside your browser's DevTools console, against two bots that move only when you do. The game itself runs on our server, and this client draws each frame the server sends as one styled `console.log`, with [Text.js](https://github.com/anomalyco/textjs).

## How to play

1. Open [queenspawn.games/about.html](https://queenspawn.games/about.html).
2. Open DevTools and go to its Console.
3. Type `play()` and press Enter.
4. Type `w`, `a`, `s` or `d` and press Enter to move one step. Press ↑ and Enter to repeat a move.

## How it works

Read the files in this order:

- `main.js` starts a match against two bots and sends your moves.
- `connection.js` gets a guest session and opens the game's WebSocket.
- `protocol.js` turns messages into the bytes on that socket and back.
- `presence.js` tells our server you're playing, so anyone on `ssh queenspawn.games` can watch your match.
- `frame_cells.js` turns each frame from the server into a grid of cells.
- `lines.js` builds the lines of text under the board.
- `welcome.js` draws the banner and the keys you see before your first move.
- `layout.js` fits the board and the standings to the console.
- `side_chrome.js` works out how big the docked console really is, past side tabs and Brave's hidden window size.
- `screen.js` draws each frame into the console with Text.js.

The code is GPL-3.0-only. Text.js is MIT.
