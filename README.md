# Lanternwater

[![make.fun](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/tomoyasu-muse/fishing-lantern-entry-1213/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/tomoyasu-muse/fishing-lantern-entry-1213/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

An original dusk-lake fishing game for the [make.fun best fishing game bounty](https://make.fun/bounty/best-fishing-game-20261213-1200).

One dock, **fourteen casts**, and the light going down. Aim across the lake,
charge the cast, and drop the bobber where the fish shadows are circling —
near shallows for easy minnows, deep water for the Moonveil Koi and the
legendary King of Lanternwater. When the bobber plunges and **!** flashes,
strike fast; then work the **line-tension meter** while the fish thrashes at
the surface, easing off through its surges or the line snaps. Every catch is
weighed, measured, priced and entered in the **catch log**; sell the creel at
the **market stall** and spend the coins on a better rod, lure and line before
the lanterns come on and the day is graded.

## How to play

- **Aim:** mouse / ← → · **Cast:** hold Space (or mouse) to charge, release
- **Strike:** click / Space the instant the bite prompt flashes
- **Reel:** hold Space / mouse — let go during a **SURGE**
- **Shop & log:** B (keys 1–4 sell / buy) · **Pause:** P / Esc
- **Restart:** R · **Mute:** M

## Rules

- Ten original species across five rarity tiers (Common → Legendary), each
  with its own size range, market price and fighting strength; trophy-sized
  fish (top of the range) sell for 1.5×.
- Where you cast matters: near / mid / deep zones shift the species table,
  and better lures tilt it further toward the rare end of the lake.
- Gear upgrades are real trade-offs you can feel: the rod widens the hook
  window and reels faster, the lure quickens bites, the line raises the
  tension limit before a snap.
- A day is 14 casts. Unsold fish are bought by the market at dusk, the day
  is graded S–D on what it was worth, and gear + coins carry into tomorrow.
- The scene is fully drawn in Canvas 2D — sinking sun, pine shore, glitter
  path, lily pads, underwater shadows — and all sound (lapping water,
  splashes, reel clicks, catch jingles) is synthesized with WebAudio.
  No assets, no network requests; `?seed=` makes a run repeatable.

## Run it

```sh
node serve.ts          # then open http://localhost:8080
```

Or open `game/index.html` through any static file server. The entry program
is `main.ts` (Node 22, standard library only); it copies `game/` and
`screenshots/` to the output directory and writes the judge's
`dossier.json` using the vendored `vendor/makefun-game.ts`:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `game/index.html` — page shell (offline, no external requests)
- `game/src/species.js` — species table, catch/shop/day-end math (pure)
- `game/src/main.js` — state, input, casting/bite/reeling loop, rendering
- `game/src/audio.js` — synthesized sound effects and water ambience
- `game/src/random.js` — deterministic seeded RNG
- `screenshots/` — real renders (`shots.json` lists the staged scenes)
- `serve.ts` — tiny static server for local play

## License

MIT — see [LICENSE](LICENSE).
