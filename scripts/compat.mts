/**
 * Works out which cards belong with which commander.
 *
 * Two signals, added together:
 *  - What each card does, from Scryfall's community-made Oracle Tags (https://scryfall.com/docs/api/tags).
 *    A commander tagged "synergy-enchantment" wants enchantments, and other cards that want enchantments.
 *  - What designers put together, learned from official Commander decks (data/decks.json). If decks led by one
 *    kind of commander hold far more of some kind of card than chance would, that pairing counts.
 *
 * `npm run cards -- --check` scores each official deck's commander without letting it see that deck, and reports
 * how many of the deck's real cards land in the top 25.
 */
export interface Tag { id: string; slug: string; parent_ids: string[] | null; taggings: { oracle_id: string; weight: string }[] }
export interface Item { oid: string; name: string; type: string; ci: string[]; keywords: string[]; rank: number; pick: boolean; lead: boolean }
export interface OfficialDeck { deck: string; commanders: string[]; cards: string[] }
export interface Match { name: string; why: string }

// Trivia and wording tags say nothing about how a card plays.
const TRIVIA = /^t:(alliteration|deprecated-|draft-signpost|face-commander|unique-|.*unique|namesake|virtual-|french-vanilla|.*-mv$|type-addition|cycle-|.*-cycle$|.*(?:^|-)names?(?:-|$)|flavor|.*rhyme|intervening-if|symmetrical|drawback|.*reference|.*pun(?:-|$)|color-|.*wording|noncreature-typal|activated-ability|triggered-ability|repeatable-crime|typal-coupling|.*english-word|hate-|impractical|.*-templating)/;
const DULL = new Set(['type:creature', 'type:legendary']);
/** What a theme's name stands for on a card's type line. */
const MEANS: Record<string, string[]> = {
  artifact: ['type:artifact'], instant: ['type:instant'], sorcery: ['type:sorcery'], noncreature: ['type:instant', 'type:sorcery'], enchantment: ['type:enchantment'], equipment: ['sub:equipment'], aura: ['sub:aura'], vehicle: ['sub:vehicle'], legendary: ['type:legendary'], historic: ['type:legendary', 'type:artifact'],
};

