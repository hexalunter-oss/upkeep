# Upkeep

A minimal Commander tower climb. Pick your colors and a commander, beat whoever is waiting on each floor, and swap better cards into your deck on the way up. Computer opponents play on their own, each with a strategy.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes a single self-contained `dist/index.html` you can open directly or host anywhere. `npm test` runs the engine tests.

## Put it online

The game is a static page with no server, so any static host works.

- **GitHub Pages** (public repositories, or private ones on a paid GitHub plan): choose Settings → Pages → Source → GitHub Actions, then Actions → Publish → Run workflow. After that, every push to `main` publishes by itself.
- **Anywhere else**: build command `npm run build`, output folder `dist`.

## How it works

| Part | Where |
| --- | --- |
| Card data and images, live from Scryfall, at most two searches a second, cached for a week | `src/game/api.ts` |
| Reads a card's rules text into actions | `src/engine/parse.ts`, `text.ts` |
| Rules: zones, mana, triggers, stack, combat | `src/engine/game.ts`, `mana.ts` |
| Opponents' decisions | `src/engine/ai.ts` |
| The nine strategies | `src/engine/strategy.ts` |
| Floors, conditions, bonuses, rewards, perks | `src/game/run.ts` |
| Interface | `src/ui/` |

Opponents, and by default you, only get cards the reader fully understands. Anything else can still be allowed in when you start a climb; the part the game can't run is shown so you can do it by hand.

**Easy things to change:** strategy weights in `strategy.ts`; opponent life, skill and rarity by floor in `openDoor`; table conditions, bonuses and perks at the top of `run.ts`.

## Not supported yet

Planeswalkers, double-faced cards, sagas and battles. Opponents can't respond to abilities, only to spells and attacks.

## Notice

Upkeep is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Not affiliated with Scryfall.
