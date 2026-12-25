import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row } from '../src/game/rows';
import type { Door, Run } from '../src/game/run';

// Invented cards, served the way the published card files are.
let size = 0, r: typeof import('../src/game/run');
const row = (k: number, land = false): Row => [`${land ? 'Place' : 'Card'} ${k}`, land ? '' : '{1}{G}', land ? 0 : 2, land ? 'Land' : k % 3 ? 'Creature — Tester' : 'Sorcery', land ? '{T}: Add {G} or {W}.' : k % 3 ? '' : 'Draw a card.', '2', '2', 'G', k % 4, k * 9, `front/1/2/${String(k).padStart(8, land ? 'a' : '0')}-1234-1234-1234-123456789abc.webp`, ''];
const files = (): Record<string, unknown> => ({ 'cards/index.json': { at: '', counts: { g: [size, 0], wg: [12, 0] }, basics: [] }, 'cards/g.json': Array.from({ length: size }, (_, k) => row(k)), 'cards/wg.json': Array.from({ length: 12 }, (_, k) => row(k, true)) });
beforeEach(async () => { vi.resetModules(); vi.stubGlobal('location', { protocol: 'https:' }); vi.stubGlobal('fetch', async (u: string) => new Response(JSON.stringify(files()[u] ?? []))); r = await import('../src/game/run'); });
afterEach(() => vi.unstubAllGlobals());

const door = { foes: [], twist: 'none', picks: 4, boss: false, hard: true } as Door;
const climb = (o: Partial<Run> = {}) => ({ v: 1, seed: 11, colors: ['W', 'G'], format: 'short', stage: 'reward', floor: 1, tries: 3, boons: [], door: 0, rerolls: 1, goalMet: true, byHand: false, deck: [], side: [], offers: [], doors: [door], commander: { name: 'Cap', type: 'Legendary Creature', text: '', mana: '', colors: [], ci: ['G'], tags: [], subs: [], types: [], supers: [], ab: [], kw: [] }, ...o }) as unknown as Run;
const shown = (x: Run) => x.offers.flatMap(o => o.cards.map(d => d.name));

describe('rewards', () => {
  it('never shows the same card twice in a climb, picks skipped or not', async () => {
    size = 600; let run = climb(); const all: string[] = [];
    for (let floor = 1; floor <= 4; floor++) {
      run = await r.deal({ ...run, floor }, door); all.push(...shown(run)); expect(run.offers.length).toBeGreaterThanOrEqual(5);
      const again = await r.redeal(run, door); expect(again).not.toBeNull(); all.push(...again!.offers[0].cards.map(d => d.name)); expect(again!.rerolls).toBe(0);
      run = { ...again!, rerolls: 1 };
    }
    expect(new Set(all).size).toBe(all.length);
  });
  it('still differs from the floor before when there are few cards to choose from', async () => {
    size = 110; let run = climb({ goalMet: false }); let last: string[] = [];
    for (let floor = 1; floor <= 4; floor++) { run = await r.deal({ ...run, floor }, door); expect(shown(run).filter(n => last.includes(n))).toEqual([]); expect(run.offers.every(o => o.cards.length === 3)).toBe(true); last = shown(run); }
  });
  it('swaps better lands for other lands', async () => {
    size = 600; const run = await r.deal(climb({ floor: 2, goalMet: false }), door), at = run.offers.findIndex(o => o.cards.every(r.isLand)); expect(at).toBeGreaterThan(0);
    const now = { ...run, offers: run.offers.slice(at) }, next = await r.redeal(now, door); expect(next!.offers[0].cards.every(r.isLand)).toBe(true); expect(next!.offers[0].cards.some(d => now.offers[0].cards.some(x => x.name === d.name))).toBe(false);
  });
  it('doesn’t charge for a swap when nothing else is left', async () => { size = 3; const run = await r.deal(climb({ goalMet: false, colors: ['G'] }), { ...door, picks: 1 }); expect(await r.redeal(run, { ...door, picks: 1 })).toBeNull(); });
});
