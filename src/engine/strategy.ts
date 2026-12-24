import type { CardDef } from './types';

/** How an opponent builds a deck and what it cares about in play. */
export interface Strategy {
  id: string; name: string; plan: string;
  /** 0 sits back, 1 always swings. */
  aggression: number;
  /** Prefers to act on other players' turns and keeps mana up for it. */
  patient: boolean;
  /** Multipliers on what each kind of play is worth. */
  likes: Partial<Record<'creature' | 'removal' | 'face' | 'draw' | 'ramp' | 'tokens' | 'pump' | 'wipe' | 'commander' | 'counters' | 'life' | 'discard' | 'recursion' | 'equip', number>>;
  /** Deck-building pull toward card tags. */
  tags: Record<string, number>;
  curve: number; creatures: number; lands: number;
}

export const STRATEGIES: Record<string, Strategy> = {
  rush: { id: 'rush', name: 'Rush', plan: 'Cheap creatures, attacks every turn, burns out the last few points.', aggression: 0.95, patient: false, likes: { creature: 1.2, face: 2, removal: 0.8, draw: 0.6, ramp: 0.3, wipe: 0.2 }, tags: { cheap: 4, haste: 4, burn: 4, attacker: 2.5, evasive: 1.5, trick: 1, big: -4, wipe: -6, counter: -3 }, curve: 2.4, creatures: 0.62, lands: 0.37 },
  swarm: { id: 'swarm', name: 'Swarm', plan: 'Floods the table with tokens, then makes them all bigger.', aggression: 0.7, patient: false, likes: { tokens: 1.7, pump: 1.4, creature: 1, wipe: 0.2 }, tags: { tokens: 6, anthem: 5, deaths: 2, sacoutlet: 1, attacker: 1, wipe: -5, counter: -2 }, curve: 3, creatures: 0.55, lands: 0.39 },
  control: { id: 'control', name: 'Control', plan: 'Answers what you play, sweeps the table, wins late in the air.', aggression: 0.35, patient: true, likes: { removal: 1.4, draw: 1.5, wipe: 1.6, creature: 0.8, face: 0.5 }, tags: { counter: 6, removal: 4.5, wipe: 5, draw: 4, bounce: 2, evasive: 2, big: 1, trick: -4, equipment: -2 }, curve: 3.6, creatures: 0.36, lands: 0.41 },
  ramp: { id: 'ramp', name: 'Ramp', plan: 'Races ahead on mana and lands enormous creatures.', aggression: 0.6, patient: false, likes: { ramp: 2, creature: 1.1, draw: 1.1 }, tags: { ramp: 6, big: 5, landfall: 4, draw: 1.5, cheap: -0.5 }, curve: 4, creatures: 0.52, lands: 0.41 },
  drain: { id: 'drain', name: 'Drain', plan: 'Trades its own creatures for your life total, a point at a time.', aggression: 0.45, patient: false, likes: { life: 1.8, removal: 1.2, recursion: 1.4, discard: 1.2 }, tags: { drain: 6, deaths: 5, sacoutlet: 4, recursion: 3, lifegain: 3, removal: 2.5, tokens: 2, discard: 2 }, curve: 3, creatures: 0.55, lands: 0.39 },
  champion: { id: 'champion', name: 'Champion', plan: 'Loads everything onto its commander and swings for 21.', aggression: 0.85, patient: false, likes: { commander: 2.2, equip: 2, pump: 1.6, creature: 0.9 }, tags: { equipment: 6, aura: 3, trick: 2.5, evasive: 1.5, cheap: 1.5, wipe: -3 }, curve: 2.8, creatures: 0.45, lands: 0.38 },
  tempo: { id: 'tempo', name: 'Tempo', plan: 'Slips in small fliers and undoes your turns.', aggression: 0.75, patient: true, likes: { creature: 1.1, removal: 1.3, draw: 1.1, wipe: 0.2 }, tags: { evasive: 5, bounce: 4.5, tapper: 3, counter: 3.5, cheap: 2, draw: 1.5, big: -2 }, curve: 2.7, creatures: 0.52, lands: 0.38 },
  growth: { id: 'growth', name: 'Growth', plan: 'Piles up counters until every creature is a problem.', aggression: 0.65, patient: false, likes: { counters: 1.8, creature: 1.1, pump: 1.2 }, tags: { counters: 6, trick: 1, attacker: 1.5, removal: 1.5, wipe: -3 }, curve: 3, creatures: 0.6, lands: 0.39 },
  value: { id: 'value', name: 'Value', plan: 'Two-for-ones you, turn after turn, until you run out.', aggression: 0.5, patient: false, likes: { draw: 1.4, creature: 1.1, removal: 1.2, recursion: 1.3 }, tags: { etb: 5, draw: 3.5, removal: 3, recursion: 3, ramp: 1.5, bounce: 1 }, curve: 3.4, creatures: 0.55, lands: 0.4 },
};

/** Rough power of a card on its own, before any strategy is considered. */
export function quality(d: CardDef): number {
  let v = 0;
  const T = new Set(d.tags);
  if (T.has('creature')) {
    const p = parseInt(d.power ?? '0') || 0, t = parseInt(d.tough ?? '0') || 0;
    v += (p * 1.1 + t * 0.8) / Math.max(1, d.cmc) * 1.8 + Math.min(6, p) * 0.25;
    if (d.kw.includes('defender')) v -= 2;
    v += d.kw.filter(k => ['flying', 'deathtouch', 'lifelink', 'double strike', 'menace', 'trample', 'vigilance', 'haste', 'first strike', 'ward', 'hexproof', 'indestructible'].includes(k)).length * 0.8;
  }
  for (const [k, w] of Object.entries({ removal: 3, wipe: 2, draw: 2.4, ramp: 2, tokens: 1.8, anthem: 2, counter: 1.8, burn: 0.8, drain: 1, recursion: 1.2, counters: 0.8, etb: 0.6, tutor: 1 })) if (T.has(k)) v += w;
  v += ({ common: 0, uncommon: 0.6, rare: 1.6, mythic: 2.2 } as Record<string, number>)[d.rarity] ?? 0;
  v += Math.max(0, 1.5 - d.rank / 8000);
  if (d.cmc > 5) v -= (d.cmc - 5) * 0.7;
  if (T.has('aura') && !T.has('removal')) v -= 1.2;
  return v;
}
export const fit = (d: CardDef, s: Strategy) => quality(d) + d.tags.reduce((n, t) => n + (s.tags[t] ?? 0), 0) * 0.55 - Math.max(0, d.cmc - s.curve - 2) * 0.5;
