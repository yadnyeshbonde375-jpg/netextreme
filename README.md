# NetXtreme — Live Leaderboard

A full working web app for the NetXtreme CCNA Networking Competition:
a real Node.js backend, a real SQLite database, and a frontend that
updates live on every screen the moment a judge scores a team.

No npm install needed — it only uses Node's built-in modules
(`http`, `node:sqlite`), so it runs with a single command.

## What's inside

```
netxtreme-leaderboard/
  server.js          Backend: REST API + SQLite database + live push (SSE)
  package.json
  data/               SQLite database file is created here at first run
  public/
    index.html        Page shell
    styles.css        NetXtreme visual theme
    app.js            Frontend logic — talks to the backend, listens for live updates
```

## Requirements

- **Node.js 22.5 or newer** (needed for the built-in `node:sqlite` module).
  Check your version with `node -v`.

## Run it

```bash
cd netxtreme-leaderboard
node server.js
```

You'll see:

```
NetXtreme leaderboard running at http://localhost:3000
Host PIN: 1234  (override with HOST_PIN env var)
```

Open `http://localhost:3000` in a browser. That's the whole app — frontend and backend are served from the same process.

### Optional settings

```bash
PORT=8080 HOST_PIN=2468 node server.js
```

- `PORT` — which port the server listens on (default `3000`)
- `HOST_PIN` — the PIN judges/hosts use to unlock scoring (default `1234`) — **change this before your event**

## How it works

- **Viewer screens** (projector, audience phones) open the same URL and stay in read-only mode — no PIN needed. They receive score and rank updates automatically over a live connection (Server-Sent Events), no page refresh required.
- **Host device**: click "Unlock scoring", enter the PIN, and score buttons become active. Only this device can add teams or change scores.
- **Scoring is checklist-based, not typed numbers.** Each round has fixed judging criteria (see `RUBRIC` in `server.js`) — the host ticks what a team achieved, and the server calculates the round score. Ticking a box saves and broadcasts instantly.
- **Ranking, podium, and medals are fully automatic** — driven by the total the server computes. There's nothing to manually reorder.
- **Data persists in a real SQLite database** (`data/leaderboard.db`), so restarting the server does not lose scores. Delete that file to start a fresh event.

## Editing the judging rubric

Open `server.js` and edit the `RUBRIC` object near the top — change the round labels, criteria text, or point values freely. The server always recalculates scores from this rubric, so there's no risk of the frontend and backend disagreeing on points.

## Running it for a real event (beyond your laptop)

To have judges and the audience join from their own phones/laptops on the same network:

1. Find your machine's local IP address (e.g. `192.168.1.50`).
2. Start the server as above.
3. Share `http://192.168.1.50:3000` with everyone on the same Wi‑Fi.

To make it reachable from outside your local network (e.g. a remote judge), deploy this folder to any Node.js hosting provider that supports Node 22.5+ (e.g. Render, Railway, a VPS) and run `node server.js` there — no database server or extra setup required, since SQLite is just a file.

## Security note

The PIN-based host lock is meant to keep casual viewers from editing scores during a live event — it is not bank-grade security. Don't reuse a sensitive PIN, and change the default before the event.