export function compat(items: Item[], tags: Tag[], decks: OfficialDeck[], keep = 120) {
  const byId = new Map(tags.map(t => [t.id, t])), at = new Map(items.map((c, i) => [c.oid, i])), byName = new Map(items.map((c, i) => [c.name, i]));
  const has: Set<string>[] = items.map(c => {
    const [front, back = ''] = c.type.split(' // ')[0].split(' — ');
    return new Set([...front.split(' ').map(x => `type:${x.toLowerCase()}`), ...back.split(' ').filter(Boolean).map(x => `sub:${x.toLowerCase()}`), ...c.keywords.map(k => `kw:${k.toLowerCase()}`)]);
  });
  const above = (t: Tag, seen = new Set<string>()): Set<string> => { for (const p of t.parent_ids ?? []) { const q = byId.get(p); if (q && !seen.has(q.slug)) { seen.add(q.slug); above(q, seen); } } return seen; };
  for (const t of tags) { const all = [t.slug, ...above(t)].map(s => `t:${s}`).filter(s => !TRIVIA.test(s)); for (const g of t.taggings) { const i = at.get(g.oracle_id); if (i !== undefined) all.forEach(s => has[i].add(s)); } }

  const count = new Map<string, number>(); for (const f of has) for (const x of f) count.set(x, (count.get(x) ?? 0) + 1);
  const rare = (x: string) => Math.min(6, Math.log(items.length / count.get(x)!));
  const dims = [...count].filter(([x, n]) => n >= 12 && !DULL.has(x)).map(([x]) => x), dim = new Map(dims.map((x, i) => [x, i]));
  const vec = has.map(f => Int32Array.from([...f].map(x => dim.get(x) ?? -1).filter(i => i >= 0)));
  const fits = (c: number, ci: Set<string>) => items[c].ci.every(x => ci.has(x));

  /* ---------- learning from official decks ---------- */
  const shelf = decks.map(d => ({ lead: d.commanders.map(n => byName.get(n)).filter(i => i !== undefined), cards: d.cards.map(n => byName.get(n)).filter(i => i !== undefined) })).filter(d => d.lead.length && d.cards.length > 30);
  const known = [...new Set(shelf.flatMap(d => d.cards))];
  const traits = (lead: number[]) => [...new Set(lead.flatMap(i => [...has[i]]))].filter(x => !DULL.has(x) && count.get(x)! >= 2 && count.get(x)! <= 4000);
  const seen = shelf.map(d => {
    const ci = new Set(d.lead.flatMap(i => items[i].ci)), open = known.filter(i => fits(i, ci)), got = new Float64Array(dims.length), chance = new Float64Array(dims.length);
    for (const c of d.cards) for (const k of vec[c]) got[k]++;
    for (const c of open) for (const k of vec[c]) chance[k] += d.cards.length / open.length;
    return { ...d, ci, open, got, chance, traits: traits(d.lead) };
  });
  const sum = new Map<string, { got: Float64Array; chance: Float64Array; n: number }>();
  for (const d of seen) for (const x of d.traits) { let s = sum.get(x); if (!s) sum.set(x, (s = { got: new Float64Array(dims.length), chance: new Float64Array(dims.length), n: 0 })); s.n++; for (let k = 0; k < dims.length; k++) { s.got[k] += d.got[k]; s.chance[k] += d.chance[k]; } }
  const learned = (lead: number[], hide?: (typeof seen)[number]): Float64Array => {
    const out = new Float64Array(dims.length); let total = 0;
    for (const x of traits(lead)) {
      const s = sum.get(x); if (!s) continue;
      const n = s.n - (hide ? 1 : 0); if (n < 1) continue;
      const w = Math.min(n, 6) / 6 * rare(x) / 6; total += w;
      for (let k = 0; k < dims.length; k++) out[k] += w * Math.log((s.got[k] - (hide?.got[k] ?? 0) + 8) / (s.chance[k] - (hide?.chance[k] ?? 0) + 8));
    }
    if (total) for (let k = 0; k < dims.length; k++) out[k] /= Math.max(total, 0.5);
    return out;
  };

  /* ---------- reading what a commander asks for ---------- */
  const slugs = dims.filter(x => x.startsWith('t:'));
  const wants = (lead: number[]): Map<string, number> => {
    const w = new Map<string, number>(), add = (x: string, v: number) => { if (count.has(x)) w.set(x, Math.max(w.get(x) ?? 0, v)); };
    for (const i of lead) for (const x of has[i]) {
      if (x.startsWith('sub:')) { if (count.get(x)! < 900) add(x, 0.25); continue; }
      if (!x.startsWith('t:')) continue;
      const m = x.match(/^t:(?:synergy|typal)-(.+)$/) ?? x.match(/^t:(.+?)-matters(?:-self)?$/);
      if (!m) { if (count.get(x)! <= 1200) add(x, 0.5); continue; }
      const k = m[1]; for (const y of [...(MEANS[k] ?? []), `sub:${k}`, `kw:${k.replace(/-/g, ' ')}`, `t:${k}`, x]) add(y, 1);
      const word = new RegExp(`(^|-)${k.replace(/[^\w-]/g, '')}s?($|-)`); for (const y of slugs) if (word.test(y.slice(2))) add(y, 0.7);
    }
    return w;
  };

  const spread = (v: Float64Array, l: number[]) => { let a = 0, b = 0; for (const i of l) { a += v[i]; b += v[i] * v[i]; } a /= l.length; return Math.sqrt(Math.max(1e-6, b / l.length - a * a)); };
  const score = (lead: number[], from: number[], hide?: (typeof seen)[number]) => {
    const w = wants(lead), byWant = new Float64Array(dims.length), byDeck = learned(lead, hide), a = new Float64Array(items.length), b = new Float64Array(items.length);
    for (const [x, v] of w) { const k = dim.get(x); if (k !== undefined) byWant[k] = v * rare(x) / 3; }
    for (const c of from) { let p = 0, q = 0; for (const k of vec[c]) { p += byWant[k]; q += byDeck[k]; } a[c] = Math.min(6, p); b[c] = q; }
    const sa = spread(a, from), sb = spread(b, from);
    return { byWant, asked: a, of: (c: number) => a[c] / sa + b[c] / sb - 0.35 * Math.log(1 + items[c].rank / 1500) };
  };

  return {
    /** The cards that go best with a commander, best first, each with a short reason. */
    best(name: string): Match[] {
      const i = byName.get(name); if (i === undefined) return [];
      const ci = new Set(items[i].ci), from = items.map((_, c) => c).filter(c => items[c].pick && c !== i && fits(c, ci)); if (from.length < 20) return [];
      const s = score([i], from);
      const rank = (l: number[]) => l.map(c => ({ c, v: s.of(c) })).sort((x, y) => y.v - x.v);
      const list = rank(from.filter(c => s.asked[c] > 0.8)).slice(0, keep);
      // A commander with little to say for itself still leans one way or another: fill in with what similar decks play.
      if (list.length < keep / 2) { const got = new Set(list.map(x => x.c)); list.push(...rank(from.filter(c => !got.has(c))).slice(0, keep / 2 - list.length)); }
      return list.map(({ c }) => {
        const top = [...vec[c]].sort((x, y) => s.byWant[y] - s.byWant[x]).slice(0, 6).filter((k, _, l) => s.byWant[k] > 0 && s.byWant[k] >= s.byWant[l[0]] * 0.6);
        return { name: items[c].name, why: top.map(k => reason(dims[k])).find(Boolean) ?? '' };
      });
    },
    check(): { decks: number; lift: number } {
      let lift = 0;
      for (const d of seen) { const s = score(d.lead, d.open, d), real = new Set(d.cards), top = [...d.open].map(c => ({ c, v: s.of(c) })).sort((x, y) => y.v - x.v).slice(0, 25); lift += (top.filter(x => real.has(x.c)).length / 25) / (real.size / d.open.length); }
      return { decks: seen.length, lift: lift / seen.length };
    },
  };
}

