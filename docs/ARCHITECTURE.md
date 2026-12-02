# Architecture

## The core idea: one simulation, run everywhere

```
 phone (client)                         server
 ┌─────────────────────────┐            ┌──────────────────────────────┐
 │ input ─► GetawaySim     │  replay    │ decodeReplay                 │
 │ (60 Hz fixed step)      │ ─────────► │ verifyGetaway  (same sim)    │
 │ three.js draws the state│  ~300 B    │ store run + bounty           │
 └─────────────────────────┘            └──────────────────────────────┘
```

`packages/sim` is the only place gameplay rules live. The client drives it live;
the server feeds it the recorded inputs and gets the exact same result. That is
what makes asynchronous multiplayer trustworthy: we store **inputs**, not
positions, and anyone can re-derive the run.

### Why it is deterministic

- Fixed timestep of 1/60 s. Rendering frame rate never touches physics.
- Only IEEE-exact operations (`+ - * /`, `sqrt`, `floor`, `round`). `Math.sin`,
  `cos`, `atan2` and `hypot` differ between JavaScript engines (V8 on Android,
  JavaScriptCore on iPhone), so the sim uses its own polynomial versions in
  `math.ts` (error < 1e-10).
- Traffic positions are pure functions of time; the city and parked cars come
  from fixed seeds.
- A golden test pins a known run's tick count. If physics changes, it fails
  until `SIM_VERSION` is bumped, and old runs stop being matched against new ones.

### Replays

One input per tick: steering (17 levels), brake, nitro, packed into a number
0..67. Runs are run-length encoded, varint packed and base64url'd (`r1.` prefix).
A 40-second getaway is a few hundred bytes. `decodeReplay` rejects anything
malformed or longer than the limit, so network input goes straight in.

### Verification

- `verifyGetaway` rejects replays that end before or after the run finishes.
- `verifyChase` rebuilds the target's track from its replay and re-runs the cop.
- A run claimed with a different car than was driven does not reproduce.

## Server (`apps/server`)

Fastify on Node 24 with the built-in SQLite (`node:sqlite`). Tables: `players`,
`runs`, `chases`.

| Endpoint | Purpose |
|---|---|
| `POST /v1/players` | Create a guest account; returns a bearer token (stored hashed). |
| `GET /v1/me`, `PATCH /v1/me` | Profile, cash, rename. |
| `GET /v1/wanted` | Most Wanted board (bounty, then fastest). |
| `GET /v1/runs/:id` | A run's summary and replay (for chasing). |
| `POST /v1/runs` | Submit a getaway (verified). |
| `POST /v1/chases` | Submit a chase (verified); pays bounty or raises it. |

Economy lives in `packages/sim/src/economy.ts` and is applied in one
transaction in `game.ts`. Rate limits apply per IP. An empty server seeds six
test drivers so the board is never empty.

## Client (`apps/client`)

- `src/game/app.ts`: state machine (menu, garage, countdown, drive, result) and
  the frame loop. Physics steps at 60 Hz from accumulated frame time.
- `src/game/backend.ts`: `RemoteBackend` (the server) or `LocalBackend` (same
  rules on the device). Chosen at boot from `VITE_API_URL` and reachability.
- `src/render/*`: city generation, interior-mapped facade shader, wet-road
  reflections, instanced traffic, car models, particles, post-processing,
  garage studio.
- Capacitor wraps the built web app in native iOS and Android shells.

## Scaling notes

SQLite on one server comfortably handles the first tens of thousands of
players: verification costs about 1 ms per run. Next steps when needed: move to
Postgres, put replays in object storage, and verify on a worker queue.
