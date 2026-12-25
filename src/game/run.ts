import { makeDef } from '../engine/cards';
import type { Game } from '../engine/game';
import { basicsFor, buildDeck, FORMATS, landValue, rngFrom, synergy, type Deck, type Format, type Rng, type Seat } from '../engine/setup';
import { fit, quality, STRATEGIES, type Strategy } from '../engine/strategy';
import type { CardDef, Color, State } from '../engine/types';
import { basics, commanders, matches, pool } from './api';
import type { Me } from './google';
import { READER } from './rows';
import { kv } from './store';

/** Floors in the tower. Every floor is you against one opponent. */
export const TOP = 5;

export interface Foe { name: string; colors: Color[]; brain: string }
/** The last floor has no goal or picks: beating it ends the climb. */
export interface Door { foes: Foe[]; twist: string; goal?: Goal; picks: number; boss: boolean; hard: boolean }
export interface Goal { id: string; n: number }
/** `perfect` names the card that was made for this commander, when a set has one, and `why` says how. */
export interface Offer { cards: CardDef[]; rare: boolean; perfect?: string; why?: string }
export interface Run {
  v: 1; seed: number; colors: Color[]; format: string;
  commander: CardDef; deck: CardDef[]; side: CardDef[];
  floor: number; tries: number; boons: string[];
  stage: 'doors' | 'fight' | 'reward' | 'boon' | 'over';
  doors: Door[]; door: number; seats?: Seat[]; fight?: State;
  offers: Offer[]; rerolls: number; goalMet: boolean; won: boolean; boonOffer: string[];
  taken: number; startedAt: number;
  /** Every card offered so far this climb, oldest first, so none of them come round again. */
  seen?: string[];
  /** How many rewards this floor started with, and the names of every card taken so far. */
  dealt?: number; kept?: string[];
  /** Which version of the rules engine saved this. */
  read?: string;
  /** Floors since a perfect match last turned up. The longer it's been, the likelier the next. */
  dry?: number;
}

/* ---------- table conditions, goals, boons ---------- */

export const TWISTS: Record<string, { name: string; text: string }> = {
  none: { name: 'Plain table', text: 'No special rules.' },
  half: { name: 'Thin walls', text: 'Everyone starts at half life.' },
  plenty: { name: 'Deep shelves', text: 'Everyone draws an extra card each turn.' },
  overgrowth: { name: 'Open ground', text: 'Everyone may play two lands a turn.' },
  haste: { name: 'No waiting', text: 'All creatures have haste.' },
  drain: { name: 'Cold draft', text: 'Each player loses 1 life at the end of their turn.' },
  notax: { name: 'Revolving door', text: 'Commanders never cost extra to recast.' },
  headstart: { name: 'Head start', text: 'They begin with a land in play.' },
  guards: { name: 'Doormen', text: 'They begin with two 1/1 guards.' },
};
const EVEN = ['none', 'half', 'plenty', 'overgrowth', 'haste', 'drain', 'notax'], UPHILL = ['headstart', 'guards'];

export const GOALS: Record<string, { text: (n: number) => string; at: (g: Game, me: number) => number; atEnd?: boolean; ok?: (g: Game, me: number, n: number) => boolean }> = {
  fast: { text: n => `Win by your turn ${n}`, at: (g, me) => g.P(me).turns, atEnd: true, ok: (g, me, n) => g.P(me).turns <= n },
  healthy: { text: n => `Finish with ${n} or more life`, at: (g, me) => Math.max(0, g.P(me).life), atEnd: true, ok: (g, me, n) => g.P(me).life >= n },
  charge: { text: n => `Attack with ${n} creatures at once`, at: (g, me) => g.P(me).s.maxAtk },
  busy: { text: n => `Cast ${n} spells in one turn`, at: (g, me) => g.P(me).s.maxCast },
  general: { text: n => `Deal ${n} combat damage with your commander`, at: (g, me) => g.P(me).s.cdmg },
  burst: { text: n => `Deal ${n} damage in one turn`, at: (g, me) => g.P(me).s.maxDealt },
  gain: { text: n => `Gain ${n} life`, at: (g, me) => g.P(me).s.gained },
  tokens: { text: n => `Create ${n} tokens`, at: (g, me) => g.P(me).s.tokens },
};
export const goalText = (q: Goal) => GOALS[q.id].text(q.n);
export function goalDone(g: Game, me: number, q: Goal): boolean { const G = GOALS[q.id]; return G.ok ? G.ok(g, me, q.n) : G.at(g, me) >= q.n; }

