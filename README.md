# Upkeep

A minimal Commander tower climb: five floors, one opponent at a time. Pick your colors and a commander, beat whoever is waiting on each floor, and swap better cards into your deck on the way up. Computer opponents play on their own, each with a strategy.

## Run it

```bash
npm install
npm run dev
```

`npm run build` writes a single self-contained `dist/index.html` you can open directly or host anywhere. `npm run cards` then adds `dist/cards`, every card the game can run in small files, so it has the whole pool and starts quickly. Without those files it searches Scryfall live, which is slower and sees fewer cards. `npm test` runs the tests.

## Put it online

The game is a static page with no server, so any static host works.

- **GitHub Pages** (public repositories, or private ones on a paid GitHub plan): choose Settings → Pages → Source → GitHub Actions, then Actions → Publish → Run workflow. After that, every push to `main` publishes by itself.
- **Anywhere else**: build command `npm run build && npm run cards`, output folder `dist`.

The site also republishes itself every Tuesday to pick up new sets. GitHub pauses that schedule if a public repository sees no activity for 60 days; any push starts it again.

## Sign in with Google (optional)

Signing in keeps each person's climb separate in a shared browser. There's no server, so climbs don't move between devices, and it isn't a security barrier. The "Sign in" link stays hidden until a client ID is set.

1. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**.
2. Under **Authorized JavaScript origins**, add the address the game is served from, without a path: `https://hexalunter-oss.github.io`. For local work, also add `http://localhost` and `http://localhost:5173`. No redirect address is needed.
3. Put the client ID in `CLIENT_ID` in `src/game/google.ts`. It's public by design. The client *secret* is not used: never add it here.

The game keeps the name, photo and account number Google sends, only in the browser. It doesn't keep the email address.

## How it works

| Part | Where |
| --- | --- |
| Preparing every card from Scryfall's bulk file when publishing, already read | `scripts/cards.mts`, `reader.mts`, `src/game/rows.ts` |
| Which cards go with which commander, from Scryfall's Oracle Tags and official deck lists | `scripts/compat.mts`, `data/` |
| Loading cards, and live Scryfall searches when there are no card files | `src/game/api.ts` |
| Reads a card's rules text into actions | `src/engine/parse.ts`, `text.ts` |
| Keywords, written out as the sentences they stand for | `src/engine/keywords.ts` |
| Rules: zones, mana, triggers, stack, combat | `src/engine/game.ts`, `mana.ts` |
| Carrying out each kind of action | `src/engine/effects.ts` |
| Opponents' decisions | `src/engine/ai.ts` |
| The nine strategies | `src/engine/strategy.ts` |
| Floors, conditions, bonuses, rewards, perks | `src/game/run.ts` |
| Playmats: shrunk in the browser, never uploaded, deleted when the climb ends | `src/game/mat.ts`, `run.ts` |
| Google sign-in | `src/game/google.ts` |
| Large card previews, with keyword reminders | `src/ui/preview.tsx` |
| Interface | `src/ui/` |

**Commander pairings.** Each commander has a list of the 120 cards that suit it best. The score adds two things: what the commander asks for, read from Scryfall's community Oracle Tags, and what designers put together, learned from 184 official Commander decks. `npm run cards -- --check` hides each deck in turn and scores its commander: the top 25 hold about 9.9 times as many of the deck's real cards as chance would. EDHREC and Archidekt aren't used, because their terms don't allow automated requests.

**Starting decks.** A climb begins with a deck to improve on: plain cards with a sound curve, about 8% of them hinting at what the commander wants, the rest from a random half of the pool. Rewards are where the good matches come from, so the number of cards that suit the commander more than doubles by the top.

**Priority.** On opponents' turns the game stops whenever you hold an instant or flash card you could play: when they cast something, use an ability on you or yours, attack you, after blocks, and as their turn ends. The setting "Stop on their turn" can widen that to every step or turn it off.

**Which cards are in.** Decks and rewards only use cards the game runs completely by itself: about 22,000 of the 30,000 single-faced, Commander-legal cards that aren't planeswalkers, sagas or battles. A card with even one line the reader doesn't understand stays out, so nothing in a deck is left half done. Most of what's missing has wording found on only a card or two.

**Teaching it more cards.** A new keyword goes in `keywords.ts` as the sentence it stands for. A new wording goes in `parse.ts`, and a new kind of action also needs a case in `effects.ts`. Every card that uses it joins the pool at the next publish. `test/cards2.test.ts` plays each kind of card out and checks what's true afterwards.

**Commanders you help with.** All commanders can be picked, including about 1,600 with something the game can't do alone. When such an ability comes up, the game pays the cost, stops at that moment and shows the words with the usual tools. These are labelled before you choose.

**Ready-made readings.** Reading thousands of cards takes a phone several seconds, so publishing does it once and ships the result. The page and the card files carry a stamp of the rules engine. If they differ, the page reads the cards itself. A floor saved by an older version starts again, without costing a try.

**Easy things to change:** strategy weights in `strategy.ts`; the number of floors (`TOP`) at the top of `run.ts`; opponent life, skill and rarity by floor in `openDoor`; table conditions, bonuses and perks at the top of `run.ts`.

## Not supported yet

Planeswalkers, double-faced cards, sagas and battles. Opponents can't respond to abilities, only to spells and attacks.

## Notice

Upkeep is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Not affiliated with Scryfall.
