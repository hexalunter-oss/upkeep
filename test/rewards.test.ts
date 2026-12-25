import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row } from '../src/game/rows';
import type { Door, Run } from '../src/game/run';

// Invented cards, served the way the published card files are.
let size = 0, r: typeof import('../src/game/run');
const row = (k: number, land = false): Row => [`${land ? 'Place' : 'Card'} ${k}`, land ? '' : '{1}{G}', land ? 0 : 2, land ? 'Land' : k % 3 ? 'Creature — Tester' : ['Sorcery', 'Artifact', 'Enchantment', 'Instant'][(k / 3) % 4], land ? '{T}: Add {G} or {W}.' : k % 3 ? '' : (k / 3) % 4 === 1 ? 'When this artifact enters, draw a card.' : (k / 3) % 4 === 2 ? 'When this enchantment enters, draw a card.' : 'Draw a card.', '2', '2', 'G', k % 4, k * 9, `front/1/2/${String(k).padStart(8, land ? 'a' : '0')}-1234-1234-1234-123456789abc.webp`, ''];
const basics: Row[] = [['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G']].map(([n, c], k) => [n, '', 0, `Basic Land — ${n}`, `({T}: Add {${c}}.)`, '', '', '', 0, 0, `front/1/2/${String(k).padStart(8, 'b')}-1234-1234-1234-123456789abc.webp`, '']);
const files = (): Record<string, unknown> => ({ 'cards/index.json': { at: '', counts: { g: [size, 0], wg: [12, 0] }, basics }, 'cards/g.json': Array.from({ length: size }, (_, k) => row(k)), 'cards/wg.json': Array.from({ length: 12 }, (_, k) => row(k, true)), 'cards/g-fit.json': { why: ['', 'Testers'], of: { Cap: Array.from({ length: 40 }, (_, k) => [`Card ${k * 7 + 1}`, 1]) } } });
beforeEach(async () => { vi.resetModules(); vi.stubGlobal('location', { protocol: 'https:' }); vi.stubGlobal('fetch', async (u: string) => new Response(JSON.stringify(files()[u] ?? []))); r = await import('../src/game/run'); });
afterEach(() => vi.unstubAllGlobals());

const door = { foes: [], twist: 'none', picks: 4, boss: false, hard: true } as Door;
const climb = (o: Partial<Run> = {}) => ({ v: 1, seed: 11, colors: ['W', 'G'], format: 'short', stage: 'reward', floor: 1, tries: 3, boons: [], door: 0, rerolls: 1, goalMet: true, byHand: false, deck: [], side: [], offers: [], doors: [door], commander: { name: 'Cap', type: 'Legendary Creature', text: '', mana: '', colors: [], ci: ['G'], tags: [], subs: [], types: [], supers: [], ab: [], kw: [] }, ...o }) as unknown as Run;
const shown = (x: Run) => x.offers.flatMap(o => o.cards.map(d => d.name));

describe('rewards', () => {
  it('puts a creature, an artifact or enchantment, and something else in every set', async () => {
    size = 900; let arts = 0, enchs = 0;
    for (let floor = 1; floor <= 4; floor++) for (const o of (await r.deal(climb({ floor }), door)).offers.filter(x => !x.cards.every(r.isLand))) {
      expect(o.cards.filter(d => r.kindOf(d) === 'creature').length).toBe(1);
      const a = o.cards.filter(d => d.types.includes('artifact')).length, e = o.cards.filter(d => d.types.includes('enchantment')).length; expect(a + e).toBeGreaterThan(0); arts += a; enchs += e;
    }
    expect(arts).toBeGreaterThan(5); expect(enchs).toBeGreaterThan(5);
  });
  it('never shows the same card twice in a climb, picks skipped or not', async () => {
    size = 600; let run = climb(); const all: string[] = [];
    for (let floor = 1; floor <= 4; floor++) {
      run = await r.deal({ ...run, floor }, door); all.push(...shown(run)); expect(run.offers.length).toBeGreaterThanOrEqual(5);
      const again = await r.redeal(run, door); expect(again).not.toBeNull(); all.push(...again!.offers[0].cards.map(d => d.name).filter(n => n !== again!.offers[0].perfect)); expect(again!.rerolls).toBe(0);
      run = { ...again!, rerolls: 1 };
    }
    expect(new Set(all).size).toBe(all.length);
  });
  it('still differs from the floor before when there are few cards to choose from', async () => {
    size = 160; let run = climb({ goalMet: false }); let last: string[] = [];
    for (let floor = 1; floor <= 4; floor++) { run = await r.deal({ ...run, floor }, door); expect(shown(run).filter(n => last.includes(n))).toEqual([]); expect(run.offers.every(o => o.cards.length === 3)).toBe(true); last = shown(run); }
  });
  it('swaps better lands for other lands', async () => {
    size = 600; const run = await r.deal(climb({ floor: 2, goalMet: false }), door), at = run.offers.findIndex(o => o.cards.every(r.isLand)); expect(at).toBeGreaterThan(0);
    const now = { ...run, offers: run.offers.slice(at) }, next = await r.redeal(now, door); expect(next!.offers[0].cards.every(r.isLand)).toBe(true); expect(next!.offers[0].cards.some(d => now.offers[0].cards.some(x => x.name === d.name))).toBe(false);
  });
  it('doesn’t charge for a swap when nothing else is left', async () => { size = 3; const run = await r.deal(climb({ goalMet: false, colors: ['G'] }), { ...door, picks: 1 }); expect(await r.redeal(run, { ...door, picks: 1 })).toBeNull(); });
});