export const BOONS: Record<string, { name: string; text: string }> = {
  life: { name: 'Thicker walls', text: 'Start every floor with 5 more life.' },
  card: { name: 'Bigger pockets', text: 'Start every floor with one more card.' },
  treasure: { name: 'Loose change', text: 'Start every floor with a Treasure.' },
  land: { name: 'Ground floor', text: 'Start every floor with a land in play.' },
  discount: { name: 'House account', text: 'Your commander costs one less.' },
  try: { name: 'Spare key', text: 'Gain one more try.' },
  match: { name: 'Good company', text: 'Perfect matches for your commander turn up far more often.' },
  reroll: { name: 'Second look', text: 'One more reroll after every floor.' },
};

/* ---------- helpers ---------- */

const NAMES = ['Marrow', 'Tess', 'Ivo', 'Quill', 'Sable', 'Orrin', 'Juno', 'Pike', 'Wren', 'Halden', 'Mika', 'Bram', 'Odile', 'Caro', 'Fenn', 'Lark', 'Dorsey', 'Vale', 'Inez', 'Rafe', 'Noor', 'Tamsin', 'Gus', 'Edda'];
const HOME: Record<string, string[]> = {
  rush: ['R', 'RG', 'RW', 'BR'], swarm: ['W', 'GW', 'RW', 'WB', 'G'], control: ['U', 'WU', 'UB', 'WB'], ramp: ['G', 'GU', 'RG'], drain: ['B', 'WB', 'BG', 'BR'],
  champion: ['W', 'RW', 'GW', 'R'], tempo: ['U', 'WU', 'UR', 'UB'], growth: ['G', 'GW', 'GU', 'BG'], value: ['GU', 'WU', 'BG', 'WB', 'UB'],
};
export const sortColors = (cs: string[]): Color[] => ['W', 'U', 'B', 'R', 'G'].filter(c => cs.includes(c)) as Color[];
const pick = <T,>(r: Rng, a: T[]): T => a[Math.floor(r() * a.length)];
const some = <T,>(r: Rng, a: T[], n: number): T[] => { const b = [...a]; const out: T[] = []; while (out.length < n && b.length) out.push(b.splice(Math.floor(r() * b.length), 1)[0]); return out; };
export const formatOf = (run: Run): Format => FORMATS.find(f => f.id === run.format)!;
const rngAt = (run: Run, salt: number) => rngFrom(run.seed * 7919 + run.floor * 104729 + salt * 1299709 + run.tries * 31);
export const ready = (d: CardDef) => d.left.length === 0;
export const isLand = (d: CardDef) => d.types.includes('land');

/** The strategy a deck naturally leans toward, used to rate cards for the player. */
export function lean(commander: CardDef): Strategy {
  const score = (s: Strategy) => commander.tags.reduce((n, t) => n + (s.tags[t] ?? 0), 0) + (HOME[s.id].includes(commander.ci.join('')) ? 1.5 : 0) + (s.id === 'value' ? 2 : 0);
  return Object.values(STRATEGIES).filter(s => s.id !== 'control').sort((a, b) => score(b) - score(a))[0];
}
export const rate = (d: CardDef, commander: CardDef) => fit(d, lean(commander)) + synergy(d, commander) + bond(d, commander);

/* ---------- cards that belong together ---------- */

const bonds = new Map<string, Awaited<ReturnType<typeof matches>>>();
/** Fetches what goes with a commander, so `bond` can answer straight away. */
export async function meet(commander: CardDef) { const known = bonds.get(commander.name); if (known) return known; const m = await matches(commander); if (m.size) bonds.set(commander.name, m); return m; }
/** How much better a card is for belonging with this commander: up to 3.5 for the very best matches. */
export const bond = (d: CardDef, commander: CardDef): number => { const m = bonds.get(commander.name)?.get(d.name); return m ? 1 + 2.5 * (1 - m.place / 120) : 0; };
export const bondWhy = (d: CardDef, commander: CardDef): string | undefined => bonds.get(commander.name)?.get(d.name)?.why;

/* ---------- starting out ---------- */

