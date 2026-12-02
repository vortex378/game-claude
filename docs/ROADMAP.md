# Roadmap

Where the project is, and what it takes to reach the app stores and the top charts.
Honest estimates; they assume one developer plus Claude, and they move.

## Done (v0.1)

- Deterministic shared simulation with replay verification (29 automated tests).
- Game server: guest accounts, verified getaways and chases, bounties, royalties,
  anti-farming rules, rate limits, Docker image.
- Client: 7 cars, garage with paints, a night city with interior-mapped
  buildings, wet reflections, traffic and parked cars, drift and nitro, chase
  mode, online and offline play.
- iOS and Android projects generated with Capacitor.

## Next: playable beta (TestFlight and Play internal testing)

1. **Real-phone performance pass.** Measure on a mid-range Android and an older
   iPhone; add dynamic resolution and an automatic quality pick.
2. **Driver names and profiles** (rename exists on the server; add UI).
3. **Push notifications:** "Your getaway escaped 5 cops, +$250".
4. **Analytics and crash reporting** so we know where players drop off.
5. **App icons, splash screen, store screenshots and listing.**
6. **Host the server** (a small VPS or container host) with backups.

Costs to start: Apple Developer Program $99/year, Google Play one-time $25,
server about $5 to $20/month at first.

## After launch: what makes people stay

- **Districts and daily cities:** new layouts via `World` (the sim is built for it).
- **Car progression:** earn cars with bounty cash; upgrades that stay fair because
  stats are part of the verified run.
- **Crews and weekly heists:** team bounties.
- **Ranked leagues** by escape time.
- **Monetisation:** cosmetic paints and liveries, battle pass, optional rewarded
  ads. Never pay-to-win: stats come from the verified sim.

## Graphics plan (what the best racing games do)

Forza Horizon, Asphalt and Need for Speed look premium mostly because of wet
reflective roads, lit night cities, windows with depth, busy traffic and highly
detailed cars. The game already has the first four in a phone-friendly form.
The gap is in assets and lighting, not code:

- **Licensed or commissioned car models** with high-detail interiors and damage.
- **Baked lighting and reflection probes** per district.
- **WebGPU renderer** when it is broadly available on phones, for screen-space
  reflections and better shadows.
- If we outgrow the web stack, the shared simulation and server carry over; only
  the renderer would be rebuilt (for example in Unity).
