import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Row } from '../src/game/rows';
import type { Door, Run } from '../src/game/run';

// Invented cards, served the way the published card files are.
let size = 0, r: typeof import('../src/game/run');
const row = (k: number, land = false): Row => [`${land ? 'Place' : 'Card'} ${k}`, land ? '' : '{1}{G}', land ? 0 : 2, land ? 'Land' : k % 3 ? 'Creature — Tester' : ['Sorcery', 'Artifact', 'Enchantment', 'Instant'][(k / 3) % 4], land ? '{T}: Add {G} or {W}.' : k % 3 ? '' : (k / 3) % 4 === 1 ? 'When this artifact enters, draw a card.' : (k / 3) % 4 === 2 ? 'When this enchantment enters, draw a card.' : 'Draw a card.', '2', '2', 'G', k % 4, k * 9, `front/1/2/${String(k).padStart(8, land ? 'a' : '0')}-1234-1234-1234-123456789abc.webp`, ''];
const files = (): Record<string, unknown> => ({ 'cards/index.json': { at: '', counts: { g: [size, 0], wg: [12, 0] }, basics: [] }, 'cards/g.json': Array.from({ length: size }, (_, k) => row(k)), 'cards/wg.json': Array.from({ length: 12 }, (_, k) => row(k, true)) });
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
      const again = await r.redeal(run, door); expect(again).not.toBeNull(); all.push(...again!.offers[0].cards.map(d => d.name)); expect(again!.rerolls).toBe(0);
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