/** A commander with a single part the game can't do, but knows when to ask you for. */
export const guided = (d: CardDef) => d.left.length === 1 && d.ab.some(a => (a.k === 'trig' || a.k === 'act') && a.do.some(e => e.op === 'byhand'));
/** Every commander of exactly these colors, best known first. */
export const allCommanders = async (cs: Color[]) => (await commanders(cs)).sort((a, b) => a.rank - b.rank);
/** Three commanders that differ from each other: two the game runs completely, and one well-known one that needs a hand. */
export async function offerCommanders(cs: Color[], seed: number, not: string[] = []): Promise<CardDef[]> {
  const every = (await allCommanders(cs)).filter(d => !not.includes(d.name)), auto = every.filter(ready), help = every.filter(guided).slice(0, 40);
  const r = rngFrom(seed), out: CardDef[] = help.length && auto.length >= 2 ? [pick(r, help)] : [];
  const rest = auto.length >= 2 ? [...auto] : [...auto, ...(help.length ? help : every.filter(d => !ready(d)))];
  while (out.length < 3 && rest.length) {
    const d = pick(r, rest); rest.splice(rest.indexOf(d), 1);
    if (out.some(o => lean(o).id === lean(d).id) && rest.length > 3 && r() < 0.85) continue;
    out.push(d);
  }
  return out.sort((a, b) => a.left.length - b.left.length);
}

/** How much of a first deck already suits the commander, and how loosely the rest is put together. */
const START = { hints: 0.08, half: 0.5, uncommon: 0.3, spread: 6, quick: 0.08 };
/**
 * A first deck to improve on: plain cards with a sound curve, plus a few that hint at what the commander wants.
 * The rest comes from a random half of what's out there and isn't chosen for the commander, so no two climbs start alike
 * and most of what makes the deck click is still to be found.
 */
function starter(cards: CardDef[], commander: CardDef, basic: Record<string, CardDef>, size: number, r: Rng): Deck {
  const suits = (d: CardDef) => (bonds.has(commander.name) ? bond(d, commander) > 0 : synergy(d, commander) > 1);
  const plain = cards.filter(d => ready(d) && (d.rarity === 'common' || (d.rarity === 'uncommon' && r() < START.uncommon)));
  const hints = new Set(some(r, plain.filter(d => !isLand(d) && suits(d)), Math.round(size * START.hints)));
  const mixed = plain.filter(d => isLand(d) || hints.has(d) || (!suits(d) && r() < START.half));
  const enough = [mixed, plain].find(l => l.filter(d => !isLand(d)).length >= size * 1.2) ?? cards.filter(d => ready(d) && d.rarity !== 'mythic');
  const build = () => buildDeck(enough, commander, basic, size, lean(commander), r, START.spread, d => (hints.has(d) ? 50 : 0) - synergy(d, commander));
  // Always something to do on an opponent's turn.
  const quick = (d: CardDef) => d.types.includes('instant'), deck = build(), short = Math.round(size * START.quick) - deck.cards.filter(quick).length;
  if (short <= 0) return deck;
  const had = new Set(deck.cards); for (const d of deck.cards) if (quick(d)) hints.add(d);
  for (const d of some(r, enough.filter(d => quick(d) && !had.has(d) && d.cmc <= 4), short)) hints.add(d);
  return build();
}

export async function startRun(o: { colors: Color[]; format: string; commander: CardDef; seed: number; onProgress?: (f: number) => void }): Promise<Run> {
  const fmt = FORMATS.find(f => f.id === o.format)!;
  const [cards, basic] = await Promise.all([pool(o.colors, { deep: true, onProgress: o.onProgress }), basics(), meet(o.commander)]);
  const r = rngFrom(o.seed);
  const deck = starter(cards, o.commander, basic, fmt.size, r);
  const run: Run = {
    v: 1, seed: o.seed, colors: o.colors, format: o.format, commander: o.commander, deck: deck.cards, side: [], floor: 1, tries: 3, boons: [], stage: 'doors',
    doors: [], door: 0, offers: [], rerolls: 1, goalMet: false, won: false, boonOffer: [], taken: 0, startedAt: Date.now(),
  };
  run.doors = makeDoors(run);
  return run;
}

/* ---------- floors ---------- */

