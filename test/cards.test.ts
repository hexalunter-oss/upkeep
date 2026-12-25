import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ApiCard } from '../src/engine/cards';
import { fromRow, key, toRow, type CardIndex, type Row } from '../src/game/rows';

// Invented cards, in the shape Scryfall sends.
const pic = 'front/1/2/12345678-1234-1234-1234-123456789abc.webp?17';
const card = (o: Partial<ApiCard> = {}): ApiCard => ({
  id: 'x', name: 'Quizzle', mana_cost: '{1}{W}', cmc: 2, type_line: 'Creature — Tester', oracle_text: 'Flying', power: '2', toughness: '1', colors: ['W'], color_identity: ['W'], rarity: 'uncommon', edhrec_rank: 12,
  scryfall_uri: 'https://scryfall.com/card/tst/1/quizzle?utm_source=api', image_uris: Object.fromEntries(['grid', 'thumb', 'display'].map(k => [k, `https://cards.scryfall.io/${k}/${pic}`])), ...o,
});

it('survives the trip through a card file', () => {
  const d = fromRow(JSON.parse(JSON.stringify(toRow(card()))), 'w');
  expect(d).toMatchObject({ name: 'Quizzle', cmc: 2, power: '2', tough: '1', colors: ['W'], ci: ['W'], rarity: 'uncommon', rank: 12, kw: ['flying'], left: [], uri: 'https://scryfall.com/card/tst/1/quizzle' });
  expect(d.img).toBe(`https://cards.scryfall.io/grid/${pic}`); expect(d.imgBig).toBe(`https://cards.scryfall.io/display/${pic}`);
});
it('refuses to guess at picture addresses', () => { const c = card(); c.image_uris!.display = 'https://cards.scryfall.io/display/elsewhere.webp'; expect(toRow(c)).toBeNull(); expect(toRow(card({ image_uris: undefined }))).toBeNull(); });
it('names files by color, in order', () => { expect(key(['G', 'W'])).toBe('wg'); expect(key([])).toBe('c'); });

let asked: string[], api: typeof import('../src/game/api');
const row = (name: string, type = 'Creature — Tester', text = ''): Row => toRow(card({ name, type_line: type, oracle_text: text }))!;
const files: Record<string, unknown> = {
  'cards/index.json': { at: 'today', counts: { c: [1, 0], w: [2, 1], wu: [1, 0], u: [1, 0], r: [9, 9] }, basics: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].map(n => row(n, 'Basic Land')) } satisfies CardIndex,
  'cards/c.json': [row('Rock')], 'cards/w.json': [row('Wren'), row('Captain', 'Legendary Creature — Tester')], 'cards/w-more.json': [row('Odd', 'Legendary Creature — Tester', 'Argue about it.')], 'cards/u.json': [row('Ulla')], 'cards/wu.json': [row('Both')],
};
beforeEach(async () => {
  vi.resetModules(); asked = []; vi.stubGlobal('location', { protocol: 'https:', hostname: 'x' });
  vi.stubGlobal('fetch', async (u: string) => { asked.push(u); return u in files ? new Response(JSON.stringify(files[u])) : new Response('', { status: 404 }); });
  api = await import('../src/game/api');
});
afterEach(() => vi.unstubAllGlobals());
it('gathers every card that fits the chosen colors, and nothing else', async () => {
  expect((await api.pool(['W', 'U'])).map(d => d.name).sort()).toEqual(['Both', 'Captain', 'Rock', 'Ulla', 'Wren']);
  expect(asked.some(u => u.includes('/r.json') || u.includes('scryfall'))).toBe(false); expect(await api.poolSize(['W', 'U'])).toBe(5);
});
it('keeps cards the game can’t run out of the pool, but still offers every commander', async () => {
  expect((await api.pool(['W'])).map(d => d.name).sort()).toEqual(['Captain', 'Rock', 'Wren']); expect(await api.poolSize(['W'])).toBe(3);
  expect((await api.commanders(['W'])).map(d => d.name)).toEqual(['Captain', 'Odd']);
});
it('uses the reading done ahead of time only when it’s from this version', async () => {
  const { READER, fromRow } = await import('../src/game/rows'); expect(READER).toMatch(/^[0-9a-f]{12}$/);
  const pre: Row = [...row('Early', 'Creature — Tester', 'Flying')] as unknown as Row; pre[12] = [[], ['haste'], {}, ['creature']];
  expect(fromRow(pre, 'w').kw).toEqual(['flying']); expect(fromRow(pre, 'w', true)).toMatchObject({ kw: ['haste'], left: [], tags: ['creature'] });
  const was = files['cards/index.json'] as CardIndex; files['cards/w.json'] = [pre];
  files['cards/index.json'] = { ...was, v: READER }; expect((await api.pool(['W'])).find(d => d.name === 'Early')!.kw).toEqual(['haste']);
  vi.resetModules(); files['cards/index.json'] = { ...was, v: 'another' }; const later = await import('../src/game/api'); expect((await later.pool(['W'])).find(d => d.name === 'Early')!.kw).toEqual(['flying']);
});
