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

describe('more kinds of cards', () => {
  const says = async (g: Game, p: number, d: CardDef, aim?: number) => { expect(d.left).toEqual([]); const id = put(g, p, d, 'hand'); await g.cast(p, id, { free: true, anytime: true, aim: aim ? g.ref(aim) : undefined }); return id; };
  const body = (name: string, pt = '2/2', text = '') => card(name, '{1}{G}', 'Creature — Tester', text, pt);

  it('notices being targeted', async () => {
    const g = table(), h = put(g, 0, body('Hero', '1/1', 'Whenever you cast a spell that targets this creature, put a +1/+1 counter on this creature.'));
    await says(g, 0, card('Cheer', '{G}', 'Instant', 'Target creature gets +1/+1 until end of turn.'), h);
    expect(g.view(h).p).toBe(3);
  });
  it('triggers when a card is cycled', async () => {
    const g = table(); lands(g, 0, 'G', 1); const c = put(g, 0, body('Wheel', '1/1', 'Cycling {G}\nWhen you cycle this card, you gain 3 life.'), 'hand'), n = g.P(0).hand.length;
    expect(await g.activate(0, c, g.def(c).ab.findIndex(a => a.k === 'act'))).toBe(true); expect(g.P(0).life).toBe(23); expect(g.P(0).hand.length).toBe(n);
  });
  it('gives tokens their own abilities', async () => {
    const g = table(); await says(g, 0, card('Spawner', '{2}', 'Sorcery', 'Create two 0/1 colorless Eldrazi Spawn creature tokens. They have "Sacrifice this token: Add {C}."'));
    const [t] = g.bf(0).filter(x => g.i(x).token); expect(g.def(t).ab.some(a => a.k === 'act' && a.mana)).toBe(true);
  });
  it('waits for the next end step', async () => {
    const g = table(), a = put(g, 0, body('Blinker')); g.s.phase = 'untap';
    await says(g, 0, card('Slip Away', '{W}', 'Instant', 'Exile target creature you control. Return that card to the battlefield under its owner’s control at the beginning of the next end step.'.replace('’', "'")), a);
    expect(g.i(a).zone).toBe('exile'); await g.turn(); expect(g.i(a).zone).toBe('bf');
  });
  it('forgets delayed effects when undone', async () => {
    const g = table(), a = put(g, 0, body('Blinker')), z = g.snapshot();
    await says(g, 0, card('Slip Away', '{W}', 'Instant', "Exile target creature you control. Return that card to the battlefield under its owner's control at the beginning of the next end step."), a);
    expect(g.s.later?.length).toBe(1); g.restore(z); expect(g.s.later).toEqual([]);
  });
  it('lets the owner of a destroyed permanent fetch a land', async () => {
    const g = table(), foe = put(g, 1, body('Lump')); g.P(1).lib.forEach(x => { g.s.defs[g.i(x).def].supers = ['basic']; }); const n = g.bf(1).length;
    await says(g, 0, card('Exchange', '{W}', 'Instant', 'Destroy target creature. Its controller may search their library for a basic land card, put it onto the battlefield tapped, then shuffle.'), foe);
    expect(g.i(foe).zone).toBe('gy'); expect(g.bf(1).length).toBe(n); expect(g.bf(1).some(x => g.i(x).tapped)).toBe(true);
  });
  it('copies storm spells', async () => {
    const g = table(); for (const k of [1, 2]) await says(g, 0, card(`Small ${k}`, '{U}', 'Sorcery', 'You gain 1 life.'));
    await says(g, 0, card('Tempest', '{1}{R}', 'Sorcery', 'Each opponent loses 1 life.\nStorm')); expect(g.P(1).life).toBe(17);
  });
  it('takes control only while the aura stays', async () => {
    const g = table(), foe = put(g, 1, body('Lump')), a = await says(g, 0, card('Leash', '{2}{U}{U}', 'Enchantment — Aura', 'Enchant creature\nYou control enchanted creature.'), foe);
    expect(g.i(foe).ctrl).toBe(0); g.move(a, 'gy'); expect(g.i(foe).ctrl).toBe(1);
  });
  it('asks for echo once', async () => {
    const g = table(), c = put(g, 0, body('Loud', '3/3', 'Echo {4}{G}')); g.s.phase = 'untap'; g.P(0).turns = 1; g.i(c).came = 1;
    await g.turn(); expect(g.i(c).zone).toBe('gy');
  });
  it('makes affinity and delve cheaper', () => {
    const g = table(); put(g, 0, card('Gear', '{1}', 'Artifact')); const a = put(g, 0, card('Golem', '{4}', 'Artifact Creature — Tester', 'Affinity for artifacts', '4/4'), 'hand'); expect(g.price(0, a).generic).toBe(3);
    lands(g, 0, 'B', 1); const d = put(g, 0, card('Digger', '{3}{B}', 'Creature — Tester', 'Delve', '4/4'), 'hand'); expect(g.whyNot(0, d)).not.toBeNull();
    for (let k = 0; k < 3; k++) g.move(put(g, 0, body(`Dead ${k}`)), 'gy'); expect(g.whyNot(0, d)).toBeNull();
  });
  it('begins combat even when nobody attacks', async () => {
    const g = table(); put(g, 0, card('Drummer', '{2}', 'Enchantment', 'At the beginning of combat on your turn, you gain 1 life.')); g.s.phase = 'untap'; await g.turn(); expect(g.P(0).life).toBe(21);
  });
  it('builds an army, and grows the smallest creature', async () => {
    const g = table(); await says(g, 0, card('March', '{B}', 'Sorcery', 'Amass Zombies 2.')); await says(g, 0, card('March On', '{B}', 'Sorcery', 'Amass Zombies 1.'));
    const [army] = g.creatures(0); expect(g.creatures(0).length).toBe(1); expect(g.view(army).p).toBe(3);
    const s = put(g, 0, body('Small', '1/1')); await says(g, 0, card('Rally', '{W}', 'Sorcery', 'Bolster 2.')); expect(g.view(s).p).toBe(3);
  });
  it('protects from a chosen color', async () => {
    const g = table(), a = put(g, 0, body('Pal')); await says(g, 0, card('Shelter', '{W}', 'Instant', 'Target creature you control gains protection from the color of your choice until end of turn.'), a);
    expect([...g.view(a).kw].some(k => k.startsWith('protection from '))).toBe(true);
  });
  it('only makes conditional mana when the condition holds', () => {
    const g = table(); lands(g, 0, 'G', 1); put(g, 0, card('False Temple', '', 'Land', '{T}: Add {C}{C}. Activate only if you control three or more lands.')); expect(g.ready(0)).toBe(1); lands(g, 0, 'G', 1); expect(g.ready(0)).toBe(4);
  });
  it('brings back a creature its aura was watching', () => {
    const c = card('Vow', '{W}', 'Enchantment — Aura', "Enchant creature\nWhen enchanted creature dies, return that card to the battlefield under its owner's control."); expect(c.left).toEqual([]);
    const g = table(), a = put(g, 0, body('Pal')), v = put(g, 0, c); g.i(v).attached = a; g.move(a, 'gy'); return g.flush().then(() => expect(g.i(a).zone).toBe('bf'));
  });
  it('won’t pretend to hand out keywords it can’t run', () => {
    expect(card('Plague', '{1}{B}', 'Enchantment — Aura', 'Enchant creature\nEnchanted creature has infect.').left.length).toBe(1);
    expect(card('Shelf', '{1}{G}', 'Creature — Tester', '{T}: Return target Saga card from your graveyard to your hand.', '1/1').left.length).toBe(1);
  });
  it('wakes a god once you’re devoted enough', () => {
    const g = table(), d = card('Drowsy God', '{2}{G}', 'Legendary Enchantment Creature — God', "Indestructible\nAs long as your devotion to green is less than three, Drowsy God isn't a creature.", '5/5'); expect(d.left).toEqual([]);
    const id = put(g, 0, d); expect(g.isType(id, 'creature')).toBe(false); put(g, 0, body('Fan', '1/1')); put(g, 0, card('Fan Two', '{G}', 'Creature — Tester', '', '1/1')); expect(g.isType(id, 'creature')).toBe(true);
  });
  it('tells where a spell was cast from and what it was aimed at', async () => {
    const g = table(), w = put(g, 0, card('Watcher', '{1}', 'Creature — Tester', 'Whenever you cast a spell from anywhere other than your hand, you gain 1 life.\nWhenever you cast a spell that targets a creature you control, you gain 5 life.', '2/2'));
    await says(g, 0, card('Pat', '{W}', 'Instant', 'Target creature gets +1/+1 until end of turn.'), w); expect(g.P(0).life).toBe(25); lands(g, 0, 'G', 3); await g.cast(0, g.P(0).cmd[0]); expect(g.P(0).life).toBe(26);
  });
  it('knows when an attacker got through', async () => {
    const g = table(), a = put(g, 0, body('Sneak', '1/1', "Whenever this creature attacks and isn't blocked, it gets +2/+0 until end of turn.")); await g.attack(0, [{ id: a, at: 1 }]); expect(g.P(1).life).toBe(17);
  });
});