function makeGoal(run: Run, r: Rng): Goal {
  const life = formatOf(run).life, tags = run.deck.flatMap(d => d.tags), has = (t: string) => tags.filter(x => x === t).length;
  const list: Goal[] = [
    { id: 'fast', n: run.format === 'short' ? 7 : run.format === 'standard' ? 9 : 11 }, { id: 'healthy', n: Math.round(life / 2) }, { id: 'charge', n: 4 }, { id: 'busy', n: 3 },
    { id: 'general', n: 6 + Math.min(8, run.floor) }, { id: 'burst', n: Math.round(life / 3) },
  ];
  if (has('lifegain') >= 4) list.push({ id: 'gain', n: 8 });
  if (has('tokens') >= 4) list.push({ id: 'tokens', n: 4 });
  return pick(r, list);
}

export function makeDoors(run: Run): Door[] {
  const r = rngAt(run, 1), F = run.floor, boss = F >= TOP;
  const names = some(r, NAMES, 8);
  const foe = (not: string[] = []): Foe => {
    // The first floor keeps to strategies that are easy to read.
    const opts = Object.keys(STRATEGIES).filter(k => !not.includes(k) && (F > 1 || !['control', 'tempo'].includes(k)));
    const brain = pick(r, opts);
    return { name: names.pop()!, brain, colors: sortColors([...pick(r, HOME[brain])]) };
  };
  if (boss) return [{ foes: [foe()], hard: false, boss, twist: pick(r, EVEN), picks: 0 }];
  const door = (hard: boolean, not: string[]): Door => ({ foes: [foe(not)], hard, boss, twist: hard ? pick(r, UPHILL) : F === 1 ? 'none' : pick(r, EVEN), goal: makeGoal(run, r), picks: hard ? 4 : 3 });
  const a = door(false, []);
  return [a, door(true, a.foes.map(f => f.brain))];
}

/** Fetches ahead for the doors on offer, so opening one is quick. */
export async function warm(run: Run) { try { for (const d of run.doors) for (const f of d.foes) { await commanders(f.colors); await pool(f.colors); } } catch { /* shown when it matters */ } }

export async function openDoor(run: Run, k: number, onProgress?: (f: number) => void): Promise<Seat[]> {
  const door = run.doors[k], F = run.floor, fmt = formatOf(run), basic = await basics(), r = rngAt(run, 20 + k);
  const seats: Seat[] = [{ name: 'You', human: true, brain: lean(run.commander).id, skill: 1, life: fmt.life, boons: run.boons, deck: { commander: run.commander, cards: tidy(run, basic) } }];
  // How far up the tower this is, from 0 to 1. The harder door plays about half a floor higher.
  const up = Math.min(1, (F - 1) / (TOP - 1)), push = up + (door.hard ? 0.15 : 0);
  for (const [n, f] of door.foes.entries()) {
    const [cmds, cards] = await Promise.all([commanders(f.colors), pool(f.colors, { onProgress: p => onProgress?.((n + p) / door.foes.length) })]);
    const S = STRATEGIES[f.brain];
    const tier = ['common', 'uncommon', 'rare', 'mythic'].slice(0, F === 1 ? 1 : F <= 3 ? 2 : F < TOP ? 3 : 4);
    const okay = cards.filter(d => ready(d) && (tier.includes(d.rarity) || r() < 0.12 * F));
    const mine = okay.filter(d => !isLand(d)).length >= fmt.size * 0.6 ? okay : cards.filter(ready);
    // Computer players only get cards the engine runs completely, so nothing they do needs your help.
    const lead = cmds.filter(ready).map(d => ({ d, v: fit(d, S) + r() * 5 })).sort((a, b) => b.v - a.v)[0]?.d ?? cmds[0];
    if (!lead) throw new Error(`No commander found for ${f.name}. Try the other door.`);
    const life = Math.round(fmt.life * (0.3 + 0.51 * push + (door.boss ? 0.18 : 0)));
    // Higher up, opponents know what goes with their commander too.
    await meet(lead);
    seats.push({ name: f.name, human: false, brain: f.brain, skill: Math.min(1, 0.05 + 0.74 * push), life, deck: buildDeck(mine, lead, basic, fmt.size, S, r, Math.max(3.5, 14 - 10 * push), d => bond(d, lead) * push) });
  }
  return seats;
}

