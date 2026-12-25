import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { autoAnswer } from '../src/engine/ai';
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

const zapFace = card('Zap Face', '{R}', 'Instant', 'Zap Face deals 2 damage to any target.');
/** Lets time pass until something is asked, or it's your turn again. */
const until = async (f: () => boolean) => { for (let k = 0; k < 400 && !f(); k++) { if (t.prompt?.t === 'ask') t.prompt.done(autoAnswer(t.g, 0, t.prompt.q)); await vi.advanceTimersByTimeAsync(100); } };

it('gives you priority on their turn when you hold an instant', async () => {
  put(t, 0, L.R); const zap = put(t, 0, zapFace, true); t.end(); await until(() => t.prompt?.t === 'window' || t.myTurn);
  expect(t.prompt?.t).toBe('window'); expect(t.g.s.active).toBe(1); expect(t.g.whyNot(0, zap)).toBeNull();
  const life = t.g.P(1).life; t.play(zap, { aim: { p: 1 } }); await vi.advanceTimersByTimeAsync(3000);
  expect(t.g.P(1).life).toBe(life - 2); expect(t.g.s.active === 1 || t.myTurn).toBe(true); expect(t.prompt).toBeNull();
});
it('doesn’t stop when there’s nothing you could do', async () => { let stops = 0; t.end(); await until(() => { if (t.prompt?.t === 'window') stops++; return t.myTurn; }); expect(stops).toBe(0); expect(t.myTurn).toBe(true); });
it('passes the rest of a turn in one go, then stops again next time', async () => {
  put(t, 0, L.R); put(t, 0, zapFace, true); t.end(); await until(() => t.prompt?.t === 'window'); t.passTurn(); let stops = 0; await until(() => { if (t.prompt?.t === 'window') stops++; return t.myTurn; }); expect(stops).toBe(0);
  t.end(); await until(() => t.prompt?.t === 'window' || t.myTurn); expect(t.prompt?.t).toBe('window');
});
it('lets you answer a spell before it resolves', async () => {
  put(t, 0, L.R); const zap = put(t, 0, zapFace, true), bear = put(t, 1, card('Cub', '{0}', 'Creature — Tester', '', '2/2')), hex = put(t, 1, card('Growth', '{0}', 'Instant', 'Target creature gets +3/+3 until end of turn.'), true);
  t.end(); await until(() => t.g.s.active === 1); const g = t.g; void g.cast(1, hex, { aim: g.ref(bear), free: true, anytime: true });
  await until(() => t.prompt?.t === 'window' && t.prompt.when === 'spell'); expect(t.prompt).toMatchObject({ when: 'spell' }); t.play(zap, { aim: g.ref(bear) }); await vi.advanceTimersByTimeAsync(4000);
  expect(g.i(bear).zone).toBe('gy');
});
it('stops at every step only when asked to', async () => {
  put(t, 0, L.R); put(t, 0, zapFace, true); const steps = async () => { const seen = new Set<string>(); await until(() => { if (t.prompt?.t === 'window') { seen.add(t.prompt.when); t.pass(); } return t.myTurn; }); return seen; };
  t.end(); expect((await steps()).has('upkeep')).toBe(false); PREFS.stops = 'always'; t.end(); const all = await steps(); expect(all.has('upkeep') && all.has('draw') && all.has('end')).toBe(true); PREFS.stops = 'never'; t.end(); expect((await steps()).size).toBe(0);
});
it('stops for abilities only you can carry out, with the tools to do it', async () => {
  const odd = card('Oddity', '{0}', 'Creature — Tester', 'When this creature enters, rewind the evening and argue about it.', '1/1'); expect(odd.left.length).toBe(1);
  const id = put(t, 0, odd, true); t.play(id); await until(() => t.prompt?.t === 'window'); expect(t.prompt).toMatchObject({ when: 'hand', src: id });
  const n = t.g.P(0).hand.length; t.hand(g => g.draw(0, 1), 'You draw by hand'); expect(t.g.P(0).hand.length).toBe(n + 1); t.pass(); await vi.advanceTimersByTimeAsync(2000); expect(t.busy).toBe(false); expect(t.myTurn).toBe(true);
});
it('uses cards from outside the hand, and abilities in it', async () => {
  put(t, 0, L.R); put(t, 0, L.R); const cyc = put(t, 0, card('Spare', '{6}{R}', 'Creature — Tester', 'Cycling {1}{R}', '5/5'), true), back = card('Returner', '{4}{R}', 'Creature — Tester', '{1}{R}: Return this card from your graveyard to your hand.', '1/1'), id = put(t, 0, back, true); t.g.move(id, 'gy');
  expect(t.g.whyNot(0, cyc)).not.toBeNull(); expect(t.acts(cyc).length).toBe(1); expect(t.reach).toContain(id);
  const n = t.g.P(0).hand.length; t.use(cyc, t.acts(cyc)[0]); await until(() => !t.busy); expect(t.g.i(cyc).zone).toBe('gy'); expect(t.g.P(0).hand.length).toBe(n); expect(t.reach).not.toContain(id);
});
it('stops once blocks are set if a Ninja could slip in', async () => {
  put(t, 0, L.U ?? L.R); put(t, 0, L.U ?? L.R); const cub = put(t, 0, card('Cub', '{0}', 'Creature — Tester', '', '1/1')); const nin = put(t, 0, card('Quiet One', '{7}', 'Creature — Ninja', 'Ninjutsu {2}', '4/1'), true); for (const x of t.g.creatures(1)) t.g.move(x, 'exile');
  t.toggleAttack(cub, 1); t.strike(); await until(() => t.prompt?.t === 'window' || !t.busy); expect(t.prompt).toMatchObject({ t: 'window', when: 'blocks' });
});
it('says so when something has to attack, then lets the turn end', async () => {
  const mad = put(t, 0, card('Hothead', '{0}', 'Creature — Tester', 'This creature attacks each combat if able.', '2/2')); t.end(); expect(t.myTurn).toBe(true); expect([...t.attack.keys()]).toEqual([mad]); t.cancel(); t.end(); expect(t.idle).toBe(false);
});
