import { Game, type Agent } from './game';
import { readCost } from './mana';
import { fit, STRATEGIES, type Strategy } from './strategy';
import { tokenDef } from './cards';
import { knownToken } from './parse';
import { COLORS, type CardDef, type Color, type State } from './types';

export type Rng = () => number;
export const rngFrom = (seed: number): Rng => { let t = seed >>> 0; return () => { t = (t + 0x6d2b79f5) >>> 0; let r = Math.imul(t ^ (t >>> 15), t | 1); r ^= r + Math.imul(r ^ (r >>> 7), r | 61); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; };

export interface Format { id: string; name: string; size: number; life: number }
export const FORMATS: Format[] = [
  { id: 'short', name: 'Short', size: 40, life: 20 },
  { id: 'standard', name: 'Standard', size: 60, life: 30 },
  { id: 'full', name: 'Full', size: 100, life: 40 },
];
export interface Deck { commander: CardDef; cards: CardDef[] }

export const inColors = (d: CardDef, cs: Color[]) => d.ci.every(c => cs.includes(c));

/** Splits basics by how often each color shows up in the deck's costs. */
export function basicsFor(cards: CardDef[], cs: Color[], n: number, basics: Record<string, CardDef>): CardDef[] {
  if (!cs.length) return Array(n).fill(basics.C ?? basics.W);
  const w = Object.fromEntries(cs.map(c => [c, 1])) as Record<string, number>;
  for (const d of cards) for (const p of readCost(d.mana).pips) for (const c of p) if (c in w) w[c] += 1 / p.length;
  const sum = cs.reduce((s, c) => s + w[c], 0), out: CardDef[] = [];
  const share = cs.map(c => ({ c, n: Math.max(1, Math.floor((w[c] / sum) * n)) }));
  while (share.reduce((s, x) => s + x.n, 0) < n) share.sort((a, b) => w[b.c] / b.n - w[a.c] / a.n)[0].n++;
  while (share.reduce((s, x) => s + x.n, 0) > n) share.sort((a, b) => b.n - a.n)[0].n--;
  for (const { c, n: k } of share) for (let i = 0; i < k; i++) out.push(basics[c]);
  return out;
}

/** Shared creature types between the commander and a card pull tribal decks together. */
export function synergy(d: CardDef, commander: CardDef): number {
  let v = 0;
  const text = commander.text.toLowerCase();
  for (const s of d.subs) if (s.length > 2 && text.includes(s) && d.types.includes('creature')) v += 2.5;
  for (const t of d.tags) if (['tokens', 'counters', 'deaths', 'lifegain', 'landfall', 'spellslinger', 'recursion', 'equipment', 'aura', 'graveyard'].includes(t) && commander.tags.includes(t)) v += 1.4;
  if (commander.tags.includes('spellslinger') && d.tags.includes('spell')) v += 1.2;
  if (commander.tags.includes('deaths') && d.tags.includes('sacoutlet')) v += 1.5;
  return v;
}

export function buildDeck(pool: CardDef[], commander: CardDef, basics: Record<string, CardDef>, size: number, s: Strategy, rnd: Rng, spread = 3, extra: (d: CardDef) => number = () => 0): Deck {
  const cs = commander.ci, seen = new Set([commander.name]);
  const legal = pool.filter(d => inColors(d, cs) && !d.supers.includes('basic') && !seen.has(d.name) && (seen.add(d.name), true));
  const landN = Math.round((size - 1) * s.lands), spellN = size - 1 - landN, creatureN = Math.round(spellN * s.creatures);
  // The curve comes first; a deck of only five-drops loses to anything.
  const cap = (cmc: number) => Math.ceil(spellN * (cmc <= 1 ? 0.14 : cmc === 2 ? 0.28 : cmc === 3 ? 0.26 : cmc === 4 ? 0.18 : cmc === 5 ? 0.12 : 0.1));
  const used: Record<number, number> = {};
  const rated = legal.filter(d => !d.types.includes('land')).map(d => ({ d, v: fit(d, s) + synergy(d, commander) + extra(d) + rnd() * spread })).sort((a, b) => b.v - a.v);
  const take = (want: (d: CardDef) => boolean, n: number, out: CardDef[], loose = false) => {
    for (const { d } of rated) {
      if (out.length >= n) break;
      const k = Math.min(6, d.cmc);
      if (!want(d) || picked.has(d) || (!loose && (used[k] ?? 0) >= cap(k))) continue;
      picked.add(d); used[k] = (used[k] ?? 0) + 1; out.push(d);
    }
    return out;
  };
  const picked = new Set<CardDef>();
  const cr = take(d => d.types.includes('creature'), creatureN, []);
  const other = take(d => !d.types.includes('creature'), spellN - cr.length, []);
  const spells = [...cr, ...other];
  if (spells.length < spellN) spells.push(...take(() => true, spellN - spells.length, [], true));
  const nonbasic = legal.filter(d => d.types.includes('land') && d.ab.some(a => a.k === 'act' && a.mana)).map(d => ({ d, v: landValue(d, cs) + rnd() })).filter(x => x.v > 1.5).sort((a, b) => b.v - a.v).slice(0, cs.length > 1 ? Math.round(landN * 0.3) : Math.round(landN * 0.1)).map(x => x.d);
  const all = [...spells, ...nonbasic];
  return { commander, cards: [...all, ...basicsFor(spells, cs, size - 1 - all.length, basics)] };
}
export function landValue(d: CardDef, cs: Color[]): number {
  const makes = new Set<string>();
  for (const a of d.ab) if (a.k === 'act' && a.mana && a.do[0].op === 'mana') a.do[0].opts.forEach(o => [...o].forEach(c => makes.add(c)));
  const k = cs.filter(c => makes.has(c)).length;
  const slow = d.ab.some(a => a.k === 'static' && a.s === 'etbTapped');
  return k * 1.4 - (slow ? 0.8 : 0) + (d.ab.length > 2 ? 0.5 : 0) - (k === 0 ? 2 : 0);
}

export interface Seat { name: string; human: boolean; deck: Deck; brain: string; skill: number; life: number; boons?: string[] }

export function newGame(seats: Seat[], agents: Agent[], opt: { seed: number; twist: string; first?: number; basics: Record<string, CardDef> }): Game {
  const defs: State['defs'] = {};
  const s: State = {
    seed: opt.seed, next: 1, turn: 1, active: opt.first ?? 0, phase: 'untap', players: [], inst: {}, bf: [], stack: [], defs, died: 0, fog: false, over: false, winner: -1,
    links: [], start: { life: seats[0].life, twist: opt.twist }, log: [], attackDone: false,
  };
  const g = new Game(s, agents);
  seats.forEach((q, p) => {
    const boons = q.boons ?? [], has = (b: string) => boons.filter(x => x === b).length;
    let life = q.life + 5 * has('life');
    if (opt.twist === 'half') life = Math.ceil(life / 2);
    s.players.push({
      id: p, name: q.name, human: q.human, life, lost: false, lib: [], hand: [], gy: [], exile: [], cmd: [], mana: {}, landsLeft: 1, tax: {}, cdmg: {}, turns: 0,
      brain: q.brain, skill: q.skill, boons, discount: has('discount'),
      t: { cast: 0, drew: 0, gained: 0, lostLife: 0, attacked: 0, dealt: 0 }, s: { cdmg: 0, maxAtk: 0, maxCast: 0, maxDealt: 0, gained: 0, drew: 0, tokens: 0, cmdTurn: 0, killed: 0 },
    });
    const P = s.players[p];
    defs[q.deck.commander.id] = q.deck.commander;
    const c = g.make(q.deck.commander.id, p, 'cmd'); s.inst[c].cmdr = true; P.cmd.push(c);
    for (const d of q.deck.cards) { defs[d.id] = d; P.lib.push(g.make(d.id, p, 'lib')); }
    openingHand(g, p, 7 + has('card'));
  });
  // Head starts, from boons and floor conditions.
  s.players.forEach((P, p) => {
    for (const b of P.boons) if (b === 'treasure') g.createToken(tokenDef(knownToken('treasure')), p);
    if (P.boons.includes('land')) startLand(g, p, opt.basics);
    if (!P.human && opt.twist === 'headstart') startLand(g, p, opt.basics);
    if (!P.human && opt.twist === 'guards') for (let k = 0; k < 2; k++) g.createToken(tokenDef({ name: 'Guard', p: 1, t: 1, types: ['creature'], subs: ['soldier'], colors: [], kw: [] }), p);
  });
  for (const id of s.bf) s.inst[id].sick = false;
  for (const P of s.players) P.s.tokens = 0;
  return g;
}
function startLand(g: Game, p: number, basics: Record<string, CardDef>) {
  const c = g.def(g.P(p).cmd[0]).ci[0] ?? 'W', d = basics[c];
  g.s.defs[d.id] ??= d;
  const id = g.make(d.id, p, 'exile'); g.P(p).exile.push(id); g.move(id, 'bf', { ctrl: p });
}
/** Shuffles up and deals, quietly redoing hands nobody would keep. */
export function openingHand(g: Game, p: number, n: number) {
  const P = g.P(p);
  for (let k = 0; k < 6; k++) {
    P.lib.push(...P.hand.splice(0)); g.shuffle(P.lib);
    P.hand.push(...P.lib.splice(0, n));
    const lands = P.hand.filter(h => g.def(h).types.includes('land')).length;
    if (lands >= 3 && lands <= Math.ceil(n * 0.65)) break;
  }
  for (const id of P.lib) g.i(id).zone = 'lib';
  for (const id of P.hand) g.i(id).zone = 'hand';
  g.touch();
}
export { COLORS, STRATEGIES };