/** Makes the deck exactly the right size, whatever state the player left it in. */
export function tidy(run: Run, basic: Record<string, CardDef>): CardDef[] {
  const size = formatOf(run).size - 1, deck = [...run.deck];
  while (deck.length > size) {
    const n = (k: Kind) => deck.filter(d => kindOf(d) === k).length;
    deck.splice(missedLeast(run, n('creature') >= n('other') ? 'creature' : 'other', deck)[0] ?? deck.length - 1, 1);
  }
  if (deck.length < size) deck.push(...basicsFor(deck, run.colors, size - deck.length, basic));
  return deck;
}
/** What a card is, for comparing like with like. Creatures have stats, so they'd always outscore everything else. */
export type Kind = 'land' | 'creature' | 'other';
export const kindOf = (d: CardDef): Kind => (isLand(d) ? 'land' : d.types.includes('creature') ? 'creature' : 'other');
/** Cards of one kind, the ones the deck would miss least first. Cards you chose to add come last. */
export function missedLeast(run: Run, kind: Kind, deck = run.deck): number[] {
  const kept = new Set(run.kept ?? []), worth = (d: CardDef) => (kind === 'land' ? (d.supers.includes('basic') ? -5 : landValue(d, run.colors)) : rate(d, run.commander)) + (kept.has(d.name) ? 50 : 0) + (bond(d, run.commander) > 0 ? 5 : 0);
  return deck.map((d, i) => ({ i, d })).filter(x => kindOf(x.d) === kind).map(x => ({ i: x.i, v: worth(x.d) })).sort((a, b) => a.v - b.v).map(x => x.i);
}
/** The card to suggest taking out for a new one: the weakest of the same kind, so the deck keeps its shape. */
export const cutFor = (run: Run, d: CardDef): number => missedLeast(run, kindOf(d))[0] ?? missedLeast(run, 'other')[0] ?? missedLeast(run, 'creature')[0] ?? -1;

/* ---------- rewards ---------- */

/** Leaves out cards this climb has already shown. If too few would remain, the ones shown longest ago come back first. */
export function fresh(cards: CardDef[], seen: string[], need: number): CardDef[] {
  for (let from = 0; ; from += Math.max(1, Math.ceil(seen.length / 6))) {
    const skip = new Set(seen.slice(from)), left = cards.filter(d => !skip.has(d.name));
    if (left.length >= need || from >= seen.length) return left;
  }
}
const names = (l: Offer[]) => l.flatMap(o => o.cards.map(d => d.name));
/** Slips one of the commander's best matches into a set, in place of the card most like it. Says whether there was one. */
async function perfect(run: Run, offers: Offer[], r: Rng): Promise<boolean> {
  const m = await meet(run.commander), skip = new Set([...(run.seen ?? []), ...names(offers), ...[run.commander, ...run.deck, ...run.side].map(d => d.name)]);
  const best = (await pool(run.colors, { deep: true })).filter(d => !isLand(d) && ready(d) && !skip.has(d.name) && (m.get(d.name)?.place ?? 99) < 30);
  const sets = offers.filter(o => !o.cards.every(isLand)); if (!best.length || !sets.length) return false;
  // Of four likely ones, whichever suits the commander best. Raw stats don't come into it.
  const card = some(r, best, 4).sort((a, b) => m.get(a.name)!.place - m.get(b.name)!.place)[0], set = pick(r, sets);
  const like = set.cards.findIndex(d => kindOf(d) === kindOf(card)), at = like >= 0 ? like : set.cards.length - 1;
  set.cards[at] = card; set.perfect = card.name; set.why = m.get(card.name)!.why;
  return true;
}
/** Lays out the rewards for a floor that was just won. */
export async function deal(run: Run, door: Door): Promise<Run> {
  await meet(run.commander);
  const offers = await makeOffers(run, door, run.goalMet), dry = run.dry ?? 0, r = rngAt(run, 90);
  // Every so often one of the cards is made for this commander. Never more than a couple of floors without one.
  const found = r() < 0.4 + 0.35 * dry + (run.goalMet ? 0.15 : 0) + (run.boons.includes('match') ? 0.4 : 0) ? await perfect(run, offers, r) : false;
  return { ...run, offers, dealt: offers.length, dry: found ? 0 : dry + 1, seen: [...(run.seen ?? []), ...names(offers)] };
}
/** Swaps the three cards on show for three others of the same kind, or returns null when there aren't any. */
export async function redeal(run: Run, door: Door): Promise<Run | null> {
  const now = run.offers[0], lands = now.cards.every(isLand);
  const next = (await makeOffers(run, door, true, 100 + run.rerolls * 7 + run.offers.length)).find(o => o.rare === now.rare && o.cards.every(isLand) === lands && o.cards.length > 0);
  if (!next || next.cards.every(d => now.cards.some(x => x.name === d.name))) return null;
  // A perfect match stays put through a reroll.
  const keep = now.cards.find(d => d.name === now.perfect);
  if (keep) { const at = next.cards.findIndex(d => kindOf(d) === kindOf(keep)); next.cards[at < 0 ? next.cards.length - 1 : at] = keep; next.perfect = now.perfect; next.why = now.why; }
  return { ...run, rerolls: run.rerolls - 1, offers: [next, ...run.offers.slice(1)], seen: [...(run.seen ?? []), ...names([next])] };
}

