import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeDef } from '../src/engine/cards';
import { readCost } from '../src/engine/mana';
import type { CardDef, Color } from '../src/engine/types';
import { PREFS, Table } from '../src/ui/table';

// Every card here is invented for the tests.
const card = (name: string, mana: string, type: string, text = '', pt = ''): CardDef => {
  const colors = [...new Set(mana.replace(/[^WUBRG]/g, ''))] as Color[], n = readCost(mana);
  return makeDef({ id: name, name, mana, cmc: n.pips.length + n.generic, type, text, power: pt.split('/')[0] || undefined, tough: pt.split('/')[1], colors, ci: colors });
};
const L: Record<string, CardDef> = Object.fromEntries(([['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G']] as const).map(([n, c]) => { const d = card(n, '', `Basic Land — ${n}`); d.ci = [c]; return [c, d]; }));
const put = (t: Table, p: number, d: CardDef, hand = false) => {
  const g = t.g; g.s.defs[d.id] = d; const id = g.make(d.id, p, 'exile'); g.P(p).exile.push(id);
  if (hand) g.move(id, 'hand'); else { g.enter(id, p); g.i(id).sick = false; }
  return id;
};
let t: Table;
beforeEach(async () => {
  vi.useFakeTimers(); PREFS.stops = 'smart';
  const deck = { commander: card('Cap', '{2}{G}', 'Legendary Creature — Tester', '', '3/3'), cards: Array(30).fill(L.G) };
  t = new Table([0, 1].map(i => ({ name: `P${i}`, human: i === 0, deck, brain: 'value', skill: 1, life: 20 })), { seed: 2, twist: 'none', basics: L });
  t.start(); await vi.advanceTimersByTimeAsync(5000);
  expect(t.myTurn).toBe(true);
});
afterEach(() => { t.stop(); vi.useRealTimers(); });

it('keeps going when your spell sets off an opponent’s ability', async () => {
  put(t, 0, L.R); const lump = put(t, 1, card('Lump', '{2}', 'Creature — Tester', 'When this creature dies, you gain 2 life.', '1/1'));
  const zap = put(t, 0, card('Zap', '{R}', 'Instant', 'Zap deals 3 damage to target creature.'), true);
  t.play(zap, { aim: t.g.ref(lump) }); await vi.advanceTimersByTimeAsync(8000);
  expect(t.busy).toBe(false); expect(t.myTurn).toBe(true); expect(t.g.P(1).life).toBe(22);
});
it('keeps going when your attack sets off an opponent’s ability', async () => {
  const a = put(t, 0, card('Runner', '{1}', 'Creature — Tester', 'Flying', '2/2'));
  put(t, 1, card('Alarm', '{1}', 'Enchantment', 'Whenever a creature attacks you, you gain 1 life.'));
  t.toggleAttack(a); t.strike(); await vi.advanceTimersByTimeAsync(9000);
  expect(t.busy).toBe(false); expect(t.g.P(1).life).toBeLessThan(20);
});
it('undoes a play', async () => {
  const before = t.g.P(0).hand.length, land = t.g.P(0).hand[0];
  t.play(land); await vi.advanceTimersByTimeAsync(2000); expect(t.g.P(0).hand.length).toBe(before - 1);
  t.undo(); expect(t.g.P(0).hand.length).toBe(before);
});
it('holds opponents still while paused, then carries on', async () => {
  t.end(); await vi.advanceTimersByTimeAsync(200); t.pause(true); await vi.advanceTimersByTimeAsync(1500);
  const at = JSON.stringify([t.g.s.turn, t.g.s.phase, t.g.s.log.length, t.g.P(1).hand.length]);
  await vi.advanceTimersByTimeAsync(60_000); expect(JSON.stringify([t.g.s.turn, t.g.s.phase, t.g.s.log.length, t.g.P(1).hand.length])).toBe(at); expect(t.myTurn).toBe(false);
  t.pause(false); await vi.advanceTimersByTimeAsync(20_000); expect(t.myTurn || !!t.prompt).toBe(true);
});
it('knows where a saved game picks up', async () => { expect(t.savedAt).toBe('here'); t.end(); await vi.advanceTimersByTimeAsync(100); expect(t.savedAt).toBe('turn'); });
