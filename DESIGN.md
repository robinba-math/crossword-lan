# Local Multiplayer Crossword (`crossword-lan`) — Living Design Doc

## Goals & Decisions (Phase 1 First)
- **Strictly local on home Wi-Fi:** Single authoritative Node.js server (`0.0.0.0:3000`) serving the web client over plain HTTP + WebSocket (`/ws`).
- **Cross-browser mobile & desktop:** Full support for Android (Chrome, Samsung Internet, Firefox), iOS Safari, tablets, and desktop browsers. No Safari-only assumptions and no HTTPS-only PWA dependencies over plain LAN HTTP.
- **Host plays in `:3000`:** The host solves in the local web app alongside guests, decoupling the collaborative solver from NYT sync (avoiding cursor-stealing in the NYT tab).
- **Mobile-first zoom, pan & focus:** Pointer Events pinch-to-zoom, single-finger pan, double-tap section/corner zoom, grid-wide swipe to switch Across/Down, and a dedicated **Clue-Centered** auto-framing camera mode.
- **Puzzle imports:** Starter `puzzles/sample-mini.ipuz` puzzle plus `.puz`, `.ipuz`, and NYT v6 JSON import (via in-app upload, `puzzles/` directory, or the Chrome/Firefox MV3 extension). Solutions stay strictly server-side.
- **Persistence & safety:** Atomic per-puzzle disk persistence (`server/data/state.json` + `server/data/states/*.json`); `/bridge` WebSocket strictly restricted to loopback (`127.0.0.1` / `::1`).
- **Stats & celebration:** Per-player stats (owned squares, words completed, assists, erases, edits, pings) with a Champion fireworks celebration for the winner and winner/ranking announcement for everyone else.

## Roadmap
- **Phase 1 (Completed):** Local multiplayer core, cross-device responsive solver, custom mobile keyboard, zoom/pan/clue-centered view, grid-wide swipe direction switch, `.puz`/`.ipuz`/NYT JSON import, QR sharing, per-puzzle disk persistence, live stats & Champion fireworks celebration.
- **Phase 2 (In Progress):** Chrome MV3 (Firefox-compatible) extension puzzle import completed (`Send NYT Puzzle → Room` with auto-open tab). Optional two-way sync back to NYT (on-demand sync button, mirrored Check/Reveal, NYT timer start) deferred.
- **Phase 3 (Planned):** `/board` TV/iPad spectator mode, iPad layout tuning, optional mDNS.
