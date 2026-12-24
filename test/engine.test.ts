import { describe, expect, it } from 'vitest';
import { autoAnswer, Bot, planBlocks } from '../src/engine/ai';
import { makeDef } from '../src/engine/cards';
import type { Agent, Game } from '../src/engine/game';
import { readCost, solve } from '../src/engine/mana';
import { buildDeck, newGame, rngFrom, STRATEGIES } from '../src/engine/setup';
import type { CardDef, Color } from '../src/engine/types';

// Every card here is invented for the tests.
const card = (name: string, mana: string, type: string, text = '', pt = ''): CardDef => {
  const colors = [...new Set(mana.replace(/[^WUBRG]/g, ''))] as Color[], n = readCost(mana);
  return makeDef({ id: name, name, mana, cmc: n.pips.length + n.generic, type, text, power: pt.split('/')[0] || undefined, tough: pt.split('/')[1], colors, ci: colors });
};
const L: Record<string, CardDef> = Object.fromEntries(([['Plains', 'W'], ['Island', 'U'], ['Swamp', 'B'], ['Mountain', 'R'], ['Forest', 'G']] as const).map(([n, c]) => { const d = card(n, '', `Basic Land — ${n}`); d.ci = [c]; return [c, d]; }));
const boss = card('Test Captain', '{2}{G}', 'Legendary Creature — Tester', '', '3/3');
const idle: Agent = { main: async () => {}, ask: async (g, me, q) => autoAnswer(g, me, q), respond: async () => {}, window: async () => {} };

function table(agents: Agent[] = [idle, idle]): Game {
  const deck = { commander: boss, cards: Array(30).fill(L.G) };
  const g = newGame(agents.map((_, i) => ({ name: `P${i}`, human: false, deck, brain: 'value', skill: 1, life: 20 })), agents, { seed: 1, twist: 'none', basics: L });
  g.s.phase = 'main1'; g.s.active = 0;
  return g;
}
const put = (g: Game, p: number, d: CardDef, zone: 'bf' | 'hand' = 'bf') => {
  g.s.defs[d.id] = d;
  const id = g.make(d.id, p, 'exile'); g.P(p).exile.push(id);
  if (zone === 'bf') { g.enter(id, p); g.i(id).sick = false; } else g.move(id, 'hand');
  return id;
};
const lands = (g: Game, p: number, c: string, n: number) => { for (let k = 0; k < n; k++) put(g, p, L[c]); };

describe('reading cards', () => {
  const full = (type: string, text: string, pt = '1/1') => card('Quizzle', '{1}', type, text, pt).left;
  it.each([
    ['Creature — Tester', 'Flying, vigilance\nWhen this creature enters, draw a card.'],
    ['Creature — Tester', 'Whenever another creature you control dies, each opponent loses 1 life and you gain 1 life.'],
    ['Creature — Tester', '{2}{G}, {T}: Put a +1/+1 counter on target creature you control. Activate only as a sorcery.'],
    ['Instant', 'Quizzle deals 3 damage to any target.'],
    ['Instant', 'Choose one —\n• Destroy target artifact.\n• Target creature gets +2/+2 until end of turn.'],
    ['Sorcery', 'Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.'],
    ['Artifact — Equipment', 'Equipped creature gets +2/+1 and has trample.\nEquip {2}'],
    ['Enchantment', 'At the beginning of your upkeep, create a 1/1 green Tester creature token.'],
  ])('understands %s: %s', (type, text) => expect(full(type, text)).toEqual([]));
  it('says so when it does not understand', () => expect(full('Instant', 'Rewind the evening and argue about it.').length).toBe(1));
});

describe('mana', () => {
  const src = (id: number, ...opts: string[]) => ({ id, ab: 0, opts, hold: opts.length });
  it('saves flexible lands for the color that needs them', () => {
    const plan = solve(readCost('{G}{U}'), {}, [src(1, 'G', 'U'), src(2, 'G')]);
    expect(plan?.use.map(u => `${u.src.id}${u.opt}`).sort()).toEqual(['1U', '2G']);
  });
  it('refuses the wrong colors', () => expect(solve(readCost('{R}{R}'), {}, [src(1, 'R'), src(2, 'G')])).toBeNull());
});

