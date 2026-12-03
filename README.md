# NIGHTSHIFT: LEGENDS

**Legends of the night streets.** (The project folder and packages still use the working name "getaway"; Getaway is now one of the game modes.) A landscape street racer for phones with a
story mode: win ten chapters to earn ten legendary race cars (fictional cars
inspired by racing history), earn coins every race, open chests, upgrade engine,
tires, turbo, nitro and armor, and repair the damage you take.

**Your escape becomes their chase.** In Most Wanted, every getaway
you drive is recorded and becomes a target for other players. Cops who fail to
catch it raise its bounty, and you earn while you sleep. Cops who catch it collect.

- **Asynchronous multiplayer:** no matchmaking and no lag. You always race a real
  player's recorded run.
- **Server-verified:** every run is re-simulated on the server with the same
  deterministic physics before it counts, so a hacked client cannot fake a time
  or a catch.
- **Plays offline:** with no server, the game runs the same rules on the device
  against test drivers.

## Project layout

| Path | What it is |
|---|---|
| `packages/sim` | Deterministic driving simulation shared by the app and the server: physics, city layout, replays, run verification, AI drivers. |
| `apps/server` | Game server (Fastify + SQLite): guest accounts, run and chase submission, bounties, Most Wanted board. |
| `apps/client` | The game (three.js + Vite), packaged for iOS and Android with Capacitor (`android/`, `ios/`). |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md), [car model spec](docs/MODELS.md). |
| `CREDITS.md` | Third-party assets and their licences. |

## Run it

Needs Node 24 (`.nvmrc`).

```bash
npm ci
```

Offline game (no server), at http://localhost:5173:

```bash
npm run dev
```

Online game: start the server, then the client pointed at it.

```bash
npm run dev:server
```

```bash
VITE_API_URL=http://localhost:8787 npm run dev
```

Everything CI checks (types, tests, builds):

```bash
npm run check
```

Browser smoke test (needs Playwright and a running build, e.g. `npx vite preview` in `apps/client`):

```bash
node apps/client/e2e/smoke.cjs http://localhost:4173/ /tmp/shots high
```

## Phones

```bash
npm run app:sync
```

Then open `apps/client/android` in Android Studio, or `apps/client/ios/App` in
Xcode (Mac only), and run on a device. Before the first store upload, change
`appId` in `apps/client/capacitor.config.ts` to a reverse domain you own; it
cannot change after publishing. See [docs/ROADMAP.md](docs/ROADMAP.md).

## Server deployment

`Dockerfile` builds a small image of the server. Mount a volume at `/data` for
the SQLite database. Settings are in `apps/server/.env.example`.

```bash
docker build -t getaway-server .
```

```bash
docker run -p 8787:8787 -v getaway-data:/data getaway-server
```

## Rules that keep it fair

- A getaway counts only if the server re-simulates its inputs to an escape.
- A chase counts only if its inputs re-simulate to the claimed result.
- Each cop can collect a getaway's bounty once, and raise its escape count once.
- Chasing your own getaway is practice: nothing is paid or counted.
- Changing physics or the city means bumping `SIM_VERSION`; a golden test fails until you do.