export async function makeOffers(run: Run, door: Door, goalMet: boolean, salt = 0): Promise<Offer[]> {
  const cards = await pool(run.colors, { deep: true }), r = rngAt(run, 40 + salt), own = new Set([run.commander, ...run.deck, ...run.side].map(d => d.name));
  const used = new Set<string>(), F = run.floor * 2;
  const seen = run.seen ?? [], open = cards.filter(d => !own.has(d.name) && !isLand(d) && ready(d));
  // Checked type by type, so the scarcer ones don't come round early.
  const type = (d: CardDef) => ['creature', 'artifact', 'enchantment'].find(t => d.types.includes(t)) ?? 'spell';
  const base = ['creature', 'artifact', 'enchantment', 'spell'].flatMap(t => fresh(open.filter(d => type(d) === t), seen, 6));
  const bar = run.deck.filter(d => !isLand(d)).map(d => rate(d, run.commander)).sort((a, b) => a - b);
  const mid = bar[Math.floor(bar.length * 0.5)] ?? 0;
  const offer = (rare: boolean, k: number): Offer => {
    const odds = rare ? { common: 0, uncommon: 0.2, rare: 1.2, mythic: 1 } : { common: Math.max(0.05, 0.5 - F * 0.08), uncommon: 1, rare: 0.12 + F * 0.07, mythic: F * 0.02 };
    const scored = base.filter(d => !used.has(d.name)).map(d => ({ d, v: (rate(d, run.commander) - mid) * 0.42 + bond(d, run.commander) * 0.55 + Math.log((odds as Record<string, number>)[d.rarity] || 0.001) * 0.8 + r() * 3.6 })).sort((a, b) => b.v - a.v).map(x => x.d);
    // Each row has a creature, an artifact or enchantment, and something different again, so the choice is a real one.
    const out: CardDef[] = [], is = (...t: string[]) => (d: CardDef) => kindOf(d) === 'other' && t.some(x => d.types.includes(x)), turn = k + run.floor;
    const grab = (f: (d: CardDef) => boolean) => { const d = scored.find(x => f(x) && !out.includes(x)); if (d) { out.push(d); used.add(d.name); } };
    grab(d => kindOf(d) === 'creature');
    grab(is(turn % 2 ? 'enchantment' : 'artifact'));
    if (out.length < 2) grab(is('artifact', 'enchantment'));
    grab(turn % 3 === 2 ? is(turn % 2 ? 'artifact' : 'enchantment') : is('instant', 'sorcery'));
    while (out.length < 3 && scored.some(d => !out.includes(d))) grab(() => true);
    return { cards: out, rare };
  };
  const list = Array.from({ length: door.picks }, (_, k) => offer(false, k));
  if (goalMet) list.push(offer(true, 0));
  // Multicolor decks get a shot at better lands on some floors.
  if (run.colors.length > 1 && run.floor % 2 === 0) {
    const lands = fresh(cards.filter(d => isLand(d) && ready(d) && !own.has(d.name) && landValue(d, run.colors) > 0.8), seen, 3).map(d => ({ d, v: landValue(d, run.colors) + r() * 1.5 })).filter(x => x.v > 1.5).sort((a, b) => b.v - a.v).slice(0, 3).map(x => x.d);
    if (lands.length === 3) list.splice(1, 0, { cards: lands, rare: false });
  }
  return list;
}
export const makeBoons = (run: Run) => some(rngAt(run, 60), Object.keys(BOONS).filter(b => b === 'life' || b === 'try' || b === 'treasure' || !run.boons.includes(b)), 3);