const MANY: Record<string, string> = { elf: 'Elves', wolf: 'Wolves', werewolf: 'Werewolves', dwarf: 'Dwarves', ally: 'Allies', harpy: 'Harpies', mercenary: 'Mercenaries', fox: 'Foxes', sphinx: 'Sphinxes', mouse: 'Mice', hero: 'Heroes', fungus: 'Fungi', ox: 'Oxen', merfolk: 'Merfolk', phoenix: 'Phoenixes', faerie: 'Faeries', eldrazi: 'Eldrazi', samurai: 'Samurai', kithkin: 'Kithkin', equipment: 'Equipment', aura: 'Auras', vehicle: 'Vehicles', treasure: 'Treasure', food: 'Food', homunculus: 'Homunculi', army: 'Armies', jellyfish: 'Jellyfish', dinosaur: 'Dinosaurs', moonfolk: 'Moonfolk', ninja: 'Ninjas' };
const many = (w: string) => MANY[w] ?? `${w[0].toUpperCase()}${w.slice(1)}${/(s|x|ch|sh)$/.test(w) ? 'es' : 's'}`;
/** A theme in plain words, or nothing when there isn't a clear way to say it. */
function reason(x: string): string {
  if (x.startsWith('sub:')) return many(x.slice(4));
  if (x.startsWith('type:')) return ({ artifact: 'artifacts', enchantment: 'enchantments', instant: 'instants and sorceries', sorcery: 'instants and sorceries', legendary: 'legends' } as Record<string, string>)[x.slice(5)] ?? '';
  const s = x.replace(/^(t|kw):/, ''), t = s.match(/^typal-([a-z]+)$/); if (t && !/^(choose|share|army|non)/.test(t[1])) return many(t[1]);
  const say: [RegExp, string][] = [
    [/enchantress|enchantment/, 'enchantments'], [/equip/, 'Equipment'], [/(^|-)aura/, 'Auras'], [/vehicle|crew/, 'Vehicles'], [/treasure/, 'Treasure'], [/(^|-)food/, 'Food'], [/clue|investigate/, 'Clues'], [/artifact/, 'artifacts'], [/instant|sorcery|spellslinger|magecraft|prowess|noncreature/, 'instants and sorceries'],
    [/reanimat|regrowth|recursion|graveyard|mill|self-mill/, 'the graveyard'], [/sacrific/, 'sacrificing'], [/death-trigger|dies|morbid|aristocrat/, 'creatures dying'], [/lifegain|life-gain|gain-life/, 'gaining life'], [/drain|life-loss|loses-life/, 'draining life'], [/p1-p1|counter-fuel|proliferate|counters-matter|modif/, '+1/+1 counters'],
    [/token/, 'tokens'], [/landfall|land-count|lands-matter|extra-land|fetch/, 'playing lands'], [/discard|madness|hellbent/, 'discarding'], [/wheel|draw/, 'drawing cards'], [/blink|flicker|etb|enters/, 'enters abilities'], [/flying|flyer/, 'fliers'], [/attack|combat|raid|melee/, 'attacking'], [/untap|tapped|tap-|inspired/, 'tapping and untapping'],
    [/toughness/, 'high toughness'], [/power/, 'big creatures'], [/burn|ping|damage/, 'dealing damage'], [/legend|historic/, 'legends'], [/copy|clone/, 'copies'], [/exile|impuls|cascade/, 'playing from exile'], [/blocker|defender|wall/, 'blocking'], [/multicolor/, 'multicolor cards'], [/cycling/, 'cycling'], [/cost-reduc|cheaper/, 'cheaper spells'], [/mana-value/, 'expensive spells'], [/ramp|mana/, 'extra mana'], [/theft|steal/, 'taking control'],
  ];
  return say.find(([r]) => r.test(s))?.[1] ?? '';
}