describe('playing', () => {
  it('casts, pays and resolves an enters trigger', async () => {
    const g = table(); lands(g, 0, 'G', 3);
    const c = put(g, 0, card('Drawling', '{1}{G}', 'Creature — Tester', 'When this creature enters, draw a card.', '2/2'), 'hand'), n = g.P(0).hand.length;
    expect(await g.cast(0, c)).toBe(true);
    expect(g.i(c).zone).toBe('bf'); expect(g.P(0).hand.length).toBe(n); expect(g.ready(0)).toBe(1);
  });
  it('explains why a card cannot be played', () => {
    const g = table(); const c = put(g, 0, card('Pricey', '{5}{G}', 'Creature — Tester', '', '6/6'), 'hand'); lands(g, 0, 'G', 2);
    expect(g.whyNot(0, c)).toBe('Needs 4 more mana');
  });
  it('sends a commander back to the command zone and charges more next time', async () => {
    const g = table(); lands(g, 0, 'G', 6);
    const c = g.P(0).cmd[0]; await g.cast(0, c); expect(g.i(c).zone).toBe('bf');
    g.kill(c); expect(g.i(c).zone).toBe('cmd'); expect(g.price(0, c).generic).toBe(4);
  });
  it('kills damaged creatures and fires death triggers', async () => {
    const g = table(); lands(g, 0, 'R', 1);
    put(g, 0, card('Mourner', '{1}{B}', 'Creature — Tester', 'Whenever another creature dies, you gain 2 life.', '1/1'));
    const foe = put(g, 1, card('Lump', '{2}', 'Creature — Tester', '', '3/3'));
    const zap = put(g, 0, card('Zap', '{R}', 'Instant', 'Zap deals 3 damage to target creature.'), 'hand');
    await g.cast(0, zap, { aim: g.ref(foe) });
    expect(g.i(foe).zone).toBe('gy'); expect(g.P(0).life).toBe(22);
  });
  it('gives anthem bonuses only while the source is around', () => {
    const g = table(); const x = put(g, 0, card('Small', '{G}', 'Creature — Tester', '', '1/1')), a = put(g, 0, card('Banner', '{2}', 'Artifact', 'Creatures you control get +1/+1.'));
    expect(g.view(x).p).toBe(2); g.move(a, 'gy'); expect(g.view(x).p).toBe(1);
  });
  it('restores an earlier moment exactly', async () => {
    const g = table(); lands(g, 0, 'G', 3); const z = g.snapshot(), c = g.P(0).cmd[0];
    await g.cast(0, c); expect(g.i(c).zone).toBe('bf'); g.restore(z); expect(g.i(c).zone).toBe('cmd'); expect(g.ready(0)).toBe(3);
  });
});

describe('combat', () => {
  it('handles trample, lifelink and blockers', async () => {
    const wall = card('Wall', '{1}', 'Creature — Tester', '', '0/2');
    const g = table([idle, { ...idle, ask: async (g, me, q) => (q.t === 'block' ? [[blocker, q.attackers[0]]] : autoAnswer(g, me, q)) }]);
    const blocker = put(g, 1, wall), a = put(g, 0, card('Stomper', '{3}{G}', 'Creature — Tester', 'Trample, lifelink', '5/5'));
    await g.attack(0, [{ id: a, at: 1 }]);
    expect(g.P(1).life).toBe(17); expect(g.P(0).life).toBe(25); expect(g.i(blocker).zone).toBe('gy');
  });
  it('will not let ground creatures block fliers, or one creature block menace', () => {
    const g = table(); const f = put(g, 0, card('Kite', '{U}', 'Creature — Tester', 'Flying', '1/1')), m = put(g, 0, card('Gang', '{R}', 'Creature — Tester', 'Menace', '2/2')), b = put(g, 1, card('Post', '{1}', 'Creature — Tester', '', '2/2'));
    g.i(f).atk = 1; g.i(m).atk = 1;
    expect(g.canBlock(b, f)).toBe(false); expect(g.cleanBlocks([[b, m]])).toEqual([]);
  });
  it('makes the computer chump block rather than die', () => {
    const g = table(); g.P(1).life = 4; const a = put(g, 0, card('Big', '{4}', 'Creature — Tester', '', '6/6')), b = put(g, 1, card('Tiny', '{1}', 'Creature — Tester', '', '1/1'));
    g.i(a).atk = 1; expect(planBlocks(g, 1, [a])).toEqual([[b, a]]);
  });
});

describe('whole games', () => {
  const pool = Array.from({ length: 60 }, (_, k) => k % 3 === 0 ? card(`Bolt ${k}`, '{1}{R}', 'Sorcery', `Bolt ${k} deals ${1 + (k % 4)} damage to any target.`) : card(`Body ${k}`, `{${1 + (k % 4)}}{R}`, 'Creature — Tester', k % 2 ? 'Haste' : '', `${1 + (k % 4)}/${2 + (k % 3)}`));
  const lead = card('Red Captain', '{2}{R}', 'Legendary Creature — Tester', 'Haste', '3/2');
  it.each(Object.keys(STRATEGIES))('%s can build a deck and finish a four-player game', async brain => {
    const seats = [0, 1, 2, 3].map(i => ({ name: `P${i}`, human: false, brain, skill: 0.8, life: 20, deck: buildDeck(pool, lead, L, 40, STRATEGIES[brain], rngFrom(i + 1)) }));
    seats.forEach(s => expect(s.deck.cards.length).toBe(39));
    const g = newGame(seats, seats.map(() => new Bot()), { seed: 5, twist: 'none', basics: L });
    await g.play();
    expect(g.s.over).toBe(true); expect(g.alive().length).toBe(1);
  });
});