/** Whether a card can join without another leaving, because some were benched. */
export const hasRoom = (run: Run) => run.deck.length < formatOf(run).size - 1;
/** Takes a card. The one at `out` moves to the bench; pass -1 when there's room. */
export function take(run: Run, d: CardDef, out: number): Run {
  const deck = [...run.deck], side = [...run.side];
  if (out >= 0) { const [x] = deck.splice(out, 1); if (!x.supers.includes('basic')) side.push(x); }
  deck.push(d);
  return { ...run, deck, side, taken: run.taken + 1, kept: [...(run.kept ?? []), d.name] };
}

/* ---------- saving ---------- */

/** Rules text is read again on load, so saves benefit from a newer reader. */
const renew = (d: CardDef): CardDef => makeDef({ ...d, imgSmall: d.imgSmall?.includes('/small/') ? '' : d.imgSmall });
/** Whose climb is being saved. Empty for a guest, so guests keep the climb they already had. */
let who = '';
const at = (k: string, id = who) => (id ? `${k}:${id}` : k);
export async function save(run: Run | null) { if (run) await kv.set(at('run'), { ...run, read: READER }); else await kv.del(at('run')); }

/** A playmat belongs to one climb. It's kept only while that climb is going. */
interface Mat { seed: number; blob: Blob }
export async function saveMat(run: Run, blob: Blob | null) { if (blob) await kv.set(at('mat'), { seed: run.seed, blob } satisfies Mat); else await kv.del(at('mat')); }
export async function loadMat(run: Run | null): Promise<Blob | null> {
  const key = at('mat'), mat = await kv.get<Mat>(key);
  if (!mat) return null;
  if (run && run.stage !== 'over' && run.seed === mat.seed) return mat.blob;
  await kv.del(key);
  return null;
}

/** Who was playing last time. */
export async function lastPlayer(): Promise<Me | null> { const me = (await kv.get<Me>('me')) ?? null; who = me?.id ?? ''; return me; }
/** Switches climbs. Someone new to this browser takes the guest climb with them, so signing in partway loses nothing. */
export async function setPlayer(me: Me | null) {
  who = me?.id ?? '';
  if (!me) return kv.del('me');
  await kv.set('me', me);
  const guest = await kv.get<Run>('run');
  if (!guest || guest.stage === 'over' || await kv.get(at('run'))) return;
  await kv.set(at('run'), guest); await kv.del('run');
  const mat = await kv.get<Mat>('mat');
  if (mat) { await kv.set(at('mat'), mat); await kv.del('mat'); }
}

/** Climbs saved when the tower was taller, or had tables of three and four, carry on in this one. */
function shorten(run: Run): Run {
  if (run.stage === 'over' || (run.floor <= TOP && !run.doors.some(d => d.foes.length > 1) && !(run.floor === TOP && run.stage === 'boon'))) return run;
  run.floor = Math.min(run.floor, TOP);
  if (run.stage === 'boon' && run.floor === TOP) return { ...run, stage: 'over', won: true };
  if (run.stage === 'doors' || run.stage === 'fight') return { ...run, stage: 'doors', doors: makeDoors(run), door: 0, seats: undefined, fight: undefined };
  return run;
}

export async function load(): Promise<Run | null> {
  const run = await kv.get<Run>(at('run'));
  if (!run || run.v !== 1) return null;
  await meet(run.commander).catch(() => null);
  try {
    // A game in progress only makes sense to the version that saved it. After an update, that floor starts again, at no cost.
    const same = !!READER && run.read === READER; if (!same) run.fight = undefined;
    const f = (l: CardDef[]) => (same ? l : l.map(renew));
    if (!same) run.commander = renew(run.commander); run.deck = f(run.deck); run.side = f(run.side);
    run.offers = run.offers.map(o => ({ ...o, cards: f(o.cards) }));
    run.seen ??= names(run.offers);
    run.seats?.forEach(s => { s.deck = { commander: same ? s.deck.commander : renew(s.deck.commander), cards: f(s.deck.cards) } as Deck; });
    return shorten(run);
  } catch { return null; }
}
export { quality };
