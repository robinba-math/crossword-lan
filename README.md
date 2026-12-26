# crossword-lan

A strictly local-network (home Wi-Fi) real-time multiplayer crossword app for phones, tablets, and desktops.

No cloud server, no accounts, and no app install for guests — scan the QR code from any browser on the same Wi-Fi and start solving together immediately.

## Highlights

- **Strictly local on home Wi-Fi:** Runs on one host machine via Node.js (`0.0.0.0:3000`) serving plain HTTP + WebSockets (`/ws`).
- **Zero-install guest play:** Scan the terminal or in-app QR code to join from Android, iOS, iPad, or desktop browsers.
- **Mobile-first controls:**
  - Custom built-in QWERTY keyboard (no autocorrect interference or viewport jumping)
  - Pinch-to-zoom, single-finger pan, double-tap section zoom (double-tap a black square to reset to Fit)
  - **Clue-Centered** auto-framing camera mode for large 15×15 and 21×21 grids
  - **Swipe anywhere on the grid** (in Fit or zoomed modes) to switch between Across and Down
  - Fixed single-line clue bar with floating full-clue popover
- **Desktop controls:** Standard crossword keyboard navigation (`A–Z`, `Backspace`, `Space`, `Arrow` keys, `Tab` / `Enter` / `Shift+Tab`, `Esc` for rebus, `.` for pencil) alongside scrollable Across/Down clue columns.
- **Multiplayer collaboration:** Color-coded cursors with initial pills, Jump/Follow teammates, Clue Pings ("need eyes here"), optimistic updates, and automatic reconnect/snapshot resync on wake.
- **Stats & Champion celebration:** Tracks owned squares, words completed, assists, erases, edits, and pings — crowning the Crossword Champion with a fireworks celebration while announcing the winner and rankings to everyone else.
- **Puzzle formats:** Ships with a starter `sample-mini.ipuz` puzzle and supports `.puz`, `.ipuz`, and NYT v6 JSON files (plus optional Chrome/Firefox extension import). Solutions stay strictly server-side.
- **Persistence:** Atomic per-puzzle state saved under `server/data/` so progress survives server restarts and puzzle switching.

## Quick Start

Requires Node.js (tested with Node 22+).

```bash
npm install
npm run build
./start.sh
```

Or run directly with npm:

```bash
npm start
# Optional flags:
npm start -- --port 3000 --host 192.168.1.42
```

For development (runs server and Vite dev server concurrently):

```bash
npm run dev
```

## Joining on Phones & Tablets

1. Start the server on your computer. It detects your Wi-Fi LAN IP and prints a join URL plus a QR code in the terminal.
2. Make sure phones/tablets are on the same local Wi-Fi subnet (not a Guest network with client isolation).
3. If a phone cannot reach the URL, allow inbound connections for Node on port `3000` in your OS firewall (macOS / Windows / Linux).
4. Touch gestures on the grid:
   - **Tap** a cell to select it (tap again to flip Across/Down)
   - **Double-tap** to zoom into a section (or double-tap a black square to return to Fit)
   - **Pinch & drag** to zoom and pan freely
   - **Swipe anywhere** horizontally/vertically on the grid to switch between Across and Down

## Loading Puzzles

You can load puzzles in three ways:

1. **In-app upload:** Click the puzzle menu to upload any `.puz`, `.ipuz`, or NYT v6 `.json` file from your browser.
2. **`puzzles/` folder:** Drop `.puz`, `.ipuz`, or `.json` files into `puzzles/` and select them from the in-app puzzle list. (`puzzles/nyt-*.json` is gitignored so personal puzzle files are never committed.)
3. **Browser extension (NYT import):** Use the bundled Chrome/Firefox MV3 extension below.

## Browser Extension (NYT Puzzle Import)

The extension reads an open puzzle from an authenticated `nytimes.com/crosswords/game/...` tab, sends it to your local server over loopback (`ws://127.0.0.1:3000/bridge`), and automatically opens the local room in a new tab.

```bash
npm run build:extension
```

- **Chrome:** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `extension/dist/chrome`.
- **Firefox:** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `extension/dist/firefox/manifest.json`.

> **Security note:** The `/bridge` WebSocket endpoint strictly rejects non-loopback connections (`127.0.0.1` / `::1` only).

## Project Structure

```text
crossword-lan/
├── puzzles/       # Starter sample-mini.ipuz (drop your own .puz/.ipuz/.json here)
├── shared/        # Protocol types, navigation helpers, .puz/.ipuz/NYT JSON parsers
├── server/        # Express 5 HTTP + WebSocket room server, LAN detection, persistence
├── web/           # React + Vite + Tailwind responsive multiplayer solver
└── extension/     # Chrome & Firefox MV3 NYT puzzle importer
```

## Development & Testing

```bash
npm run build      # Build all workspaces (shared, web, server, extension)
npm run typecheck  # Typecheck all workspaces
npm test           # Run unit tests across shared, server, and extension
```