describe('what comes out', () => {
  const three = async () => { size = 900; const { pool } = await import('../src/game/api'), all = await pool(['G']); return { crs: all.filter(d => r.kindOf(d) === 'creature'), others: all.filter(d => r.kindOf(d) === 'other') }; };
  it('suggests a card of the same kind, never one you just picked', async () => {
    const { crs, others } = await three(); let run = climb({ deck: [...crs.slice(0, 5), ...others.slice(0, 5)] });
    expect(r.kindOf(run.deck[r.cutFor(run, crs[9])])).toBe('creature'); expect(r.kindOf(run.deck[r.cutFor(run, others[9])])).toBe('other');
    for (const d of others.slice(20, 24)) { const cut = r.cutFor(run, d); expect(run.kept ?? []).not.toContain(run.deck[cut].name); run = r.take(run, d, cut); }
    expect(run.deck.filter(d => r.kindOf(d) === 'creature').length).toBe(5); expect(run.deck.length).toBe(10); expect(run.side.length).toBe(4);
  });
  it('adds without a swap when cards were benched', async () => {
    const { crs } = await three(), short = climb({ deck: crs.slice(0, 38) }), full = climb({ deck: crs.slice(0, 39) }); expect(r.hasRoom(short)).toBe(true); expect(r.hasRoom(full)).toBe(false);
    expect(r.take(short, crs[60], -1).deck.length).toBe(39); expect(r.take(short, crs[60], -1).side.length).toBe(0);
  });
});

describe('perfect matches', () => {
  it('turn up now and then, never more than a couple of floors apart, and stay through a reroll', async () => {
    size = 900; let hits = 0, floors = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let run = climb({ seed, goalMet: false }), dry = 0;
      for (let floor = 1; floor <= 4; floor++) {
        run = await r.deal({ ...run, floor, rerolls: 1 }, door); floors++; const set = run.offers.filter(o => o.perfect); expect(set.length).toBeLessThanOrEqual(1);
        if (set.length) { hits++; dry = 0; expect(set[0].cards.map(d => d.name)).toContain(set[0].perfect); expect(set[0].why).toBe('Testers'); const again = await r.redeal({ ...run, offers: [set[0]] }, door); expect(again!.offers[0].perfect).toBe(set[0].perfect); expect(again!.offers[0].cards.map(d => d.name)).toContain(set[0].perfect); }
        else expect(++dry).toBeLessThanOrEqual(2);
      }
    }
    expect(hits / floors).toBeGreaterThan(0.35); expect(hits / floors).toBeLessThan(0.8);
  });
  it('are worth more to the deck, so they aren’t the first to be cut', async () => {
    size = 900; const { pool } = await import('../src/game/api'), all = await pool(['G']), by = (n: string) => all.find(d => d.name === n)!; const run = climb(); await r.meet(run.commander);
    expect(r.bond(by('Card 1'), run.commander)).toBeGreaterThan(3); expect(r.bond(by('Card 2'), run.commander)).toBe(0); expect(r.bondWhy(by('Card 1'), run.commander)).toBe('Testers');
  });
});

describe('starting decks', () => {
  const start = async (seed: number) => { const { pool } = await import('../src/game/api'); const commander = { ...climb().commander, ci: ['G'] } as Run['commander']; await pool(['G']); return r.startRun({ colors: ['G'], format: 'standard', byHand: false, commander, seed }); };
  const spells = (x: Run) => x.deck.filter(d => !r.isLand(d));
  it('hint at the commander’s plan and leave the rest to find', async () => {
    size = 900; for (let seed = 1; seed <= 6; seed++) { const run = await start(seed), n = run.deck.filter(d => r.bond(d, run.commander) > 0).length; expect(run.deck.length).toBe(59); expect(n).toBeGreaterThan(0); expect(n).toBeLessThanOrEqual(5); }
  });
  it('differ from one climb to the next, and come out the same for the same seed', async () => {
    size = 900; const [a, b, again] = [await start(1), await start(2), await start(1)], has = new Set(spells(a).map(d => d.name));
    expect(spells(b).filter(d => has.has(d.name)).length / has.size).toBeLessThan(0.4); expect(spells(again).map(d => d.name)).toEqual(spells(a).map(d => d.name));
  });
  it('gain cards that suit the commander as floors are won', async () => {
    size = 900; let first = 0, last = 0;
    for (let seed = 1; seed <= 6; seed++) { let run = await start(seed); const n = () => run.deck.filter(d => r.bond(d, run.commander) > 0).length; first += n();
      for (let floor = 1; floor <= 4; floor++) { run = await r.deal({ ...run, floor }, door); for (const o of run.offers) { const best = [...o.cards].sort((x, y) => r.rate(y, run.commander) - r.rate(x, run.commander))[0]; run = r.take(run, best, r.cutFor(run, best)); } } last += n(); }
    expect(last).toBeGreaterThan(first * 1.8);
  });
});
