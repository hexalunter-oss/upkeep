import type { Ability, Amount, Body, Cond, Cost, Dest, Eff, Event, Filter, Mods, Modes, Sel, Static, TargetSpec, TokenSpec, Who } from './types';
import { LONG, RUNS } from './keywords';
import { colorOf, cond, countOf, mulBy, N, noun, num, sing, valueOf } from './text';
export { cond };

export const KEYWORDS = ['flying', 'reach', 'trample', 'deathtouch', 'lifelink', 'vigilance', 'haste', 'first strike', 'double strike', 'menace',
  'hexproof', 'shroud', 'indestructible', 'defender', 'flash', 'prowess', 'fear', 'intimidate', 'skulk', 'shadow', 'horsemanship', 'exalted', 'persist', 'undying',
  'changeling', 'devoid', 'infect', 'wither', 'battle cry', 'cascade', 'extort', 'melee', 'partner', 'training', 'mentor', 'riot', 'unleash', 'ingest', 'myriad',
  'islandwalk', 'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'nonbasic landwalk', 'evolve', 'convoke', 'improvise', 'split second', 'storm', 'delve', 'flanking', 'living weapon', 'for mirrodin!',
  'dethrone', 'exploit', 'assist', 'enlist', 'start your engines!', 'phasing', 'conspire', 'demonstrate', 'sunburst', 'rebound', 'retrace', 'jump-start', 'cipher', 'soulbond', 'ascend', 'increment', 'umbra armor', 'totem armor',
  'living metal', 'double team', 'job select', 'provoke', 'doctor\'s companion', 'choose a background', 'friends forever', 'partner—friends forever', 'partner—character select', 'partner—survivors', 'partner—father & son', 'undaunted', 'ravenous', 'bargain', 'compleated', 'hexproof from each color'];
const KWN = ['ward', 'toxic', 'annihilator', 'bushido', 'afterlife', 'fabricate', 'rampage', 'poisonous', 'modular', 'renown', 'dredge', 'mobilize', 'crew', 'soulshift', 'bloodthirst', 'afflict', 'frenzy', 'vanishing', 'fading', 'graft', 'firebending', 'saddle', 'casualty', 'hideaway', 'devour', 'tribute', 'backup'];
const KWSET = new Set(KEYWORDS);
/** Keywords that mean something only on a card being cast, so handing them to a permanent does nothing useful. */
const CASTING = new Set(['convoke', 'improvise', 'delve', 'storm', 'cascade', 'split second', 'partner', 'devoid', 'living weapon', 'for mirrodin!', 'job select', 'rebound', 'retrace', 'jump-start', 'cipher', 'conspire', 'demonstrate', 'sunburst', 'assist', 'undaunted', 'ravenous', 'bargain', 'riot', 'unleash', 'soulbond', 'start your engines!', 'ascend', 'exploit', 'phasing', 'choose a background', 'double team', 'compleated']);
CASTING.delete('riot');

export class Ctx {
  targets: TargetSpec[] = [];
  /** What "it" and "that player" point at right now. */
  it: Sel = { k: 'it' }; that: Who = 'that'; given = false;
  /** Whether this began with something other than the card itself, like "whenever a creature dies". */
  other = false;
  constructor(public perm = true) {}
}

const splitKw = (s: string) => s.replace(/,? and /g, ', ').split(/, */).map(x => x.trim()).filter(Boolean);
export function kwList(s: string): string[] | null {
  const parts = splitKw(s.toLowerCase());
  return parts.length && parts.every(p => KWSET.has(p)) ? parts : null;
}
function amt(s: string): Amount | null {
  if (s === 'X') return { k: 'X' };
  if (/^that (much|many)$/.test(s)) return { k: 'that' };
  const n = num(s);
  return isNaN(n) ? null : n;
}
const AM = `(${N.slice(1, -1)}|X|that many|that much)`;
const PRON = "(?:it|him|her|itself|himself|herself|them|themselves|each of them|that (?:creature|permanent|artifact|land|card|token|enchantment|spell|Aura|Equipment|Vehicle)|those (?:creatures|tokens|cards|permanents|lands|artifacts)|each of those (?:creatures|tokens|cards|permanents|lands)|the (?:token|tokens|copy|copies|creature|chosen creature|chosen permanent|returned card|returned creature)|the exiled (?:card|cards|creature|permanent)|the (?:milled|revealed|discarded|sacrificed) (?:card|cards|creature)|either of them|one of them)";
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isX = (x: unknown): boolean => !!x && typeof x === 'object' && (Array.isArray(x) ? x.some(isX) : (x as { k?: string }).k === 'X' || Object.values(x).some(isX));
/** Puts a real amount wherever the text said X. */
function fillX<T>(x: T, v: Amount): T {
  if (Array.isArray(x)) return x.map(y => fillX(y, v)) as T;
  if (x && typeof x === 'object') return (x as { k?: string }).k === 'X' ? clone(v) as T : Object.fromEntries(Object.entries(x).map(([k, y]) => [k, fillX(y, v)])) as T;
  return x;
}

/** Reads "target creature…", "each creature…", "it", "~" and so on. */
function obj(s: string, c: Ctx): { o: Sel; rest: string; player?: boolean } | null {
  s = s.trim();
  let m: RegExpMatchArray | null;
  const after = (m: RegExpMatchArray) => s.slice(m[0].length).trim();
  const E = '(?=$|[\\s.,])';
  if ((m = s.match(new RegExp(`^(?:both )?~ and (target .+|that creature|it)$`)))) { const o = obj(m[1], c); return o && !o.rest ? { o: { k: 'both', list: [{ k: 'self' }, o.o] }, rest: '' } : null; }
  if ((m = s.match(new RegExp(`^~${E}`)))) { c.it = { k: 'self' }; return { o: { k: 'self' }, rest: after(m) }; }
  if ((m = s.match(new RegExp(`^(enchanted|equipped|fortified) (creature|permanent|artifact|land|enchantment|Vehicle)${E}`)))) { c.it = { k: 'attached' }; return { o: { k: 'attached' }, rest: after(m) }; }
  if ((m = s.match(new RegExp(`^the creature you control${E}`))) && c.targets.length) return { o: { k: 'target', i: 0 }, rest: after(m) };
  if ((m = s.match(new RegExp(`^the creature (?:you don['’]t control|an opponent controls)${E}`))) && c.targets.length > 1) return { o: { k: 'target', i: 1 }, rest: after(m) };
  if ((m = s.match(new RegExp(`^the exiled cards?${E}`))) && (c.it.k === 'self' || c.it.k === 'attached')) return { o: { k: 'linked' }, rest: after(m) };
  if ((m = s.match(new RegExp(`^${PRON}${E}`)))) return { o: /^that /.test(s) && c.other && c.it.k === 'self' ? { k: 'it' } : c.it, rest: after(m) };
  if ((m = s.match(new RegExp(`^the cards? exiled with ~${E}`))) || (m = s.match(new RegExp(`^(?:all|each) cards? exiled with ~${E}`)))) { c.it = { k: 'linked' }; return { o: c.it, rest: after(m) }; }
  if ((m = s.match(new RegExp(`^(any target|any other target|any one target|another target)${E}`))) && !/^another target [a-zA-Z]/.test(s)) {
    c.targets.push({ what: 'any', min: 1, max: 1, other: /other/.test(m[1]) });
    c.it = { k: 'target', i: c.targets.length - 1 };
    return { o: c.it, rest: after(m) };
  }
  s = s.replace(/^(each of )?one, two, or three (?=(?:other )?target)/, '$1one or three ');
  if ((m = s.match(/^(each of )?(up to |any number of )?(?:(one|two|three|four|five|six|X) )?(or two |or three |, two, or three |or more |other )?(another |other )?targets?(?= |$|[.,])/))) {
    const many = m[2] === 'any number of ' || m[4] === 'or more ', up = !!m[2];
    const max = many ? 20 : m[4] === 'or two ' ? 2 : /three/.test(m[4] ?? '') ? 3 : m[3] ? (m[3] === 'X' ? 9 : num(m[3])) : 1;
    const r = after(m), min = up ? 0 : m[4] && m[4] !== 'other ' ? num(m[3]) || 1 : max;
    let pm: RegExpMatchArray | null;
    if (!r || /^[.,]/.test(r) || (pm = r.match(/^(?:and\/or|and)\b/))) { if (r && !/^[.,]/.test(r)) return null; c.targets.push({ what: 'any', min, max, other: !!m[5] }); c.it = { k: 'target', i: c.targets.length - 1 }; return { o: c.it, rest: r }; }
    if ((pm = r.match(/^(creatures? (?:and\/or|or) players?|creature or player|player or planeswalker|opponent or planeswalker|creature or planeswalker|creature, planeswalker, or player|players?|opponents?)(?=$|[\s.,])/))) {
      const w = pm[1], pl = /^(player|opponent)/.test(w);
      if (w !== 'creature or planeswalker') {
        c.targets.push(!pl ? { what: 'any', min, max, other: !!m[5] } : { what: 'player', who: w[0] === 'o' ? 'opp' : 'any', min, max: Math.min(max, 4) });
        c.it = { k: 'target', i: c.targets.length - 1 }; if (pl) c.that = { t: c.targets.length - 1 };
        return { o: c.it, rest: r.slice(pm[0].length).trim(), player: pl };
      }
    }
    const n = noun(r);
    if (!n || n.zone) return null;
    if (n.gy) c.targets.push({ what: 'gy', f: n.f, who: n.gy === 'your' ? 'you' : n.gy === 'opp' ? 'opp' : n.gy === 'that' ? 'that' : 'any', min, max });
    else if (n.kind === 'spell' || n.kind === 'card') return null;
    else c.targets.push({ what: 'obj', f: n.f, min, max, other: !!m[5] || !!m[4]?.startsWith('other') || n.f.other });
    c.it = { k: 'target', i: c.targets.length - 1 }; if (!c.given) c.that = 'ctrl';
    return { o: c.it, rest: n.rest };
  }
  if ((m = s.match(/^(up to )?(a|an|another|one|two|three|four|five|X)(?: other)?(?= )/))) {
    const n = noun(after(m));
    if (!n || n.kind === 'spell' || n.zone === 'hand' || n.zone === 'exile') return null;
    if (n.kind === 'card' && !n.gy && !n.zone) return null;
    const k = m[2] === 'X' ? 9 : num(m[2]);
    c.it = { k: 'it' };
    return { o: { k: 'pick', f: { ...n.f, other: n.f.other || m[2] === 'another' || / other$/.test(m[0]) }, n: k, up: !!m[1] || undefined, zone: n.gy ? (n.gy === 'your' ? 'gy' : n.gy === 'any' ? 'allgy' : 'opgy') : n.zone === 'set' ? 'set' : n.zone === 'linked' ? 'linked' : undefined }, rest: n.rest };
  }
  if ((m = s.match(/^(all|each|every)(?: of)?(?= )/))) {
    const n = noun(after(m).replace(/^(your opponents['’]|your) (creatures|artifacts|lands|permanents)/, (_, w: string, t: string) => `${t} ${w === 'your' ? 'you control' : 'your opponents control'}`));
    if (!n || n.kind === 'spell' || n.zone === 'hand') return null;
    if (n.kind === 'card' && !n.gy && !n.zone) return null;
    const zone = n.gy ? (n.gy === 'your' ? 'gy' as const : n.gy === 'any' ? 'allgy' as const : 'opgy' as const) : n.zone === 'set' ? 'set' as const : n.zone === 'linked' ? 'linked' as const : undefined;
    c.it = { k: 'all', f: n.f, zone };
    return { o: c.it, rest: n.rest };
  }
  return null;
}

/** Reads a player: "you", "each opponent", "target player"… */
function who(s: string, c: Ctx): { w: Who; rest: string } | null {
  let m: RegExpMatchArray | null;
  const E = '(?=$|[\\s.,])', T = (m: RegExpMatchArray) => s.slice(m[0].length).trim();
  if ((m = s.match(new RegExp(`^you${E}`, 'i')))) return { w: 'you', rest: T(m) };
  if ((m = s.match(new RegExp(`^(?:(each|all) (?:of your )?opponents?|your opponents(?: each)?|each other player|an opponent)${E}`, 'i')))) { c.that = 'opps'; return { w: 'opps', rest: T(m) }; }
  if ((m = s.match(new RegExp(`^(?:each player|all players|players)${E}`, 'i')))) { c.that = 'all'; return { w: 'all', rest: T(m) }; }
  if ((m = s.match(new RegExp(`^(that player|they|that opponent|he or she|the player|that source['’]s controller)${E}`, 'i')))) return { w: c.that, rest: T(m) };
  if ((m = s.match(new RegExp(`^defending player${E}`, 'i')))) { c.that = 'defender'; return { w: 'defender', rest: T(m) }; }
  if ((m = s.match(new RegExp(`^enchanted player${E}`, 'i')))) { c.that = 'host'; return { w: 'host', rest: T(m) }; }
  if ((m = s.match(new RegExp(`^the chosen player${E}`, 'i')))) { c.that = 'chosen'; return { w: 'chosen', rest: T(m) }; }
  if ((m = s.match(new RegExp(`^(?:its|that (?:creature|permanent|spell|land|artifact|token|card|enchantment)['’]s|enchanted (?:creature|permanent|land|artifact)['’]s) (controller|owner)${E}`, 'i')))) { const w: Who = m[1] === 'owner' ? 'owner' : 'ctrl'; if (/^enchanted/i.test(s)) c.it = { k: 'attached' }; return { w, rest: T(m) }; }
  if ((m = s.match(new RegExp(`^(another )?target (player|opponent)${E}`, 'i')))) {
    c.targets.push({ what: 'player', who: m[2].toLowerCase() === 'opponent' ? 'opp' : 'any', min: 1, max: 1, other: !!m[1] || undefined });
    const w: Who = { t: c.targets.length - 1 };
    c.that = w;
    return { w, rest: T(m) };
  }
  return null;
}

const T_KNOWN: Record<string, TokenSpec> = {
  treasure: { name: 'Treasure', types: ['artifact'], subs: ['treasure'], colors: [], kw: [], text: '{T}, Sacrifice ~: Add one mana of any color.' },
  food: { name: 'Food', types: ['artifact'], subs: ['food'], colors: [], kw: [], text: '{2}, {T}, Sacrifice ~: You gain 3 life.' },
  clue: { name: 'Clue', types: ['artifact'], subs: ['clue'], colors: [], kw: [], text: '{2}, Sacrifice ~: Draw a card.' },
  blood: { name: 'Blood', types: ['artifact'], subs: ['blood'], colors: [], kw: [], text: '{1}, {T}, Discard a card, Sacrifice ~: Draw a card.' },
  map: { name: 'Map', types: ['artifact'], subs: ['map'], colors: [], kw: [], text: '{1}, {T}, Sacrifice ~: Target creature you control explores. Activate only as a sorcery.' },
  lander: { name: 'Lander', types: ['artifact'], subs: ['lander'], colors: [], kw: [], text: '{2}, {T}, Sacrifice ~: Search your library for a basic land card, put it onto the battlefield tapped, then shuffle.' },
  powerstone: { name: 'Powerstone', types: ['artifact'], subs: ['powerstone'], colors: [], kw: [], text: '{T}: Add {C}. Spend this mana only to cast artifact spells or activate abilities.' },
  gold: { name: 'Gold', types: ['artifact'], subs: ['gold'], colors: [], kw: [], text: 'Sacrifice ~: Add one mana of any color.' },
  junk: { name: 'Junk', types: ['artifact'], subs: ['junk'], colors: [], kw: [], text: '{T}, Sacrifice ~: Exile the top card of your library. You may play that card this turn. Activate only as a sorcery.' },
  mutagen: { name: 'Mutagen', types: ['artifact'], subs: ['mutagen'], colors: [], kw: [], text: '{1}, {T}, Sacrifice ~: Put a +1/+1 counter on target creature. Activate only as a sorcery.' },
  shard: { name: 'Shard', types: ['enchantment'], subs: ['shard'], colors: [], kw: [], text: '{2}, Sacrifice ~: Scry 1, then draw a card.' },
};
export const knownToken = (n: string) => T_KNOWN[n];
const ROLES: Record<string, string> = {
  Wicked: 'Enchanted creature gets +1/+1.\nWhen ~ is put into a graveyard from the battlefield, each opponent loses 1 life.', Royal: 'Enchanted creature gets +1/+1 and has ward {1}.', Cursed: 'Enchanted creature has base power and toughness 1/1.',
  Monster: 'Enchanted creature gets +1/+1 and has trample.', Sorcerer: 'Enchanted creature gets +1/+1 and has "Whenever ~ attacks, scry 1."', 'Young Hero': 'Enchanted creature has "Whenever ~ attacks, if its toughness is 3 or less, put a +1/+1 counter on ~."', Virtuous: 'Enchanted creature gets +1/+1 for each enchantment you control.',
};

type Tok = { tok: TokenSpec; n: Amount; tapped: boolean; attacking: boolean; rest: string; pt?: { p: Amount; t: Amount } };
function token(s: string): Tok | null {
  const num1 = `(?:${AM}|a number of)`;
  let m = s.match(new RegExp(`^${num1} (tapped )?(Treasure|Food|Clue|Blood|Map|Powerstone|Lander|Gold|Junk|Mutagen|Shard) tokens?(?=$|[\\s.,])`));
  if (m) {
    const n = m[1] ? amt(m[1]) : { k: 'X' } as Amount;
    if (n === null) return null;
    return { tok: T_KNOWN[m[3].toLowerCase()], n, tapped: !!m[2] || m[3] === 'Powerstone', attacking: false, rest: s.slice(m[0].length).trim() };
  }
  if ((m = s.match(/^(?:a|an) (Wicked|Royal|Cursed|Monster|Sorcerer|Young Hero|Virtuous) Role token(?=$|[\s.,])/))) return { tok: { name: m[1] + ' Role', types: ['enchantment'], subs: ['aura', 'role'], colors: [], kw: [], text: 'Enchant creature\n' + ROLES[m[1]] }, n: 1, tapped: false, attacking: false, rest: s.slice(m[0].length).trim() };
  // "Ragavan, a legendary 2/1 red Monkey Pirate creature token"
  let named = '';
  if ((m = s.match(/^([A-Z][\w'’ ,-]+?), (?=an? (?:tapped )?legendary )/))) { named = m[1]; s = s.slice(m[0].length); }
  m = s.match(new RegExp(`^${num1} (tapped )?(and attacking )?(legendary )?(tapped )?(?:([\\dX]+)/([\\dX]+) )?((?:white|blue|black|red|green|colorless|and|,| )*)((?:[A-Z][\\w'’-]* )*)((?:legendary |artifact |enchantment |land |snow |creature )*)tokens?(?=$|[\\s.,])`));
  if (!m) return null;
  const n = m[1] ? amt(m[1]) : { k: 'X' } as Amount, types = (m[10] ?? '').trim().split(/\s+/).filter(Boolean);
  if (n === null) return null;
  if (!types.length) return null;
  let rest = s.slice(m[0].length), kws: string[] = [], text = '', pt: Tok['pt'], attacking = !!m[3], tapped = !!m[2] || !!m[5];
  const P = m[6], T = m[7];
  for (let go = true; go;) {
    go = false;
    let q: RegExpMatchArray | null;
    if ((q = rest.match(/^ named ([A-Z][\w'’-]*(?: (?:[A-Z][\w'’-]*|of|the|and))*)/))) { named = q[1]; rest = rest.slice(q[0].length); go = true; }
    else if ((q = rest.match(/^ that(?:['’]s| are|['’]re) (tapped and attacking|attacking|tapped)(?: (?:that player|defending player|that opponent))?/))) { attacking ||= /attacking/.test(q[1]); tapped ||= /tapped/.test(q[1]); rest = rest.slice(q[0].length); go = true; }
    else if ((q = rest.match(/^(?: with|,? and|\. (?:It has|They have|It gains|They gain)) /))) {
      const g = having(rest.slice(q[0].length), false); if (g && !g.m.cant) { if (g.quotes.length) text += (text ? '\n' : '') + g.quotes.join('\n'); kws.push(...g.kwRaw); rest = g.rest ? ' ' + g.rest : ''; go = true; }
    }
  }
  if (types.includes('creature') && P === undefined && !/^ with power and toughness/.test(rest) && !/power and toughness/.test(rest)) return null;
  if (P === 'X' || T === 'X') pt = { p: P === 'X' ? { k: 'X' } : +P!, t: T === 'X' ? { k: 'X' } : +T! };
  { const q = rest.match(/^,? (?:with|whose|where) (?:power and toughness )?(?:are )?(?:each )?equal to (.+)$/); if (q && P === undefined) { const v = valueOf(q[1]); if (v === null) return null; pt = { p: v, t: v }; rest = ''; } }
  if (types.includes('creature') && P === undefined && !pt) return null;
  const words = (m[9] ?? '').trim().split(/\s+/).filter(Boolean), colorPart = (m[8] ?? '').match(/white|blue|black|red|green/g) ?? [];
  const sup = m[4] || /legendary/.test(m[10] ?? '') ? ['legendary'] : [];
  if (text && parseCard(named || words.join(' ') || 'Token', types.map(x => x[0].toUpperCase() + x.slice(1)).join(' '), text).left.length) return null;
  return {
    tok: { name: named || words.join(' ') || 'Token', p: P === undefined || P === 'X' ? (P === undefined && !types.includes('creature') ? undefined : 0) : +P, t: T === undefined || T === 'X' ? (T === undefined && !types.includes('creature') ? undefined : 0) : +T, types: types.filter(t => t !== 'legendary' && t !== 'snow'), subs: words.map(sing), colors: colorPart.map(colorOf).filter(Boolean), kw: kws, text: text || undefined, supers: sup.length ? sup : undefined },
    n, tapped, attacking, rest: rest.trim(), pt,
  };
}

/** What a permanent "has" or "gains": keywords, numbered keywords, and abilities in quotes. */
function having(s: string, build = true): { m: Mods; rest: string; quotes: string[]; kwRaw: string[] } | null {
  const m: Mods = {}, quotes: string[] = [], raw: string[] = [];
  let rest = s, hit = false;
  const SEP = /^(?:, and |, | and )/;
  const words = [...KEYWORDS].sort((a, b) => b.length - a.length);
  for (;;) {
    const sep = hit ? rest.match(SEP) : null, r = sep ? rest.slice(sep[0].length) : rest;
    if (hit && !sep) break;
    let q: RegExpMatchArray | null, used = 0;
    const low = r[0]?.toLowerCase() + r.slice(1);
    const kw = words.find(w => low.startsWith(w) && /^($|[\s.,])/.test(low.slice(w.length)) && !/^ from/.test(low.slice(w.length)));
    if ((q = r.match(/^"([^"]+)"/))) {
      const p = parseCard('\u0001', 'Creature', q[1]); if (p.left.length) break;
      quotes.push(q[1]); (m.ab ??= []).push(...p.ab); for (const k of p.kw) give(m, k, p.kwN[k]); used = q[0].length;
    } else if (kw) {
      if (CASTING.has(kw)) break;
      raw.push(kw); give(m, kw); used = kw.length;
    } else if ((q = low.match(/^(ward|toxic|annihilator|bushido|afterlife|afflict|frenzy|rampage|poisonous|soulshift|mobilize|firebending|crew|modular) \{?(\d+)\}?(?=$|[\s.,])/))) { raw.push(q[1] + ' ' + q[2]); give(m, q[1], +q[2]); used = q[0].length; }
    else if ((q = low.match(/^ward—pay (\d+) life(?=$|[\s.,])/))) { give(m, 'ward', +q[1]); raw.push('ward 2'); used = q[0].length; }
    else if ((q = low.match(/^(protection|hexproof) from (everything|each color|the chosen color|multicolored|monocolored|colorless|creatures|artifacts|enchantments|instants|sorceries|planeswalkers|(?:white|blue|black|red|green)(?:(?:,|, and| and)(?: from)? (?:white|blue|black|red|green))*|[a-z]+s)(?=$|[\s.,])/))) {
      for (const w of q[2] === 'each color' ? ['white', 'blue', 'black', 'red', 'green'] : /^(white|blue|black|red|green)/.test(q[2]) ? q[2].split(/,? and from |,? and |, (?:from )?/) : [q[2]]) { (m.kw ??= []).push(`${q[1]} from ${w}`); raw.push(`${q[1]} from ${w}`); }
      used = q[0].length;
    } else if ((q = low.match(/^all creature types(?=$|[\s.,])/))) { m.allTypes = true; used = q[0].length; }
    if (!used) break;
    rest = r.slice(used); hit = true;
  }
  void build;
  return hit ? { m, rest: rest.trimStart(), quotes, kwRaw: raw } : null;
}
/** Hands out a keyword: as itself when the engine runs it, or as the ability it stands for. */
function give(m: Mods, k: string, n?: number) {
  if (LONG[k] && k !== 'myriad' && k !== 'enlist') (m.ab ??= []).push(...parseCard('\u0001', 'Creature', LONG[k](n ?? 1)).ab);
  else (m.kw ??= []).push(n !== undefined && (k === 'ward' || k === 'toxic') ? `${k}:${n}` : k);
}

/** A change to what something is: "gets +1/+1 and has flying", "becomes a 3/3 Elemental creature", "can't block". */
export function predicate(src: string): Mods | null {
  const out: Mods = {};
  let s = src.trim().replace(/\.$/, ''), hit = false;
  const merge = (m: Mods) => { for (const [k, v] of Object.entries(m)) { const o = out as Record<string, unknown>; o[k] = Array.isArray(v) && Array.isArray(o[k]) ? [...o[k] as unknown[], ...v] : v; } };
  for (let n = 0; s && n < 8; n++) {
    s = s.trim().replace(/^(?:, and |, |and )/, '').trim();
    let m: RegExpMatchArray | null, used = -1;
    if ((m = s.match(/^(?:gets? an additional|gets?|an additional|it gets(?: an additional)?) ([+-])(\d+|X)\/([+-])(\d+|X)/))) {
      let p: Amount = m[2] === 'X' ? { k: 'X' } : +m[2], t: Amount = m[4] === 'X' ? { k: 'X' } : +m[4];
      let r = s.slice(m[0].length);
      const fe = r.match(/^ for each /);
      if (fe) {
        const tail = r.slice(fe[0].length), ends = [tail.length, ...[...tail.matchAll(/, and | and |, /g)].map(x => x.index!).reverse()];
        const cut = ends.map(e => ({ e, a: countOf(tail.slice(0, e)) })).find(x => x.a !== null); if (!cut) return null;
        const sc = (x: Amount): Amount => (x === 0 ? 0 : typeof x === 'number' ? mulBy(cut.a!, x) : cut.a!); p = sc(p); t = sc(t); r = tail.slice(cut.e);
      }
      merge({ p, t, np: m[1] === '-' || undefined, nt: m[3] === '-' || undefined }); s = r; hit = true; continue;
    }
    if ((m = s.match(/^(?:has|have|had) base power and toughness (\d+|X)\/(\d+|X)/))) { merge({ set: { p: m[1] === 'X' ? { k: 'X' } : +m[1], t: m[2] === 'X' ? { k: 'X' } : +m[2] } }); used = m[0].length; }
    else if ((m = s.match(/^(?:has|have) base power (\d+)/))) { merge({ set: { p: +m[1] } }); used = m[0].length; }
    else if ((m = s.match(/^(?:has|have) base power and toughness each equal to (.+)$/)) || (m = s.match(/^power and toughness (?:are )?each equal to (.+)$/))) { const v = valueOf(m[1]); if (v === null) return null; merge({ set: { p: v, t: v } }); used = s.length; }
    else if ((m = s.match(/^(?:loses?|losing) all (?:other )?abilities/))) { merge({ lose: true }); used = m[0].length; }
    else if ((m = s.match(/^loses? ([a-z ]+?(?:, [a-z ]+?)*,? and [a-z ]+?)(?= until|$)/)) && kwList(m[1])) { merge({ loseKw: kwList(m[1])! }); used = m[0].length; }
    else if ((m = s.match(/^loses? ((?:[a-z ]+?))(?= until|$|,| and )/)) && kwList(m[1])) { merge({ loseKw: kwList(m[1])! }); used = m[0].length; }
    else if ((m = s.match(/^(?:its|their) activated abilities can['’]t be activated(?: unless they['’]re mana abilities)?/))) { merge({ cant: ['activate'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t attack or block(?: alone)?(?=$|[,.]| and )/))) { merge({ cant: / alone/.test(m[0]) ? ['attackalone', 'blockalone'] : ['attack', 'block'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t attack alone/))) { merge({ cant: ['attackalone'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t block alone/))) { merge({ cant: ['blockalone'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t attack you(?: or planeswalkers you control)?/))) { merge({ cant: ['attackyou'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t attack(?=$|[,.]| and )/))) { merge({ cant: ['attack'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t be blocked by more than one creature/))) { merge({ kw: ['onlyone'] }); used = m[0].length; }
    else if ((m = s.match(new RegExp(`^can['’]t be blocked except by ${N} or more creatures`)))) { merge(num(m[1]) === 2 ? { kw: ['menace'] } : { minBlock: num(m[1]) }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t be blocked (except )?by /))) { const n = noun(s.slice(m[0].length).replace(/^Walls?$/, 'Walls')); if (!n || n.kind !== 'perm' || n.gy) return null; const extra = n.rest.match(/^and\/or (.+)$/), n2 = extra && noun(extra[1]); if (extra && (!n2 || n2.rest)) return null; const fs = [n.f, ...(n2 ? [n2.f] : [])]; merge(m[1] ? { onlyBy: fs } : { noBy: fs }); s = n2 ? '' : n.rest; hit = true; continue; }
    else if ((m = s.match(/^can['’]t (?:be blocked|block or be blocked)(?=$|[,.]| and )/))) { merge({ cant: /or be/.test(m[0]) ? ['blocked', 'block'] : ['blocked'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t block (?=creatures|~)/))) { const n = noun(s.slice(m[0].length)); if (!n || n.kind !== 'perm') return null; merge({ cantBlock: [n.f] }); s = n.rest; hit = true; continue; }
    else if ((m = s.match(/^can['’]t block(?: and can['’]t be blocked)?(?=$|[,.]| and )/))) { merge({ cant: /be/.test(m[0]) ? ['block', 'blocked'] : ['block'] }); used = m[0].length; }
    else if ((m = s.match(/^can block only creatures with flying/))) { merge({ kw: ['onlyfly'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t be (sacrificed|regenerated|enchanted|equipped|countered)(?: this turn)?/))) { merge({ cant: [m[1]] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t have counters put on (?:it|them)/))) { merge({ cant: ['counters'] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t be the targets? of ((?:white|blue|black|red|green)) spells or abilities from \1 sources/))) { merge({ kw: ['protected from ' + m[1]] }); used = m[0].length; }
    else if ((m = s.match(/^can['’]t be the targets? of (?:spells or abilities|abilities|Aura spells)(?: (?:your opponents|an opponent) controls?)?/))) { merge({ kw: [/opponent/.test(m[0]) ? 'hexproof' : 'shroud'] }); used = m[0].length; }
    else if ((m = s.match(/^(?:doesn['’]t|don['’]t) untap during (?:its controller['’]s|their controllers?['’]s?|your) untap steps?/))) { merge({ kw: ['stays'] }); used = m[0].length; }
    else if ((m = s.match(/^attacks? (?:each combat|each turn|this turn|this combat|that player this combat) if able/))) { merge({ kw: ['mustattack'] }); used = m[0].length; }
    else if ((m = s.match(/^blocks? (?:each combat|this turn|each turn|this combat) if able/))) { merge({ kw: ['mustblock'] }); used = m[0].length; }
    else if ((m = s.match(/^must be blocked(?: this turn| each combat| each turn)? if able/))) { merge({ kw: ['mustbeblocked'] }); used = m[0].length; }
    else if ((m = s.match(/^can attack(?: this turn)? as though (?:it|they) (?:didn['’]t|don['’]t) have defender/))) { merge({ kw: ['assault'] }); used = m[0].length; }
    else if ((m = s.match(/^can attack as though (?:it|they) had haste/))) { merge({ kw: ['haste'] }); used = m[0].length; }
    else if ((m = s.match(/^can block (?:an additional creature|any number of creatures|an additional \S+ creatures|creatures with shadow as though (?:it|they) had shadow)(?: each combat| this turn)?/))) { merge({ kw: ['blocksmore'] }); used = m[0].length; }
    else if ((m = s.match(/^assigns? combat damage equal to its toughness rather than its power/))) { merge({ kw: ['butts'] }); used = m[0].length; }
    else if ((m = s.match(/^phases? out/))) return null;
    else if ((m = s.match(/^(?:is|are|becomes?) goaded/))) { merge({ kw: ['goaded'] }); used = m[0].length; }
    else if ((m = s.match(/^(?:is|are) (?:every|all) creature types?/))) { merge({ allTypes: true }); used = m[0].length; }
    else if ((m = s.match(/^(?:is|are) the chosen type in addition to (?:its|their) other types/))) { merge({ isChosen: 'type' }); used = m[0].length; }
    else if ((m = s.match(/^(?:is|are) the chosen color/))) { merge({ isChosen: 'color' }); used = m[0].length; }
    else if ((m = s.match(/^(?:isn['’]t|aren['’]t|is not|it isn['’]t|it['’]s not) (?:an? )?(creature|legendary|artifact)s?/))) { merge({ notType: m[1] }); used = m[0].length; }
    else if ((m = s.match(/^(?:has|have|gains?|with) /))) {
      const g = having(s.slice(m[0].length)); if (!g) return null;
      const fe = g.rest.match(/^(?:and )?gets? /); void fe;
      merge(g.m); s = g.rest; hit = true; if (s && !/^(,|and )/.test(s)) { if (!/^(and|gets?|is|loses?|can)/.test(s)) return null; } continue;
    } else if ((m = s.match(/^(?:becomes?|is|are|it['’]s|they['’]re)(?: also| all| each)? (?:an? )?/))) {
      const g = being(s.slice(m[0].length)); if (!g) return null;
      merge(g.m); s = g.rest; hit = true; if (s && !/^(,|and |with )/.test(s)) return null; continue;
    }
    if (used < 0) return null;
    s = s.slice(used).trim(); hit = true;
    if (s && !/^(,|and )/.test(s)) return null;
  }
  return hit && !s ? out : null;
}
/** The description after "becomes": size, colors, types, and what it has. */
function being(s: string): { m: Mods; rest: string } | null {
  const m: Mods = {}, types: string[] = [], subs: string[] = [], colors: ReturnType<typeof colorOf>[] = [];
  let q: RegExpMatchArray | null, hit = false;
  if ((q = s.match(/^(\d+|X)\/(\d+|X)(?=$|[\s,.])/))) { m.set = { p: q[1] === 'X' ? { k: 'X' } : +q[1], t: q[2] === 'X' ? { k: 'X' } : +q[2] }; s = s.slice(q[0].length).trim(); hit = true; }
  if ((q = s.match(/^all colors(?=$|[\s.,])/))) { m.colors = ['W', 'U', 'B', 'R', 'G']; s = s.slice(q[0].length).trim(); hit = true; }
  for (;;) {
    if ((q = s.match(/^(legendary|snow)(?=$|[\s,.])/))) (m.supers ??= []).push(q[1]);
    else if ((q = s.match(/^(white|blue|black|red|green)(?:(?:,? and |, )(?=(?:white|blue|black|red|green)\b))?(?=$|[\s,.]|\w)/))) colors.push(colorOf(q[1]));
    else if ((q = s.match(/^colorless(?=$|[\s,.])/))) m.colors = [];
    else if ((q = s.match(/^(artifact|creature|enchantment|land)s?(?=$|[\s,.])/))) types.push(q[1]);
    else if ((q = s.match(/^(?:basic )?(?!X\b)([A-Z][\w’'-]+)(?:(?:,? and |, )(?=[A-Z]))?(?=$|[\s,.]|\w)/)) && !/^(In|Until|If|When)$/.test(q[1])) subs.push(sing(q[1]));
    else break;
    s = s.slice(q[0].length).trim(); hit = true;
  }
  if (!hit) return null;
  if (colors.length) m.colors = colors;
  if (types.length) m.types = types;
  if (subs.length) m.subs = subs;
  let add = false;
  for (let go = true; go;) {
    go = false;
    if ((q = s.match(/^(?:and )?in addition to (?:its|their) other (?:creature )?(colors and types|types|colors|creature types|land types)(?=$|[\s,.])/))) { add = true; if (/colors/.test(q[1])) m.addColors = true; s = s.slice(q[0].length).trim(); go = true; }
    else if ((q = s.match(/^with (?:base )?power and toughness (\d+|X)\/(\d+|X)(?=$|[\s,.])/))) { m.set = { p: q[1] === 'X' ? { k: 'X' } : +q[1], t: q[2] === 'X' ? { k: 'X' } : +q[2] }; s = s.slice(q[0].length).trim(); go = true; }
    else if ((q = s.match(/^with (?:base )?power and toughness (?:each )?equal to (.+?)(?=$| until|, )/))) { const v = valueOf(q[1]); if (v === null) return null; m.set = { p: v, t: v }; s = s.slice(q[0].length).trim(); go = true; }
    else if ((q = s.match(/^with (?!base|power)/))) { const g = having(s.slice(q[0].length)); if (!g) return null; Object.assign(m, g.m); s = g.rest; go = !!s && /^(in addition|with)/.test(s); }
  }
  const landSub = subs.length > 0 && subs.every(x => ['plains', 'island', 'swamp', 'mountain', 'forest'].includes(x));
  if (!add) { if (landSub && !types.length) { m.onlySubs = true; m.lose = true; } else if (types.length) m.only = true; else if (subs.length) m.onlySubs = true; }
  if (landSub) m.ab = [...(m.ab ?? []), ...subs.map(x => tapFor([LANDS[x]]))];
  return { m, rest: s };
}

const SPAN: [RegExp, 'eot' | 'next' | 'src' | 'ever' | 'combat'][] = [[/ until end of turn$/, 'eot'], [/ this turn$/, 'eot'], [/ until your next turn$/, 'next'], [/ until end of combat$/, 'eot'], [/ this combat$/, 'eot'], [/ until the end of your next turn$/, 'next'], [/ (?:for as long as|as long as) (?:you control ~|~ remains on the battlefield|~ remains tapped|you control it)$/, 'src']];
/** Applies a change to something for a while. */
function change(o: Sel, r: string, all = false): Eff[] | null {
  let until: 'eot' | 'next' | 'src' | 'ever' | 'combat' = 'ever', x: Amount | null = null, m: RegExpMatchArray | null;
  r = r.replace(/^also /, '').replace(/^gets an additional /, 'gets ').replace(/^get an additional /, 'get ');
  if ((m = r.match(/^(.+?),? where X is (.+)$/))) { x = valueOf(m[2]); if (x === null) return null; r = m[1]; }
  const fe = r.match(/^(gets? [+-][\dX]+\/[+-][\dX]+) (until end of turn) (for each .+)$/); if (fe) r = `${fe[1]} ${fe[3]} ${fe[2]}`;
  const span = SPAN.find(([re]) => re.test(r)); if (span) { until = span[1]; r = r.replace(span[0], ''); }
  const mid = r.match(/^(.+?) until end of turn (and .+)$/); if (!span && mid) { until = 'eot'; r = `${mid[1]} ${mid[2]}`; }
  let p = predicate(r); if (!p && / until end of turn/.test(r)) p = predicate(r.replace(/ until end of turn/g, '')); if (!p) return null;
  if (x !== null) p = fillX(p, x);
  if (until === 'ever' && / this (?:turn|combat)\b/.test(r)) until = 'eot';
  // Lasting changes need to be spelled out, except on tokens and the like that were just made.
  if (until === 'ever' && all) return null;
  const { p: P = 0, t: T = 0, np, nt, kw = [], ...rest } = p;
  const mods = Object.keys(rest).length ? rest : undefined;
  return [{ op: 'pump', o, p: P, t: T, np, nt, kw, forever: until === 'ever' || undefined, until: until === 'eot' || until === 'ever' ? undefined : until, mods }];
}

/** Applies a trailing "for each …" / "equal to …" / "where X is …" to an amount. */
function tail(n: Amount, r: string): Amount | null | undefined {
  r = r.replace(/^,/, '').trim();
  if (!r) return undefined;
  let m: RegExpMatchArray | null;
  if ((m = r.match(/^for each (.+)$/))) { const a = countOf(m[1]); return a === null ? null : typeof n === 'number' ? mulBy(a, n) : null; }
  if ((m = r.match(/^(?:where X is|equal to) (.+)$/))) return valueOf(m[1]);
  return null;
}
function withTail(n: Amount, r: string): Amount | null { const t = tail(n, r); return t === undefined ? n : t; }

const CP = /^(\{[^}]+\})+$/;
export function cost(s: string): Cost | null {
  const out: Cost = {};
  for (let p of s.split(/(?:, and |, | and )(?=\{|T\b|\d+ life$|Q|[Ss]ac|[Pp]ay|[Dd]isc|[Rr]em|[Ee]xile|[Tt]ap|[Rr]eturn|[Mm]ill|[Cc]ollect|[Pp]ut|[Ee]xert|[Rr]eveal|[Uu]ntap|[Bb]light|[Ww]aterbend)/)) {
    p = p.trim(); p = p[0].toUpperCase() + p.slice(1);
    let m: RegExpMatchArray | null;
    if (/^\{T\}$/.test(p)) out.tap = true;
    else if (/^Pay X life$/.test(p)) out.xOf = 'life';
    else if (/^Pay X \{E\}$/.test(p)) out.xOf = 'energy';
    else if ((m = p.match(/^Sacrifice (?:X|one or more|any number of) (.+)$/))) { const n = noun(m[1]); if (!n || n.rest || n.gy) return null; out.sac = { ...n.f, ctrl: 'you' }; out.xOf = 'sac'; }
    else if (/^Discard X cards$/.test(p)) out.xOf = 'discard';
    else if ((m = p.match(/^Remove (?:X|any number of|one or more) (?:(\S+) )?counters? from ~$/))) { out.xOf = 'ctr'; out.removeCtr = { c: m[1] ?? '*', n: 0 }; }
    else if ((m = p.match(/^Exile X (.+?) from your graveyard$/))) { const n = noun(m[1]); if (!n || n.rest) return null; out.xOf = 'gy'; out.exileGy = { f: n.f, n: 0 }; }
    else if ((m = p.match(/^Tap X untapped (.+)$/))) { const n = noun(m[1]); if (!n || n.rest) return null; out.xOf = 'tap'; out.tapOther = { f: { ...n.f, ctrl: 'you', tapped: false, other: true }, n: 0 }; }
    else if (/^Exile ~ from your hand$/.test(p)) out.exileSelfHand = true;
    else if (/^\{Q\}$/.test(p)) out.untap = true;
    else if ((m = p.match(/^(?:Pay )?((?:\{E\})+)$/))) out.energy = m[1].length / 3;
    else if ((m = p.match(new RegExp(`^Pay ${N} \\{E\\}$`)))) out.energy = num(m[1]);
    else if ((m = p.match(/^Waterbend ((?:\{[^}]+\})+)$/))) { out.mana = m[1]; out.helpers = true; }
    else if ((m = p.match(/^(?:Pay )?((?:\{[^}]+\})+)$/)) && CP.test(m[1]) && !/\{(T|Q|E|CHAOS)\}/.test(m[1])) out.mana = (out.mana ?? '') + m[1];
    else if (/^Sacrifice (~|it)$/.test(p)) out.sacSelf = true;
    else if ((m = p.match(new RegExp(`^Sacrifice (a|an|another|${N.slice(1, -1)}) (.+)$`)))) {
      const n = noun(m[2]); if (!n || n.rest || n.gy) return null;
      out.sac = { ...n.f, ctrl: 'you', other: m[1] === 'another' || n.f.other }; if (num(m[1]) > 1) out.sacN = num(m[1]);
    } else if ((m = p.match(/^Pay (\d+) life$/))) out.life = +m[1];
    else if (/^\d+ life$/.test(p)) out.life = parseInt(p);
    else if (/^Pay life equal to the number of colors in your commanders?['’]s? color identity$/.test(p)) out.lifeCi = true;
    else if (/^Discard ~$/.test(p)) out.discardSelf = true;
    else if (/^Discard your hand$/.test(p)) out.discardAll = true;
    else if (/^Discard a card at random$/.test(p)) { out.discard = 1; out.discardRand = true; }
    else if ((m = p.match(new RegExp(`^Discard ${N} cards?$`)))) out.discard = num(m[1]);
    else if ((m = p.match(new RegExp(`^Discard ${N} (.+ cards?(?: named .+| with .+)?)$`)))) { const n = noun(m[2]); if (!n || n.rest) return null; out.discard = num(m[1]); out.discardF = n.f; }
    else if ((m = p.match(new RegExp(`^Remove ${N} (\\S+ )?counters? from ~$`)))) out.removeCtr = { c: m[2]?.trim() ?? '*', n: num(m[1]) };
    else if ((m = p.match(new RegExp(`^Remove ${N} (\\S+ )?counters? from (?:among )?(.+)$`)))) { const n = noun(m[3].replace(/^an? /, '')); if (!n || n.rest || n.kind !== 'perm') return null; out.removeFrom = { f: { ...n.f, ctrl: 'you' }, c: m[2]?.trim() ?? '*', n: num(m[1]) }; }
    else if (/^Exile ~ from your graveyard$/.test(p)) out.exileSelfGy = true;
    else if (/^Exile ~$/.test(p)) out.exileSelf = true;
    else if ((m = p.match(new RegExp(`^Exile (?:${N}|another) (.+?) from your graveyard$`)))) { const n = noun(m[2]); if (!n || n.rest) return null; out.exileGy = { f: { ...n.f, other: n.f.other || /^Exile another/.test(p) }, n: num(m[1] ?? 'a') }; }
    else if ((m = p.match(new RegExp(`^Exile ${N} (.+?) from your hand$`)))) { const n = noun(m[2]); if (!n || n.rest) return null; out.exileHand = { f: n.f, n: num(m[1]) }; }
    else if ((m = p.match(new RegExp(`^Exile ${N} (.+ you control)$`)))) { const n = noun(m[2]); if (!n || n.rest) return null; out.exilePerm = { f: n.f, n: num(m[1]) }; }
    else if (/^Return ~ to (?:its owner['’]s|your) hand$/.test(p)) out.bounceSelf = true;
    else if ((m = p.match(new RegExp(`^Return ${N} (.+? you control) to (?:its|their) owner['’]s hand$`)))) { const n = noun(m[2]); if (!n || n.rest) return null; out.bounce = { f: { ...n.f, other: n.f.other || m[1] === 'another' }, n: num(m[1]) }; }
    else if ((m = p.match(new RegExp(`^Mill ${N} cards?$`)))) out.mill = num(m[1]);
    else if ((m = p.match(/^Collect evidence (\d+)$/))) out.evidence = +m[1];
    else if ((m = p.match(/^Put an? (\S+) counter on ~$/))) out.addCtr = m[1];
    else if ((m = p.match(/^Blight (\d+)$/))) out.blight = +m[1];
    else if (/^Exert ~$/.test(p)) out.exert = true;
    else if (/^Tap enchanted creature$/.test(p)) out.tapHost = true;
    else if ((m = p.match(new RegExp(`^Reveal ${N} (.+?) from your hand$`)))) { const n = noun(m[2]); if (!n || n.rest) return null; out.reveal = { f: n.f, n: num(m[1]) }; }
    else if ((m = p.match(new RegExp(`^Tap (?:${N}|another) untapped (.+)$`)))) {
      const n = noun(m[2]); if (!n || n.rest) return null;
      out.tapOther = { f: { ...n.f, ctrl: 'you', tapped: false, ...(/\banother\b|\bother\b/.test(p) || out.tap ? { other: true } : {}) }, n: num(m[1] ?? 'a') };
    } else if ((m = p.match(/^Tap any number of (?:other )?(?:untapped )?creatures you control with total power (\d+) or (?:more|greater)$/))) out.tapPower = +m[1];
    else return null;
  }
  return out;
}

const LANDS: Record<string, string> = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' };
const ANY = ['W', 'U', 'B', 'R', 'G'];
export function manaOpts(s: string): { opts: string[]; n: Amount; combo?: boolean; among?: Filter } | null {
  s = s.replace(/\.$/, '');
  let m: RegExpMatchArray | null;
  if (/^(one mana of any (one )?color|an amount of mana of any one color)$/.test(s)) return { opts: ANY, n: 1 };
  if (/^one mana of any color in your commander['’]s color identity$/.test(s)) return { opts: ['I'], n: 1 };
  if (/^one mana of any (?:color|type) that a(?:ny)? (?:basic )?lands? you control could produce$/.test(s)) return { opts: ['L'], n: 1 };
  if (/^one mana of any (?:color|type) that a land an opponent controls could produce$/.test(s)) return { opts: ['O'], n: 1 };
  if (/^one mana of (?:the chosen|that) color$/.test(s)) return { opts: ['H'], n: 1 };
  if ((m = s.match(/^an amount of mana of that color equal to (.+)$/))) { const a = valueOf(m[1]); return a === null ? null : { opts: ['H'], n: a }; }
  if ((m = s.match(/^one mana of any (?:color|type) (?:among|of) (?:the )?(.+)$/)) || (m = s.match(/^one mana of any of the (exiled card)['’]s colors$/))) { if (/^exiled card/.test(m[1])) return { opts: ['F'], n: 1, among: { any: [{}], onSelf: undefined, text: 'linked' } }; const n = noun(m[1]); return n && !n.rest && n.kind === 'perm' ? { opts: ['F'], n: 1, among: n.f } : null; }
  if ((m = s.match(/^(\{[WUBRGC]\}) or (\{[WUBRGC]\}) for each (.+)$/))) { const a = countOf(m[3]); return a === null ? null : { opts: [m[1][1], m[2][1]], n: a, combo: true }; }
  if ((m = s.match(new RegExp(`^${N} mana of the chosen color$`)))) return { opts: ['H'.repeat(num(m[1]))], n: 1 };
  if ((m = s.match(/^\{([WUBRGC])\} or one mana of the chosen color$/))) return { opts: [m[1], 'H'], n: 1 };
  if ((m = s.match(new RegExp(`^${AM} mana of any one color(?:, where X is (.+))?$`)))) { const n = m[2] ? valueOf(m[2]) : amt(m[1]); return n === null ? null : { opts: ANY, n }; }
  if ((m = s.match(/^an amount of \{([WUBRGC])\} equal to (.+)$/))) { const a = valueOf(m[2]); return a === null ? null : { opts: [m[1]], n: a }; }
  if ((m = s.match(/^(two|three|four) mana (?:of any one color|in any combination of colors)$/))) return /one color/.test(s) ? { opts: ANY.map(c => c.repeat(num(m![1]))), n: 1 } : { opts: ANY, n: num(m[1]), combo: true };
  if ((m = s.match(new RegExp(`^${AM} mana in any combination of (?:colors|(\\{[WUBRGC]\\}(?:,? (?:and\\/or|and|or) |, |)*(?:\\{[WUBRGC]\\}(?:,? (?:and\\/or|and|or) |, |)*)*))(?:, where X is (.+))?$`)))) { const n = m[3] ? valueOf(m[3]) : amt(m[1]); const o = m[2] ? [...m[2].matchAll(/\{([WUBRGC])\}/g)].map(x => x[1]) : ANY; return n === null ? null : { opts: o, n, combo: true }; }
  if ((m = s.match(/^(\{[WUBRGC]\})+(?= for each )/))) { const a = countOf(s.slice(m[0].length + 10)); return a !== null ? { opts: [m[0].replace(/[{}]/g, '')], n: a } : null; }
  const parts = s.replace(/,? or /g, '|').replace(/, /g, '|').split('|');
  if (parts.every(p => /^(\{[WUBRGC]\})+$/.test(p))) return { opts: parts.map(p => p.replace(/[{}]/g, '')), n: 1 };
  return null;
}

const VERB3: Record<string, string> = { draws: 'draw', discards: 'discard', loses: 'lose', gains: 'gain', creates: 'create', mills: 'mill', sacrifices: 'sacrifice', gets: 'get', puts: 'put', exiles: 'exile', shuffles: 'shuffle', reveals: 'reveal', returns: 'return', searches: 'search', chooses: 'choose', untaps: 'untap', taps: 'tap', looks: 'look', adds: 'add', investigates: 'investigate', scries: 'scry', surveils: 'surveil', skips: 'skip', becomes: 'become', takes: 'take', pays: 'pay', flips: 'flip', has: 'have', does: 'do', "doesn't": "don't", plays: 'play', casts: 'cast', manifests: 'manifest', amasses: 'amass', wins: 'win', proliferates: 'proliferate' };

const FUNC = /^(?!X\b)([A-Z][a-z]*)\b(?<=^(?:Amass|Bolster|Support|Prevent|Regenerate|Target|Each|All|Other|Creatures?|Attacking|Another|Up|You|Your|If|It|Its|They|That|Those|Them|Any|The|Until|Draw|Discard|Gain|Lose|Create|Put|Destroy|Exile|Return|Tap|Untap|Mill|Scry|Surveil|Sacrifice|Search|Shuffle|Investigate|Proliferate|Populate|Counter|Add|Attach|Goad|Detain|Equipped|Enchanted|Defending|Look|Play|Adapt|Monstrosity|Nonland|Choose|Reveal|Copy|Take|Remove|Switch|Move|Flip|Roll|Clash|Discover|Learn|Manifest|Cloak|Earthbend|Incubate|Suspect|An|A|One|Two|Players?|Damage|Untapped|Blocking|Lands?|Artifacts?|Enchantments?|Permanents?|Nontoken|Both|After|End|Venture|Repeat|Exchange|Double|Change|Fateseal|Blight|Airbend|Recruit|Endure|For|At|Whenever|When|Tokens?|Distribute|Turn|Unattach|Harness|Spend|Cast|Triple|Convert|Scatter|Airbend|Creature|Noncreature|Legendary|Green|White|Blue|Black|Red))/;

const DEST: [RegExp, Dest, boolean?][] = [[/^into your hand$|^to (?:its|their) owner['’]s hands?$|^to your hand$|^into (?:its|their) owner['’]s hand$/, 'hand'], [/^onto the battlefield$|^onto the battlefield under your control$/, 'bf'], [/^onto the battlefield tapped$|^onto the battlefield tapped under your control$/, 'bf', true], [/^into (?:your|its owner['’]s|their owners?['’]s?|that player['’]s|their) graveyards?$/, 'gy'], [/^on top of (?:your|its owner['’]s|their owner['’]s|that player['’]s|their) library(?: in any order)?$|^on top(?: in any order)?$|^back on top(?: in any order)?$|^back in any order$|^back$/, 'top'], [/^on (?:the bottom|the bottom of (?:your|its owner['’]s|their owner['’]s|that player['’]s|their) library)(?: in (?:any|a random) order)?$/, 'bottom'], [/^into exile$/, 'exile']];
const dest = (s: string): { d: Dest; tapped?: boolean } | null => { const x = DEST.find(([re]) => re.test(s.trim())); return x ? { d: x[1], tapped: x[2] } : null; };
const setSel: Sel = { k: 'set' };

/** Amounts and filters about "that player" point at whoever the text just named. */
function settleWho(d: Eff[], c: Ctx, from: number): Eff[] {
  if (c.that === 'that') return d;
  let uses = false; const w = c.that;
  const go = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(go);
    if (!x || typeof x !== 'object') return x;
    const o = x as Record<string, unknown>;
    if (o.op === 'as' || o.op === 'that' || o.op === 'aim' || o.op === 'modal' || o.k === 'trig') return x;
    if (o.ctrl === 'that') uses = true;
    if (typeof o.k === 'string' && ['life', 'hand', 'lib', 'pctr', 'turn'].includes(o.k) && o.who === 'that') return { ...o, who: w };
    return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, go(v)]));
  };
  const out = go(d) as Eff[]; void from;
  return uses && typeof w === 'object' && !out.some(e => e.op === 'that') ? [{ op: 'that', who: w }, ...out] : out;
}
/** One clause → effects, or null when it isn't understood. */
function clause(src: string, c: Ctx): Eff[] | null { const k = c.targets.length, d = clauseRaw(src, c); return d && settleWho(d, c, k); }
function clauseRaw(src: string, c: Ctx): Eff[] | null {
  let s = src.trim().replace(/\.$/, '').trim();
  if (!s) return [];
  let m: RegExpMatchArray | null;
  if (FUNC.test(s)) s = s[0].toLowerCase() + s.slice(1);
  s = s.replace(/^it['’]s (?=an? |also )/i, 'it is ').replace(/^they['’]re (?=(?:all )?[a-z]+)/i, 'they are ');
  if ((m = s.match(/^until end of turn, (.+?), where X is (.+)$/)) && !/until end of turn/.test(m[1])) s = `${m[1]} until end of turn, where X is ${m[2]}`;
  if ((m = s.match(/^until end of turn, (.+)$/)) && !/until end of turn/.test(m[1])) { if (/^(?:you may (?:play|cast)|whenever|when)/.test(m[1])) { if (/^you may/.test(m[1])) s = m[1] + ' this turn'; } else s = m[1] + ' until end of turn'; }
  else if ((m = s.match(/^until your next turn, (.+)$/))) s = m[1] + ' until your next turn';
  else if ((m = s.match(/^until the end of your next turn, (you may play .+)$/))) s = m[1] + ' until the end of your next turn';
  // "Creatures target player controls" picks the player first.
  if ((m = s.match(/ (target (?:player|opponent)) controls\b/)) && !/\bthat player controls\b/.test(s)) { const k = c.targets.length; c.targets.push({ what: 'player', who: /opponent/.test(m[1]) ? 'opp' : 'any', min: 1, max: 1 }); const w: Who = { t: k }, was = c.that; c.that = w; const d = clause(s.replace(m[0], ' that player controls'), c); if (d) return [{ op: 'that', who: w }, ...d]; c.targets.length = k; c.that = was; return null; }
  // "The owner of target permanent shuffles it into their library, then…"
  if ((m = s.match(/^the owner of (target .+?) (shuffles it into their library|puts it on (?:the )?(?:top|bottom) of their library|puts it on their choice of the top or bottom of their library)(?:, then (.+))?$/)) || (m = s.match(/^(target .+?)['’]s owner (shuffles it into their library|puts it on (?:the )?(?:top|bottom) of their library|puts it on their choice of the top or bottom of their library)(?:, then (.+))?$/))) { const o = obj(m[1], c); if (!o || o.rest) return null; const a: Eff = /shuffles/.test(m[2]) ? { op: 'shufflein', o: o.o } : /choice/.test(m[2]) ? { op: 'totop', o: o.o, topOrBottom: true } : { op: /bottom/.test(m[2]) ? 'tobottom' : 'totop', o: o.o }; c.it = { k: 'it' }; if (!m[3]) { c.that = 'owner'; return [a]; } const d = asYou(m[3].replace(/^(\w+)/, x => VERB3[x] ?? x), c, false); return d ? [a, { op: 'as', who: 'owner', do: d }] : null; }
  // "X" spelled out at the end applies to the whole clause.
  if ((m = s.match(/^(.+?), where X is ([^.]+)$/)) && !/ where X is /.test(m[1])) {
    const v = valueOf(m[2]); if (v === null) return null;
    const k = c.targets.length, d = clause(m[1], c) ?? effects(m[1], c); if (!d) return null;
    for (let i = k; i < c.targets.length; i++) c.targets[i] = fillX(c.targets[i], v);
    // A cost of {X} with X already decided isn't something to choose.
    if (/"mana":"[^"]*\{X\}/.test(JSON.stringify(d))) return null;
    return fillX(d, v);
  }

  if ((m = s.match(/^you may (.+)$/))) return may(m[1], c);
  if ((m = s.match(/^(?:have you|you) (.+?) unless (.+?) pays? (.+)$/)) && !/^you (?:lose|sacrifice)/.test(s)) return null;
  if ((m = s.match(/^(destroy .+?)\. (?:It|They|That creature|A creature destroyed this way|Those creatures) can['’]t be regenerated$/))) { const d = effects(m[1], c); d?.forEach(e => { if (e.op === 'destroy') e.hard = true; }); return d; }
  // Something that waits.
  if ((m = s.match(/^(.+?),? at the beginning of (the next end step|the next turn['’]s upkeep|the next upkeep|your next upkeep|your next end step|the end of combat)$/)) && !/\. /.test(m[1])) { const d = clause(m[1], c); return d ? [{ op: 'later', at: /your next upkeep/.test(m[2]) ? 'myupkeep' : /your next end/.test(m[2]) ? 'myend' : / end step/.test(m[2]) ? 'end' : /combat/.test(m[2]) ? 'endcombat' : 'upkeep', do: d }] : null; }
  if ((m = s.match(/^(.+?) at end of combat$/)) && !/\. /.test(m[1])) { const d = clause(m[1], c); return d ? [{ op: 'later', at: 'endcombat', do: d }] : null; }
  if ((m = s.match(/^at the beginning of (the next end step|the next turn['’]s upkeep|the next upkeep|your next upkeep|your next end step|your next main phase|your next precombat main phase), (.+)$/))) { const d = effects(m[2], c); return d ? [{ op: 'later', at: /main/.test(m[1]) ? 'main' : /your next upkeep/.test(m[1]) ? 'myupkeep' : /your next end/.test(m[1]) ? 'myend' : / end step/.test(m[1]) ? 'end' : 'upkeep', do: d }] : null; }
  if ((m = s.match(/^(whenever|when) (.+?) this turn, (.+)$/))) {
    const pron = /^(?:that creature|it|the token|that permanent|target creature|~) /.test(m[2]) && !/^target/.test(m[2]), ev = event(m[2].replace(/^(?:that creature|it|the token|that permanent) /, '~ ').replace(/^you next cast/, 'you cast')); if (!ev) return null;
    const next = /^you next cast/.test(m[2]) || m[1] === 'when', b = body(m[3], true, ev.it, ev.that); if (!b) return null;
    return [{ op: 'watch', a: { k: 'trig', on: ev.on, text: s, ...b }, o: pron ? c.it : undefined, once: next }];
  }
  if ((m = s.match(/^for each (.+?), (.+)$/))) {
    if (/^(?:of your )?opponents?$/.test(m[1])) { c.that = 'opps'; return effects(m[2].replace(/ attacking that (?:player|opponent)/, ' attacking').replace(/ that (?:player|opponent) controls\b/g, ' an opponent controls'), c); }
    if (m[1] === 'player') return null;
    const a = countOf(m[1]), n = noun(m[1]), it = c.it;
    if (n && !n.rest && !n.gy && !n.zone && n.kind === 'perm' && /\b(it|that|its)\b/.test(m[2])) { c.it = { k: 'it' }; const d = effects(m[2], c); c.it = it; if (d) return [{ op: 'foreach', o: { k: 'all', f: n.f }, do: d }]; return null; }
    if (a !== null && !/^(?:its|that \w+['’]s) /.test(m[2])) { const d = effects(m[2], c); if (d) return [{ op: 'times', n: a, do: d }]; }
    return null;
  }
  if (!/would (?:die|be put)|instead/.test(s) && (m = s.match(/^if (.+?), (.+)$/))) {
    // The condition may have commas of its own.
    for (const x of s.matchAll(/, /g)) { const k = cond(s.slice(3, x.index)); if (k) { const d = effects(s.slice(x.index! + 2), c); return d ? [{ op: 'if', c: here(k, c), do: d }] : null; } }
    return null;
  }
  if ((m = s.match(/^(.+?) if (.+)$/)) && !/instead| if able|as though/.test(s)) { const k = cond(m[2]); if (k) { const d = clause(m[1], c); if (d) return [{ op: 'if', c: here(k, c), do: d }]; } }
  if ((m = s.match(/^(.+) unless (?:(that player|its controller|they|that spell['’]s controller|you|an opponent|any player|defending player) (?:pays? ((?:\{[^}]+\})+|\d+ life)|(sacrifices?|discards?|returns?|exiles?|taps?|removes?|reveals?) (.+)))$/)) && !/^counter/.test(s)) {
    const d = clause(m[1], c); if (!d || m[2] === 'any player') return null;
    const w: Who = m[2] === 'you' ? 'you' : m[2] === 'its controller' ? 'ctrl' : m[2] === 'an opponent' ? 'opps' : m[2] === 'defending player' ? 'defender' : c.that;
    if (m[3] && /^\{/.test(m[3])) return [{ op: 'unlesspay', mana: m[3], who: w, do: d }];
    const k = cost(m[3] ? `Pay ${m[3]}` : `${m[4].replace(/s$/, '')} ${m[5].replace(/\bthey control\b/, 'you control').replace(/ of their choice$/, '').replace(/\btheir\b/g, 'your')}`); return k ? [{ op: 'unlesspay', cost: k, who: w, do: d }] : null;
  }
  if ((m = s.match(/^(.+) unless (.+)$/)) && !/^counter| pays? /.test(s)) { const k = cond(m[2]); const d = k && clause(m[1], c); return d ? [{ op: 'if', c: here(k!, c), do: d, not: true }] : null; }

  // Mana
  if ((m = s.match(/^add (.+)$/))) { const o = manaOpts(m[1]); return o ? [{ op: 'mana', ...o }] : null; }

  // Counterspells
  if ((m = s.match(/^counter target (.+?)(?: unless its controller pays (\{(\d+|X)\}|\{1\} for each .+))?$/)) && !/abilit/.test(m[1])) {
    const n = noun(m[1]); if (!n || n.kind !== 'spell') return null;
    let f = n.f; if (n.rest) { const t = n.rest.match(/^that targets (you|~|.+)$/); if (!t) return null; if (t[1] === 'you') f = { ...f, aims: 'you' }; else { const q = noun(t[1].replace(/^(?:an? |one or more )/, '')); if (!q || q.rest) return null; f = { ...f, aims: q.f }; } }
    c.targets.push({ what: 'spell', f, min: 1, max: 1 });
    c.it = { k: 'target', i: c.targets.length - 1 }; c.that = 'ctrl';
    const fe = m[2]?.match(/for each (.+)$/); if (fe) { const a = countOf(fe[1]); return a === null ? null : [{ op: 'counter', x: a }]; }
    return [{ op: 'counter', unless: m[3] && m[3] !== 'X' ? +m[3] : undefined, x: m[3] === 'X' ? { k: 'X' } : undefined }];
  }
  if (/^counter (?:it|that spell)$/.test(s)) return [{ op: 'counter' }];

  // Damage
  if ((m = s.match(new RegExp(`^(?:~|it) deals ${AM} damage divided (?:as you choose|evenly, rounded down,) among (.+)$`)))) { const n = amt(m[1])!, t = m[2].replace(/^any number of targets$/, 'any number of targets'), o = obj(t.replace(/targets$/, 'targets'), c); if (!o || o.rest || o.o.k !== 'target') return null; const q = c.targets[o.o.i]; q.min = 1; if (typeof n === 'number') q.max = Math.min(q.max, n); return [{ op: 'divide', n, i: o.o.i }]; }
  if ((m = s.match(new RegExp(`^(~|it|that creature|equipped creature|enchanted creature|that (?:permanent|spell|artifact|land)|target creature you control|target creature|each creature|he|she) deals? (?:${AM} damage|damage) (.+)$`)))) {
    let src: Sel | undefined;
    if (/^(target|each)/.test(m[1])) { const o = obj(m[1], c); if (!o || o.rest) return null; src = o.o; }
    else src = m[1] === '~' ? undefined : /^(it|he|she)$/.test(m[1]) ? (c.it.k === 'self' || c.it.k === 'it' ? undefined : c.it) : /^(eq|en)/.test(m[1]) ? { k: 'attached' } : c.it;
    let n: Amount | null = m[2] ? amt(m[2]) : null, r = m[3], e: RegExpMatchArray | null;
    if (!m[2]) {
      if (!(e = r.match(/^equal to (.+?) (to .+)$/))) { if (!(e = r.match(/^(to .+?) equal to (.+)$/))) return null; e = [e[0], e[2], e[1]] as unknown as RegExpMatchArray; }
      n = valueOf(e[1]);
      if (n && typeof n === 'object' && n.k === 'stat' && src && src.k !== 'attached') n = { ...n, of: src };
      else if (n && typeof n === 'object' && n.k === 'stat' && n.of.k === 'it') n = { ...n, of: c.it.k === 'target' ? c.it : /sacrificed|that|discarded|exiled|revealed/.test(e[1]) ? { k: 'it' } : { k: 'self' } };
      r = e[2];
    }
    if (n === null || !r.startsWith('to ')) return null;
    r = r.slice(3);
    if (/^(any other target|each other creature|each creature) .*(divided)/.test(r)) return null;
    const both = r.match(/^each ((?:other |tapped |untapped |attacking |nonartifact |white |blue |black |red |green )*creature.*?) and each (player|opponent)$/);
    if (both) { const a = obj('each ' + both[1], c); if (!a || a.rest) return null; return [{ op: 'dmg', n, o: a.o, src }, { op: 'dmg', n, who: both[2] === 'player' ? 'all' : 'opps', src }]; }
    const twob = r.match(/^each opponent and each (creature|planeswalker|creature and planeswalker) (?:they|your opponents) control$/);
    if (twob) return [{ op: 'dmg', n, who: 'opps', src }, { op: 'dmg', n, o: { k: 'all', f: { any: [{ types: ['creature'] }], ctrl: 'opp' } }, src }];
    const own = r.match(/^(any target|target .+?) and (?:(\d+|X) damage )?(?:to )?(?:(you|its controller|that (?:creature|land|permanent)['’]s controller|that player)|(.+))$/);
    if (own) { const k = c.targets.length, a = obj(own[1], c); if (a && !a.rest) { const n2 = own[2] ? amt(own[2])! : n; if (own[3]) return [{ op: 'dmg', n, ...(a.player ? { who: { t: k } as Who } : { o: a.o }), src }, { op: 'dmg', n: n2, who: own[3] === 'you' ? 'you' : 'ctrl', src }]; const b = obj(own[4], c) ?? null; if (b && !b.rest) return [{ op: 'dmg', n, ...(a.player ? { who: { t: k } as Who } : { o: a.o }), src }, { op: 'dmg', n: n2, ...(b.player ? { who: { t: c.targets.length - 1 } as Who } : { o: b.o }), src }]; } c.targets.length = k; }
    if (/^(itself|~)$/.test(r)) return [{ op: 'dmg', n, o: src ?? { k: 'self' }, src }];
    const dv = r.match(/^(.+?),? divided as you choose among (.+)$/); void dv;
    const p = who(r, c);
    if (p) { const a = withTail(n, p.rest); return a === null ? null : [{ op: 'dmg', n: a, who: p.w, src }]; }
    const o = obj(r, c); if (!o) return null;
    const a = withTail(n, o.rest); if (a === null) return null;
    if (o.player && o.o.k === 'target') return [{ op: 'dmg', n: a, who: { t: o.o.i }, src }];
    return [{ op: 'dmg', n: a, o: o.o, src }];
  }
  if ((m = s.match(new RegExp(`^distribute ${AM} \\+1/\\+1 counters among (.+)$`)))) { const n = amt(m[1])!, o = obj(m[2], c); if (!o || o.rest || o.o.k !== 'target') return null; const q = c.targets[o.o.i]; q.min = Math.max(1, Math.min(q.min, 1)); if (typeof n === 'number') q.max = Math.min(q.max, n); return [{ op: 'divide', n, i: o.o.i, ctr: '+1/+1' }]; }
  if ((m = s.match(/^(.+?) fights? (.+)$/))) {
    if (/^they fight each other/.test(s)) return c.targets.length === 2 ? [{ op: 'fight', a: { k: 'target', i: 0 }, b: { k: 'target', i: 1 } }] : null;
    const a = obj(m[1], c); if (!a || a.rest) return null;
    const b = m[2] === 'each other' ? null : obj(m[2], c); if (m[2] === 'each other') return a.o.k === 'target' && c.targets[a.o.i].max === 2 ? null : c.targets.length === 2 ? [{ op: 'fight', a: { k: 'target', i: 0 }, b: { k: 'target', i: 1 } }] : null; if (!b || b.rest) return null;
    return [{ op: 'fight', a: a.o, b: b.o }];
  }
  if ((m = s.match(/^prevent /))) return prevention(s, c);
  if (/^damage can['’]t be prevented this turn$/.test(s)) return [{ op: 'noprevent' }];
  // Protecting the player as well as what they control.
  if ((m = s.match(/^you(?: and (permanents|creatures) you control)? (?:each )?gain (hexproof|protection from everything)(?: and (.+?))?(?: until (end of turn|your next turn))?$/))) { if (m[3] && !m[1]) return null; const d = m[1] ? change({ k: 'all', f: { ...noun(m[1])!.f, ctrl: 'you' } }, `gain ${m[2]}${m[3] ? ` and ${m[3]}` : ''} until ${m[4] ?? 'end of turn'}`, true) : []; return d ? [{ op: 'pguard', next: m[4] === 'your next turn' || undefined, all: /everything/.test(m[2]) || undefined }, ...d] : null; }
  if ((m = s.match(/^(?:the next time an? (?:(white|blue|black|red|green) )?source of your choice would deal damage to you this turn, prevent that damage)$/))) return [{ op: 'prevent', n: 'all', who: 'you' }];

  // Two players doing the same thing.
  if ((m = s.match(/^you and (target opponent|that player|defending player|each opponent|its controller|target player) each (.+)$/))) { const a = clause('you ' + m[2], c), b = a && clause(`${m[1]} ${m[2].replace(/^(\w+)/, x => Object.entries(VERB3).find(([, v]) => v === x)?.[0] ?? x)}`, c); return a && b ? [...a, ...b] : null; }
  // Players doing things
  // "They gain haste" is about the creatures just mentioned, not players.
  if (/^(?:they|he|she) (?:each |both |all |also )?(?:gains?|gets?|becomes?|can['’]t (?:attack|block|be)|are|is|fights?|phases?|explores?|connives?|ha(?:s|ve) |loses? (?:all|flying|indestructible|hexproof)|don['’]t untap|doesn['’]t untap|assign|attacks?|enters?)/.test(s) && !/^they (?:gain|get|lose) (?:\d+|X|that much) life|^they get (?:\{E\}|\w+ (?:poison|rad|experience))/.test(s)) s = s.replace(/^(?:they|he|she) (?:each |both |all |also )?/, 'those creatures ');
  const pl = who(s, c);
  let actor: Who = 'you', v = s;
  if (pl && pl.rest) {
    actor = pl.w;
    let r = pl.rest.replace(/^each /, '');
    const can = r.match(/^can['’]t (.+)$/);
    if (can) { if (/^gain life this turn$/.test(can[1])) return [{ op: 'nolife', who: actor }]; if (/^cast (?:spells|noncreature spells) this turn$/.test(can[1])) return [{ op: 'nocast', who: actor }]; return null; }
    const mayDo = r.match(/^may (.+)$/);
    r = r.replace(/^(\w+['’]?\w*)/, x => VERB3[x] ?? x);
    if (pl.w !== 'you' && mayDo) { const d = asYou(mayDo[1], c, true); return d ? [{ op: 'as', who: actor, do: d }] : null; }
    v = r; if (v === s) return null;
  }
  if ((m = v.match(new RegExp(`^draw ${AM} (?:additional )?cards?(.*)$`)))) {
    const n = amt(m[1]); if (n === null) return null;
    const a = withTail(n, m[2].trim());
    return a === null ? null : [{ op: 'draw', n: a, who: actor }];
  }
  if (/^draw a card(?:,| and) reveal it$/.test(v)) { c.it = { k: 'it' }; return [{ op: 'draw', n: 1, who: actor, mark: true }]; }
  if ((m = v.match(/^draw (?:cards|a number of cards) equal to (.+)$/))) { const a = valueOf(m[1]); return a !== null ? [{ op: 'draw', n: a, who: actor }] : null; }
  if (/^discard (your|their) hand$/.test(v)) return [{ op: 'discard', n: 99, who: actor, all: true }];
  if (/^discard all the cards in (your|their) hand$/.test(v)) return [{ op: 'discard', n: 99, who: actor, all: true }];
  if (/^discard their hand, then draws? cards equal to the greatest number of cards a player discarded this way$/.test(v)) return [{ op: 'wheel', n: -1, who: actor }];
  if (/^discard any number of cards$/.test(v)) return [{ op: 'discard', n: 99, who: actor, up: true }];
  if ((m = v.match(new RegExp(`^discard (up to )?${AM} cards?( at random)?(.*)$`)))) { const a = withTail(amt(m[2])!, m[4].trim()); return a === null ? null : [{ op: 'discard', n: a, who: actor, rand: !!m[3], up: !!m[1] || undefined }]; }
  if ((m = v.match(new RegExp(`^discard ${N} (.+ card)$`)))) { const n = noun(m[2]); return n && !n.rest ? [{ op: 'discard', n: num(m[1]), who: actor, f: n.f }] : null; }
  if ((m = v.match(new RegExp(`^(gain|lose) ${AM} life(.*)$`)))) {
    const n = amt(m[2]); if (n === null) return null;
    const a = withTail(n, m[3].trim());
    return a === null ? null : [{ op: 'life', n: a, who: actor, lose: m[1] === 'lose' }];
  }
  if ((m = v.match(/^(gain|lose) half (?:your|their) life,? rounded (up|down)$/))) return [{ op: 'as', who: actor, do: [{ op: 'life', n: { k: 'half', a: { k: 'life', who: 'you' }, up: m[2] === 'up' }, who: 'you', lose: m[1] === 'lose' }] }];
  if ((m = v.match(/^(gain|lose) life equal to (.+)$/))) { const a = valueOf(m[2].replace(/^the life lost this way$/, 'that much')); return a !== null ? [{ op: 'life', n: a, who: actor, lose: m[1] === 'lose' }] : null; }
  if ((m = v.match(new RegExp(`^mill ${AM} cards?(.*)$`)))) { const a = withTail(amt(m[1])!, m[2].trim()); if (a === null) return null; c.it = setSel; return [{ op: 'mill', n: a, who: actor }]; }
  if ((m = v.match(/^mill cards equal to (.+)$/))) { const a = valueOf(m[1]); return a !== null ? [{ op: 'mill', n: a, who: actor }] : null; }
  if (/^mill half (?:your|their) library, rounded (up|down)$/.test(v)) return [{ op: 'as', who: actor, do: [{ op: 'mill', n: { k: 'half', a: { k: 'lib', who: 'you' }, up: / up$/.test(v) }, who: 'you' }] }];
  if ((m = v.match(new RegExp(`^(sacrifice|exile) (?:${AM}|all) (.+?)(?: (?:they control|you control))?(?: of (?:their|your) choice)?(?: with the (?:greatest|highest) (power|mana value) among (?:creatures|permanents) (?:they|you) control)?$`))) && (m[1] === 'sacrifice' || actor !== 'you') && !/^(?:it|them|~|that|those)\b/.test(m[3])) {
    const n = noun(m[3]); if (!n || n.kind !== 'perm' || n.gy || n.zone) return m[1] === 'exile' && actor !== 'you' ? wrapAs(v, actor, c) : null;
    if (n.rest) return null;
    const f = m[4] ? { ...n.f, vs: [{ s: (m[4] === 'power' ? 'power' : 'cmc') as 'power', op: '>=' as const, n: { k: 'top' as const, s: (m[4] === 'power' ? 'power' : 'cmc') as 'power', f: { ...n.f, ctrl: 'that' as const } } }] } : n.f;
    c.it = { k: 'it' };
    return [{ op: 'edict', who: actor, f: { ...f, ctrl: undefined }, n: m[2] ? amt(m[2])! : 99, how: m[1] === 'exile' ? 'exile' : undefined }];
  }
  if ((m = v.match(/^create (an? [^,.]+? tokens?) or (an? [^,.]+? tokens?)$/))) { const a = token(m[1]), b = token(m[2]); if (a && b && !a.rest && !b.rest) return [{ op: 'modal', min: 1, max: 1, labels: [`Create ${m[1]}`, `Create ${m[2]}`], list: [a, b].map(t => ({ targets: [], do: [{ op: 'token', n: t.n, tok: t.tok, who: 'you', tapped: t.tapped } as Eff] })) }]; }
  if ((m = v.match(/^create (an? .+? tokens?(?: with [^,]+?)?)((?:, an? .+? tokens?(?: with [^,]+?)?)*),? and (an? .+? tokens?(?: with .+)?)$/)) && !/that['’]s a copy/.test(v)) { const all = [m[1], ...m[2].split(/, (?=an? )/).filter(Boolean), m[3]].map(x => token(x)); if (all.every(t => t && !t.rest)) { c.it = { k: 'it' }; return all.map(t => ({ op: 'token', n: t!.n, tok: t!.tok, who: actor, tapped: t!.tapped, pt: t!.pt } as Eff)); } }
  if ((m = v.match(/^create (.+)$/))) {
    const cp = copyTok(m[1], c); if (cp) return actor === 'you' ? cp : [{ op: 'as', who: actor, do: cp }];
    const t = token(m[1]); if (!t) return null;
    const at = t.rest.match(/^attached to (.+)$/); let extra: Eff[] = [];
    if (at) { const o = obj(at[1], c); if (!o || o.rest) return null; extra = [{ op: 'attach', what: { k: 'it' }, o: o.o }]; t.rest = ''; }
    const x = t.rest.match(/^,? ?where X is (.+)$/);
    let a: Amount | null = t.n;
    if (x) { const val = valueOf(x[1]); if (val === null) return null; a = isX(t.n) ? val : t.n; if (t.pt) t.pt = fillX(t.pt, val); }
    else a = withTail(t.n, t.rest);
    if (a === null) return null;
    c.it = { k: 'it' };
    return [{ op: 'token', n: a, tok: t.tok, who: actor, tapped: t.tapped, attacking: t.attacking, pt: t.pt }, ...extra];
  }
  // Counters that players have.
  if ((m = v.match(/^get ((?:\{E\})+)(?: for each (.+))?$/))) { const a = m[2] ? countOf(m[2]) : 1; return a === null ? null : [{ op: 'pctr', c: 'energy', n: mulBy(a, m[1].length / 3), who: actor }]; }
  if ((m = v.match(new RegExp(`^get ${AM} (\\{E\\}|poison counters?|experience counters?|rad counters?|tickets?)(.*)$`)))) { const a = withTail(amt(m[1])!, m[3].trim()); return a === null ? null : [{ op: 'pctr', c: m[2] === '{E}' ? 'energy' : m[2].split(' ')[0].replace(/s$/, ''), n: a, who: actor }]; }
  if (/^become the monarch$/.test(v)) return [{ op: 'monarch', who: actor }];
  if (/^exile that card from your graveyard$/.test(v)) return [{ op: 'exile', o: c.it }];
  if ((m = v.match(/^put an? (?:(.+) )?card from among (?:those|the milled) cards into your hand$/))) { const n = m[1] ? noun(m[1] + ' card') : null; return m[1] && (!n || n.rest) ? null : [{ op: 'take', f: n?.f ?? { any: [{}] }, n: 1, dest: 'hand' }]; }
  if (/^win the game$/.test(v)) return [{ op: 'win', who: actor }];
  if (/^lose the game$/.test(v)) return [{ op: 'losegame', who: actor }];
  if (/^take (?:an|two) extra turns? after this one$/.test(v)) return / two /.test(v) ? [{ op: 'turn', who: actor }, { op: 'turn', who: actor }] : [{ op: 'turn', who: actor }];
  if ((m = v.match(/^shuffle (?:your|their) (hand and graveyard|graveyard|hand)(?: into (?:your|their) library)(?:, then draws? (.+))?$/))) { let d: Amount | undefined; if (m[2]) { const q = m[2].match(new RegExp(`^${AM} cards$`)); if (!q) return null; d = amt(q[1])!; } return [{ op: 'recycle', who: actor, from: /hand/.test(m[1]) ? (/grave/.test(m[1]) ? ['hand', 'gy'] : ['hand']) : ['gy'], draw: d }]; }
  if ((m = v.match(/^shuffle the cards from (?:your|their) hand into (?:your|their) library, then draws? that many cards$/))) return [{ op: 'recycle', who: actor, from: ['hand'], draw: { k: 'that' } }];
  if (/^cast spells this turn as though they had flash$/.test(v)) return [{ op: 'flashy' }];
  if (/^shuffle(?: (?:your|their) library)?$/.test(v)) return actor === 'you' ? [{ op: 'shuffle' }] : [{ op: 'as', who: actor, do: [{ op: 'shuffle' }] }];
  if (/^exile (your|their|his or her) (?:entire )?graveyard$/.test(v)) return [{ op: 'exilegy', who: actor }];
  if (/^reveals? (?:their|your) hand$/.test(v) && actor !== 'you') return [{ op: 'seehand', who: actor }];
  if (pl && !pl.rest) return null;
  if (pl && pl.w !== 'you') return wrapAs(v, actor, c);
  return own(v, c);
}
/** "That player searches their library…" is the same action, done as if they were you. */
function wrapAs(v: string, w: Who, c: Ctx): Eff[] | null { const d = asYou(v, c, false); return d ? [{ op: 'as', who: w, do: d }] : null; }
function asYou(v: string, c: Ctx, opt: boolean): Eff[] | null {
  if (/\btarget\b/.test(v)) return null;
  const t = v.replace(/\btheir\b/g, 'your').replace(/\bdamage to them\b/g, 'damage to you').replace(/\bthey control\b/g, 'you control').replace(/\bthat player\b/g, 'you').replace(/, then (\w+)/g, (_, x: string) => `, then ${VERB3[x] ?? x}`).replace(/ and (\w+s)\b/g, (a, x: string) => (VERB3[x] ? ` and ${VERB3[x]}` : a)).replace(/, (\w+s) (?=it|that|them|your)/g, (a, x: string) => (VERB3[x] ? `, ${VERB3[x]} ` : a));
  const sub = new Ctx(true); sub.it = c.it.k === 'target' ? { k: 'it' } : c.it;
  if (c.it.k === 'target' && /\b(it|that card|that creature)\b/.test(t)) sub.it = c.it;
  const d = opt ? may(t, sub) : effects(t, sub);
  if (!d || sub.targets.length) return null;
  c.it = sub.it;
  return d;
}
/** "If you cast it" on a card watching others is about them, not about itself. */
function about(k: Cond, it?: Sel): Cond {
  if (it?.k !== 'it') return k;
  const fix = (q: Cond): Cond => (q.c === 'every' || q.c === 'some' ? { ...q, list: q.list.map(fix) } : q.c === 'not' ? { ...q, q: fix(q.q) } : ['wasCast', 'from', 'way', 'kicked', 'spentOf', 'enteredNow'].includes(q.c) ? { ...q, it: true } : q);
  return fix(k);
}
/** Conditions about "it" follow whatever "it" means at that point in the text. */
function here(k: Cond, c: Ctx): Cond {
  const fix = (x: unknown): unknown => (Array.isArray(x) ? x.map(fix) : x && typeof x === 'object' ? ((x as { k?: string }).k === 'it' && c.it.k !== 'it' ? ((x as { that?: boolean }).that && c.other && c.it.k === 'self' ? { k: 'it' } : c.it) : Object.fromEntries(Object.entries(x).map(([a, b]) => [a, fix(b)]))) : x);
  return c.it.k === 'it' || c.it.k === 'all' ? k : fix(k) as Cond;
}

const PAYS = /^(pay (?:(?:\{[^}]+\})+|\d+ life)(?: and \d+ life)?(?: and (?:discard|sacrifice|pay|exile|remove|tap|return) [^.]+?)?|sacrifice [^.]+?|discard (?:a|an|two|three|another|your hand)[^.]*?|exile (?:a|an|another|two|three|~|it)[^.]*? from your (?:graveyard|hand)|exile ~|tap (?:an?|another|two|three) untapped [^.]+?|remove (?:an?|two|three|\d+) [^.]+? from [^.]+?|return (?:an?|another) [^.]+? you control to (?:its|their) owner['’]s hand|collect evidence \d+|blight \d+|put a -1\/-1 counter on ~|mill (?:a|two|three) cards?|waterbend (?:\{[^}]+\})+)$/;
function may(inner: string, c: Ctx): Eff[] | null {
  if (/^(?:have|choose to have) /.test(inner)) { const h = inner.replace(/^(?:choose to )?have /, ''), q = h.match(/^(.+?) (deal|get|gain|fight|become|enter|lose|draw|discard|create|mill|sacrifice|put|return|explore|connive)\b(.*)$/); if (!q) return null; const d = effects(`${q[1]} ${/^(you|they|those|creatures)/.test(q[1]) ? q[2] : q[2] + (/ch$|sh$|ss$/.test(q[2]) ? 'es' : 's')}${q[3]}`, c); return d ? [{ op: 'may', do: d }] : null; }
  if (PAYS.test(inner)) { const k = cost(inner.replace(/^pay (?=\{)/, '')); if (k) { c.it = k.sac || k.discard || k.exileGy || k.exilePerm ? { k: 'it' } : c.it; return [{ op: 'may', do: [], cost: k }]; } }
  let m: RegExpMatchArray | null;
  if ((m = inner.match(/^(?:play|cast) (.+)$/))) return playing(m[1], c);
  if (/^choose new targets for (?:the copy|the copies|that copy|it|that spell)$/.test(inner)) return [];
  if ((m = inner.match(/^tap or untap (.+)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'tapuntap', o: o.o }] : null; }
  const d = effects(inner, c);
  return d ? [{ op: 'may', do: d }] : null;
}
/** Permission to play cards from somewhere, or casting one right away. */
function playing(r: string, c: Ctx): Eff[] | null {
  let m: RegExpMatchArray | null;
  const any = / and (?:you may spend mana as though it were mana of any (?:color|type) to cast (?:it|them|that spell|those spells)|mana of any type can be spent to cast (?:it|them|that spell|those spells))/.test(r); r = r.replace(/,? and (?:you may spend mana as though it were mana of any (?:color|type) to cast (?:it|them|that spell|those spells)|mana of any type can be spent to cast (?:it|them|that spell|those spells))/, '');
  const free = / without paying (?:its|their) mana costs?/.test(r); r = r.replace(/ without paying (?:its|their) mana costs?/, '');
  const T = "(?:it|that card|the exiled card|the card|those cards|them|one of those cards|one of them|cards exiled this way|the copy|that spell|this card|the exiled cards|the exiled spell|spells from among those cards|a spell from among (?:them|those cards)|any number of spells from among (?:them|those cards))";
  if ((m = r.match(new RegExp(`^${T}(?: (this turn|until end of turn|until the end of your next turn|until your next turn|for as long as (?:it|they) remains? exiled|from exile))?$`)))) {
    const o = /^the exiled/.test(r) && c.it.k !== 'it' && c.it.k !== 'set' && c.it.k !== 'target' ? { k: 'linked' } as Sel : c.it.k === 'target' || c.it.k === 'linked' || c.it.k === 'self' ? c.it : /^(?:it|that card|the exiled card|the card)\b/.test(r) ? { k: 'it' } as Sel : setSel;
    if (!m[1] && free) return [{ op: 'castnow', o, free: true }];
    if (!m[1]) return free ? null : [{ op: 'castnow', o }];
    return [{ op: 'playable', until: /next/.test(m[1]) ? 'next' : /as long|from exile/.test(m[1]) ? 'ever' : 'eot', free: free || undefined, any: any || undefined, o }];
  }
  if (free && (m = r.match(/^((?:up to one )?target .+? card from (?:your|a|an opponent['’]s) graveyard)$/))) { const o = obj(m[1], c); if (!o || o.rest) return null; c.it = { k: 'it' }; return [{ op: 'castnow', o: o.o, free: true }]; }
  if (free && (m = r.match(/^(?:a|an) (.+?) from your (hand|graveyard)$/))) { const n = noun(m[1]); return n && !n.rest && n.kind === 'spell' ? [{ op: 'freecast', f: n.f, zone: m[2] === 'hand' ? 'hand' : 'gy' }] : null; }
  if (/^an additional land this turn$/.test(r)) return [{ op: 'extraLand' }];
  if (/^spells this turn as though they had flash$/.test(r)) return [{ op: 'flashy' }];
  return null;
}
/** "a token that's a copy of target creature, except it's 1/1" */
function copyTok(s: string, c: Ctx): Eff[] | null {
  const m = s.match(new RegExp(`^${AM} (tapped )?tokens? that(?:['’]s| are|['’]re) (?:a )?cop(?:y|ies) of (.+)$`)); if (!m) return null;
  let r = m[3], mods: Mods | undefined, tapped = !!m[2], attacking = false;
  const ex = r.match(/^(.+?),? except (.+)$/);
  if (ex) { r = ex[1]; mods = exceptions(ex[2]) ?? undefined; if (!mods) return null; }
  const ta = r.match(/^(.+?)(?: that(?:['’]s| are|['’]re)|,) (tapped and attacking|tapped)$/); if (ta) { r = ta[1]; tapped = true; attacking = /attacking/.test(ta[2]); }
  const o = obj(r, c); if (!o || o.rest) return null;
  c.it = { k: 'it' };
  return [{ op: 'copy', o: o.o, n: amt(m[1])!, mods, tapped: tapped || undefined, attacking: attacking || undefined }];
}
function exceptions(s: string): Mods | null {
  const out: Mods = {};
  for (const p of s.replace(/\.$/, '').split(/,? and (?=it|the token|they)|, (?=it|the token|they)/)) {
    const q = p.replace(/^(?:it|the token|they|the copy|that token|the tokens) /, '').replace(/^(?:it['’]s|they['’]re) /, 'is '); let m: RegExpMatchArray | null;
    if (/^(?:isn['’]t|aren['’]t|is not|is not legendary) ?(?:legendary)$/.test(q)) { out.notType = 'legendary'; continue; }
    if ((m = q.match(/^is (\d+)\/(\d+)$/))) { out.set = { p: +m[1], t: +m[2] }; continue; }
    if (/^has this ability$/.test(q)) { out.keep = true; continue; }
    const g = predicate(q); if (!g) return null; Object.assign(out, g);
  }
  return out;
}
function prevention(s: string, c: Ctx): Eff[] | null {
  let m: RegExpMatchArray | null;
  if (/^prevent all combat damage that would be dealt this turn$/.test(s)) return [{ op: 'fog' }];
  if (/^prevent all damage that would be dealt this turn$/.test(s)) return [{ op: 'fog' }];
  if ((m = s.match(new RegExp(`^prevent (?:the next ${AM}|all) (combat )?damage that would be dealt (?:this turn )?to and dealt by (.+?)(?: this turn)?$`)))) { const o = obj(m[3], c); return o && !o.rest ? [{ op: 'prevent', n: 'all', o: o.o, combat: !!m[2] || undefined }, { op: 'prevent', n: 'all', o: o.o, combat: !!m[2] || undefined, by: true }] : null; }
  if ((m = s.match(new RegExp(`^prevent (?:the next ${AM}|all) (combat |noncombat )?damage that would be dealt (?:this turn )?to (.+?)(?: this turn)?$`)))) {
    const n = m[1] ? amt(m[1])! : 'all'; if (m[2] === 'noncombat ') return null;
    if (m[3] === 'you') return [{ op: 'prevent', n, who: 'you', combat: !!m[2] || undefined }];
    if (/^you and /.test(m[3])) { const o = obj('each ' + m[3].slice(8), c) ?? obj(m[3].slice(8), c); return o && !o.rest ? [{ op: 'prevent', n, who: 'you' }, { op: 'prevent', n, o: o.o }] : null; }
    const p = m[3].startsWith('target player') ? who(m[3], c) : null; if (p) return p.rest ? null : [{ op: 'prevent', n, who: p.w }];
    const o = obj(/^creatures/.test(m[3]) ? 'all ' + m[3] : m[3], c); return o && !o.rest ? [{ op: 'prevent', n, o: o.o, combat: !!m[2] || undefined }] : null;
  }
  if ((m = s.match(new RegExp(`^prevent (?:the next ${AM}|all) (combat )?damage (?:that )?(.+?) would deal this turn$`)))) { const o = obj(/^creatures|^attacking/.test(m[3]) ? 'all ' + m[3] : m[3], c); return o && !o.rest && !m[1] ? [{ op: 'prevent', n: 'all', o: o.o, by: true, combat: !!m[2] || undefined }] : null; }
  if ((m = s.match(/^prevent all (combat )?damage that would be dealt (?:this turn )?by (.+?)(?: this turn)?$/))) { const o = obj(/^(?:creatures|attacking)/.test(m[2]) ? 'all ' + m[2] : m[2], c); return o && !o.rest ? [{ op: 'prevent', n: 'all', o: o.o, by: true, combat: !!m[1] || undefined }] : null; }
  return null;
}

/** Things "you" do, once the player has been worked out. */
function own(v: string, c: Ctx): Eff[] | null {
  let m: RegExpMatchArray | null;
  if ((m = v.match(/^if (?:a creature dealt damage this way|that creature|it|a permanent dealt damage this way|a creature or planeswalker dealt damage this way|that creature or planeswalker|the creature|a creature dealt damage by ~ this turn) would die this turn, exile it instead$/))) return [{ op: 'exileIfDies', o: c.it }];
  if (/^if (?:that|the) creature would leave the battlefield, exile it instead of putting it anywhere else$|^if it would leave the battlefield, exile it instead of putting it anywhere else$/.test(v)) return [{ op: 'pump', o: c.it, p: 0, t: 0, kw: ['exiled'], forever: true }];
  if ((m = v.match(/^regenerate (.+)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'regen', o: o.o }] : null; }
  if ((m = v.match(new RegExp(`^(scry|surveil) ${AM}$`)))) return [{ op: m[1] as 'scry', n: amt(m[2])! }];
  if ((m = v.match(new RegExp(`^amass (?:([A-Z]\\w+) )?${AM}$`)))) { c.it = { k: 'it' }; return [{ op: 'amass', n: amt(m[2])!, sub: sing(m[1] ?? 'Zombies') }]; }
  if ((m = v.match(new RegExp(`^bolster ${AM}$`)))) return [{ op: 'bolster', n: amt(m[1])! }];
  if ((m = v.match(new RegExp(`^support ${AM}$`)))) { const n = amt(m[1])!; c.targets.push({ what: 'obj', f: { any: [{ types: ['creature'] }] }, min: 0, max: typeof n === 'number' ? n : 9, other: c.perm }); return [{ op: 'ctr', o: { k: 'target', i: c.targets.length - 1 }, kind: '+1/+1', n: 1 }]; }
  if ((m = v.match(new RegExp(`^discover ${AM}$`)))) return [{ op: 'discover', n: amt(m[1])! }];
  if ((m = v.match(new RegExp(`^incubate ${AM}$`)))) return [{ op: 'token', n: 1, who: 'you', tok: { name: 'Incubator', types: ['artifact'], subs: ['incubator'], colors: [], kw: [], text: '{2}: ~ becomes a 0/0 Phyrexian artifact creature.' } }, { op: 'ctr', o: { k: 'it' }, kind: '+1/+1', n: amt(m[1])! }];
  if ((m = v.match(new RegExp(`^earthbend ${AM}$`)))) { c.targets.push({ what: 'obj', f: { any: [{ types: ['land'] }], ctrl: 'you' }, min: 1, max: 1 }); return [{ op: 'earthbend', n: amt(m[1])!, o: { k: 'target', i: c.targets.length - 1 } }]; }
  if ((m = v.match(new RegExp(`^blight ${AM}$`)))) return [{ op: 'ctr', o: { k: 'pick', f: { any: [{ types: ['creature'] }], ctrl: 'you' }, n: 1 }, kind: '-1/-1', n: amt(m[1])! }];
  if ((m = v.match(/^airbend (.+)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'exile', o: o.o }, { op: 'playable', until: 'ever', cost: '{2}', o: { k: 'it' } }] : null; }
  if (/^recruit$/.test(v)) return [{ op: 'draw', n: 1, who: 'you' }, { op: 'discard', n: 1, who: 'you' }, { op: 'if', c: { c: 'is', o: { k: 'it' }, f: { any: [{ not: ['land'] }] } }, do: [{ op: 'token', n: 1, who: 'you', tok: { name: 'Human Soldier', p: 1, t: 1, types: ['creature'], subs: ['human', 'soldier'], colors: ['W'], kw: [] } }] }];
  if (/^learn$/.test(v)) return [{ op: 'learn' }];
  if ((m = v.match(new RegExp(`^(proliferate|investigate|populate|learn|scry \\w+|draw a card) ${AM} times$`)))) { const n = amt(m[2]), d = clause(m[1], c); return d && n !== null ? [{ op: 'times', n, do: d }] : null; }
  if ((m = v.match(/^reveal any number of (.+?) in your hand$/))) { const n = noun(m[1]); return n && !n.rest ? [{ op: 'setamt', n: { k: 'count', f: n.f, zone: 'hand', mul: 1 } }] : null; }
  if (/^the Ring tempts you$/i.test(v)) return [{ op: 'ring' }];
  if (/^investigate(?: twice)?$/.test(v)) return / twice/.test(v) ? [{ op: 'investigate' }, { op: 'investigate' }] : [{ op: 'investigate' }];
  if ((m = v.match(/^investigate (\w+) times$/))) return [{ op: 'times', n: amt(m[1]) ?? 1, do: [{ op: 'investigate' }] }];
  if (/^proliferate(?: twice)?$/.test(v)) return / twice/.test(v) ? [{ op: 'proliferate' }, { op: 'proliferate' }] : [{ op: 'proliferate' }];
  if (/^populate$/.test(v)) return [{ op: 'populate' }];
  if (/^you have the city['’]s blessing$/.test(v)) return [{ op: 'bless' }];
  if ((m = v.match(/^(manifest|cloak) the top (?:(\w+) )?cards? of your library$/))) { c.it = { k: 'it' }; return [{ op: 'manifest', n: amt(m[2] ?? 'one')!, how: m[1] as 'cloak' }]; }
  if (/^manifest dread$/.test(v)) { c.it = { k: 'it' }; return [{ op: 'manifest', n: 1, how: 'dread' }]; }
  if ((m = v.match(/^turn (.+?) face up$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'faceup', o: o.o }] : null; }
  if ((m = v.match(/^return (?:it|that card|them|those cards|the exiled cards?|~)(?: from exile)? to the battlefield( tapped)?(?: under (its owner['’]s|their owners?['’]s?|your) control)?( tapped)?(?: with (an?|two|three|\d+) (?:additional )?(\S+) counters? on it)?$/))) { const o: Sel = c.it.k === 'linked' ? c.it : /^return ~/.test(v) ? { k: 'self' } : { k: 'it' }; const e: Eff[] = [{ op: 'back', o, mine: m[2] === 'your' || undefined, tapped: !!m[1] || !!m[3] || undefined }]; if (m[4]) e.push({ op: 'ctr', o: { k: 'it' }, kind: m[5], n: num(m[4]) }); return e; }
  if ((m = v.match(/^shuffle (.+?) into (?:its owner['’]s|their owners?['’]s?|your) (?:library|libraries)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'shufflein', o: o.o }] : null; }
  if ((m = v.match(/^exile target (player|opponent)['’]s graveyard$/))) { c.targets.push({ what: 'player', who: m[1] === 'opponent' ? 'opp' : 'any', min: 1, max: 1 }); return [{ op: 'exilegy', who: { t: c.targets.length - 1 } }]; }
  if (/^exile (?:all graveyards|all cards from all graveyards|each player['’]s graveyard)$/.test(v)) return [{ op: 'exilegy', who: 'all' }];
  if (/^exile (?:all cards from )?(?:each opponent['’]s|your opponents['’]|all opponents['’]) graveyards?$/.test(v)) return [{ op: 'exilegy', who: 'opps' }];
  if (/^exile that player['’]s graveyard$/.test(v)) return [{ op: 'exilegy', who: c.that }];
  if (/^play an additional land this turn$/.test(v)) return [{ op: 'extraLand' }];
  if (/^play up to two additional lands this turn$/.test(v)) return [{ op: 'extraLand' }, { op: 'extraLand' }];
  if ((m = v.match(new RegExp(`^put (up to |any number of )?(?:${AM} )?(.+? cards?|cards?)(?: from your hand) (.+)$`)))) { const n = noun(m[3]); const d = dest(m[4]); if (!n || n.rest || !d) return null; return [{ op: 'handto', n: m[1] === 'any number of ' ? 99 : amt(m[2] ?? 'a') ?? 1, dest: d.d, tapped: d.tapped, up: !!m[1] || undefined, f: m[3].replace(/s$/, '') === 'card' ? undefined : n.f }]; }
  if (/^take an extra turn after this one$/.test(v)) return [{ op: 'turn', who: 'you' }];
  if (/^after this (?:main )?phase, there is an additional combat phase(?: followed by an additional main phase)?$/.test(v)) return [{ op: 'combat', main: /main phase$/.test(v) || undefined }];
  if (/^there is an additional combat phase after this phase$/.test(v)) return [{ op: 'combat' }];
  if ((m = v.match(new RegExp(`^adapt ${N}$`)))) return [{ op: 'if', c: { c: 'hasCounter' }, not: true, do: [{ op: 'ctr', o: { k: 'self' }, kind: '+1/+1', n: num(m[1]) }] }];
  if ((m = v.match(new RegExp(`^monstrosity ${AM}$`)))) return [{ op: 'if', c: { c: 'monstrous' }, not: true, do: [{ op: 'ctr', o: { k: 'self' }, kind: '+1/+1', n: amt(m[1])! }, { op: 'monstrous' }] }];
  if ((m = v.match(/^choose (?:a|another) (creature type|color)(?: other than (\w+))?$/))) return [{ op: 'choose', what: m[1] === 'color' ? 'color' : 'type', not: m[2]?.toLowerCase() }];
  if (/^choose (?:an opponent|a player)(?: at random)?$/.test(v)) { c.that = 'opps'; return [{ op: 'choose', what: 'player' }]; }
  if ((m = v.match(/^choose (target .+?|up to .+? target .+?) and (target .+)$/))) { const a = obj(m[1], c), b = a && !a.rest ? obj(m[2], c) : null; return b && !b.rest ? [] : null; }
  if ((m = v.match(/^choose ((?:up to \w+ |any number of |\w+ or \w+ |another )?target .+)$/))) { const p = who(m[1], c); if (p) return p.rest ? null : []; const o = obj(m[1], c); return o && !o.rest ? [] : null; }

  // Cards being looked at.
  if ((m = v.match(new RegExp(`^(?:look at|reveal) the top (?:${AM} )?cards? of (your|target player['’]s|target opponent['’]s|that player['’]s|each player['’]s) library(?:, where X is (.+))?$`)))) { const x = m[3] ? valueOf(m[3]) : null; if (m[3] && x === null) return null; let w: Who | undefined; if (/^target/.test(m[2])) { c.targets.push({ what: 'player', who: /opponent/.test(m[2]) ? 'opp' : 'any', min: 1, max: 1 }); w = c.that = { t: c.targets.length - 1 }; } else if (/^that/.test(m[2])) w = c.that; else if (/^each/.test(m[2])) return null; c.it = setSel; return [{ op: 'peek', n: x ?? amt(m[1] ?? 'a')!, who: w }]; }
  if ((m = v.match(/^(?:look at|reveal) (?:a number of cards|cards) from the top of your library equal to (.+)$/))) { const a = valueOf(m[1]); c.it = setSel; return a === null ? null : [{ op: 'peek', n: a }]; }
  if ((m = v.match(/^(?:look at|reveal) (target opponent|target player|that player)['’]s hand$/))) { let w: Who = c.that; if (/^target/.test(m[1])) { c.targets.push({ what: 'player', who: /opponent/.test(m[1]) ? 'opp' : 'any', min: 1, max: 1 }); w = c.that = { t: c.targets.length - 1 }; } return [{ op: 'seehand', who: w }]; }
  if (/^reveal (?:it|them|that card|those cards|your hand|~|the exiled card)$/.test(v)) return [];
  if ((m = v.match(new RegExp(`^(reveal|exile) cards from the top of your library until you (?:reveal|exile) (?:${N}) (.+)$`)))) { const n = noun(m[3]); if (!n || n.rest) return null; c.it = { k: 'it' }; return [{ op: 'dig', f: n.f, n: num(m[2]), ex: m[1] === 'exile' || undefined }]; }
  if ((m = v.match(new RegExp(`^(?:reveal )?(?:up to |any number of )?(?:${AM} |the )?(.+?)(?: from among (?:them|those cards|the revealed cards|the milled cards|the exiled cards|the cards (?:revealed|milled|exiled)(?: this way)?|cards (?:revealed|milled) this way)|of (?:them|those cards)| revealed this way| exiled this way| milled this way)(?:,? (?:and )?(?:put (?:it|them|that card|those cards) )?(.+))?$`)))) { void 0; }
  { const t = taking(v, c); if (t) return t; }
  if ((m = v.match(/^(?:then )?put the (?:rest|other|others|remaining cards)(?: of (?:them|the cards|those cards))?(?: revealed this way| exiled this way)? (.+)$/))) { const d = dest(m[1]); return d ? [{ op: 'rest', dest: d.d }] : null; }
  if ((m = v.match(new RegExp(`^exile the top (?:${AM} )?cards? of (your|target player['’]s|target opponent['’]s|that player['’]s|each opponent['’]s|each player['’]s) library( face down)?(?:, where X is (.+))?$`)))) { const x = m[4] ? valueOf(m[4]) : null; if (m[4] && x === null) return null; let w: Who | undefined; if (/^target/.test(m[2])) { c.targets.push({ what: 'player', who: /opponent/.test(m[2]) ? 'opp' : 'any', min: 1, max: 1 }); w = c.that = { t: c.targets.length - 1 }; } else if (/^that/.test(m[2])) w = c.that; else if (/^each opp/.test(m[2])) w = 'opps'; else if (/^each/.test(m[2])) w = 'all'; c.it = setSel; return [{ op: 'exiletop', n: x ?? amt(m[1] ?? 'a')!, who: w, down: !!m[3] || undefined }]; }
  if ((m = v.match(/^exile cards from the top of your library equal to (.+)$/))) { const a = valueOf(m[1]); c.it = setSel; return a === null ? null : [{ op: 'exiletop', n: a }]; }

  // Library searches
  { const t = searching(v); if (t) { c.it = { k: 'it' }; return t; } }

  // Spells
  if ((m = v.match(/^copy target (.+?)(?:, except (.+))?$/))) { const n = noun(m[1]), x = m[2] ? exceptions(m[2].replace(/ if the spell is legendary$/, '')) : undefined; if (x === null) return null; if (!n || n.kind !== 'spell' || n.rest) return null; c.targets.push({ what: 'spell', f: { ...n.f, ctrl: n.f.ctrl ?? 'notyou' }, min: 1, max: 1 }); if (n.f.ctrl !== 'you') c.targets[c.targets.length - 1].f!.ctrl = undefined; c.it = { k: 'target', i: c.targets.length - 1 }; return [{ op: 'copyspell', o: c.it, mods: x }]; }
  if ((m = v.match(/^copy (?:it|that spell|this spell|~)(?: (?:for each (.+)|(twice|\w+ times)))?$/))) { const a = m[1] ? countOf(m[1].replace(/^time you['’]ve/, 'time you’ve')) : m[2] ? (m[2] === 'twice' ? 2 : num(m[2].split(' ')[0])) : undefined; if (a === null || (typeof a === 'number' && isNaN(a))) return null; return [{ op: 'copyspell', o: /this spell|~/.test(v) ? { k: 'self' } : c.it, n: a }]; }

  // Graveyard
  if ((m = v.match(/^return (an?|two|three) (.+? cards?|cards?) at random from your graveyard to (your hand|the battlefield)( tapped)?$/))) { const n = noun(m[2]); if (!n || n.rest) return null; c.it = { k: 'it' }; return [{ op: 'gy', o: { k: 'pick', f: n.f, n: num(m[1]), zone: 'gy', rand: true }, dest: /hand/.test(m[3]) ? 'hand' : 'bf', tapped: !!m[4] || undefined, mine: true }]; }
  if ((m = v.match(/^return (.+?) (to your hand|to the battlefield|onto the battlefield|to (?:its|their) owners?['’]s? hands?|to hand)( tapped)?( and attacking)?(?: under (your|(?:its|their) owners?['’]s?) control)?( tapped)?(?: attached to (.+?))?(?: with (an?|two|three|\d+) (?:additional )?(\S+) counters? on (?:it|them))?$/))) {
    const save = c.targets.length, hand = /hand/.test(m[2]);
    if (/^~(?: from your graveyard)?$/.test(m[1])) { if (hand) return [{ op: /from your/.test(m[1]) || !c.perm ? 'gy' : 'bounce', o: { k: 'self' }, dest: 'hand' } as Eff]; const at = m[7] ? obj(m[7], c) : null; if (m[7] && (!at || at.rest)) return null; return [{ op: 'gy', o: { k: 'self' }, dest: 'bf', tapped: !!m[3] || !!m[6] || undefined }, ...(at ? [{ op: 'attach', o: at.o, what: { k: 'self' } } as Eff] : []), ...(m[8] ? [{ op: 'ctr', o: { k: 'self' }, kind: m[9], n: num(m[8]) } as Eff] : [])]; }
    const both = m[1].match(/^(target .+?|up to one target .+?) and (target .+|up to .+)$/);
    if (both && hand) { const a = obj(both[1], c), b = a && !a.rest ? obj(both[2], c) : null; if (a && b && !b.rest) return [a, b].map(x => ({ op: c.targets[(x.o as { i: number }).i].what === 'gy' ? 'gy' : 'bounce', o: x.o, dest: 'hand' } as Eff)); c.targets.length = save; return null; }
    const o = obj(m[1].replace(/ card from your graveyard$/, ' card from your graveyard'), c);
    if (!o || o.rest) { c.targets.length = save; return null; }
    const t = o.o.k === 'target' ? c.targets[o.o.i] : undefined, fromGy = t?.what === 'gy' || ((o.o.k === 'pick' || o.o.k === 'all') && /gy/.test(o.o.zone ?? ''));
    if (fromGy || o.o.k === 'it' || o.o.k === 'set' || o.o.k === 'linked') { if (!fromGy && hand) return [{ op: 'put', o: o.o, dest: 'hand' }]; const mine = !/^(?:its|their)/.test(m[5] ?? ''); return [{ op: 'gy', o: o.o, dest: hand ? 'hand' : 'bf', tapped: !!m[3] || !!m[6] || undefined, attacking: !!m[4] || undefined, mine: mine || undefined }, ...(m[8] ? [{ op: 'ctr', o: { k: 'it' }, kind: m[9], n: num(m[8]) } as Eff] : [])]; }
    return hand && !m[4] ? [{ op: 'bounce', o: o.o }] : null;
  }
  if ((m = v.match(/^put (.+? from (?:a|an opponent['’]s|your|that player['’]s|target opponent['’]s) graveyard) onto the battlefield( tapped)?(?: under your control)?(?: with an? (\S+) counter on it)?$/))) { const o = obj(m[1], c); if (!o || o.rest) return null; return [{ op: 'gy', o: o.o, dest: 'bf', mine: true, tapped: !!m[2] || undefined }, ...(m[3] ? [{ op: 'ctr', o: { k: 'it' }, kind: m[3], n: 1 } as Eff] : [])]; }
  if ((m = v.match(/^put (.+? from (?:a|your|an opponent['’]s|a single) graveyard) (on .+|into your hand|into (?:its|their) owner['’]s hand)$/))) { const d = dest(m[2]), o = d && obj(m[1], c); return o && !o.rest ? [{ op: 'put', o: o.o, dest: d!.d }] : null; }
  if (/^(?:exert|harness) ~$/.test(v)) return /exert/.test(v) ? [{ op: 'exert' }] : [{ op: 'monstrous' }];
  if (/^exile (?:~|this card) from (?:your|the) graveyard$/.test(v)) return [{ op: 'exile', o: { k: 'self' } }];
  if ((m = v.match(/^exile (.+?),? (?:, )?then return (?:it|that card|them|those cards) to the battlefield( tapped)? under (its owner['’]s|their owners?['’]s?|your) control( tapped)?$/))) { const o = obj(m[1].replace(/,$/, ''), c); return o && !o.rest ? [{ op: 'blink', o: o.o, mine: m[3] === 'your' || undefined, tapped: !!m[2] || !!m[4] || undefined }] : null; }

  // Permanents
  if ((m = v.match(/^(destroy|exile|tap|untap|sacrifice|goad|detain|suspect) (.+)$/))) {
    if (m[1] === 'sacrifice') { if (!/^(~|it|them|the tokens?|that (creature|token|permanent|land|artifact)|those (creatures|tokens|permanents)|the creature)$/.test(m[2])) return null; const o = obj(m[2], c)!; return [{ op: 'sac', o: o.o }]; }
    const both = m[2].match(/^((?:up to \w+ )?(?:another |other )?target .+?|~|all .+?|each .+?),? and ((?:up to \w+ )?(?:other |another )?target .+|all .+|each .+|~|it)$/);
    if (both) { const k = c.targets.length, a = obj(both[1], c), b = a && !a.rest ? obj(both[2], c) : null; if (a && b && !b.rest) return [{ op: m[1] as 'tap', o: a.o }, { op: m[1] as 'tap', o: b.o }]; c.targets.length = k; }
    const o = obj(/^(?:creatures|lands|artifacts|other)/.test(m[2]) ? 'all ' + m[2] : m[2], c); if (!o) return null;
    const op = m[1] as 'destroy' | 'exile';
    if (op === 'exile' && /^until ~ leaves the battlefield$/.test(o.rest)) return [{ op: 'exile', o: o.o, until: true }];
    if (op === 'exile' && (m = o.rest.match(/^with (?:(an?|\w+)) (\S+) counters? on (?:it|them)$/)) && amt(m[1]) !== null) return [{ op: 'exile', o: o.o, n: amt(m[1])!, kind: m[2] }];
    if (op === 'exile' && /^face down$/.test(o.rest)) return [{ op: 'exile', o: o.o }];
    if (op === 'exile' && /^face up$/.test(o.rest)) return [{ op: 'exile', o: o.o }];
    if (o.rest) return null;
    return [{ op, o: o.o }];
  }
  if ((m = v.match(/^gain control of (.+?)(?: (until end of turn|for as long as (?:you control ~|~ remains (?:on the battlefield|tapped)|~ remains tapped)))?$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'control', o: o.o, eot: m[2] === 'until end of turn' || undefined, src: (!!m[2] && m[2] !== 'until end of turn') || undefined }] : null; }
  if ((m = v.match(/^exchange control of (two target .+)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'exchange', a: o.o, b: o.o }] : null; }
  if ((m = v.match(/^exchange control of (.+?) and (.+)$/))) { const a = obj(m[1], c), b = a && !a.rest ? obj(m[2], c) : null; return a && b && !b.rest ? [{ op: 'exchange', a: a.o, b: b.o }] : null; }
  if ((m = v.match(/^put ((?:an?|two|three|four|\d+) \S+(?: strike)? counters?)(?:,| and)((?: .+? counters?,?)*?)(?: and)? ((?:an?|two|three|four|\d+) \S+(?: strike)? counters?) on (.+)$/))) { const o = obj(m[4], c); if (o && !o.rest) { const ks = [m[1], ...m[2].split(/,? and |, /).map(x => x.trim()).filter(Boolean), m[3]].map(x => x.match(/^(\S+) (.+?) counters?$/)); if (ks.every(Boolean)) return ks.map(k => ({ op: 'ctr', o: o.o, kind: k![2], n: num(k![1]) } as Eff)); } }
  if ((m = v.match(/^put (?:a number of |an additional )?(?:(.+?) )?(\+1\/\+1|-1\/-1|-0\/-1|\+1\/\+0|[a-z]+(?: strike)?) counters? on (.+)$/)) && !/^(?:its|those|the|that)$/.test(m[2]) && (m[1] ? amt(m[1]) !== null : /^put (?:a number|an additional)/.test(v))) {
    if (/^(finality|level|poison|energy|rad|experience)$/.test(m[2]) && m[2] !== 'finality') return null;
    const n: Amount | null = m[1] ? amt(m[1]) : 1; if (n === null) return null;
    const q = m[3].match(/^(.+?) (equal to .+)$/), o = obj(q ? q[1] : m[3], c); if (!o) return null;
    const a = q ? (o.rest ? null : withTail(n, q[2])) : withTail(n, o.rest);
    return a === null ? null : [{ op: 'ctr', o: o.o, kind: m[2], n: a }];
  }
  if ((m = v.match(/^double the number of (\+1\/\+1 )?counters on (.+)$/))) { const o = obj(m[2], c); return o && !o.rest ? [{ op: 'dblctr', o: o.o, kind: m[1] ? '+1/+1' : '*' }] : null; }
  if ((m = v.match(new RegExp(`^remove (?:${AM}|all) (?:(\\S+) )?counters? from (.+)$`)))) { const o = obj(m[3], c); return o && !o.rest ? [{ op: 'rmctr', o: o.o, kind: m[2] ?? '*', n: m[1] ? amt(m[1])! : 'all' }] : null; }
  if ((m = v.match(new RegExp(`^move (?:${N}|any number of|all) (?:(\\S+) )?counters? from (.+?) onto (.+)$`)))) { const a = obj(m[3], c), b = a && !a.rest ? obj(m[4], c) : null; return a && b && !b.rest ? [{ op: 'movectr', from: a.o, to: b.o, kind: m[2] ?? '*', n: m[1] ? num(m[1]) : undefined }] : null; }
  if ((m = v.match(/^put (?:its|those|~['’]s|that creature['’]s) counters on (.+)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'movectr', from: { k: 'it' }, to: o.o }] : null; }
  if (/^put your commander into your hand from the command zone$/.test(v)) return [{ op: 'put', o: { k: 'all', f: { any: [{}], cmdr: true }, zone: 'cmd' }, dest: 'hand' }];
  if (/^put ~ from your hand onto the battlefield$/.test(v)) return [{ op: 'put', o: { k: 'self' }, dest: 'bf' }];
  if ((m = v.match(/^put (it|them|that card|those cards|that creature|~|target .+?|the exiled cards?|the revealed cards?|up to .+? target .+?|one of (?:them|those cards)|all .+?|each .+?) ((?:onto|into|on|back|to) .+?)(?: with (an?|two|three|\d+) (?:additional )?(\S+) counters? on it)?$/)) && !/ counters? on /.test(m[2])) { if (/their (?:owner['’]s )?choice/.test(m[2])) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'totop', o: o.o, topOrBottom: true }] : null; } const third = /^into (?:its owner['’]s|your) library (second|third) from the top$/.test(m[2]); const d = third ? { d: 'top' as Dest } : dest(m[2]); if (!d) return null; const o = obj(m[1], c); if (!o || o.rest) return null; const t = o.o.k === 'target' ? c.targets[o.o.i] : undefined; if ((t?.what === 'obj' || (o.o.k === 'all' && !o.o.zone)) && (d.d === 'top' || d.d === 'bottom')) return [{ op: d.d === 'top' ? 'totop' : 'tobottom', o: o.o }]; return [{ op: 'put', o: o.o, dest: d.d, tapped: d.tapped, plus: m[3] ? { kind: m[4], n: num(m[3]) } : undefined }]; }
  if (/^attach it to that creature$/.test(v) && c.it.k === 'it') return [{ op: 'attach', o: c.it }];
  if ((m = v.match(/^attach (~|it|them|that Equipment|target Equipment you control|target Aura .+?|that Aura) to (.+)$/))) { const a = m[1] === '~' ? { o: { k: 'self' } as Sel, rest: '' } : obj(m[1], c), it = c.it, b = a && !a.rest ? obj(m[2], c) : null; return a && b && !b.rest ? [{ op: 'attach', o: m[2] === 'it' ? it : b.o, what: a.o.k === 'self' ? undefined : a.o }] : null; }
  if ((m = v.match(/^switch (.+?)['’]s power and toughness until end of turn$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'switch', o: o.o }] : null; }
  if ((m = v.match(/^remove (.+?) from combat$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'uncombat', o: o.o }] : null; }
  if ((m = v.match(/^double (.+?)['’]s power(?: and toughness)? until end of turn$/)) || (m = v.match(/^double the power(?: and toughness)? of (.+?) until end of turn$/))) { const o = obj(m[1], c); if (!o || o.rest) return null; const both = /and toughness/.test(v); return [{ op: 'foreach', o: o.o, do: [{ op: 'pump', o: { k: 'it' }, p: { k: 'stat', s: 'power', of: { k: 'it' } }, t: both ? { k: 'stat', s: 'toughness', of: { k: 'it' } } : 0, kw: [] }] }]; }
  if ((m = v.match(/^your life total becomes (.+)$/))) { const a = valueOf(m[1]); return a === null ? null : [{ op: 'setlife', n: a, who: 'you' }]; }
  if (/^all creatures able to block (?:it|that creature|~|target creature)(?: this turn| this combat)? do so$/.test(v)) { const o = /target/.test(v) ? obj('target creature', c)!.o : /~/.test(v) ? { k: 'self' } as Sel : c.it; return [{ op: 'pump', o, p: 0, t: 0, kw: ['lure'] }]; }
  if ((m = v.match(/^all creatures able to block (target creature.*?) this turn do so$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'pump', o: o.o, p: 0, t: 0, kw: ['lure'] }] : null; }
  if (/^it can['’]t be regenerated$|^they can['’]t be regenerated$/.test(v)) return [];

  // "<object> gets/gains/can't…"
  if (/^(?:other |attacking |blocking |nontoken |nonland |tapped |untapped |face-down |legendary |token |modified |enchanted |equipped )*(?:creatures?|permanents?|lands?|artifacts?|enchantments?|tokens?|[A-Z][\w’'-]+s|[A-Z][\w’'-]+ (?:creatures|tokens)|(?:white|blue|black|red|green|colorless|multicolored) creatures|commanders?)\b/.test(v) && !/^(?:enchanted|equipped) (?:creature|permanent|land|artifact)\b(?!s)/.test(v)) {
    const n = noun(v);
    if (n && n.kind === 'perm' && !n.gy && n.rest) { c.it = { k: 'all', f: n.f }; return change(c.it, n.rest, true); }
    return null;
  }
  const o = obj(v, c);
  if (o && o.rest) {
    let r = o.rest.replace(/^(?:each|both) /, '');
    if ((m = r.match(/^(gets? .+|gains? .+)$/)) || r) { const p = change(o.o, r, o.o.k === 'all'); if (p) return p; }
    if (/^gains? flashback until end of turn$/.test(r) && o.o.k === 'target' && c.targets[o.o.i].what === 'gy') return [{ op: 'pump', o: o.o, p: 0, t: 0, kw: ['flashback'] }];
    if (/^gains? protection from the color of your choice until end of turn$/.test(r)) return [{ op: 'protect', o: o.o }];
    if (/^gains? protection from (?:colorless or from )?the color of your choice until end of turn$/.test(r)) return [{ op: 'protect', o: o.o }];
    if (/^gains? your choice of /.test(r)) { const q = r.match(/^gains? your choice of (.+) until end of turn$/), ks = q?.[1].split(/, or |, | or /).map(x => x.trim()); if (ks && ks.every(k => KWSET.has(k) && RUNS.has(k))) return [{ op: 'foreach', o: o.o, do: [{ op: 'modal', min: 1, max: 1, labels: ks.map(k => k[0].toUpperCase() + k.slice(1)), list: ks.map(k => ({ targets: [], do: [{ op: 'pump', o: { k: 'it' }, p: 0, t: 0, kw: [k] } as Eff] })) }] }]; }
    if (/^can['’]t block this turn$/.test(r)) return [{ op: 'noblock', o: o.o }];
    if (/^can['’]t be blocked this turn$/.test(r)) return [{ op: 'pump', o: o.o, p: 0, t: 0, kw: ['unblockable'] }];
    if (/^(?:doesn['’]t|don['’]t) untap during (its controller['’]s|their controllers?['’]s?|your) next untap steps?$/.test(r)) return [{ op: 'stun', o: o.o }];
    if (/^(?:doesn['’]t|don['’]t) untap during (?:its controller['’]s|their controllers?['’]s?) untap steps? for as long as ~ remains tapped$/.test(r)) return [{ op: 'pump', o: o.o, p: 0, t: 0, kw: ['stays'], until: 'tapped' }];
    if (/^(?:doesn['’]t|don['’]t) untap during (?:its controller['’]s|their controllers?['’]s?) untap steps? for as long as you control ~$/.test(r)) return [{ op: 'pump', o: o.o, p: 0, t: 0, kw: ['stays'], until: 'src' }];
    if (/^explores?$/.test(r)) return [{ op: 'explore', ...(o.o.k === 'target' ? {} : {}) }];
    if (/^phases? out$/.test(r)) return [{ op: 'phase', o: o.o }];
    if ((m = r.match(new RegExp(`^connives?(?: ${AM})?$`)))) return [{ op: 'connive', o: o.o, n: m[1] ? amt(m[1])! : 1 }];
    if ((m = r.match(new RegExp(`^endures? ${AM}$`)))) return [{ op: 'endure', o: o.o, n: amt(m[1])! }];
    if (/^(?:is|becomes) suspected$/.test(r)) return [{ op: 'suspect', o: o.o }];
    if (/^assigns no combat damage this turn$/.test(r)) return [{ op: 'prevent', n: 'all', o: o.o, by: true, combat: true }];
    if ((m = r.match(/^blocks (~|it|target .+?|that creature) this turn if able$/))) { const a = obj(m[1], c); return a && !a.rest ? [{ op: 'block', o: o.o, a: a.o }] : null; }
    if ((m = r.match(/^becomes? a copy of (.+?)(?:,? except (.+?))?( until end of turn)?$/))) { const b = obj(m[1].replace(/ until end of turn$/, ''), c); if (!b || b.rest) return null; const x = m[2] ? exceptions(m[2]) : undefined; if (m[2] && !x) return null; return [{ op: 'clone', f: { any: [{}] }, o: b.o, mods: x ?? undefined, until: /until end of turn/.test(r) ? 'eot' : undefined, on: o.o.k === 'self' ? undefined : o.o }]; }
    if (/^becomes? the basic land type of your choice until end of turn$/.test(r)) return [{ op: 'foreach', o: o.o, do: [{ op: 'modal', min: 1, max: 1, labels: Object.keys(LANDS).map(x => x[0].toUpperCase() + x.slice(1)), list: Object.keys(LANDS).map(x => ({ targets: [], do: [{ op: 'pump', o: { k: 'it' }, p: 0, t: 0, kw: [], mods: { subs: [x], onlySubs: true, lose: true, ab: [tapFor([LANDS[x]])] } } as Eff] })) }] }];
    if ((m = r.match(/^becomes? the (color|creature type|basic land type) of your choice until end of turn$/))) return m[1] === 'color' ? [{ op: 'choose', what: 'color' }, { op: 'pump', o: o.o, p: 0, t: 0, kw: [], mods: { isChosen: 'color' } }] : m[1] === 'creature type' ? [{ op: 'choose', what: 'type' }, { op: 'pump', o: o.o, p: 0, t: 0, kw: [], mods: { isChosen: 'type', onlySubs: true } }] : null;
    if ((m = r.match(/^loses all abilities and becomes (.+?)$/))) return change(o.o, 'loses all abilities, becomes ' + m[1]);
    if ((m = r.match(/^deals? damage to itself equal to its power$/))) return [{ op: 'dmg', n: { k: 'stat', s: 'power', of: o.o }, o: o.o, src: o.o }];
    if ((m = r.match(/^deals? damage equal to its power to (.+)$/))) { const p2 = who(m[1], c); if (p2 && !p2.rest) return [{ op: 'dmg', n: { k: 'stat', s: 'power', of: o.o }, who: p2.w, src: o.o }]; const b = obj(m[1], c); return b && !b.rest ? [{ op: 'dmg', n: { k: 'stat', s: 'power', of: o.o }, o: b.o, src: o.o }] : null; }
  }
  return null;
}

/** Taking some of the cards being looked at. */
function taking(v: string, c: Ctx): Eff[] | null {
  const AMONG = "(?:from among (?:them|those cards|the revealed cards|the milled cards|the exiled cards|the cards (?:revealed|milled|exiled) this way|cards (?:revealed|milled|exiled) this way)|(?:revealed|milled|exiled) this way)";
  let m: RegExpMatchArray | null, rest: Dest | undefined;
  const cut = v.match(/^(.+?),? and (?:put )?(?:the (?:rest|other|others|other cards)|all other cards revealed this way) (.+)$/);
  if (cut) { const d = dest(cut[2]); if (!d) return null; rest = d.d; v = cut[1]; }
  const done = (f: Filter | undefined, n: Amount, up: boolean, d: { d: Dest; tapped?: boolean } | null, all = false): Eff[] | null => { if (!d) return null; c.it = { k: 'it' }; return [{ op: 'take', f, n, up: up || undefined, dest: d.d, tapped: d.tapped, all: all || undefined }, ...(rest ? [{ op: 'rest', dest: rest } as Eff] : [])]; };
  const filt = (s: string): { f: Filter; n: Amount; up: boolean; all: boolean } | null => {
    const q = s.match(new RegExp(`^(up to |any number of )?(?:${AM} |(all) )?(.+)$`)); if (!q) return null;
    const n = noun(q[4]); if (!n || n.rest || n.gy || n.zone) return null;
    if (!q[1] && !q[2] && !q[3]) return null;
    return { f: n.f, n: q[1] === 'any number of ' || q[3] ? 99 : amt(q[2] ?? 'a')!, up: !!q[1], all: !!q[3] };
  };
  if ((m = v.match(new RegExp(`^reveal (.+?) ${AMONG} and put (?:it|them|that card|those cards) (.+)$`)))) { const f = filt(m[1]); return f ? done(f.f, f.n, f.up, dest(m[2])) : null; }
  if ((m = v.match(new RegExp(`^(?:reveal )?put (.+?) ${AMONG} (.+)$`))) || (m = v.match(new RegExp(`^put (.+?) ${AMONG} (.+)$`)))) { const f = filt(m[1]); return f ? done(f.f, f.n, f.up, dest(m[2]), f.all) : null; }
  if ((m = v.match(new RegExp(`^put (up to )?(?:${AM}|any number) of (?:them|those cards|the cards) (.+)$`)))) return done(undefined, m[2] ? amt(m[2])! : 99, !!m[1] || !m[2], dest(m[3]));
  if ((m = v.match(new RegExp(`^exile (up to )?${AM} (.+? )?${AMONG}$`)))) { const n = m[3] ? noun(m[3]) : null; if (m[3] && (!n || n.rest)) return null; return done(n?.f, amt(m[2])!, !!m[1], { d: 'exile' }); }
  if (cut && (m = v.match(/^put (it|that card|them) (.+)$/)) && c.it.k !== 'set') { const d = dest(m[2]); return d ? [{ op: 'put', o: c.it.k === 'it' ? { k: 'it' } : c.it, dest: d.d, tapped: d.tapped }, { op: 'rest', dest: rest! }] : null; }
  return null;
}
/** "Search your library for…", in its many arrangements. */
function searching(v: string): Eff[] | null {
  let m = v.match(/^search your library(?: and\/or graveyard| and graveyard)? for (.+)$/); if (!m) return null;
  let r = m[1], shuffled = false; const alike2 = / that share a land type/.test(r); if (alike2) { const d = searching(v.replace(/ that share a land type/, '')); return d?.length === 1 && d[0].op === 'search' ? [{ ...d[0], same: true }] : null; }
  if (/,? (?:and |then |and then )?shuffle(?: your library)?$/.test(r)) { shuffled = true; r = r.replace(/,? (?:and |then |and then )?shuffle(?: your library)?$/, ''); }
  if ((m = r.match(/^(.+?),? (?:and )?(?:reveal (?:it|them|that card|those cards),? ?)?(?:then |and )*shuffle(?: your library)? and put (?:it|that card|the card|them) (on top|onto the battlefield.*|into your hand)$/))) { const f = want(m[1]); return f ? [{ op: 'search', ...f, dest: m[2] === 'on top' ? 'top' : /hand/.test(m[2]) ? 'hand' : 'bf', tapped: /tapped/.test(m[2]) || undefined }] : null; }
  if ((m = r.match(/^(.+?),? (?:reveal (?:it|them|that card|those cards),? )?(?:and )?put one (?:of them )?onto the battlefield( tapped)? and the other into your hand$/)) || (m = r.match(/^(.+?),? reveal those cards, put one onto the battlefield( tapped)? and the other into your hand$/))) { const f = want(m[1]); return f ? [{ op: 'search', ...f, dest: 'hand', also: { dest: 'bf', tapped: !!m[2] || undefined } }] : null; }
  if ((m = r.match(/^(.+?),? (?:reveal (?:it|them|that card|those cards),? ?)?(?:and )?put (?:it|them|that card|those cards) (onto the battlefield( tapped)?|into your hand|into your graveyard)(?: attached to (~|enchanted creature|target creature you control))?$/))) { if (m[4] && m[4] !== '~') return null; const f = want(m[1]); return f ? [{ op: 'search', ...f, dest: m[2][0] === 'o' ? 'bf' : /hand/.test(m[2]) ? 'hand' : 'gy', tapped: !!m[3] || undefined, attach: !!m[4] || undefined }] : null; }
  if ((m = r.match(/^(.+?),? (?:and )?exile (?:it|them)(?: face down)?$/))) { const f = want(m[1]); return f ? [{ op: 'search', ...f, dest: 'exile' }] : null; }
  void shuffled;
  return null;
}
function want(s: string): { f: Filter; n: number } | null {
  const m = s.match(new RegExp(`^(up to |any number of )?(?:${AM} )?(.+)$`)); if (!m) return null;
  if (/with different names|that share|with total|equal to X/.test(m[3])) return null;
  const n = noun(m[3].replace(/ and\/or (?:an? )?/g, ' or ').replace(/,? or an? /g, ' or ')); if (!n || n.rest || n.gy || n.zone) return null;
  const k = m[1] === 'any number of ' ? 99 : num(m[2] ?? 'a'); return isNaN(k) ? null : { f: n.f, n: k };
}

const VERBS = /^(draw|discard|gain|lose|create|put|destroy|exile|return|deal|tap|untap|mill|scry|surveil|sacrifice|search|shuffle|target|each|you|it|that|those|~|they|up to|investigate|proliferate|counter|add|attach|its|all|goad|populate|defending|reveal|look|choose|copy|take|remove|amass|manifest|cloak|discover|learn|the Ring|regenerate|prevent|creatures|other|enchanted|equipped|another|move|double|switch|gain|get|have|become|then|at the|transform|incubate|blight|earthbend|connive|support|bolster|detain|suspect|venture|fight|an opponent|any|play|cast|recruit|airbend|your life|if)\b/;
const THIRD = /^(draws|discards|gains|loses|creates|mills|sacrifices|gets|puts|deals|fights|can['’]t|doesn['’]t|explores|connives|becomes|has|shuffles|reveals|searches|exiles|returns|is|attacks|blocks|untaps|phases|chooses|adds)\b/;
const LAST = (l: Eff[]) => l[l.length - 1], COUNTS = /^(?:an?|two|three|four|X|\d+) \S+ counters? on /;

/** Splits text into sentences, leaving quoted abilities whole. */
function sentences(s: string): string[] {
  const out: string[] = []; let q = false, at = 0;
  for (let i = 0; i < s.length; i++) { if (s[i] === '"') q = !q; if ((s[i] === '.' || (s[i] === '"' && !q && s[i - 1] === '.')) && !q && /^ [A-Z~]/.test(s.slice(i + 1, i + 3))) { out.push(s.slice(at, i + 1)); at = i + 2; } }
  out.push(s.slice(at)); return out.map(x => x.trim()).filter(Boolean);
}
/** Whole passages that only make sense together. */
function passage(s: string, c: Ctx): Eff[] | null {
  let m: RegExpMatchArray | null;
  const S = s.replace(/\.$/, '');
  if ((m = S.match(/^(?:[Tt]arget (player|opponent) reveals (?:their|his or her) hand|[Ll]ook at target (player|opponent)['’]s hand|([Tt]hat player) reveals their hand|[Ee]ach (opponent) reveals their hand)[.,]? (?:and )?(?:[Yy]ou (may )?choose|[Yy]ou choose) (?:an?|(two|one)) (.+?)(?: from it| from among them| revealed this way)?( with mana value \d+ or (?:greater|less))?(\. (?:That player|If you do, that player|They|If you do, they) discards? (?:that card|those cards)|(?:\.(?: If you do,)?| and) [Ee]xile (?:that card|it)( until ~ leaves the battlefield)?)$/))) {
    const n = noun(m[7] + (m[8] ?? '')); if (!n || n.rest || n.kind !== 'card') return null;
    if (!m[3] && !m[4]) { c.targets.push({ what: 'player', who: (m[1] ?? m[2]) === 'opponent' ? 'opp' : 'any', min: 1, max: 1 }); c.that = { t: c.targets.length - 1 }; } else if (m[4]) c.that = 'opps';
    return [{ op: 'seize', f: n.f, who: c.that, exile: /xile/.test(m[9]) || undefined, n: m[6] === 'two' ? 2 : undefined, until: !!m[10] || undefined }];
  }
  if ((m = S.match(/^[Ff]lip a coin\. If you win(?: the flip)?, (.+?)(?:\. If you lose(?: the flip)?, (.+))?$/)) || (m = S.match(/^[Ff]lip a coin\. If it comes up heads, (.+?)(?:\. If it comes up tails, (.+))?$/))) { const it = c.it, w = effects(m[1], c); c.it = it; const l = w && m[2] ? effects(m[2], c) : []; return w && l ? [{ op: 'flip', win: w, lose: l }] : null; }
  if ((m = S.match(/^[Ff]lip a coin\. If you lose(?: the flip)?, (.+)$/))) { const l = effects(m[1], c); return l ? [{ op: 'flip', win: [], lose: l }] : null; }
  if ((m = S.match(/^[Cc]lash with an opponent(?:, then (.+?))?\. If you win, (.+)$/))) { const a = m[1] ? effects(m[1], c) : [], w = effects(m[2], c); return w && a ? [...a, { op: 'clash', win: w }] : null; }
  if ((m = S.match(/^(.+?)(?:, then)? clash with an opponent\. If you win, (.+)$/))) { const a = effects(m[1].replace(/,$/, ''), c), w = a && effects(m[2], c); return w ? [...a!, { op: 'clash', win: w }] : null; }
  if ((m = S.match(/^[Rr]oll a d(\d+)\.?\u0002(.+)$/))) { const tb: { lo: number; hi: number; do: Eff[] }[] = []; for (const row of m[2].split('\u0002')) { const q = row.match(/^(\d+)(?:[—-](\d+)|(\+))? \| (.+)$/); if (!q) return null; const d = effects(q[4], c); if (!d) return null; tb.push({ lo: +q[1], hi: q[3] ? 999 : +(q[2] ?? q[1]), do: d }); } return [{ op: 'roll', sides: +m[1], table: tb }]; }
  if ((m = S.match(/^(?:[Ee]xile (target .+?)\. |[Cc]hoose (target .+?)\. )?[Cc]opy (?:it|that card|the exiled card|the card)(?:\. You|, then you) may cast the copy without paying its mana cost$/))) { const pre: Eff[] = []; if (m[1] || m[2]) { const o = obj((m[1] ?? m[2])!, c); if (!o || o.rest) return null; if (m[1]) pre.push({ op: 'exile', o: o.o }); } return [...pre, { op: 'castcopy', o: m[1] ? { k: 'it' } : c.it }]; }
  if ((m = S.match(/^(.*?)([Cc]ounter target .+?)\. If (?:that spell|it|a spell) is countered this way, (exile it instead of putting it into its owner['’]s graveyard|put it on (?:the )?(top|bottom) of its owner['’]s library instead of into that player['’]s graveyard|put it into its owner['’]s hand instead of into that player['’]s graveyard)(?:\. (.+))?$/))) { const pre = m[1] ? effects(m[1], c) : [], d = pre && clause(m[2], c); if (!d) return null; const k = d.find(e => e.op === 'counter'); if (k?.op !== 'counter') return null; k.to = /^exile/.test(m[3]) ? 'exile' : m[4] === 'top' ? 'top' : m[4] === 'bottom' ? 'bottom' : 'hand'; const post = m[5] ? effects(m[5], c) : []; return post ? [...pre!, ...d, ...post] : null; }
  if ((m = S.match(/^([Cc]ounter target .+?)\. Its controller may draw (a card|up to (?:two|three) cards) at the beginning of the next turn['’]s upkeep$/))) { const d = effects(m[1], c), n = /a card/.test(m[2]) ? 1 : /two/.test(m[2]) ? 2 : 3; return d ? [...d, { op: 'as', who: 'ctrl', do: [{ op: 'later', at: 'upkeep', do: [{ op: 'may', do: [{ op: 'draw', n, who: 'you' }] }] }] }] : null; }
  if (/^Until your next turn, your life total can['’]t change and you gain protection from everything$/.test(S)) return [{ op: 'shelter' }];
  if (/^you may draw two additional cards\. If you do, choose two cards in your hand drawn this turn\. For each of those cards, pay 4 life or put the card on top of your library$/i.test(S)) return [{ op: 'may', do: [{ op: 'draw', n: 2, who: 'you' }, { op: 'times', n: 2, do: [{ op: 'unlesspay', cost: { life: 4 }, who: 'you', do: [{ op: 'handto', n: 1, dest: 'top', f: { any: [{}], drawn: true } }] }] }] }];
  if (/^Each player exiles all creature cards from their graveyard, then sacrifices all creatures they control, then puts all cards they exiled this way onto the battlefield$/.test(S)) return [{ op: 'livingdeath' }];
  if ((m = S.match(/^[Rr]oll a d(\d+)\. You (.+?) equal to the result$/))) { const d = effects(`${m[2]} equal to the number of cards in your hand`, c); return d ? [{ op: 'roll', sides: +m[1], table: [] }, ...JSON.parse(JSON.stringify(d).replace(/\{"k":"hand","who":"you"\}/g, '"that"')) as Eff[]] : null; }
  if ((m = S.match(/^[Rr]epeat the following process (X|\w+) times\. (.+)$/)) && amt(m[1]) !== null) { const d = effects(m[2] + '.', c); return d ? [{ op: 'times', n: amt(m[1])!, do: d }] : null; }
  if ((m = S.match(/^([Rr]eveal|[Ll]ook at) the top (\w+) cards of your library(?:\. | and )(An opponent separates|[Ss]eparate|You separate) (?:those cards|them) into (?:two|a face-down pile and a face-up) piles?\. (?:An opponent chooses one of those piles\. |Put (one) pile )?(?:Put (that pile|the chosen pile|one pile) )?into your hand and the other into your graveyard$/)) && num(m[2])) { const mine = !/^An opp/.test(m[3]); return [{ op: 'peek', n: num(m[2]) }, { op: 'piles', split: mine ? 'you' : 'opp', pick: mine ? 'opp' : 'you', a: 'hand', b: 'gy' }]; }
  if ((m = S.match(/^[Ll]ook at the top X cards of your library, where X is (your devotion to \w+)\. Put up to one of them on top of your library and the rest on the bottom of your library in a random order\. If X is greater than or equal to the number of cards in your library, you win the game$/))) { const n = countOf(m[1]) ?? valueOf(m[1]); return n === null ? null : [{ op: 'peek', n }, { op: 'if', c: { c: 'cmp', a: n, op: '>=', b: { k: 'lib', who: 'you' } } as Cond, do: [{ op: 'win', who: 'you' }] }, { op: 'may', do: [{ op: 'take', f: { any: [{}] }, n: 1, dest: 'top' }] }, { op: 'rest', dest: 'bottom' }]; }
  if (/^[Ii]f (?:it|(?:that|the) creature) would leave the battlefield, exile it instead of putting it anywhere else$/.test(S)) return [{ op: 'pump', o: c.it, p: 0, t: 0, kw: ['exiled'], forever: true }];
  if ((m = S.match(/^[Cc]hoose new targets for (target (?:.+ )?spell)$/))) { const d = effects('Counter ' + m[1], c); return d?.length === 1 && d[0].op === 'counter' ? [{ op: 'retarget' }] : null; }
  if ((m = S.match(/^[Rr]eturn (target (?:.+ )?spell(?: you don['’]t control| an opponent controls)?(?: with .+?)?) to its owner['’]s hand$/)) && !/ (?:or|and)\b/.test(m[1].replace(/instant or sorcery/, ''))) { const d = effects('Counter ' + m[1], c); return d?.length === 1 && d[0].op === 'counter' ? [{ ...d[0], to: 'hand', soft: true }] : null; }
  if ((m = S.match(/^([Dd]raw .+?|[Ee]ach .+?) unless (that player|its controller|they) pays? \{X\}, where X is (.+)$/))) { const d = effects(m[1], c), x = valueOf(m[3]) ?? countOf(m[3]); return d && x !== null ? [{ op: 'unlesspay', x, who: m[2] === 'its controller' ? 'ctrl' : c.that, do: d }] : null; }
  if ((m = S.match(/^([Ee]ach opponent|[Tt]hat player) (.+?) unless (?:that player|they) (sacrifices? .+?) or (discards? .+?|pays? .+?)$/))) { const w: Who = /^e/i.test(m[1]) ? 'opps' : c.that, base = effects(`you ${VERB3[m[2].split(' ')[0]] ?? m[2].split(' ')[0]} ${m[2].split(' ').slice(1).join(' ')}`, new Ctx()), a = cost(`Sacrifice ${m[3].replace(/^sacrifices? /, '').replace(/ of their choice$/, '')}`), b = cost(`${m[4][0].toUpperCase()}${m[4].slice(1).replace(/^(\w+?)s /, '$1 ')}`); return base && a && b ? [{ op: 'as', who: w, do: [{ op: 'unlesspay', cost: a, who: 'you', do: [{ op: 'unlesspay', cost: b, who: 'you', do: base }] }] }] : null; }
  if (/^[Tt]he next spell you cast this turn can['’]t be countered$/.test(S)) return [{ op: 'watch', once: true, a: { k: 'trig', on: [{ e: 'cast', f: { any: [{}] }, who: 'you' }], text: S, targets: [], do: [{ op: 'pump', o: { k: 'it' }, p: 0, t: 0, kw: [], mods: { cant: ['countered'] } }] } }];
  if (/^[Uu]ntil end of turn, your life total can['’]t change, and permanents you control gain hexproof and indestructible$/.test(S)) { const d = effects('Permanents you control gain hexproof and indestructible until end of turn', c); return d ? [{ op: 'shelter', life: true }, ...d] : null; }
  if ((m = S.match(/^[Aa]t the beginning of your next upkeep, pay ((?:\{[^}]+\})+)\. If you don['’]t, (.+)$/))) { const d = effects(m[2], c); return d ? [{ op: 'later', at: 'myupkeep', do: [{ op: 'unlesspay', mana: m[1], who: 'you', do: d }] }] : null; }
  if (/^(?:[Yy]ou may )?copy the exiled card\. If you do, you may cast the copy without paying its mana cost$/.test(S)) return [{ op: 'castcopy', o: { k: 'linked' } }];
  if ((m = S.match(/^([Ee]ach (?:player|opponent)) sacrifices (.+?)\. Each (?:player|opponent) who can['’]t (.+)$/))) { const a = asYou('sacrifice ' + m[2], c, false), b = a && asYou(m[3].replace(/^(\w+)/, x => VERB3[x] ?? x), c, false); return a && b ? [{ op: 'as', who: /opponent/.test(m[1]) ? 'opps' : 'all', do: [...a, { op: 'if', c: { c: 'did' }, not: true, do: b }] }] : null; }
  if ((m = S.match(/^[Cc]hoose (two|up to two|three|any number of|up to three) (target creature cards in your graveyard)\. (.+?)\. If you do, return the chosen cards to the battlefield( tapped)?$/))) { const o = obj(`${m[1]} ${m[2].replace(' in ', ' from ')}`, c); const d = o && effects(m[3], c); return d ? [...d, { op: 'if', c: { c: 'did' }, do: [{ op: 'gy', o: o!.o, dest: 'bf', tapped: !!m[4] || undefined, mine: true }] }] : null; }
  if ((m = S.match(/^(.+?)\. Then if (?:it|~|that creature) has (\w+) or more (\S+) counters on it, (.+)$/))) { const a = effects(m[1], c), k = cond(`it has ${m[2]} or more ${m[3]} counters on it`), d = a && k && effects(m[4], c); return d ? [...a!, { op: 'if', c: k!, do: d }] : null; }
  return null;
}
/** Sentences that only restate the rules, or say what this game does anyway. */
const NOOP = /^(?:If (?:it|that card) doesn['’]t have suspend, it gains suspend|The flashback cost is equal to its mana cost|The flashback cost is equal to that card['’]s mana cost|You may choose new targets for (?:the|that|those|any of the) cop(?:y|ies)|If you search your library this way, shuffle|Then shuffle(?: your library)?|Then that player shuffles(?: their library)?|(?:It|They)['’](?:s|re) still (?:a )?lands?|You choose the new targets?|(?:It|They) can['’]t be regenerated|A creature destroyed this way can['’]t be regenerated|Creatures destroyed this way can['’]t be regenerated|Players can['’]t regenerate creatures this turn|Until end of turn, you don['’]t lose this mana as steps and phases end|This effect lasts indefinitely|You may look at (?:that|those|the exiled) cards?(?: .+)?|Then each player who searched their library this way shuffles|This mana lasts until end of combat|Players? (?:who|that) .+ this way shuffles?|You don['’]t lose this mana as steps and phases end|Damage can['’]t be prevented this turn|If you don['’]t put (?:a|the) card into your hand(?: this way)?, you may put it into your graveyard)\.?$/;

/** A run of text → effects. Backs out cleanly (targets included) when any part is unknown. */
export function effects(src: string, c: Ctx): Eff[] | null {
  const list = sentences(src.trim());
  if (list.length === 1) return compound(list[0], c);
  const snap = () => ({ t: [...c.targets], it: c.it, that: c.that });
  const back = (z: ReturnType<typeof snap>) => { c.targets = z.t; c.it = z.it; c.that = z.that; };
  const out: Eff[] = []; let group: Eff[] = [], base = c.targets.length;
  const z = snap();
  for (let i = 0; i < list.length;) {
    // The longest passage first, then sentence by sentence.
    let done = 0;
    for (let j = Math.min(list.length, i + 5); j > i + 1; j--) { const y = snap(), t = list.slice(i, j).join(' '), d = passage(t, c) ?? (j === i + 2 && /\btokens?\b/.test(list[i]) && /^(?:It has|They have|It gains|They gain|The tokens? ha(?:s|ve)) /.test(list[i + 1]) ? clause(t.replace(/\. The tokens? ha(?:s|ve) /, '. They have '), c) : null); if (d) { out.push(...d); group = d; base = y.t.length; done = j - i; break; } back(y); }
    if (done) { i += done; continue; }
    const s = list[i++].replace(/^Then /, '').replace(/([^"])\.$/, '$1').replace(/^(\w)/, x => x.toUpperCase());
    if (/^If (?:that|the) (?:spell|card|copied card) would be put into (?:your|a|its owner['’]s) graveyard(?: this turn)?, exile it instead\.?$/.test(s)) { const all: Eff[] = []; const dig = (l: Eff[]) => l.forEach(e => { all.push(e); if ('do' in e && Array.isArray(e.do)) dig(e.do); }); dig(out); const k = all.reverse().find(e => e.op === 'castnow' || e.op === 'playable' || e.op === 'freecast'); if (k?.op === 'castnow') { k.exile = true; continue; } back(z); return null; }
    if (/^If (?:it|(?:that|the) creature) would leave the battlefield, exile it instead of putting it anywhere else$/.test(s)) { out.push({ op: 'pump', o: c.it, p: 0, t: 0, kw: ['exiled'], forever: true }); continue; }
    if (NOOP.test(s) || NOOP.test(list[i - 1])) {
      if (/still (?:a )?lands?/.test(s)) for (const e of group) if (e.op === 'pump' && e.mods?.only) { e.mods.only = false; }
      if (/regenerated/.test(s)) for (const e of group) if (e.op === 'destroy') e.hard = true;
      if (/^Damage can/.test(s)) out.push({ op: 'noprevent' });
      if (/you may put it into your graveyard/.test(s)) out.push({ op: 'if', c: { c: 'did' }, not: true, do: [{ op: 'may', do: [{ op: 'put', o: { k: 'set' }, dest: 'gy' }] }] });
      continue;
    }
    const y = snap(); let m: RegExpMatchArray | null;
    const last = LAST(group);
    if ((m = s.match(/^(?:If|When) (?:you|they|that player|the player) (?:do|does)(?: this| so)?, (.+)$/i)) || (m = s.match(/^(?:If|When) (?:a|one or more) (?:cards? (?:is|was|are) discarded|creatures? (?:is|was) sacrificed|permanents? (?:is|was) sacrificed) this way, (.+)$/i))) {
      const reflexive = /^When/.test(s), sub = reflexive ? new Ctx(c.perm) : c; if (reflexive) { sub.it = c.it; sub.that = c.that; }
      const d = effects(m[1], sub); if (!d) { back(y); back(z); return null; }
      const then: Eff[] = reflexive && sub.targets.length ? [aimed(sub, d)] : d;
      if (last?.op === 'may') { if (last.cost) last.do.push(...then); else last.do.push({ op: 'if', c: { c: 'did' }, do: then }); } else out.push({ op: 'if', c: { c: 'did' }, do: then, ...(paidOff(last, s) ? { not: true } : {}) });
      continue;
    }
    if ((m = s.match(/^(?:If (?:you|they|that player|the player) (?:don['’]t|can['’]t|doesn['’]t)(?: do so)?|Otherwise), (.+)$/i)) || (m = s.match(/^(?:If (?:you|they) (?:didn['’]t) .+? this way), (.+)$/i))) {
      const d = effects(m[1], c); if (!d) { back(z); return null; }
      const find = (e?: Eff): Eff | undefined => (!e ? undefined : e.op === 'may' && e.do.length && LAST(e.do)?.op === 'if' && /^Otherwise/i.test(s) ? find(LAST(e.do)) : e);
      const t = find(last ?? LAST(out));
      if (t && (t.op === 'may' || t.op === 'if') && !t.else) t.else = d; else out.push({ op: 'if', c: { c: 'did' }, do: d, ...(paidOff(last, s) ? {} : { not: true }) });
      continue;
    }
    if ((m = s.match(/^If (.+?), (.+?) instead(?: of (.+?))?$/i)) || (m = s.match(/^If (.+?), instead (.+)$/i)) || (m = s.match(/^(.+?) instead if (.+)$/)) || (m = s.match(/^Instead, (.+?) if (.+)$/))) {
      // "Deals 3 damage. If it was kicked, it deals 5 damage instead."
      const flip = /^Instead,|instead if/.test(s) && !/^If /.test(s), k = cond(flip ? m[2] : m[1]), txt = (flip ? m[1] : m[2]).replace(/\.$/, ''); if (!k || !group.length) { back(z); return null; }
      let d: Eff[] | null = null, q: RegExpMatchArray | null;
      if ((q = txt.match(new RegExp(`^(?:~|it|this spell|that spell) deals ${AM} damage(?: to (?:that (?:creature|permanent|player)|it|each of them|each of those creatures|any target))?$`))) && group.some(e => e.op === 'dmg' || e.op === 'divide')) { d = clone(group); for (const e of d) if (e.op === 'dmg' || e.op === 'divide') { e.n = amt(q[1])!; break; } }
      else if ((q = txt.match(new RegExp(`^(?:that creature|it|those creatures|they|target creature|the creature) gets? ([+-])(\\d+|X)/([+-])(\\d+|X)( .+)?$`))) && group.some(e => e.op === 'pump')) { d = clone(group); const e = d.find(e => e.op === 'pump'); const nw = change({ k: 'it' }, txt.replace(/^(?:that creature|it|those creatures|they|target creature|the creature) /, '') + (/until end of turn/.test(txt) ? '' : ' until end of turn')); if (!nw || e?.op !== 'pump' || nw[0].op !== 'pump') { back(z); return null; } Object.assign(e, { ...nw[0], o: e.o }); }
      else if ((q = txt.match(new RegExp(`^(?:you )?create ${AM} (?:of those tokens|of those tokens|tokens)$`))) && group.some(e => e.op === 'token' || e.op === 'copy')) { d = clone(group); const e = d.find(e => e.op === 'token' || e.op === 'copy'); if (e && 'n' in e) (e as { n: Amount }).n = amt(q[1])!; }
      else if ((q = txt.match(new RegExp(`^(?:you )?(?:put|search|look|draw|gain|scry|return|choose|destroy|exile|create|counter|each|target|tap|untap|~|it|you|that|its|reveal|mill|surveil|add|they|creatures)`, 'i')))) { const save = c.targets.length, w = snap(); d = effects(txt, c); if (d && c.targets.length > save && y.t.length) { /* A second set of targets would be asked for either way. */ const same = c.targets.slice(save); if (same.length === 1 && y.t.length === 1 && JSON.stringify(same[0]) === JSON.stringify(y.t[0])) { d = JSON.parse(JSON.stringify(d).replace(new RegExp(`"k":"target","i":${save}`, 'g'), '"k":"target","i":0').replace(new RegExp(`\\{"t":${save}\\}`, 'g'), '{"t":0}')) as Eff[]; c.targets.length = save; } else if (y.t.length > base) { const T1 = y.t.slice(base), T2 = c.targets.slice(save), shift = (x: Eff[], by: number) => JSON.parse(JSON.stringify(x), (_, v) => (v && v.k === 'target' ? { ...v, i: v.i - by } : v && typeof v === 'object' && Object.keys(v).length === 1 && typeof v.t === 'number' ? { t: v.t - by } : v)) as Eff[]; c.targets.length = base; const e: Eff = { op: 'if', c: here(k, c), do: [{ op: 'aim', b: { targets: T2, do: shift(d, save) } }], else: [{ op: 'aim', b: { targets: T1, do: shift(group, base) } }] }; out.splice(out.length - group.length, group.length); out.push(e); group = [e]; continue; } else { back(w); d = null; } } }
      // "…put it onto the battlefield instead" only changes where the same card goes.
      if (d?.length === 1 && d[0].op === 'put' && d[0].o.k === 'it') { const put = d[0], g2 = clone(group), k2 = [...g2].reverse().find(e => e.op === 'search' || e.op === 'take' || e.op === 'gy' || e.op === 'put'); if (k2 && 'dest' in k2 && (put.dest === 'bf' || put.dest === 'hand')) { (k2 as { dest: Dest }).dest = put.dest; (k2 as { tapped?: boolean }).tapped = put.tapped; d = g2; } }
      if (!d) { back(z); return null; }
      if (group.some(x => x.op === 'pump' && !x.forever)) for (const x of d) if (x.op === 'pump') delete x.forever;
      out.splice(out.length - group.length, group.length); const e: Eff = { op: 'if', c: here(k, c), do: d, else: group }; out.push(e); group = [e]; continue;
    }
    const was = c.targets.length, d = compound(s, c); if (!d) { back(z); return null; }
    out.push(...d); if (d.length) { group = d; base = was; }
  }
  return out;
}
/** One sentence: a single clause, or several joined together. */
function compound(s: string, c: Ctx): Eff[] | null {
  const d = split(s, c);
  // "Until end of turn, this gets +1/+1 and that gets -1/-1": the time limit covers all of it.
  if (d && /^until (?:end of turn|your next turn), /i.test(s)) { const lead = d.find(e => e.op === 'pump' && !e.forever); if (lead?.op === 'pump') for (const e of d) if (e.op === 'pump' && e.forever) { delete e.forever; if (lead.until) e.until = lead.until; } }
  return d;
}
function split(src: string, c: Ctx): Eff[] | null {
  const s = src.trim().replace(/\.$/, '').replace(/^Then /, '').replace(/^then /, '');
  if (NOOP.test(src.trim())) return [];
  const snap = () => ({ t: [...c.targets], it: c.it, that: c.that });
  const back = (z: ReturnType<typeof snap>) => { c.targets = z.t; c.it = z.it; c.that = z.that; };
  const z = snap();
  const one = passage(s, c) ?? (back(z), clause(s, c));
  if (one) return one;
  back(z);
  const cuts: [number, number][] = [], quotes = [...s.matchAll(/"[^"]*"/g)].map(m => [m.index!, m.index! + m[0].length]);
  for (const re of [/, then /g, /; /g, /, and (?!where)/g, / and then /g, / and (?!where)/g, /, (?=[a-z~])/g]) for (const m of s.matchAll(re)) if (!quotes.some(([a, b]) => m.index! > a && m.index! < b)) cuts.push([m.index!, m[0].length]);
  for (const [i, len] of cuts) {
    const left = s.slice(0, i), right = s.slice(i + len);
    if (!VERBS.test(right) && !THIRD.test(right) && !(COUNTS.test(right) && /^put /i.test(left))) continue;
    const y = snap(), a = clause(left, c);
    if (a) {
      if (LAST(a)?.op === 'may' && (LAST(a) as { cost?: Cost }).cost && !/^(?:you|it|~|that|target|each|they|its)\b/.test(right) && !/^, then /.test(s.slice(i, i + len))) { back(y); continue; }
      const maybe = LAST(a), sub = maybe?.op === 'may' && !maybe.cost && !/^(?:you|it|~|that|target|each|they|its)\b/.test(right);
      for (const r of COUNTS.test(right) && /^put /i.test(left) ? ['put ' + right] : THIRD.test(right) ? [`that player ${right}`, `it ${right}`] : [right]) {
        const w = snap(), b = compound(r, c);
        // "You may A and B" is one choice, not two.
        // "~ gets +2/+1 and creatures you control gain haste until end of turn": both end together.
        if (b && /(?: until end of turn| this turn)$/.test(s)) for (const e of a) if (e.op === 'pump' && e.forever) delete e.forever;
        if (b) { if (sub) { maybe.do.push(...b); return a; } return [...a, ...b]; }
        back(w);
      }
    }
    back(y);
  }
  return null;
}

/** "…unless they pay. If they do": doing it means paying, and then the rest didn't happen. */
const paidOff = (e: Eff | undefined, s: string) => (e?.op === 'counter' && (e.unless !== undefined || e.x !== undefined) || e?.op === 'unlesspay') && /^(?:If|When) (?:they|that player|the player|you) /.test(s);
/** "When you do, …": something chosen once the first part has happened. */
function aimed(c: Ctx, d: Eff[]): Eff { const e = tidy(d, c)!; return { op: 'aim', b: { targets: c.targets, do: e } }; }
/** "You may … If you do, reveal cards until you find a creature. Put that card onto the battlefield": the end belongs to the choice too. */
function gather(d: Eff[] | null): Eff[] | null {
  if (!d) return d;
  const about = (e: Eff): boolean => e.op === 'rest' || e.op === 'take' || (e.op === 'put' && (e.o.k === 'it' || e.o.k === 'set')) || (e.op === 'may' && e.do.length > 0 && e.do.every(about));
  /** The innermost list that ends by turning up cards, perhaps with some of them already dealt with. */
  const open = (e: Eff | undefined): Eff[] | null => {
    if (!e || (e.op !== 'may' && e.op !== 'if') || e.else) return null;
    const last = [...e.do].reverse().find(x => !about(x));
    return last && ['dig', 'peek', 'exiletop'].includes(last.op) ? e.do : e.do.length ? open(LAST(e.do)) : null;
  };
  const out: Eff[] = [];
  // "For each land destroyed this way, … that land's controller": one at a time, so it's clear whose.
  d = d.map(e => (e.op === 'times' && typeof e.n === 'object' && e.n.k === 'count' && e.n.zone === 'it' && !!e.n.f.any.length && /"who":"(?:that|ctrl)"/.test(JSON.stringify(e.do)) ? { op: 'foreach', o: { k: 'it' }, do: e.do } : e));
  for (const e of d) {
    const into = about(e) ? open(LAST(out)) : null, prev = LAST(out);
    if (into) into.push(e);
    // What comes back later is changed when it comes back, not now.
    else if (prev?.op === 'later' && (e.op === 'pump' || e.op === 'ctr') && e.o.k === 'it' && prev.do.some(x => x.op === 'back' || (x.op === 'gy' && x.dest === 'bf'))) prev.do.push(e);
    // "If you do … Otherwise …" is one question, answered once.
    else if (e.op === 'if' && prev?.op === 'if' && e.c.c === 'did' && prev.c.c === 'did' && !!e.not !== !!prev.not && !e.else && !prev.else) prev.else = e.do;
    else out.push(e);
  }
  return out;
}
/** Drops a target that was read twice, keeping the one that's used. */
function tidy(d: Eff[] | null, c: Ctx): Eff[] | null {
  if (!d || c.targets.length < 2) return d;
  const used = new Set<number>(); const scan = (x: unknown): void => { if (Array.isArray(x)) return x.forEach(scan); if (!x || typeof x !== 'object') return; const o = x as Record<string, unknown>; if (o.op === 'aim' || o.op === 'modal') return; if (o.k === 'target') used.add(o.i as number); if (o.op === 'divide') used.add(o.i as number); if (typeof o.t === 'number' && Object.keys(o).length === 1) used.add(o.t); Object.values(o).forEach(scan); }; scan(d);
  const js = c.targets.map(t => JSON.stringify(t)), drop = js.map((j, i) => !used.has(i) && js.some((q, k) => k !== i && q === j && (used.has(k) || k > i))); if (!drop.some(Boolean)) return d;
  const to = drop.map((x, i) => i - drop.slice(0, i).filter(Boolean).length - 0 * Number(x)); c.targets = c.targets.filter((_, i) => !drop[i]);
  const fix = (x: unknown): unknown => { if (Array.isArray(x)) return x.map(fix); if (!x || typeof x !== 'object') return x; const o = x as Record<string, unknown>; if (o.op === 'aim' || o.op === 'modal') return x; const n = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fix(v)])) as Record<string, unknown>; if (o.k === 'target' || o.op === 'divide') n.i = to[o.i as number]; if (typeof o.t === 'number' && Object.keys(o).length === 1) n.t = to[o.t]; return n; };
  return fix(d) as Eff[];
}
/** Text of a triggered or activated ability → what it does. X is only allowed when something gives it a value. */
function body(s: string, perm: boolean, it?: Sel, that?: Who, xOk = false): Body | null {
  const c = new Ctx(perm);
  if (it) c.it = it; c.other = c.it.k === 'it';
  if (that) { c.that = that; c.given = true; }
  const e = gather(tidy(effects(s, c), c)); xOk ||= /\bpay (?:\{X\}|X )/i.test(s);
  return e && (xOk || !isX([e, c.targets])) ? { targets: c.targets, do: e } : null;
}

/* ---------- events ---------- */

type Heard = { on: Event[]; it?: Sel; that?: Who; once?: boolean };
const VERB: [RegExp, (s: Record<string, unknown>, m: RegExpMatchArray) => Event[] | null, Who?][] = [
  [/^enters?( from your graveyard)?( from exile)?( untapped)?(?: under your control)?$/, (s, m) => [{ e: 'enters', ...s, from: m[1] ? 'gy' : m[2] ? 'exile' : undefined, untapped: !!m[3] || undefined } as Event]],
  [/^(?:dies?|(?:is|are) put into (?:a|your|an opponent['’]s) graveyard from the battlefield)$/, (s, m) => { const f = s.f as Filter | undefined; return [{ e: 'dies', ...s, ...(f && /your/.test(m[0]) ? { f: { ...f, own: 'you' } } : f && /opponent/.test(m[0]) ? { f: { ...f, own: 'opp' } } : {}) } as Event]; }],
  [/^leaves? the battlefield$/, s => [{ e: 'leaves', ...s } as Event]], [/^dies? or is put into exile from the battlefield$/, s => [{ e: 'leaves', ...s } as Event]], [/^is put into exile from the battlefield$/, s => [{ e: 'exiled', ...s } as Event]],
  [/^attacks?(?: a player| an opponent| one of your opponents| an opponent or a planeswalker an opponent controls)?$/, s => [{ e: 'attacks', ...s } as Event], 'defender'], [/^attacks? alone$/, s => [{ e: 'attacks', ...s, alone: true } as Event], 'defender'], [/^attacks? you(?: or a planeswalker you control)?$/, s => [{ e: 'attacks', ...s, you: true } as Event]], [/^attacks? while saddled$/, s => [{ e: 'attacks', ...s, saddled: true } as Event], 'defender'],
  [/^attacks? while (you control .+)$/, (s, m) => { const k = cond(m[1]); return k ? [{ e: 'attacks', ...s, while: k } as Event] : null; }, 'defender'], [/^attacks? a player with the most life$/, s => [{ e: 'attacks', ...s } as Event], 'defender'],
  [/^blocks?$/, s => [{ e: 'blocks', ...s } as Event]], [/^becomes? blocked$/, s => [{ e: 'blocked', ...s } as Event], 'defender'],
  [/^deals? combat damage to (a player|an opponent|you|a player or battle|a player or planeswalker|one of your opponents|one or more players|one or more of your opponents|defending player)$/, (s, m) => [{ e: 'hits', ...s, you: m[1] === 'you' || undefined } as Event]], [/^deals? damage to (a player|an opponent|you|a creature)$/, (s, m) => [{ e: 'deals', ...s, to: m[1] === 'a player' ? 'player' : m[1] === 'an opponent' ? 'opp' : m[1] === 'you' ? 'you' : 'creature' } as Event]],
  [/^deals? combat damage$/, s => [{ e: 'deals', ...s, combat: true } as Event]], [/^deals? damage$/, s => [{ e: 'deals', ...s } as Event]], [/^deals? combat damage to a creature$/, s => [{ e: 'hitc', ...s } as Event]], [/^deals? noncombat damage to an opponent$/, s => [{ e: 'deals', ...s, to: 'opp', combat: false } as Event]],
  [/^(?:is|are) dealt damage$/, s => [{ e: 'damaged', ...s } as Event]], [/^becomes? tapped$/, s => [{ e: 'tapped', ...s } as Event]], [/^becomes? untapped$|^untaps$/, s => [{ e: 'untapped', ...s } as Event]],
  [/^becomes? the target of (?:a|an instant or sorcery|an Aura) (spell or ability|spell|ability)( you control| an opponent controls)?( for the first time each turn)?$/, (s, m) => [{ e: 'targeted', ...s, by: m[2] === ' you control' ? 'you' : m[2] ? 'opp' : 'any', spell: m[1] === 'spell' || undefined } as Event]],
  [/^(?:is|are) turned face up$/, s => [{ e: 'up', ...s } as Event]], [/^explores?$/, s => [{ e: 'explores', ...s } as Event]], [/^connives?$/, s => [{ e: 'connives', ...s } as Event]], [/^exploits? a creature$/, s => [{ e: 'exploits', ...s } as Event]], [/^becomes? (?:monstrous|renowned)$/, s => [{ e: 'monstrous', self: true } as Event].filter(() => !!s.self)],
];
function subject(s: string): { sub: Record<string, unknown>; it: Sel; rest: string; many?: boolean; also?: Record<string, unknown> } | null {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^~ (?=[a-z])(?!or |and )/))) return { sub: { self: true }, it: { k: 'self' }, rest: s.slice(2) };
  if ((m = s.match(/^(enchanted|equipped|fortified) (?:creature|permanent|land|artifact) (?=[a-z])/))) return { sub: { attached: true }, it: { k: 'attached' }, rest: s.slice(m[0].length) };
  if ((m = s.match(/^~ or (?:equipped|enchanted) creature (?=[a-z])/))) return { sub: { attached: true }, it: { k: 'it' }, rest: s.slice(m[0].length), also: { self: true } };
  if ((m = s.match(/^your commander (?=[a-z])/))) return { sub: { f: { any: [{}], own: 'you', cmdr: true } }, it: { k: 'it' }, rest: s.slice(m[0].length) };
  if ((m = s.match(/^(~ or another|~ or an?|~ and\/or one or more other|another|an?|one or more other|one or more) /))) {
    const n = noun(s.slice(m[0].length)); if (!n || n.kind !== 'perm' || n.gy || n.zone || !n.rest) return null;
    const own = m[1].startsWith('~'), f = { ...n.f, other: !own && (/another|other/.test(m[1]) || n.f.other) || undefined };
    return { sub: { f }, it: { k: 'it' }, rest: n.rest, many: /one or more/.test(m[1]), also: own ? { self: true } : undefined };
  }
  return null;
}
export function event(s: string): Heard | null {
  s = s.trim();
  let m: RegExpMatchArray | null;
  const ON = (e: object, x: Omit<Heard, 'on'> = {}): Heard => ({ on: [e as Event], ...x });
  let per = false;
  if ((m = s.match(/^(.+?) for the first time each turn$/)) && !/becomes? the target/.test(s)) { per = true; s = m[1]; }
  else if ((m = s.match(/^(.+? becomes? the target of .+?) for the first time each turn$/))) { per = true; s = m[1]; }
  const T = (h: Heard | null): Heard | null => (h && per ? { ...h, once: true } : h);
  // The start of a step.
  if ((m = s.match(/^the beginning of (your|each|each player['’]s|each opponent['’]s|the|each of your|each other player['’]s|enchanted player['’]s|the upkeep of enchanted (?:creature|permanent|land|artifact)['’]s controller|the end step of enchanted (?:creature|permanent)['’]s controller)(?: (upkeep|end step|draw step|first main phase|precombat main phases?|second main phase|postcombat main phases?|combat))?$/))) {
    if (/^the (upkeep|end step) of/.test(m[1])) return ON({ e: /upkeep/.test(m[1]) ? 'upkeep' : 'end', who: 'host' }, { that: 'active', it: { k: 'attached' } });
    if (!m[2]) return null;
    const w = /^your$|^each of your/.test(m[1]) ? 'you' : /opponent|other/.test(m[1]) ? 'opp' : /enchanted/.test(m[1]) ? 'host' : 'any';
    return ON({ e: { upkeep: 'upkeep', 'end step': 'end', 'draw step': 'drawstep', combat: 'combat' }[m[2]] ?? (/second|post/.test(m[2]) ? 'main2' : 'main'), who: w }, { that: 'active' });
  }
  if (/^the beginning of combat on your turn$/.test(s)) return ON({ e: 'combat', who: 'you' });
  if (/^the beginning of combat on each opponent['’]s turn$/.test(s)) return ON({ e: 'combat', who: 'opp' }, { that: 'active' });
  if (/^end of combat$/.test(s)) return ON({ e: 'endcombat', who: 'any' });
  if (/^you cast (?:this spell|~)$/.test(s)) return ON({ e: 'castself' }, { it: { k: 'self' } });
  if ((m = s.match(/^you create or sacrifice a token$/))) return { on: [{ e: 'token', who: 'you' }, { e: 'sac', f: { any: [{}], token: true } }] };
  // What players do.
  if ((m = s.match(/^(you|an opponent|a player|your opponents|another player|each player|enchanted player) (.+)$/))) {
    const w = m[1] === 'you' ? 'you' : /^a player$|^each/.test(m[1]) ? 'any' : m[1] === 'enchanted player' ? 'opp' : 'opp', v = m[2].replace(/^(\w+)/, x => (m![1] === 'you' ? x : VERB3[x] ?? x)), P: Omit<Heard, 'on'> = { that: 'that' };
    let q: RegExpMatchArray | null;
    if ((q = v.match(/^cast (?:(?:your|their) (first|second|third|fourth) (.+?) each turn|(?:a|an|another) (.+?)|(?:your|their) (second|first) spell (?:each turn|during each of your turns)|your first spell during each opponent['’]s turn|spells?)$/))) {
      if (/during each opponent/.test(v)) return T(ON({ e: 'cast', f: { any: [{}] }, who: 'you', nth: 1, away: true }));
      let t = q[2] ?? q[3] ?? 'spell', x: Record<string, unknown> = {}, p: RegExpMatchArray | null;
      if ((p = t.match(/^(.+?) (from anywhere other than your hand|from your hand|from your graveyard|from exile|during (?:an opponent['’]s|another player['’]s) turn|during your turn|during their turn)$/))) { t = p[1]; x = /other than/.test(p[2]) ? { notHand: true } : /from your hand/.test(p[2]) ? { hand: true } : /graveyard/.test(p[2]) ? { gy: true } : /exile/.test(p[2]) ? { notHand: true } : /your turn|their turn/.test(p[2]) ? { mineOnly: true } : { away: true }; }
      if ((p = t.match(/^(.+?) that targets (?:~|(?:a|an|one or more|only a single) (.+))$/))) { t = p[1]; const n = p[2] ? noun(p[2]) : null; if (p[2] && (!n || n.rest || n.kind !== 'perm')) return null; x.at = n ? n.f : { any: [{}], onSelf: undefined, notIt: true }; }
      if (/^kicked /.test(t)) { t = t.slice(7); x.kicked = true; }
      const n = noun(t); if (!n || n.rest || n.kind !== 'spell') return null;
      const nth = q[1] ? { first: 1, second: 2, third: 3, fourth: 4 }[q[1]] : undefined, plain = !n.f.any[0].types && !n.f.any[0].not && !n.f.any[0].subs && !n.f.any[0].colors && n.f.any.length === 1;
      if (nth && !plain) { const kind = JSON.stringify(n.f.any) === '[{"not":["creature"]}]' ? 'non' : n.f.any.length === 2 && n.f.any[0].types?.[0] === 'instant' ? 'is' : null; if (kind) return T(ON({ e: 'cast', f: n.f, who: w, nth, nthOf: kind }, { ...P, it: { k: 'it' } })); if (nth !== 1) return null; return ON({ e: 'cast', f: n.f, who: w, ...x }, { ...P, it: { k: 'it' }, once: true }); }
      return T(ON({ e: 'cast', f: n.f, who: w, nth, ...x }, { ...P, it: { k: 'it' } }));
    }
    if (/^draw a card$/.test(v)) return T(ON({ e: 'draw', who: w }, P));
    if ((q = v.match(/^draw (?:your|their) (second|third) card each turn$/))) return ON({ e: 'draw', who: w, nth: q[1] === 'second' ? 2 : 3 }, P);
    if (/^draw a card except the first one (?:you|they) draw in each of (?:your|their) draw steps$/.test(v)) return ON({ e: 'draw', who: w, notFirst: true }, P);
    if (/^gain life$/.test(v)) return T(ON({ e: 'gain', who: w === 'you' ? undefined : w }, P));
    if (/^lose life$/.test(v)) return T(ON({ e: 'loselife', who: w }, P));
    if (/^lose life during your turn$/.test(v)) return T(ON({ e: 'loselife', who: w }, P));
    if (/^gain or lose life(?: during your turn)?$/.test(v)) return T({ on: [{ e: 'gain', who: w }, { e: 'loselife', who: w }], ...P });
    if (/^attack$/.test(v) && w === 'you') return T(ON({ e: 'youattack' }, { that: 'defender' }));
    if (/^exert a creature$/.test(v) && w === 'you') return T(ON({ e: 'exerted', f: { any: [{ types: ['creature'] }], ctrl: 'you' } }, { it: { k: 'it' } }));
    if (/^attack a player$/.test(v) && w === 'you') return T(ON({ e: 'youattack' }, { that: 'defender' }));
    if ((q = v.match(new RegExp(`^attacks? with ${N} or more creatures$`)))) return T(ON({ e: 'youattack', n: num(q[1]), opp: w === 'opp' || undefined }, { that: 'defender' }));
    if ((q = v.match(/^attack with (?:one or more|a|an) (.+)$/)) && w === 'you') { const n = noun(q[1]); return n && !n.rest && n.kind === 'perm' ? { on: [{ e: 'attacks', f: { ...n.f, ctrl: 'you' } }], once: /one or more/.test(v) || undefined, that: 'defender', it: { k: 'it' } } : null; }
    if ((q = v.match(new RegExp(`^attack while creatures you control have total power ${N} or greater$`)))) return ON({ e: 'youattack', power: num(q[1]) });
    if ((q = v.match(/^discard (?:a card|(one or more) cards|(?:a|an) (.+? card))$/))) { const n = q[2] ? noun(q[2]) : null; if (q[2] && (!n || n.rest)) return null; return T({ ...ON({ e: 'discard', who: w, f: n?.f }, { ...P, it: { k: 'it' } }), once: q[1] ? true : undefined }); }
    if ((q = v.match(/^sacrifice (?:(?:a|an|another|one or more) (.+)|~|it)$/))) { if (!q[1]) return ON({ e: 'sacked', self: true }, { it: { k: 'self' } }); const n = noun(q[1]); return n && !n.rest ? T(ON({ e: 'sac', f: { ...n.f, other: /^sacrifice another/.test(v) || n.f.other }, who: w === 'you' ? undefined : w }, { ...P, it: { k: 'it' }, once: /one or more/.test(v) || undefined })) : null; }
    if (/^scry(?: or surveil)?$|^surveil$/.test(v)) return T(ON({ e: /^surveil$/.test(v) ? 'surveil' : 'scry' }));
    if (/^commit a crime$/.test(v)) return T(ON({ e: 'crime', who: w }));
    if (/^proliferate$/.test(v)) return T(ON({ e: 'proliferated', who: w }));
    if ((q = v.match(/^expend (\w+)$/))) return ON({ e: 'expend', n: num(q[1]) });
    if ((q = v.match(/^cycle (~|a card|another card)$/))) return ON({ e: 'cycle', any: q[1] !== '~' || undefined, all: w === 'any' || undefined }, q[1] === '~' ? { it: { k: 'self' } } : {});
    if (/^cycle or discard a(?:nother)? card$/.test(v)) return ON({ e: 'discard', who: w }, P);
    if ((q = v.match(/^put (?:one or more|a) (\+1\/\+1 )?counters? on (~|(?:a|an|another) (.+))$/))) { if (q[2] === '~') return ON({ e: 'counters', self: true, kind: q[1] ? '+1/+1' : undefined }, { it: { k: 'self' } }); const n = noun(q[3]); return n && !n.rest && n.kind === 'perm' ? T(ON({ e: 'counters', f: n.f, kind: q[1] ? '+1/+1' : undefined }, { it: { k: 'it' } })) : null; }
    if (/^play a land$/.test(v)) return T(ON({ e: 'landed', who: w }, { ...P, it: { k: 'it' } }));
    if (/^play a land or cast a spell$/.test(v) && w === 'you') return { on: [{ e: 'landed', who: 'you' }, { e: 'cast', f: { any: [{}] }, who: 'you' }], it: { k: 'it' } };
    if (/^search (?:their|your) library$/.test(v)) return T(ON({ e: 'search', who: w }, P));
    if (/^win a coin flip$/.test(v)) return ON({ e: 'flipwin' });
    if (/^clash$/.test(v)) return ON({ e: 'clashed' });
    if (/^become the monarch$/.test(v)) return ON({ e: 'monarch', who: w });
    if ((q = v.match(/^create (?:a|one or more) (creature )?tokens?$/))) return T(ON({ e: 'token', who: w, f: q[1] ? { any: [{ types: ['creature'] }] } : undefined }, { once: /one or more/.test(v) || undefined, it: { k: 'it' } }));
    if (/^get (?:one or more )?\{E\}$/.test(v)) return ON({ e: 'pctr', c: 'energy' });
  }
  if (/^the Ring tempts you$/.test(s)) return T(ON({ e: 'ringtempts' }));
  if (/^(?:~ has|you control no|there are no|there are|~['’]s power is|you have) /.test(s)) { const k = cond(s); if (k) return ON({ e: 'state', is: k }, { it: { k: 'self' } }); }
  if (/^you cast this spell$/.test(s) || /^you cast ~$/.test(s)) return ON({ e: 'castself' }, { it: { k: 'self' } });
  if ((m = s.match(/^(?:one or more|a) (creature |artifact |land |permanent |instant and\/or sorcery |instant or sorcery )?cards? (?:leaves?|leave) your graveyard(?: during your turn)?$/))) return T({ ...ON({ e: 'gyleft', f: m[1] ? noun(m[1].trim() + ' card')?.f : undefined }), once: /one or more/.test(s) || undefined });
  if ((m = s.match(/^(?:a card|(one or more) cards|an? (.+? card)|(one or more) (.+? cards)) (?:is|are) put into your graveyard from (?:your library|anywhere)$/))) { const t = m[2] ?? m[4], n = t ? noun(t) : null; if (t && (!n || n.rest)) return null; return T({ ...ON({ e: 'milled', f: n?.f, who: 'you', c: /library/.test(s) ? 'lib' : undefined }, { it: { k: 'it' } }), once: m[1] || m[3] ? true : undefined }); }
  if (/^a creature card is put into a graveyard from anywhere other than the battlefield$/.test(s)) return { on: [{ e: 'milled', f: { any: [{ types: ['creature'] }] }, who: 'any', away: true }], it: { k: 'it' } } as never;
  if (/^a card is put into an opponent['’]s graveyard from anywhere$/.test(s)) return { on: [{ e: 'milled', f: { any: [{}] }, who: 'opp' }], it: { k: 'it' }, that: 'that' } as never;
  if (/^~ is put into (?:a|your) graveyard from anywhere$/.test(s)) return { on: [{ e: 'gone2' }], it: { k: 'self' } };
  if (/^you discard ~$|^a spell or ability an opponent controls causes you to discard ~$/.test(s)) return ON({ e: 'discardself' }, { it: { k: 'self' } });
  if ((m = s.match(/^(?:one or more|a) (\+1\/\+1 )?counters? (?:is|are) put on (~|(?:a|an|another) (.+))$/))) { if (m[2] === '~') return T(ON({ e: 'counters', self: true, kind: m[1] ? '+1/+1' : undefined }, { it: { k: 'self' } })); const n = noun(m[3]); return n && !n.rest ? T(ON({ e: 'counters', f: n.f, kind: m[1] ? '+1/+1' : undefined }, { it: { k: 'it' } })) : null; }
  if ((m = s.match(new RegExp(`^~ and at least ${N} other creatures? attack$`)))) return ON({ e: 'attacks', self: true, with: num(m[1]) }, { it: { k: 'self' }, that: 'defender' });
  if (/^~ and at least one other creature with greater power attack$/.test(s)) return ON({ e: 'attacks', self: true, with: 1, while: { c: 'cmp', a: { k: 'top', s: 'power', f: { any: [{ types: ['creature'] }], ctrl: 'you', attacking: true } }, op: '>', b: { k: 'stat', s: 'power', of: { k: 'self' } } } }, { it: { k: 'self' }, that: 'defender' });
  if (/^~ attacks and isn['’]t blocked$/.test(s)) return ON({ e: 'unblocked', self: true }, { it: { k: 'self' }, that: 'defender' });
  if ((m = s.match(/^~ (blocks|becomes blocked by|blocks or becomes blocked by) (?:a|an|one or more) (.+)$/))) { const n = noun(m[2]); if (!n || n.rest || n.kind !== 'perm') return null; const bf = JSON.stringify(n.f) === '{"any":[{"types":["creature"]}]}' ? undefined : n.f; return { on: [...(/^blocks/.test(m[1]) ? [{ e: 'blkc', self: true, bf } as Event] : []), ...(/becomes/.test(m[1]) ? [{ e: 'blkdc', self: true, bf } as Event] : [])], it: { k: 'it' } }; }
  if ((m = s.match(/^a creature dealt damage by ~ this turn dies$/))) return ON({ e: 'dies', f: { any: [{ types: ['creature'] }], hurtBy: true } }, { it: { k: 'it' } });
  if ((m = s.match(/^(?:a source you control|a spell you control) deals? (noncombat )?damage to (?:an opponent|a player)$/))) return T(ON({ e: 'deals', f: { any: [{}], ctrl: 'you' }, to: 'opp', combat: m[1] ? false : undefined }));
  if (/^(?:a source|a source an opponent controls|a creature|a creature an opponent controls) deals? (?:combat )?damage to you$/.test(s)) return T(ON({ e: 'deals', f: { any: [/creature/.test(s) ? { types: ['creature'] } : {}], ctrl: 'opp' }, to: 'you', combat: /combat/.test(s) || undefined }, { it: { k: 'it' }, that: 'ctrl' }));
  if (/^you['’]re dealt damage$|^you['’]re dealt combat damage$/.test(s)) return T(ON({ e: 'deals', f: { any: [{}] }, to: 'you', combat: /combat/.test(s) || undefined }));
  const v = subject(s);
  if (v) {
    const one = (r: string): Event[] | null => {
      for (const [re, fn, w] of VERB) { const q = r.match(re); if (q) { const e = fn(v.sub, q); if (e) { if (w) that = w; const b = v.also ? fn(v.also, q) : null; return b ? [...e, ...b] : e; } } }
      const q = r.match(/^(.+?) or (.+)$/); if (!q) return null;
      for (const x of r.matchAll(/ or (?:when(?:ever)? (?:it|~) )?/g)) { const a = one(r.slice(0, x.index)), b = a && one(r.slice(x.index! + x[0].length)); if (a && b) return [...a, ...b]; }
      return null;
    };
    let that: Who | undefined;
    const on = one(v.rest);
    // Damage to a creature: "that creature" is the one that was hit.
    if (on?.length) return T({ on, it: on.every(e => e.e === 'hitc' || (e.e === 'deals' && e.to === 'creature')) ? { k: 'it' } : v.it, that, once: v.many || undefined });
  }
  // Two different things: "~ enters and whenever you cast a noncreature spell"
  for (const x of s.matchAll(/ (?:or|and) (?:(?:when|whenever|at) )?/g)) { const a = event(s.slice(0, x.index)), b = a && event(s.slice(x.index! + x[0].length)); if (a && b) return T({ on: [...a.on, ...b.on], it: JSON.stringify(a.it) === JSON.stringify(b.it) ? a.it : { k: 'it' }, that: a.that ?? b.that, once: a.once && b.once }); }
  return null;
}

/* ---------- choosing between modes ---------- */

const HEAD = /(?:^|, |\. |: |: )(?:you may )?choose (one|two|three|four|any number|one or both|one or more|one or two|two or more|up to one|up to two|up to three|up to four|up to five|up to X|a number up to .+?)(?: that hasn['’]t been chosen(?: this turn)?)?(?:\. (?:You may choose the same mode more than once|If .+?|Each mode must target a different player))*\.?(?: —|\.)?$/i;
function modes(lines: string[], i: number, x = false): { m: Modes | null; used: number } | null {
  const h = lines[i].match(HEAD); if (!h) return null;
  const list: Body[] = [], labels: string[] = [], costs: string[] = [];
  let j = i + 1, ok = true;
  for (; j < lines.length && /^[•+]/.test(lines[j]); j++) {
    let t = lines[j].replace(/^[•+]\s*/, '').trim(); if (/^[A-Z][\w'’ ]+ — \{/.test(t)) t = t.replace(/^[A-Z][\w'’ ]+ — /, ''); const k = t.match(/^((?:\{[^}]+\})+) — /); if (k) { costs.push(k[1]); t = t.slice(k[0].length); }
    t = t.replace(/^[A-Z][\w'’!,. -]{1,40} — (?=[A-Z~{])/, '');
    const b = body(t, false, undefined, undefined, x);
    if (!b) ok = false; else { list.push(b); labels.push(t); }
  }
  if (j === i + 1) return null;
  if (/Each mode must/.test(lines[i])) ok = false;
  const unique = /hasn['’]t been chosen this turn/.test(lines[i]) ? 'turn' as const : /hasn['’]t been chosen/.test(lines[i]) ? 'game' as const : undefined;
  const k = h[1].toLowerCase();
  const [min, max] = ({ one: [1, 1], two: [2, 2], three: [3, 3], four: [4, 4], 'one or both': [1, 2], 'one or more': [1, list.length], 'one or two': [1, 2], 'two or more': [2, list.length], 'up to one': [0, 1], 'up to two': [0, 2], 'up to three': [0, 3], 'up to four': [0, 4], 'up to five': [0, 5], 'any number': [0, list.length] } as Record<string, [number, number]>)[k] ?? [0, 0];
  if (!max) ok = false;
  const m: Modes = { min, max, list, labels, again: /same mode more than once/.test(lines[i]) || undefined, unique, costs: costs.length === list.length && costs.length ? costs : undefined };
  const more = lines[i].match(/\. If (.+?), (?:you may )?choose (both|two|three|any number|one or both|one or more|up to .+?)(?: instead)?\.?(?: —)?$/i);
  if (more) { const q = cond(more[1]); if (!q) ok = false; else m.more = { cond: q, max: /both|two/.test(more[2]) ? 2 : /three/.test(more[2]) ? 3 : list.length }; }
  else if (/\. If /.test(lines[i])) ok = false;
  return { m: ok ? m : null, used: j - i };
}

/* ---------- standing rules ---------- */

const REP: [RegExp, (m: RegExpMatchArray) => Partial<Static> | Partial<Static>[] | null][] = [
  [new RegExp(`^(?:Each (other )?|(Other )?)(.+?)(?: you control)?( of the chosen type)? enters? with (?:an|${N}|a number of) additional \\+1/\\+1 counters? on (?:it|them)(?: for each (.+)| equal to (.+))?$`), m => { const n = noun(m[3].replace(/ you control$/, '')), a: Amount | null = m[6] ? countOf(m[6]) : m[7] ? valueOf(m[7]) : num(m[5] ?? 'an'); return n && !n.rest && n.kind === 'perm' && a !== null && !/^~/.test(m[3]) ? { s: 'rule', r: 'enterwith', f: { ...n.f, ctrl: 'you', other: !!(m[1] || m[2]) || n.f.other, chosen: m[4] ? 'type' : n.f.chosen }, n: a, counter: '+1/+1' } : null; }],
  [/^Once (?:during )?each of your turns, you may cast (?:a|an) (.+?) from your graveyard$/, m => { const n = noun(m[1]); return n && !n.rest && n.kind === 'spell' ? { s: 'rule', r: 'playgy', f: n.f, n: 1, cond: { c: 'yourTurn' } } : null; }],
  [/^You control enchanted (?:creature|permanent|artifact|land|enchantment|Vehicle)$/, () => ({ s: 'steal' })],
  [/^You have no maximum hand size$/, () => ({ s: 'noMaxHand' })], [/^Players have no maximum hand size$/, () => ({ s: 'noMaxHand', who: 'all' })],
  [/^(?:You may play an additional land on each of your turns)$/, () => ({ s: 'extraLand', n: 1 })], [/^You may play (two|three|any number of) additional lands on each of your turns$/, m => ({ s: 'extraLand', n: m[1] === 'two' ? 2 : m[1] === 'three' ? 3 : 20 })], [/^Each player may play an additional land on each of their turns$/, () => ({ s: 'extraLand', n: 1, who: 'all' })],
  [/^(?:~|This spell) can['’]t be countered(?: by .+)?$/, () => ({ s: 'rule', r: 'uncounterable', to: 'self' })], [/^(.+) you control can['’]t be countered$/, m => { const n = noun(m[1]); return n && !n.rest && n.kind === 'spell' ? { s: 'rule', r: 'uncounterable', f: n.f } : null; }], [/^(.+? spells) can['’]t be countered$|^(Spells) can['’]t be countered$/, m => { const n = noun(m[1] ?? m[2]); return n && !n.rest ? { s: 'rule', r: 'uncounterable', f: n.f, who: 'all' } : null; }],
  [/^Your opponents can['’]t cast spells(?: or activate abilities of artifacts, creatures, or enchantments)?$/, m => (/activate/.test(m[0]) ? [{ s: 'rule', r: 'nocast', who: 'opp' }, { s: 'rule', r: 'noact', who: 'opp' }] : { s: 'rule', r: 'nocast', who: 'opp' })],
  [/^If (?:you tap a permanent for mana), it produces three times as much of that mana instead$/, () => ({ s: 'rule', r: 'moremana', on: { any: [{}], ctrl: 'you' }, mul: 3 })],
  [/^If a triggered ability of (?:a|an|another) (.+?) triggers, (?:it|that ability) triggers an additional time$/, m => { const n = noun(m[1]); return n && !n.rest && n.kind === 'perm' ? { s: 'rule', r: 'trigtwice', f: { ...n.f, other: /of another /.test(m[0]) || undefined } } : null; }],
  [/^If you would create a Clue, Food, or Treasure token, instead create one of each$/, () => ({ s: 'rule', r: 'trio' })], [/^If you would draw a card while your library has no cards in it, you win the game instead$/, () => ({ s: 'rule', r: 'labman' })],
  [/^Equipment you control have equip \{0\}$/, () => ({ s: 'rule', r: 'equip0' })],
  [/^Lands you control are every basic land type in addition to their other types$/, () => ({ s: 'pump', on: { any: [{ types: ['land'] }], ctrl: 'you' }, subs: Object.keys(LANDS), ab: Object.values(LANDS).map(x => tapFor([x])) })],
  [/^Each nonland card in your graveyard has escape\. The escape cost is equal to the card['’]s mana cost plus exile (\w+) other cards from your graveyard$/, m => ({ s: 'rule', r: 'playgy', f: { any: [{ not: ['land'] }] }, extra: { exileGy: { f: { any: [{}], other: true }, n: num(m[1]) } } })],
  [/^(?:During your turn, )?([Nn]onland permanent|[Ii]nstant and sorcery|[Nn]onland|[Ll]and) cards in your graveyard have retrace$/, m => { const n = noun(m[1] + ' cards'); return n && !n.rest ? { s: 'rule', r: 'playgy', f: { any: n.f.any }, extra: { discard: 1, discardF: { any: [{ types: ['land'] }] } }, ...(/^During/.test(m[0]) ? { cond: { c: 'yourTurn' } } : {}) } : null; }],
  [/^You may play lands and cast spells from the top of your library\. If you cast a spell this way, pay life equal to its mana value rather than pay its mana cost$/, () => ({ s: 'rule', r: 'playtop', f: { any: [{}] }, life: 1 })],
  [/^Creatures can['’]t attack you unless their controller pays \{X\} for each of those creatures, where X is (.+)$/, m => { const n = countOf(m[1]) ?? valueOf(m[1]); return n === null ? null : { s: 'rule', r: 'atktax', n }; }],
  [/^Your opponents can['’]t cast spells from anywhere other than their hands$/, () => ({ s: 'rule', r: 'handonly', who: 'opp' })],
  [/^You may cast creature spells of the chosen type from the top of your library$/, () => ({ s: 'rule', r: 'playtop', f: { any: [{ types: ['creature'] }], chosen: 'type' } })], [/^If an opponent would begin an extra turn, that player skips that turn instead$/, () => ({ s: 'rule', r: 'noextra', who: 'opp' })],
  [/^You have (hexproof|shroud)$/, m => ({ s: 'rule', r: m[1] as 'hexproof' })], [/^Players can['’]t gain life$/, () => ({ s: 'rule', r: 'nogain', who: 'all' })], [/^Your opponents can['’]t gain life$/, () => ({ s: 'rule', r: 'nogain', who: 'opp' })], [/^You can['’]t gain life$/, () => ({ s: 'rule', r: 'nogain' })],
  [/^You can['’]t lose the game and your opponents can['’]t win the game$/, () => ({ s: 'rule', r: 'cantlose' })], [/^You don['’]t lose the game for having 0 or less life$/, () => ({ s: 'rule', r: 'lifefloor' })],
  [/^(.+?) (?:your opponents control )?enter(?:s)?(?: the battlefield)? tapped$/, m => { if (/^~/.test(m[1])) return null; const n = noun(m[1] + (/your opponents control/.test(m[0]) && !/control/.test(m[1]) ? ' your opponents control' : '')); return n && !n.rest && n.kind === 'perm' ? { s: 'rule', r: 'entertapped', f: n.f } : null; }], [/^(Lands|Permanents|Creatures) you control enter untapped$/, m => ({ s: 'rule', r: 'enteruntapped', f: { ...noun(m[1])!.f, ctrl: 'you' } })],
  [/^(?:Each player|Players) can['’]t cast more than (one|two) spells? each turn$/, m => ({ s: 'rule', r: 'castlimit', n: num(m[1]), who: 'all' })], [/^Each opponent can['’]t cast more than one spell each turn$/, () => ({ s: 'rule', r: 'castlimit', n: 1, who: 'opp' })], [/^You can['’]t cast more than (one|two) spells? each turn$/, m => ({ s: 'rule', r: 'castlimit', n: num(m[1]), who: 'you' })],
  [/^(Your opponents|Each opponent|Players) can['’]t cast spells during (your|combat)(?: turn)?$|^During your turn, (your opponents) can['’]t cast spells(?: or activate abilities of artifacts, creatures, or enchantments)?$/, m => (m[2] === 'combat' ? null : { s: 'rule', r: 'nocast', who: 'opp', cond: { c: 'yourTurn' } })], [/^(Players|Your opponents) can['’]t cast (.+? spells)$/, m => { const n = noun(m[2]); return n && !n.rest ? { s: 'rule', r: 'nocast', who: m[1] === 'Players' ? 'all' : 'opp', f: n.f } : null; }],
  [/^You may cast (.+? )?spells as though they had flash$/, m => { const n = m[1] ? noun(m[1] + 'spells') : null; return m[1] && (!n || n.rest) ? null : { s: 'rule', r: 'flashy', f: n?.f ?? { any: [{}] } }; }], [/^(.+? spells you cast) have flash$/, m => { const n = noun(m[1].replace(/ you cast$/, '')); return n && !n.rest ? { s: 'rule', r: 'flashy', f: n.f } : null; }],
  [/^Skip your draw step$/, () => ({ s: 'rule', r: 'skipdraw' })], [/^(?:Play with the top card of your library revealed|You may look at the top card of your library any time|Players play with the top card of their libraries revealed)$/, () => ({ s: 'rule', r: 'topseen' })], [/^(?:Your opponents|Players) play with their hands revealed$/, () => ({ s: 'rule', r: 'handseen' })],
  [/^You may (?:look at the top card of your library any time, and you may )?(play lands|cast (?:.+? )?spells|play lands and cast (?:.+? )?spells) (?:from|off) the top of your library$/, m => { const land = /play lands/.test(m[1]), sp = m[1].match(/cast (.+? )?spells/), n = sp?.[1] ? noun(sp[1] + 'spells') : null; if (sp?.[1] && (!n || n.rest)) return null; return { s: 'rule', r: 'playtop', f: { any: [...(land ? [{ types: ['land'] }] : []), ...(sp ? n?.f.any ?? [{ not: ['land'] }] : [])], chosen: n?.f.chosen, cmc: n?.f.cmc } }; }],
  [/^You may (play lands|cast (?:.+? )?spells|play lands and cast (?:.+? )?spells) from your graveyard$/, m => { const land = /play lands/.test(m[1]), sp = m[1].match(/cast (.+? )?spells/), n = sp?.[1] ? noun(sp[1] + 'spells') : null; if (sp?.[1] && (!n || n.rest)) return null; return { s: 'rule', r: 'playgy', f: { any: [...(land ? [{ types: ['land'] }] : []), ...(sp ? n?.f.any ?? [{ not: ['land'] }] : [])] } }; }],
  [/^If (?:an effect would create one or more|one or more) (creature |artifact )?tokens (?:would be created )?under your control, (?:it creates )?twice that many of those tokens (?:are created )?instead$/, m => ({ s: 'rule', r: 'double', what: 'token', mul: 2, f: m[1] ? noun(m[1].trim())!.f : undefined })], [/^If (?:an effect would put )?one or more (\+1\/\+1 )?counters (?:would be put )?on (?:a|an|another) (.+?), (?:it puts )?twice that many (?:of (?:those|each of those kinds of) |\+1\/\+1 )?counters (?:are put )?on (?:it|that (?:creature|permanent)) instead$/, m => { const n = noun(m[2]); return n && !n.rest ? { s: 'rule', r: 'double', what: 'counter', mul: 2, f: n.f, counter: m[1] ? '+1/+1' : undefined } : null; }], [/^If one or more (\+1\/\+1 )?counters would be put on (?:a|an) (.+?), that many plus one (?:of each of those kinds of |\+1\/\+1 )?counters are put on (?:it|that (?:permanent|creature)) instead$/, m => { const n = noun(m[2]); return n && !n.rest ? { s: 'rule', r: 'double', what: 'counter', add: 1, f: n.f, counter: m[1] ? '+1/+1' : undefined } : null; }],
  [/^If (?:a source|(?:a|an|another) (.+?)) you control would deal (combat |noncombat )?damage to (an opponent|a permanent or player|a player|an opponent or a permanent an opponent controls|a creature or player|a permanent an opponent controls)(?: or a permanent an opponent controls)?, it deals (double that damage|triple that damage|that much damage plus (\d+))(?: to that (?:permanent or player|player|opponent|player or permanent))? instead$/, m => { const n = m[1] ? noun(m[1].replace(/ source$/, ' permanent')) : null; if (m[1] && (!n || n.rest)) return null; return { s: 'rule', r: 'dmgmod', f: { ...(n?.f ?? { any: [{}] }), ctrl: 'you' }, mul: /double/.test(m[4]) ? 2 : /triple/.test(m[4]) ? 3 : undefined, add: m[5] ? +m[5] : undefined, to: /opponent/.test(m[3]) ? 'opp' : 'all', combat: m[2] ? m[2] === 'combat ' : undefined }; }],
  [/^If a (?:(white|blue|black|red|green) )?source would deal damage to you, prevent (\d+) of that damage$/, m => ({ s: 'rule', r: 'dmgmod', f: { any: [m[1] ? { colors: [colorOf(m[1])] } : {}] }, add: -+m[2], to: 'you' })], [/^If a source an opponent controls would deal damage to you, prevent (\d+) of that damage$/, m => ({ s: 'rule', r: 'dmgmod', f: { any: [{}], ctrl: 'opp' }, add: -+m[1], to: 'you' })],
  [/^Prevent all (combat |noncombat )?damage that would be dealt (to and dealt by|to|by) (~|enchanted creature|equipped creature|you|other creatures you control|creatures you control|attacking creatures you control)(?: by (creatures|artifacts|enchantments))?$/, m => { const co = m[1] ? m[1] === 'combat ' : undefined, tg = m[3] === '~' ? 'self' as const : /^e/.test(m[3]) ? 'attached' as const : m[3] === 'you' ? 'you' as const : noun(m[3])!.f, from: Filter = { any: [m[4] ? { types: [sing(m[4])] } : {}] }; const inn = { s: 'rule' as const, r: 'dmgmod' as const, mul: 0, to: tg, combat: co, f: from }, out = { s: 'rule' as const, r: 'dmgmod' as const, mul: 0, to: 'all' as const, combat: co, on: tg === 'self' ? 'self' as const : tg === 'attached' ? 'attached' as const : tg as Filter }; return m[2] === 'to' ? inn : m[2] === 'by' ? out : [inn, out]; }],
  [/^If you would gain life, you gain (twice that much life|that much life plus (\d+)) instead$/, m => ({ s: 'rule', r: 'gainmod', mul: m[2] ? undefined : 2, add: m[2] ? +m[2] : undefined })], [/^If you would draw a card(?: except the first one you draw in each of your draw steps| while your library has no cards in it)?, (?:you )?draw two cards instead$/, m => (/while/.test(m[0]) ? null : { s: 'rule', r: 'drawmod', mul: 2, what: /except/.test(m[0]) ? 'extra' : undefined })],
  [/^If (?:a|an) (.+?) entering(?: under your control)? causes a triggered ability of a permanent you control to trigger, that ability triggers an additional time$/, m => { const n = noun(m[1].replace(/ or .*$/, '')); return n && !n.rest ? { s: 'rule', r: 'etbtwice', f: /permanent/.test(m[1]) ? { any: [{}] } : noun(m[1].replace(/ or an? /, ' or '))?.f ?? n.f } : null; }], [/^Creatures entering don['’]t cause abilities to trigger$/, () => ({ s: 'rule', r: 'noetb', f: { any: [{ types: ['creature'] }] } })],
  [/^The "legend rule" doesn['’]t apply to (?:permanents|creatures|tokens) you control$/, () => ({ s: 'rule', r: 'legendok' })], [/^Your maximum hand size is (increased|reduced) by (\w+)$/, m => ({ s: 'rule', r: 'handsize', add: (m[1] === 'reduced' ? -1 : 1) * num(m[2]) })], [/^Each opponent['’]s maximum hand size is reduced by (\w+)$/, m => ({ s: 'rule', r: 'handsize', add: -num(m[1]), who: 'opp' })],
  [/^Creatures can['’]t attack you(?: or (?:a )?planeswalkers? you control)? unless their controller pays \{(\d+)\} for each (?:creature they control that['’]s attacking you|of those creatures)$/, m => ({ s: 'rule', r: 'atktax', n: +m[1] })],
  [/^If (?:a|an) (.+?) would die, exile it instead$/, m => { const n = noun(m[1]); return n && !n.rest ? { s: 'rule', r: 'exileinstead', f: n.f } : null; }], [/^If ~ would (?:die|be put into a graveyard)(?: from anywhere)?, exile it instead$/, () => ({ s: 'rule', r: 'exileinstead', to: 'self' })], [/^If a card(?: or token)? would be put into (?:a|an opponent['’]s) graveyard from anywhere, exile (?:it|that card) instead$/, m => ({ s: 'rule', r: 'graveopen', who: /opponent/.test(m[0]) ? 'opp' : 'all' })],
  [/^Whenever enchanted (?:land|Forest|permanent) is tapped for mana, its controller adds (?:an additional )?(.+)$/, m => { const o = manaOpts(m[1]); return o && o.n === 1 ? { s: 'rule', r: 'moremana', on: 'attached', opts: o.opts } : null; }], [/^Whenever you tap an? (.+?) for mana, add (?:one mana of any type that land produced|an additional (.+))$/, m => { const n = noun(m[1]), o = m[2] ? manaOpts(m[2]) : null; return n && !n.rest && (!m[2] || o) ? { s: 'rule', r: 'moremana', on: { ...n.f, ctrl: 'you' }, opts: o?.opts } : null; }], [/^(?:If|Whenever) you tap a (?:permanent|land) for mana, it produces twice as much of that mana instead$/, () => ({ s: 'rule', r: 'moremana', on: { any: [{}], ctrl: 'you' } })],
  [/^You may choose not to untap ~ during your untap step$/, () => ({ s: 'rule', r: 'mayuntap' })], [/^(Creatures|Lands|Artifacts|Permanents|Nonbasic lands|Islands) don['’]t untap during their controllers['’] untap steps$/, m => ({ s: 'rule', r: 'noUntap', f: noun(m[1])!.f })], [/^(?:You don['’]t lose unspent (?:(?:white|blue|black|red|green) )?mana as steps and phases end|If you would lose unspent mana, that mana becomes colorless instead)$/, () => ({ s: 'rule', r: 'keepmana' })],
  [/^Spells your opponents cast that target (~|you|creatures you control|.+?) cost \{(\d+)\} more to cast$/, m => { const n = m[1] === '~' || m[1] === 'you' ? null : noun(m[1]); return m[1] === 'you' || (m[1] !== '~' && (!n || n.rest)) ? null : { s: 'rule', r: 'targettax', n: +m[2], ...(n ? { f: n.f } : { to: 'self' as const }) }; }], [/^Untap (~|all permanents you control|each .+? you control|all .+? you control) during each other player['’]s untap step$/, m => { const n = m[1] === '~' ? null : noun(m[1].replace(/^(?:all|each) /, '')); return m[1] !== '~' && (!n || n.rest) ? null : { s: 'rule', r: 'untapall', ...(n ? { f: n.f } : { to: 'self' as const }) }; }],
  [/^(?:~|(.+?)) (?:saddles Mounts and )?crews Vehicles(?: and saddles Mounts)? as though its power were (\d) greater$/, m => (m[1] ? null : { s: 'rule', r: 'crewplus', n: +m[2] })], [/^Each creature you control (with toughness greater than its power )?assigns combat damage equal to its toughness rather than its power$/, m => ({ s: 'pump', on: { any: [{ types: ['creature'] }], ctrl: 'you', ...(m[1] ? { vs: [{ s: 'toughness', op: '>', n: { k: 'stat', s: 'power', of: { k: 'it' } } }] } : {}) } as Filter, kw: ['butts'] })],
  [/^Activated abilities of (artifacts|creatures)(?: your opponents control)? can['’]t be activated(?: unless they['’]re mana abilities)?$/, m => ({ s: 'pump', on: { any: [{ types: [sing(m[1])] }], ctrl: /opponents/.test(m[0]) ? 'opp' : undefined }, cant: ['activate'] })], [/^If ~ is in your opening hand, you may begin the game with it on the battlefield$/, () => ({ s: 'rule', r: 'openhand' })], [/^(?:A deck can have any number of cards named ~|~ can be your commander|Draft ~ face up|You can['’]t cast ~ during your first, second, or third turns of the game|Reveal ~ as you draft it.*|~ is all colors)$/, () => ({ s: 'rule', r: 'nowin' })],
  [/^(Equipped|Enchanted) creature can['’]t attack or block, and its activated abilities can['’]t be activated$/, () => ({ s: 'pump', on: 'attached', cant: ['attack', 'block', 'activate'] })],
  [/^All creatures able to block (~|enchanted creature|equipped creature) do so$/, m => ({ s: 'pump', on: m[1] === '~' ? 'self' : 'attached', kw: ['lure'] })], [/^(?:You may have ~ assign its combat damage as though it weren['’]t blocked)$/, () => ({ s: 'pump', on: 'self', kw: ['through'] })], [/^Creatures with power less than ~['’]s power can['’]t block (?:it|~|creatures you control)$/, () => ({ s: 'pump', on: 'self', noBy: [{ any: [{ types: ['creature'] }], vs: [{ s: 'power', op: '<', n: { k: 'stat', s: 'power', of: { k: 'self' } } }] }] })],
  [/^Your opponents can['’]t search libraries$/, () => ({ s: 'rule', r: 'nosearch', who: 'opp' })], [/^~ is all colors$/, () => ({ s: 'pump', on: 'self', colors: ['W', 'U', 'B', 'R', 'G'] })],
];

/** "~ gets +2/+2 and creatures you control have vigilance": two rules in one. */
function subjects(r: string, cd?: Cond): Static[] | null {
  for (const x of r.matchAll(/,? and (?=(?:other |each |all )?(?:creatures?|permanents?|lands?|artifacts?|enchantments?|[A-Z][a-z]+s|equipped creature|enchanted creature|~|you have|your opponents|spells) )/g)) { const rt = r.slice(x.index! + x[0].length), b = statics(rt[0].toUpperCase() + rt.slice(1)), a = b && statics(r.slice(0, x.index)); if (a && b) return [a, b].flat().map(y => ({ ...y, cond: cd && y.cond ? { c: 'every' as const, list: [cd, y.cond] } : cd ?? y.cond })); }
  return null;
}
function statics(l: string): Static | Static[] | null {
  l = l.replace(/\.$/, '');
  let m: RegExpMatchArray | null;
  const S = (x: Partial<Static>): Static => ({ k: 'static', s: 'pump', ...x }) as Static;
  if ((m = l.match(new RegExp(`^As long as your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is less than ${N}, ~ isn['’]t a creature$`)))) return S({ s: 'god', n: num(m[3]), counter: colorOf(m[1]) + (m[2] ? colorOf(m[2]) : '') });
  let cd: Cond | undefined, r = l;
  if ((m = r.match(/^(?:As long as|During) (.+?), (.+)$/))) {
    let k: Cond | null = null, rest = '';
    if (/^During your turn, /.test(r)) { k = { c: 'yourTurn' }; rest = r.slice(18); } else if (/^During turns other than yours, /.test(r)) { k = { c: 'notYourTurn' }; rest = r.slice(31); }
    else for (const x of r.matchAll(/, /g)) { k = cond(r.slice(11, x.index)); if (k) { rest = r.slice(x.index! + 2); break; } }
    if (!k) return null; cd = k; r = rest.replace(/^it /, /^(?:enchanted|equipped)/.test(l.slice(11)) ? 'Enchanted creature ' : '~ ').replace(/^(it['’]s )/, '~ is ').replace(/^(\w)/, x => x.toUpperCase());
  } else if ((m = r.match(/^As long as (.+?), (.+?)\. Otherwise, (.+)$/))) { void 0; }
  if (!cd && (m = l.match(/^As long as (.+?), (.+?)\. Otherwise, (.+)$/))) { const a = statics(`As long as ${m[1]}, ${m[2]}`), k = cond(m[1]), b = k && statics(/^it /.test(m[3]) ? '~' + m[3].slice(2) : m[3][0].toUpperCase() + m[3].slice(1)); return a && b && k ? [...[a].flat(), ...[b].flat().map(x => ({ ...x, cond: { c: 'not' as const, q: k } }))] : null; }
  if (cd) { /* read above */ } else if ((m = r.match(/^(.+) as long as (.+)$/)) && !/"[^"]* as long as /.test(r)) { const k = cond(m[2]); if (!k) return null; cd = k; r = m[1]; }

  for (const [re, fn] of REP) if ((m = r.match(re))) { const x = fn(m); if (x) return Array.isArray(x) ? x.map(y => S({ ...y, cond: cd ?? y.cond })) : S({ ...x, cond: cd ?? x.cond }); }
  if ((m = r.match(/^Affinity for (.+)$/))) { const n = noun(m[1]); return n && !n.rest && n.kind === 'perm' ? S({ s: 'cost', on: 'self', n: { k: 'count', f: { ...n.f, ctrl: 'you' }, zone: 'bf', mul: 1 } }) : null; }
  // How it enters.
  if (/^~ enters tapped$/.test(r)) return S({ s: 'etbTapped', cond: cd });
  if ((m = r.match(/^~ enters tapped unless (.+)$/))) {
    let u: RegExpMatchArray | null;
    if ((u = m[1].match(/^you control (?:(a|an|two or more|two or fewer|three or more) )(.+)$/))) { const n = noun(u[2]); if (n && !n.rest) { if (/fewer/.test(u[1])) return S({ s: 'etbTapped', unless: { f: { ...n.f, ctrl: 'you', other: true }, n: -2 } }); return S({ s: 'etbTapped', unless: { f: { ...n.f, ctrl: 'you', other: true }, n: num(u[1].split(' ')[0]) } }); } const k = cond(m[1]); return k ? S({ s: 'etbTapped', unless: { cond: k } }) : null; }
    if (/^you have two or more opponents$/.test(m[1])) return S({ s: 'etbTapped', unless: { opps: 2 } });
    if (/^a player has 13 or less life$/.test(m[1])) return S({ s: 'etbTapped', unless: { life: 13 } });
    if ((u = m[1].match(new RegExp(`^your opponents control ${N} or more (.+)$`)))) { const n = noun(u[2]); return n && !n.rest ? S({ s: 'etbTapped', unless: { f: { ...n.f, ctrl: 'opp' }, n: num(u[1]) } }) : null; }
    const k = cond(m[1]); return k ? S({ s: 'etbTapped', unless: { cond: k } }) : null;
  }
  if ((m = r.match(/^If you control (two|three|four) or more other lands, ~ enters tapped$/))) return S({ s: 'etbTapped', unless: { f: { any: [{ types: ['land'] }], ctrl: 'you', other: true }, n: -(num(m[1]) - 1) } });
  if ((m = r.match(/^As ~ enters, you may (?:pay (\d) life|reveal an? .+? card from your hand)\. If you don['’]t, (?:it|~) enters tapped$/))) return S({ s: 'etbTapped', unless: { reveal: true } });
  if ((m = r.match(new RegExp(`^(?:If (.+?), (?:it|~)|~) (?:enters|escapes) (tapped )?with (?:${AM}|a number of) (?:additional )?(\\S+(?: strike)?) counters? on it(.*)$`)))) {
    let n: Amount | null = m[3] ? amt(m[3]) : 1; if (n === null) return null;
    let cn: Cond | null = m[1] ? cond(m[1]) : cd ?? null; if (m[1] && !cn) return null; if (/^~ escapes/.test(r)) cn = { c: 'way', w: 'escape' };
    const ci = m[5].match(/^ if (.+)$/); if (ci) { cn = cond(ci[1]); if (!cn) return null; } else { const a = withTail(n, m[5].trim()); if (a === null) return null; n = a; }
    const e = S({ s: 'etbCounters', n, counter: m[4], cond: cn ?? undefined }); return m[2] ? [S({ s: 'etbTapped' }), e] : e;
  }
  if ((m = r.match(/^~['’]s power and toughness are each equal to (.+)$/))) { const a = valueOf(m[1]); return a !== null ? S({ s: 'cda', p: a, t: a }) : null; }
  if ((m = r.match(/^~['’]s power is equal to (.+?)(?: and its toughness is equal to that number plus (\d+))?$/))) { const a = valueOf(m[1]); return a !== null ? S({ s: 'cda', p: a, t: m[2] ? { k: 'sum', list: [a, +m[2]] } : undefined }) : null; }
  if ((m = r.match(/^~['’]s toughness is equal to (.+)$/))) { const a = valueOf(m[1]); return a !== null ? S({ s: 'cda', t: a }) : null; }
  if (/^~ attacks each (?:combat|turn) if able$/.test(r)) return S({ s: 'mustAttack', on: 'self', cond: cd });
  if (/^~ doesn['’]t untap during your untap step$/.test(r)) return S({ s: 'noUntap', on: 'self', cond: cd });
  if (/^(Enchanted|Equipped) (creature|permanent|artifact|land) doesn['’]t untap during its controller['’]s untap step$/.test(r)) return S({ s: 'noUntap', on: 'attached' });
  if ((m = r.match(/^(.+?) (can['’]t attack(?: or block)?|can['’]t block|can['’]t be blocked) unless (.+)$/)) && !cd) { const k = cond(m[3]), x = k && statics(`${m[1]} ${m[2]}`); return x && !Array.isArray(x) ? { ...x, cond: { c: 'not', q: k! } } : null; }
  r = r.replace(/^(.+? spells?) you cast ((?:of|with|that['’]s|that are) .+?) costs? \{/, '$1 $2 you cast cost {');
  // What things cost.
  if ((m = r.match(/^(.+?)(?: (you cast|your opponents cast|cast by your opponents|you cast from (?:anywhere other than your hand|exile|your graveyard)))? costs? \{(\d+|X)\} (less|more) to cast(?: for each (.+?))?(?: if (.+?))?(?:, where X is (.+?))?(?:\. This effect reduces only the amount of colored mana you pay)?$/))) {
    if (/This effect reduces only/.test(l)) return null;
    let ck = cd; const more = m[4] === 'more';
    if (m[6]) { const aim = m[6].match(/^it targets (?:an? |a )?(.+)$/); if (aim) { const n = noun(aim[1]); if (!n || n.rest || !/^This spell$|^~$/.test(m[1])) return null; return S({ s: 'cost', on: 'self', n: m[3] === 'X' ? null! : +m[3], more: more || undefined, acts: n.f, what: 'aim' }); } const k = cond(m[6]); if (!k) return null; ck = k; }
    let a: Amount | null = m[3] === 'X' ? (m[7] ? valueOf(m[7]) : null) : m[5] ? countOf(m[5]) : 1; if (a === null) return null; if (m[3] !== 'X') a = mulBy(a, +m[3]);
    if (/^This spell$|^~$/.test(m[1])) return S({ s: 'cost', on: 'self', n: a, cond: ck, more: more || undefined });
    let sub = m[1], nth = false; const fst = sub.match(/^The (first|second) (.+? spell|spell) you cast each turn$|^The (first) (.+? spell) you cast during each of your turns$/) ?? r.match(/^The (first|second) (.+? spell|spell) you cast (?:each turn|during each of your turns) costs/); if (fst) { sub = fst[2] ?? fst[4]; nth = true; }
    const n = noun(sub.replace(/^Each /, '')); if (!n || n.rest || n.kind !== 'spell') return null;
    const from = /anywhere other/.test(m[2] ?? '') ? ['gy', 'exile', 'cmd', 'lib'] as const : /exile/.test(m[2] ?? '') ? ['exile'] as const : /graveyard/.test(m[2] ?? '') ? ['gy'] as const : undefined;
    return S({ s: 'cost', f: { ...n.f, ctrl: undefined }, n: a, who: /opponents/.test(m[2] ?? '') || n.f.ctrl === 'opp' ? 'opp' : m[2] || nth ? 'you' : 'all', cond: ck, more: more || undefined, from: from ? [...from] : undefined, what: nth ? ((fst![1] ?? fst![3]) === 'second' ? 'second' : 'first') : undefined });
  }
  if ((m = r.match(/^(Equip abilities you activate|Activated abilities of (.+?)|Abilities you activate)(?: that target ~)? cost \{(\d+)\} (less|more) to activate(?:\. This effect can['’]t reduce the mana in that cost to less than one mana)?$/))) { const n = m[2] ? noun(m[2]) : null; if (m[2] && (!n || n.rest)) return null; return S({ s: 'cost', what: 'act', n: +m[3], more: m[4] === 'more' || undefined, acts: n?.f, equipOnly: /^Equip/.test(m[1]) || undefined, min: /less than one/.test(r) ? 1 : 0, cond: cd }); }
  // "<subject> <change>"
  if ((m = r.match(/^(~|(?:Enchanted|Equipped|Fortified) (?:creature|permanent|artifact|land|Vehicle|enchantment)|~ and paired creature) (.+)$/))) {
    const on = m[1] === '~' ? 'self' as const : 'attached' as const; let t = m[2].replace(/^each /, ''), x: Amount | null = null; const w = t.match(/^(.+?), where X is (.+)$/); if (w) { x = valueOf(w[2]); if (x === null) return null; t = w[1]; }
    let b = predicate(t); if (b && x !== null) b = fillX(b, x);
    if (b && on === 'attached') b = JSON.parse(JSON.stringify(b).replace(/"onSelf":true/g, '"onHost":true')) as Mods;
    if (b && !isX(b)) return S({ ...b, on, cond: cd });
    // "gets +1/+1 as long as…, and has flying as long as…" and "…and other Elves you control get +1/+1"
    { const y = subjects(r, cd); if (y) return y; }
    const parts = m[1] === '~' ? m[2].match(/^and (.+)$/) : null; if (parts) { const n = noun(parts[1]); if (n && n.kind === 'perm' && n.rest) { const q = predicate(n.rest); return q ? [S({ ...q, on: 'self', cond: cd }), S({ ...q, on: { ...n.f, other: true }, cond: cd })] : null; } }
    return null;
  }
  if ((m = r.match(/^Each of (?:those|these) creatures (.+)$/)) || (m = r.match(/^(?:As long as ~ is paired with another creature, )?(?:both|each of those) creatures (.+)$/i))) { const b = predicate(m[1]); return b ? [S({ ...b, on: 'self', cond: cd }), S({ ...b, on: 'paired', cond: cd })] : null; }
  { const y = subjects(r, cd); if (y) return y; }
  const n = noun(r.replace(/^(Each|All) /, ''));
  if (n && n.kind === 'perm' && !n.gy && !n.zone && n.rest) {
    if (n.f.any.some(a => a.subs?.some(x => ['when', 'whenever', 'at', 'you', 'each', 'if', 'as', 'your', 'damage', 'player', 'spell', 'skip', 'the', 'untap', 'activated', 'until'].includes(x)))) return null;
    let t = n.rest, x: Amount | null = null; const w = t.match(/^(.+?), where X is (.+)$/); if (w) { x = valueOf(w[2]); if (x === null) return null; t = w[1]; }
    const mana = t.match(/^ha(?:s|ve) "\{T\}: Add (.+?)\.?"$/); if (mana) { const o = manaOpts(mana[1]); if (o && o.n === 1 && !o.combo) return S({ s: 'grantMana', on: n.f, opts: o.opts, cond: cd }); }
    let b = predicate(t); if (b && x !== null) b = fillX(b, x);
    return b && !isX(b) ? S({ ...b, on: n.f, cond: cd }) : null;
  }
  return null;
}

export interface Parsed { ab: Ability[]; kw: string[]; kwN: Record<string, number>; left: string[] }

/** Wordings that say the same thing as a more common one, at a table of two. */
const ALIKE: [RegExp, string][] = [
  [/([Ss]earch your library for [^.]+?), where X is ([^.]+)\. Put (that card|it|them|those cards) (onto the battlefield(?: tapped)?|into your hand), then shuffle\./, '$1, put $3 $4, then shuffle, where X is $2.'],
  [/land card with a basic land type/g, 'Plains, Island, Swamp, Mountain, or Forest card'],
  [/^Whenever another creature dies, or a creature card is put into a graveyard from anywhere other than the battlefield, or a creature card leaves your graveyard,/, 'Whenever another creature dies or whenever a creature card is put into a graveyard from anywhere other than the battlefield or whenever a creature card leaves your graveyard,'],
  [/^Whenever enchanted player is attacked,/, 'Whenever you attack,'],
  [/^Spells your opponents cast that target ~ cost an additional (\d+) life to cast\.$/, 'Ward—Pay $1 life.'],
  [/([Ss]huffle your library, then exile the top card)\. Until end of turn, you may play that card/, '$1 of your library. Until end of turn, you may play that card'],
  [/\bAdd (six|seven|eight|ten) (\{\w\})\./, 'Add NMANA$1$2.'],

  [/([Yy]ou may play the exiled card without paying its mana cost) if ([^.]+)\./, 'If $2, you may play the exiled card without paying its mana cost.'],
  [/you may copy this spell and may choose a new target for the copy/, 'copy this spell. You may choose new targets for the copy'],
  [/^When the (?:third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|twelfth) (\S+) counter is put on ~,/, 'When there are NTH or more $1 counters on ~,'],
  [/Whenever an opponent attacks with creatures, if two or more of those creatures are attacking you(?: and\/or planeswalkers you control)?,/, 'Whenever an opponent attacks with two or more creatures,'],
  [/[Cc]hange the target of target (spell|instant or sorcery spell)(?: or ability)?(?: with a single target)?(?! or)/, 'Choose new targets for target $1'],
  [/[Yy]ou may choose new targets for target (spell|instant or sorcery spell)(?: or ability)?/, 'Choose new targets for target $1'],
  [/, except it enters with an additional \+1\/\+1 counter on it if it['’]s a creature, it enters with an additional loyalty counter on it if it['’]s a planeswalker, and it isn['’]t legendary/, ", except it isn't legendary and it enters with an additional +1/+1 counter on it"],
  [/^Enchanted (creature|permanent) is (an? [^.]+?) with base power and toughness (\d+\/\d+)(?: and has ([^.]+?))?, and it loses all other abilities, card types, and creature types\.$/, 'Enchanted $1 loses all abilities and is $2 with base power and toughness $3 and has $4.'],
  [/ and has \.$/, '.'], [/ Each opponent attacking that player does the same\.$/, ''],
  [/^(• )?Add ((?:\{\w\})+) for each card in target opponent['’]s hand\.$/, "$1Choose target opponent. Add $2 for each card in that player's hand."],
  [/The same is true for creature spells you control and creature cards you own that aren['’]t on the battlefield\.$/, ''],
  [/Whenever an opponent attacks you with two or more creatures, draws their second card each turn, or casts their second spell each turn,/, 'Whenever an opponent attacks with two or more creatures or whenever an opponent draws their second card each turn or whenever an opponent casts their second spell each turn,'],
];
const ORD = ['', '', '', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', '', 'twelfth'];
function alike(l: string): string { const nth = l.match(/^When the (\w+) \S+ counter is put on ~,/); for (const [re, to] of ALIKE) l = l.replace(re, to); l = l.replace(/NMANA(\w+?)(\{\w\})/, (_, n: string, c: string) => c.repeat(({ six: 6, seven: 7, eight: 8, ten: 10 } as Record<string, number>)[n])); return nth ? l.replace('NTH', ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'][ORD.indexOf(nth[1])] ?? 'NTH') : l; }
export function normalize(name: string, text: string, legendary: boolean): string[] {
  let t = text.replace(/\([^)]*\)/g, '').replace(/−/g, '-').replace(/’/g, "'");
  name = name.replace(/’/g, "'");
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Inside quotes a card's own name means the card itself, not whatever was handed the ability.
  const swap = (re: RegExp) => { t = t.split(/("[^"]*")/).map(p => (p[0] === '"' ? p.replace(re, '\u0003') : p.replace(re, '~'))).join(''); };
  swap(new RegExp(esc(name), 'g'));
  if (legendary) {
    const short = name.includes(',') ? name.split(',')[0] : name.split(/ (?:of|the|from) /)[0], first = name.split(/[ ,]/)[0];
    if (short !== name && (short.length > 2 || (name.includes(',') && short.length > 1))) swap(new RegExp(`(?<![\\w-])${esc(short)}(?![\\w-])`, 'g'));
    if (first !== short && first.length > 3 && !/^(The|Lady|Lord|King|Queen|Captain|Sir|Doctor|Black|White|Blue|Red|Green|Mistress|General|Commander|Master|Agent|Mother|Father|Brother|Sister|Princess|Prince|Professor|Chief|Elder|Grand|High|Arch\w*|Dragon|Angel|Demon|Knight|Goblin|Elf|Spirit|Shadow|Iron|Super|Spider)$/.test(first)) swap(new RegExp(`(?<![\\w-])${esc(first)}(?![\\w-])`, 'g'));
  }
  t = t.replace(/\b[Tt]his (creature|artifact|enchantment|land|Aura|Equipment|Vehicle|token|permanent|card|Mount|Spacecraft|Planet|Class|Fortification)\b/g, '~')
    .replace(/enters the battlefield/g, 'enters').replace(/enter the battlefield/g, 'enter')
    .replace(/(?<!would )\bleave the battlefield/g, 'leaves the battlefield')
    // Planeswalkers aren't in the game, so "player or planeswalker" is just "player".
    .replace(/\b(target player|target opponent|a player|an opponent|each opponent|that player|defending player) or planeswalker\b/g, '$1').replace(/\btarget creature or planeswalker\b/g, 'target creature').replace(/\b(a|each|another|that) creature or planeswalker\b/g, '$1 creature').replace(/\bcreatures and\/or planeswalkers\b/g, 'creatures').replace(/\bcreatures and planeswalkers\b/g, 'creatures').replace(/ or (?:a )?planeswalkers? (?:you|they) controls?\b/g, '').replace(/\bcreature and each planeswalker\b/g, 'creature').replace(/\bcreature, planeswalker, or battle\b/g, 'creature').replace(/\ba player or battle\b/g, 'a player')
    .replace(/\bcast or copy\b/g, 'cast').replace(/ and whenever you fully unlock a Room/g, '').replace(/^When ~ enter,/gm, 'When ~ enters,').replace(/^Whenever ~ attack,/gm, 'Whenever ~ attacks,').replace(/^When ~ die,/gm, 'When ~ dies,').replace(/\b(\w+)self\b/g, (a, w: string) => (/^(?:him|her)$/i.test(w) ? '~' : a));
  if (legendary) t = t.replace(/\b(He|She|he|she) (?=gets|gains|deals|enters|dies|attacks|has|can|becomes|is|fights|connives|explores|was|must|also|doesn)/g, x => (x[0] < 'a' ? 'It ' : 'it ')).replace(/\b(?:on|from|to|than|by|with) (?:him|her)\b/g, a => a.replace(/ \w+$/, ' it')).replace(/\b(?:sacrifice|exile|tap|untap|return|regenerate) (?:him|her)\b/g, a => a.replace(/ \w+$/, ' it')).replace(/\bhis or her\b/g, 'their').replace(/\b(?:his|her) (?=power|toughness|owner|counters|controller)/g, 'its ');
  return t.split('\n').map(x => alike(x.trim())).filter(Boolean);
}

const flagsOff = (s: string): { s: string; once?: boolean; twice?: boolean } => {
  let once: boolean | undefined, twice: boolean | undefined;
  s = s.replace(/\.? This ability triggers only once each turn\.?$/, () => { once = true; return '.'; }).replace(/\.? This ability triggers only twice each turn\.?$/, () => { twice = true; return '.'; }).replace(/\.? Do this only once each turn\.?$/, () => { once = true; return '.'; });
  return { s, once, twice };
};
const MC = '((?:\\{[^}]+\\})+)';
const CR: Filter = { any: [{ types: ['creature'] }], ctrl: 'you' };
const me: Sel = { k: 'self' };

/** Keywords with a cost or a number after them. Null when the line isn't one. */
function costed(l: string, spell: boolean): Ability[] | null {
  let m: RegExpMatchArray | null;
  const alt = (way: string, from: 'hand' | 'gy' | 'exile', cost: string, x: Partial<Extract<Ability, { k: 'alt' }>> = {}): Ability => ({ k: 'alt', way, from, cost, label: `${way[0].toUpperCase()}${way.slice(1)} ${cost}`.trim(), ...x });
  const act = (cost: Cost, d: Eff[], x: Partial<Extract<Ability, { k: 'act' }>> = {}): Ability => ({ k: 'act', cost, targets: [], do: d, text: l, ...x });
  const any = (s: string): { mana: string; extra?: Cost } | null => { const k = cost(s); if (!k) return null; const { mana = '', ...e } = k; return { mana, extra: Object.keys(e).length ? e : undefined }; };
  if ((m = l.match(/^(Morph|Megamorph|Disguise)(?: |—)(.+?)\.?$/))) { const k = cost(m[2]); return k ? [{ k: 'note', what: m[1].toLowerCase() }, act(k, [{ op: 'faceup', o: me, ...(m[1] === 'Megamorph' ? { hard: true } : {}) }], { from: 'gy', cond: { c: 'some', list: [] }, way: 'up' })] : null; }
  if ((m = l.match(/^(?:Flashback)(?: |—)(.+?)\.?$/))) { const k = any(m[1]); return k ? [alt('flashback', 'gy', k.mana, { extra: k.extra, exile: true })] : null; }
  if ((m = l.match(/^Harmonize (.+)$/))) return [alt('harmonize', 'gy', m[1], { exile: true })];
  if ((m = l.match(/^Mayhem (.+)$/))) return [alt('mayhem', 'gy', m[1], { cond: { c: 'did' } })];
  if (/^Retrace$/.test(l)) return [alt('retrace', 'gy', '', { printed: true, extra: { discard: 1, discardF: { any: [{ types: ['land'] }] } } })];
  if (/^Jump-start$/.test(l)) return [alt('jump-start', 'gy', '', { printed: true, extra: { discard: 1 }, exile: true })];
  if ((m = l.match(/^Beam me up (.+)$/))) return [alt('beam', 'gy', m[1], { extra: { bounce: { f: CR, n: 1 } }, exile: true, label: `Beam me up ${m[1]}` })];
  if ((m = l.match(/^Escape—(.+?)\.?$/))) { const k = any(m[1].replace(/Exile (\w+) other cards from your graveyard/, 'Exile $1 other cards from your graveyard')); return k ? [alt('escape', 'gy', k.mana, { extra: k.extra })] : null; }
  if ((m = l.match(/^Madness (.+)$/))) return [alt('madness', 'exile', m[1])];
  if ((m = l.match(new RegExp(`^Suspend (\\d+)—${MC}$`)))) return [act({ mana: m[2] }, [{ op: 'suspend' }], { from: 'hand', way: `suspend:${m[1]}`, sorcery: !spell || undefined })];
  if ((m = l.match(/^Foretell (.+)$/))) return [act({ mana: '{2}' }, [{ op: 'suspend' }], { from: 'hand', way: 'foretell', text: `Foretell: pay {2} now, cast it for ${m[1]} on a later turn` }), alt('foretell', 'exile', m[1])];
  if ((m = l.match(/^Plot (.+)$/))) return [act({ mana: m[1] }, [{ op: 'suspend' }], { from: 'hand', way: 'plot', sorcery: true, text: `Plot ${m[1]}: cast it free on a later turn` }), alt('plot', 'exile', '{0}')];
  if ((m = l.match(/^(Evoke|Dash|Blitz|Warp|Overload|Spectacle|Surge|Prowl|Freerunning|Sneak|Web-slinging|Emerge|Bestow|Awaken|Impending|Miracle|Cleave|Mutate)(?: (\d+))?(?: |—)(.+?)\.?$/))) {
    const k = any(m[3].replace(/^\d+—/, '')); if (!k) return null; const w = m[1].toLowerCase(), aw = l.match(/^(?:Awaken|Impending) (\d+)—(.+)$/), mana = aw ? aw[2] : k.mana;
    if (w === 'mutate' || w === 'cleave') return null;
    const cd: Record<string, Cond> = { spectacle: { c: 'lostLife' }, surge: { c: 'cast', n: 1 }, prowl: { c: 'cmp', a: { k: 'turn', s: 'cdealt', who: 'you' }, op: '>=', b: 1 }, freerunning: { c: 'cmp', a: { k: 'turn', s: 'cdealt', who: 'you' }, op: '>=', b: 1 } };
    const ex: Record<string, Cost> = { sneak: { bounce: { f: { ...CR, unblocked: true }, n: 1 } }, 'web-slinging': { bounce: { f: { ...CR, tapped: true }, n: 1 } }, emerge: { sac: CR } };
    return [alt(w, 'hand', mana, { cond: cd[w], extra: ex[w] ?? k.extra, step: w === 'sneak' ? 'blocks' : undefined, label: `${m[1]} ${mana}` }), ...(aw ? [{ k: 'note', what: w, n: +aw[1] } as Ability] : [])];
  }
  if ((m = l.match(/^(Cycling|Basic landcycling|Landcycling|([A-Z][a-z]+)cycling|Artifact landcycling|Nonbasic landcycling)(?: |—)(.+?)\.?$/)) && !/^Recycling/.test(l)) { const k = cost(m[3]); if (!k) return null; k.discardSelf = true; const t = m[1]; const f: Filter | null = t === 'Cycling' ? null : t === 'Basic landcycling' ? { any: [{ types: ['land'], supers: ['basic'] }] } : t === 'Landcycling' ? { any: [{ types: ['land'] }] } : t === 'Artifact landcycling' ? { any: [{ types: ['artifact', 'land'] }] } : t === 'Nonbasic landcycling' ? { any: [{ types: ['land'], not: ['basic'] }] } : { any: [{ subs: [m[2].toLowerCase()] }] }; return [act(k, f ? [{ op: 'search', f, n: 1, dest: 'hand' }] : [{ op: 'draw', n: 1, who: 'you' }], { from: 'hand' })]; }
  if ((m = l.match(new RegExp(`^Transmute ${MC}$`)))) return [act({ mana: m[1], discardSelf: true }, [{ op: 'search', f: { any: [{}], vs: [{ s: 'cmc', op: '=', n: { k: 'stat', s: 'cmc', of: me } }] }, n: 1, dest: 'hand' }], { from: 'hand', sorcery: true })];
  if ((m = l.match(new RegExp(`^Reinforce (\\d+)—${MC}$`)))) return [act({ mana: m[2], discardSelf: true }, [{ op: 'ctr', o: { k: 'target', i: 0 }, kind: '+1/+1', n: +m[1] }], { from: 'hand', targets: [{ what: 'obj', f: { any: [{ types: ['creature'] }] }, min: 1, max: 1 }] })];
  if ((m = l.match(new RegExp(`^(?:Commander )?[Nn]injutsu ${MC}$`)))) return [act({ mana: m[1], bounce: { f: { ...CR, unblocked: true }, n: 1 } }, [{ op: 'put', o: me, dest: 'bf', tapped: true }], { from: 'hand', step: 'blocks', way: 'ninjutsu' })];
  if ((m = l.match(new RegExp(`^Unearth ${MC}$`)))) return [act({ mana: m[1] }, [{ op: 'gy', o: me, dest: 'bf' }, { op: 'pump', o: me, p: 0, t: 0, kw: ['haste', 'unearthed'] }], { from: 'gy', sorcery: true })];
  if ((m = l.match(/^(Embalm|Eternalize|Encore)(?: |—)(.+?)\.?$/))) { const k = cost(m[2]); if (!k) return null; k.exileSelfGy = true; const w = m[1]; return [act(k, w === 'Encore' ? [{ op: 'copy', o: me, n: 1, mods: { kw: ['haste', 'mustattack', 'unearthed'] } }] : [{ op: 'copy', o: me, n: 1, mods: { colors: w === 'Embalm' ? ['W'] : ['B'], subs: ['zombie'], ...(w === 'Eternalize' ? { set: { p: 4, t: 4 } } : {}) } }], { from: 'gy', sorcery: true })]; }
  if ((m = l.match(new RegExp(`^Scavenge ${MC}$`)))) return [act({ mana: m[1], exileSelfGy: true }, [{ op: 'ctr', o: { k: 'target', i: 0 }, kind: '+1/+1', n: { k: 'stat', s: 'power', of: me } }], { from: 'gy', sorcery: true, targets: [{ what: 'obj', f: { any: [{ types: ['creature'] }] }, min: 1, max: 1 }] })];
  if ((m = l.match(new RegExp(`^Outlast ${MC}$`)))) return [act({ mana: m[1], tap: true }, [{ op: 'ctr', o: me, kind: '+1/+1', n: 1 }], { sorcery: true })];
  if ((m = l.match(/^Equip(?: ([a-zA-Z][\w ]*?))?(?: |—)((?:\{|[A-Z]).+?)\.?$/)) && !/^Equip(?:ped|ment)/.test(l)) { const k = cost(m[2].replace(/\. .*$/, '')); if (!k || /\. /.test(m[2])) return null; const n = m[1] ? noun(m[1]) : null; if (m[1] && (!n || n.rest)) return null; const f = n ? { ...n.f, ctrl: 'you' as const } : CR; if (n && !f.any[0].types && !f.cmdr) f.any[0].types = ['creature']; return [act(k, [{ op: 'attach', o: { k: 'target', i: 0 } }], { sorcery: true, equip: true, targets: [{ what: 'obj', f, min: 1, max: 1 }] })]; }
  if ((m = l.match(new RegExp(`^Fortify ${MC}$`)))) return [act({ mana: m[1] }, [{ op: 'attach', o: { k: 'target', i: 0 } }], { sorcery: true, targets: [{ what: 'obj', f: { any: [{ types: ['land'] }], ctrl: 'you' }, min: 1, max: 1 }] })];
  if ((m = l.match(new RegExp(`^Reconfigure ${MC}$`)))) return [{ k: 'note', what: 'reconfigure' }, act({ mana: m[1] }, [{ op: 'attach', o: { k: 'target', i: 0 } }], { sorcery: true, equip: true, targets: [{ what: 'obj', f: { ...CR, other: true }, min: 1, max: 1, other: true }] }), act({ mana: m[1] }, [{ op: 'attach', o: { k: 'it' }, until: undefined } as Eff], { sorcery: true, cond: { c: 'attachedHost' }, text: `Unattach ${m[1]}`, way: 'unattach' })];
  if ((m = l.match(/^(Kicker|Multikicker|Buyback|Squad|Offspring|Replicate|Entwine|Escalate)(?: |—)(.+?)\.?$/))) {
    const w = m[1].toLowerCase(), two = m[2].match(/^(.+?) and\/or (.+)$/); if (two && w === 'kicker') { const a = any(two[1]), b = any(two[2]); return a && b ? [{ k: 'kicker', cost: a.mana, extra: a.extra, way: 'kick:' + a.mana }, { k: 'kicker', cost: b.mana, extra: b.extra, way: 'kick:' + b.mana }] : null; }
    const k = any(m[2]); if (!k) return null;
    if (w === 'entwine' || w === 'escalate') return k.extra ? null : [{ k: 'note', what: w + ':' + k.mana }];
    const a: Ability = { k: 'kicker', cost: k.mana, extra: k.extra, back: w === 'buyback' || undefined, multi: ['multikicker', 'squad', 'replicate'].includes(w) || undefined, way: w };
    if (w === 'squad') return [a, { k: 'trig', on: [{ e: 'enters', self: true }], cond: { c: 'way', w }, text: l, targets: [], do: [{ op: 'copy', o: me, n: { k: 'kicks' } }] }];
    if (w === 'offspring') return [a, { k: 'trig', on: [{ e: 'enters', self: true }], cond: { c: 'way', w }, text: l, targets: [], do: [{ op: 'copy', o: me, n: 1, mods: { set: { p: 1, t: 1 } } }] }];
    if (w === 'replicate') return [a, { k: 'trig', on: [{ e: 'castself' }], cond: { c: 'way', w }, text: l, targets: [], do: [{ op: 'copyspell', o: me, n: { k: 'kicks' } }] }];
    return [a];
  }
  if ((m = l.match(/^Casualty (\d+)$/))) return [{ k: 'kicker', cost: '', extra: { sac: { ...CR, pow: ['>=', +m[1]] } }, way: 'casualty' }, { k: 'trig', on: [{ e: 'castself' }], cond: { c: 'way', w: 'casualty' }, text: l, targets: [], do: [{ op: 'copyspell', o: me }] }];
  if (/^Conspire$/.test(l)) return [{ k: 'kicker', cost: '', extra: { tapOther: { f: { ...CR, tapped: false }, n: 2 } }, way: 'conspire' }, { k: 'trig', on: [{ e: 'castself' }], cond: { c: 'way', w: 'conspire' }, text: l, targets: [], do: [{ op: 'copyspell', o: me }] }];
  if (/^Bargain$/.test(l)) return [{ k: 'kicker', cost: '', extra: { sac: { any: [{ types: ['artifact'] }, { types: ['enchantment'] }], ctrl: 'you' } }, way: 'bargain' }];
  if ((m = l.match(/^Teamwork (\d+)$/))) return [{ k: 'kicker', cost: '', extra: { tapPower: +m[1] }, way: 'teamwork' }];
  if ((m = l.match(/^Gift (?:a card|a tapped Fish|a Food|a Treasure|an Octopus|an extra turn)$/))) return /card/.test(l) ? [{ k: 'kicker', cost: '', way: 'gift' }, { k: 'note', what: 'gift:card' }] : /Fish/.test(l) ? [{ k: 'kicker', cost: '', way: 'gift' }, { k: 'note', what: 'gift:fish' }] : /Food/.test(l) ? [{ k: 'kicker', cost: '', way: 'gift' }, { k: 'note', what: 'gift:food' }] : /Treasure/.test(l) ? [{ k: 'kicker', cost: '', way: 'gift' }, { k: 'note', what: 'gift:treasure' }] : null;
  if (/^Demonstrate$/.test(l)) return [{ k: 'trig', on: [{ e: 'castself' }], text: l, targets: [], do: [{ op: 'may', do: [{ op: 'copyspell', o: me }, { op: 'as', who: 'opps', do: [{ op: 'copyspell', o: me }] }] }] }];
  if ((m = l.match(/^Echo(?: |—)(.+?)\.?$/))) { const k = cost(m[1]); return k ? [{ k: 'trig', on: [{ e: 'upkeep', who: 'you' }], cond: { c: 'fresh' }, text: l, targets: [], do: [{ op: 'unlesspay', ...(k.mana && Object.keys(k).length === 1 ? { mana: k.mana } : { cost: k }), who: 'you', do: [{ op: 'sac', o: me }] }] }] : null; }
  if ((m = l.match(new RegExp(`^Recover ${MC}$`)))) return [{ k: 'trig', on: [{ e: 'dies', f: { any: [{ types: ['creature'] }], own: 'you' } }], gy: true, text: l, targets: [], do: [{ op: 'may', cost: { mana: m[1] }, do: [{ op: 'gy', o: me, dest: 'hand' }], else: [{ op: 'exile', o: me }] }] }];
  if ((m = l.match(/^Cumulative upkeep(?: |—)(.+?)\.?$/))) { const k = cost(m[1]); return k && (Object.keys(k).length === 1) && (k.mana || k.life) ? [{ k: 'trig', on: [{ e: 'upkeep', who: 'you' }], text: l, targets: [], do: [{ op: 'ctr', o: me, kind: 'age', n: 1 }, { op: 'unlesspay', cost: { ...k, helpers: true }, who: 'you', do: [{ op: 'sac', o: me }] }] }] : null; }
  if ((m = l.match(/^Champion an? (.+)$/))) { const n = noun(m[1]); return n && !n.rest ? [{ k: 'trig', on: [{ e: 'enters', self: true }], text: l, targets: [], do: [{ op: 'exile', o: { k: 'pick', f: { ...n.f, ctrl: 'you', other: true }, n: 1 }, until: true }, { op: 'if', c: { c: 'did' }, not: true, do: [{ op: 'sac', o: me }] }] }] : null; }
  if ((m = l.match(/^Hideaway (\d+)$/))) return [{ k: 'trig', on: [{ e: 'enters', self: true }], text: l, targets: [], do: [{ op: 'peek', n: +m[1] }, { op: 'take', n: 1, dest: 'exile' }, { op: 'link' }, { op: 'rest', dest: 'bottom' }] }];
  if ((m = l.match(/^Devour (\d+)$/))) return [{ k: 'trig', on: [{ e: 'enters', self: true }], first: true, text: l, targets: [], do: [{ op: 'devour', n: +m[1], f: { ...CR, other: true } }] }];
  if ((m = l.match(/^Tribute (\d+)$/))) return [{ k: 'trig', on: [{ e: 'enters', self: true }], first: true, text: l, targets: [], do: [{ op: 'tribute', n: +m[1] }] }];
  if (/^Ravenous$/.test(l)) return [{ k: 'static', s: 'etbCounters', n: { k: 'X' }, counter: '+1/+1' }, { k: 'trig', on: [{ e: 'enters', self: true }], text: l, targets: [], do: [{ op: 'if', c: { c: 'cmp', a: { k: 'X' }, op: '>=', b: 5 }, do: [{ op: 'draw', n: 1, who: 'you' }] }] }];
  if (/^Sunburst$/.test(l)) return [{ k: 'static', s: 'etbCounters', n: { k: 'colorsSpent' }, counter: 'sunburst' }];
  if (/^Soulbond$/.test(l)) return [{ k: 'trig', on: [{ e: 'enters', self: true }, { e: 'enters', f: { ...CR, other: true } }], text: l, targets: [], do: [{ op: 'soulbond' }] }];
  if (/^Cipher$/.test(l)) return [{ k: 'note', what: 'cipher' }];
  if (/^Exploit$/.test(l)) return [{ k: 'trig', on: [{ e: 'enters', self: true }], text: l, targets: [], do: [{ op: 'evolve' }] }];
  if (/^Increment$/.test(l)) return [{ k: 'trig', on: [{ e: 'cast', f: { any: [{}] }, who: 'you' }], cond: { c: 'some', list: [{ c: 'cmp', a: { k: 'spent' }, op: '>', b: { k: 'stat', s: 'power', of: me } }, { c: 'cmp', a: { k: 'spent' }, op: '>', b: { k: 'stat', s: 'toughness', of: me } }] }, text: l, targets: [], do: [{ op: 'ctr', o: me, kind: '+1/+1', n: 1 }] }];
  if ((m = l.match(/^Rampage (\d+)$/))) return [{ k: 'trig', on: [{ e: 'blocked', self: true }], text: l, targets: [], do: [{ op: 'pump', o: me, p: { k: 'mul', a: { k: 'less', a: { k: 'count', f: { any: [{ types: ['creature'] }], vsSelf: true }, zone: 'bf', mul: 1 }, b: 1 }, by: +m[1] }, t: { k: 'mul', a: { k: 'less', a: { k: 'count', f: { any: [{ types: ['creature'] }], vsSelf: true }, zone: 'bf', mul: 1 }, b: 1 }, by: +m[1] }, kw: [] }] }];
  if (/^Provoke$/.test(l)) return [{ k: 'trig', on: [{ e: 'attacks', self: true }], text: l, targets: [{ what: 'obj', f: { any: [{ types: ['creature'] }], ctrl: 'opp' }, min: 0, max: 1 }], do: [{ op: 'untap', o: { k: 'target', i: 0 } }, { op: 'block', o: { k: 'target', i: 0 }, a: me }] }];
  if (/^Affinity for /.test(l)) return null;
  return null;
}

export function parseCard(name: string, type: string, text: string, mana = ''): Parsed {
  const out: Parsed = { ab: [], kw: [], kwN: {}, left: [] };
  const lines = normalize(name, text, /Legendary/.test(type));
  // Tables of die rolls belong to the line above them.
  for (let i = lines.length - 1; i > 0; i--) if (/^\d+(?:[—-]\d+|\+)? \| /.test(lines[i]) && !/^\d+\+ \|/.test(lines[i])) { lines[i - 1] += '\u0002' + lines[i]; lines.splice(i, 1); }
  const spell = /Instant|Sorcery/.test(type), xIn = /\{X\}/.test(mana);
  const main = { targets: [], do: [] } as Body;
  let hasMain = false, modal: Modes | undefined;
  const sctx = new Ctx(false);
  /** The game knows when this happens but not how to do it, so it stops there and shows you the words. */
  const guide = (on: Event[], text: string) => { if (!spell) out.ab.push({ k: 'trig', on, text, targets: [], do: [{ op: 'byhand', text }] }); };

  for (const [w, c] of Object.entries(LANDS)) if (new RegExp(`Land.*— .*\\b${w}\\b`, 'i').test(type)) out.ab.push(tapFor([c]));

  for (let i = 0; i < lines.length; i++) {
    if (/^Spree$/.test(lines[i])) { lines[i] = 'Choose one or more —'; out.kw.push('storied'); out.kw.pop(); } else if (/^Tiered$/.test(lines[i])) lines[i] = 'Choose one —';
    let l = lines[i], ever = false, boast = false, max: Cond | undefined;
    if ((/^(Exhaust|Power-up) — /.test(l))) { ever = true; l = l.replace(/^[\w-]+ — /, ''); }
    if (/^Boast — /.test(l)) { boast = true; l = l.slice(8); }
    if (/^Max speed — /.test(l)) { max = { c: 'cmp', a: { k: 'speed' }, op: '>=', b: 4 }; l = l.slice(12); }
    // Ability words carry no rules of their own.
    if (!/^(Choose|Ward|Equip|Cycling|Kicker|Flashback|Escape|Suspend|Morph|Megamorph|Evoke|Echo|Buyback|Cumulative|Reinforce|Awaken|Impending|Partner|Eternalize|Embalm|Forecast|Bestow|Disguise|Entwine|Escalate|Madness|Splice|Multikicker|\w+cycling|Craft|Prototype|Companion)/.test(l)) l = l.replace(/^[A-Z][A-Za-z'’!,. -]{1,40}? — (?=[A-Z~{])/, '');
    let m: RegExpMatchArray | null;

    if (HEAD.test(l) && i + 1 < lines.length && /^[•+]/.test(lines[i + 1])) {
      const mo = modes(lines.map((x, k) => (k === i ? l : x)), i, xIn);
      if (mo) {
        const block = lines.slice(i, i + mo.used).join(' '); i += mo.used - 1;
        const pre = l.replace(HEAD, x => (/^[,.:]/.test(x) ? x[0] : '')).trim();
        const op: Eff | null = mo.m && !mo.m.costs && !mo.m.more ? { op: 'modal', min: mo.m.min, max: mo.m.max, list: mo.m.list, labels: mo.m.labels, again: mo.m.again } : null;
        if (spell) { if (mo.m && !pre) { modal = mo.m; hasMain = true; continue; } if (op && pre) { const e = effects(pre, sctx); if (e) { main.do.push(...e, op); hasMain = true; continue; } } out.left.push(l); continue; }
        const tm = l.match(/^(?:When|Whenever|At) (.+)$/);
        if (tm) {
          let done = false, heard: Event[] | null = null;
          for (const x of tm[1].matchAll(/, /g)) {
            const ev = event(tm[1].slice(0, x.index)); if (!ev) continue; heard = ev.on; if (!mo.m) break;
            let rest = tm[1].slice(x.index! + 2), cd: Cond | undefined; const im = rest.match(/^if (.+?), (.+)$/); if (im) { const k = cond(im[1]); if (!k) break; cd = k; rest = im[2]; }
            const may = /^you may choose/.test(rest); if (/^(?:you may )?choose/i.test(rest)) { out.ab.push({ k: 'trig', on: ev.on, cond: cd ?? max, once: ev.once, targets: [], do: [], modes: may ? { ...mo.m, min: 0 } : mo.m, text: l }); done = true; break; }
            const lead = rest.replace(HEAD, y => (/^[,.:]/.test(y) ? y[0] : '')).replace(/[,.]? ?(?:When you do|If you do)?,?$/, '').trim(), c2 = new Ctx(true); if (ev.it) c2.it = ev.it; if (ev.that) c2.that = ev.that; const e = op && effects(lead, c2);
            if (e && op) { const last = LAST(e); if (/(?:When|If) you do, choose/.test(rest)) { if (last?.op === 'may') last.do.push(last.cost ? op : { op: 'if', c: { c: 'did' }, do: [op] }); else e.push({ op: 'if', c: { c: 'did' }, do: [op] }); } else e.push(op); out.ab.push({ k: 'trig', on: ev.on, cond: cd ?? max, once: ev.once, targets: c2.targets, do: e, text: l }); done = true; }
            break;
          }
          if (!done) { out.left.push(l); if (heard) guide(heard, block); }
          continue;
        }
        const am = l.match(/^([^:]+): Choose/i), k = am && cost(am[1]);
        if (k && op) { out.ab.push({ k: 'act', cost: k, text: l, targets: [], do: [op], ever: ever || undefined }); continue; }
        out.left.push(l); continue;
      }
    }

    // Keyword lines
    const ks = splitKw(l.replace(/\.$/, '').replace(/;/g, ','));
    const CO = '(?:white|blue|black|red|green)';
    if (/^(?:Protection|Hexproof) from /.test(l)) { const h = having(l.replace(/\.$/, '')[0].toLowerCase() + l.replace(/\.$/, '').slice(1)); if (h && !h.rest) { out.kw.push(...(h.m.kw ?? [])); continue; } }
    const kwOk = ks.every(k => {
      const lk = k.toLowerCase().replace(/’/g, "'");
      return KWSET.has(lk) || KWN.some(q => new RegExp(`^${q} (\\d+|\\{\\d+\\})$`).test(lk)) || new RegExp(`^(?:protection|hexproof) from ${CO}$|^from ${CO}$`).test(lk) || /^protection from (artifacts|creatures|everything|multicolored|monocolored|colorless|enchantments|each color|[a-z]+s)$/.test(lk) || /^ward—(?:pay \d+ life|discard a card|sacrifice an? \w+)$/.test(lk) || /^partner with /.test(lk);
    });
    if (kwOk && !(ks.length > 1 && /partner with/i.test(l))) {
      const rest: string[] = [];
      for (const k of ks) {
        const lk = k.toLowerCase().replace(/’/g, "'"), cap = k[0].toUpperCase() + k.slice(1), c = costed(cap, spell);
        if (/^partner with /.test(lk)) { out.kw.push('partner'); continue; }
        if (c) { out.ab.push(...c); out.kw.push(lk.split(' ')[0]); if (/ \d+$/.test(lk)) out.kwN[lk.split(' ')[0]] = +lk.split(' ')[1]; continue; }
        if (KWSET.has(lk)) out.kw.push(lk);
        else if (/^from /.test(lk)) out.kw.push('protection ' + lk);
        else if (/^protection from each color$/.test(lk)) out.kw.push(...['white', 'blue', 'black', 'red', 'green'].map(x => 'protection from ' + x));
        else if (/^protection|^hexproof from/.test(lk)) out.kw.push(lk);
        else if (/^ward—/.test(lk)) { const w = cost(k.slice(5).trim()); if (!w) { out.left.push(l); continue; } out.kw.push('ward'); out.kwN.ward = 0; out.ab.push({ k: 'note', what: 'ward', cost: w }); }
        else {
          const q = lk.match(/^(\w+) \{?(\d+)\}?$/)!;
          if (['dredge'].includes(q[1])) { out.ab.push({ k: 'note', what: 'dredge', n: +q[2] }); out.kw.push('dredge'); continue; }
          out.kw.push(q[1]); out.kwN[q[1]] = +q[2];
          if (q[1] === 'crew') out.ab.push({ k: 'act', cost: {}, crew: +q[2], targets: [], do: [], text: l });
          if (q[1] === 'saddle') out.ab.push({ k: 'act', cost: {}, saddle: +q[2], sorcery: true, targets: [], do: [], text: l });
          if (q[1] === 'backup') rest.push('backup');
        }
      }
      if (rest.includes('backup')) {
        // Whatever is printed below is shared with the creature that gets the counter.
        const below = parseCard('\u0001', 'Creature', lines.slice(i + 1).join('\n').replace(/~/g, 'this creature'));
        if (below.left.length) { out.left.push(l); continue; }
        const mods: Mods = { ab: below.ab, kw: [] }; for (const k of below.kw) give(mods, k, below.kwN[k]);
        out.ab.push({ k: 'trig', on: [{ e: 'enters', self: true }], text: l, targets: [{ what: 'obj', f: { any: [{ types: ['creature'] }] }, min: 1, max: 1 }], do: [{ op: 'ctr', o: { k: 'target', i: 0 }, kind: '+1/+1', n: out.kwN.backup }, { op: 'if', c: { c: 'is', o: { k: 'target', i: 0 }, f: { any: [{}], other: true } }, do: [{ op: 'pump', o: { k: 'target', i: 0 }, p: 0, t: 0, kw: mods.kw ?? [], mods: { ab: mods.ab } }] }] });
      }
      continue;
    }

    // Handled when the Aura is cast: the creature comes back and the Aura goes on it.
    if (/^When ~ enters, if it['’]s on the battlefield, it (?:loses "enchant|becomes an Aura with "enchant creature put onto)/.test(l) && out.ab.some(a => a.k === 'enchant' && a.gy)) {
      if (/sacrifices? it|sacrifice (?:it|that creature)/.test(l)) out.ab.push({ k: 'trig', on: [{ e: 'leaves', self: true }], text: 'When ~ leaves the battlefield, the creature is sacrificed.', targets: [], do: [{ op: 'sac', o: { k: 'attached' } }] });
      if (/tapped/.test(l)) out.ab.push({ k: 'trig', on: [{ e: 'enters', self: true }], text: 'It returns tapped.', targets: [], do: [{ op: 'tap', o: { k: 'attached' } }] }); continue;
    }
    if ((m = l.match(/^Enchant (.+)$/))) {
      if (/^creature card in (?:a|your) graveyard$/.test(m[1])) { out.ab.push({ k: 'enchant', f: { any: [{ types: ['creature'] }] }, gy: true }); continue; }
      if (/^(player|opponent)$/.test(m[1])) { out.ab.push({ k: 'enchant', f: { any: [{}] }, player: m[1] === 'player' ? 'any' : 'opp' }); continue; }
      const n = noun(m[1]);
      if (n && !n.rest && !n.gy) { out.ab.push({ k: 'enchant', f: n.f }); continue; }
      out.left.push(l); continue;
    }
    { const k = costed(l, spell); if (k) { out.ab.push(...k); continue; } }
    if ((m = l.match(new RegExp(`^This spell costs ${MC} more to cast for each target beyond the first\\.?$`)))) { out.ab.push({ k: 'note', what: 'strive:' + m[1] }); continue; }
    if ((m = l.match(/^(?:If ~ hasn['’]t been exerted this turn, you|You) may exert ~ as it attacks\.(?: When you do, (.+))?$/))) { const b = m[1] ? body(m[1], true, me) : { targets: [], do: [] as Eff[] }; if (b) { out.ab.push({ k: 'trig', on: [{ e: 'attacks', self: true }], text: l, targets: [], do: [{ op: 'may', do: [{ op: 'exert' }, ...(b.targets.length ? [{ op: 'aim', b } as Eff] : b.do)] }] }); continue; } out.left.push(l); continue; }
    if (/^Station$/.test(l)) {
      const at = text.match(/artifact creature at (\d+)\+/), ch: Amount = { k: 'counters', of: me, c: 'charge' };
      out.ab.push({ k: 'act', cost: { tapOther: { f: { any: [{ types: ['creature'] }], ctrl: 'you', tapped: false, other: true }, n: 1 } }, sorcery: true, text: 'Station: tap another creature, put charge counters equal to its power on ~', targets: [], do: [{ op: 'ctr', o: me, kind: 'charge', n: { k: 'stat', s: 'power', of: { k: 'it' } } }] });
      if (at) out.ab.push({ k: 'static', s: 'pump', on: 'self', types: ['creature'], cond: { c: 'cmp', a: ch, op: '>=', b: +at[1] } }); continue;
    }
    if ((m = l.match(/^(\d+)\+ \| (.+)$/))) {
      const p = parseCard('\u0001', /Land/.test(type) ? 'Land' : 'Artifact', m[2]), need: Cond = { c: 'cmp', a: { k: 'counters', of: me, c: 'charge' }, op: '>=', b: +m[1] }; if (p.left.length) { out.left.push(l); continue; }
      const mods: Mods = { kw: [] }; for (const k of p.kw) give(mods, k, p.kwN[k]); if (mods.kw!.length) out.ab.push({ k: 'static', s: 'pump', on: 'self', kw: mods.kw, cond: need });
      for (const a of [...p.ab, ...(mods.ab ?? [])]) out.ab.push(a.k === 'trig' || a.k === 'act' || a.k === 'static' ? { ...a, cond: a.cond ? { c: 'every', list: [need, a.cond] } : need } : a); continue;
    }
    if ((m = l.match(/^\{T\}: Add (.+?)\. If (.+?), add (.+?) instead\.?$/))) { const a = manaOpts(m[1]), k = cond(m[2]), b = manaOpts(m[3].replace(/ of that type$/, ' of any type that a land you control could produce').replace(/^three mana of any type that/, 'three mana of any type that')); if (a && k && b) { const t = (o: NonNullable<ReturnType<typeof manaOpts>>, q: Cond): Ability => ({ k: 'act', cost: { tap: true }, mana: true, cond: q, targets: [], do: [{ op: 'mana', ...o }], text: l }); out.ab.push(t(a, { c: 'not', q: k }), t(b, k)); continue; } out.left.push(l); continue; }
    if (/^Splice onto (?:Arcane|instant or sorcery) /.test(l)) { continue; }
    if ((m = l.match(/^As an additional cost to cast (?:this spell|~), (.+?)\.?$/))) {
      const t = m[1], or = t.match(/^(.+?) or (pay .+|discard .+|sacrifice .+)$/), opt = t.match(/^you may (.+)$/);
      if (opt) { const k = cost(opt[1]); if (k) { const { mana: mn = '', ...e } = k; out.ab.push({ k: 'kicker', cost: mn, extra: Object.keys(e).length ? e : undefined, way: 'opt' }); } else out.left.push(l); continue; }
      const k = cost(t[0].toUpperCase() + t.slice(1)), a = !k && or ? cost(or[1]) : null, b = a && cost(or![2]);
      if (k) out.ab.push({ k: 'addcost', cost: k }); else if (a && b) out.ab.push({ k: 'addcost', cost: a, or: b }); else out.left.push(l);
      continue;
    }
    // Other ways to pay.
    if ((m = l.match(/^(?:If (.+?), you|You) may (.+?) rather than pay (?:this spell['’]s|~['’]s) mana cost(?: if (.+?))?\.?$/))) { m[1] ??= m[3]; const k = cost(m[2]), cd = m[1] ? cond(m[1]) : null; if (k && (!m[1] || cd)) { const { mana: mn = '', ...e } = k; out.ab.push({ k: 'alt', way: 'instead', from: 'hand', cost: mn, extra: Object.keys(e).length ? e : undefined, cond: cd ?? undefined, label: m[2][0].toUpperCase() + m[2].slice(1) }); } else out.left.push(l); continue; }
    if ((m = l.match(/^If (.+?), you may cast (?:this spell|~) without paying its mana cost\.?$/))) { const cd = cond(m[1]); if (cd) out.ab.push({ k: 'alt', way: 'free', from: 'hand', cost: '{0}', cond: cd, label: 'Without paying its mana cost' }); else out.left.push(l); continue; }
    if ((m = l.match(/^You may cast (?:this spell|~) as though it had flash(?: if (.+?))?\.?(?: If you cast it any time a sorcery couldn['’]t have been cast, .+)?$/))) { const pay = m[1]?.match(/^you pay ((?:\{[^}]+\})+) more to cast it$/), cd = m[1] && !pay ? cond(m[1]) : null; if (pay) { out.ab.push({ k: 'note', what: 'flashfor:' + pay[1] }); continue; } if (m[1] && !cd) { out.left.push(l); continue; } if (/couldn['’]t/.test(l)) { out.left.push(l); continue; } out.ab.push({ k: 'only', cond: cd ?? undefined, step: 'flash' }); continue; }
    if ((m = l.match(/^You may cast ~ from (your graveyard|exile)(?: as long as (.+?)| by (.+?) in addition to paying its other costs)?\.?$/))) { const cd = m[2] ? cond(m[2]) : null, ex = m[3] ? cost(m[3].replace(/^(\w+)ing /, (_, x: string) => ({ discard: 'Discard ', pay: 'Pay ', sacrific: 'Sacrifice ', exil: 'Exile ', remov: 'Remove ', return: 'Return ', tapp: 'Tap ' } as Record<string, string>)[x] ?? x + ' ')) : null; if ((!m[2] || cd) && (!m[3] || ex)) { out.ab.push({ k: 'alt', way: 'again', from: m[1] === 'exile' ? 'exile' : 'gy', cost: ex?.mana ?? '', printed: true, extra: ex ? { ...ex, mana: undefined } : undefined, cond: cd ?? undefined, label: 'From your graveyard' }); continue; } out.left.push(l); continue; }
    if ((m = l.match(/^Cast this spell only (?:(during (?:combat|your turn|the declare attackers step)|if .+?|before .+?)(?: and only if (.+?))?)\.?$/))) { const d = m[1], cs: Cond[] = []; let step: string | undefined; if (/declare attackers|during combat/.test(d)) step = /attackers/.test(d) ? 'attacks' : 'combat'; else if (/your turn/.test(d)) cs.push({ c: 'yourTurn' }); else if (/^if/.test(d)) { const k = cond(d.slice(3)); if (!k) { out.left.push(l); continue; } cs.push(k); } else { out.left.push(l); continue; } if (m[2] && !/you['’]ve been attacked this step/.test(m[2])) { const k = cond(m[2]); if (!k) { out.left.push(l); continue; } cs.push(k); } if (m[2] && /attacked this step/.test(m[2])) cs.push({ c: 'notYourTurn' }); out.ab.push({ k: 'only', cond: cs.length ? { c: 'every', list: cs } : undefined, step }); continue; }
    if (/^(?:X can['’]t be 0|You can['’]t cast this spell.*|Remove ~ from your deck.*)\.?$/.test(l)) { if (/^X/.test(l)) continue; }

    // As it enters
    if ((m = l.match(/^(?:~ enters tapped\. )?As (?:~|it) enters, (.+?)\.?$/)) && !/enters tapped$/.test(m[1])) {
      const tapped = /^~ enters tapped/.test(l); let q: RegExpMatchArray | null, d: Eff[] | null = null;
      if ((q = m[1].match(/^choose (?:a|an) (creature type|color|opponent|player|basic land type)(?: other than (\w+))?$/)) && q[1] !== 'basic land type') d = [{ op: 'choose', what: q[1] === 'color' ? 'color' : q[1] === 'creature type' ? 'type' : 'player', not: q[2]?.toLowerCase() }];
      else if ((q = m[1].match(/^you may (put a \+1\/\+1 counter on ~)$/))) d = [{ op: 'may', do: [{ op: 'ctr', o: me, kind: '+1/+1', n: 1 }] }];
      if (d) { if (tapped) out.ab.push({ k: 'static', s: 'etbTapped' }); out.ab.push({ k: 'trig', on: [{ e: 'enters', self: true }], first: true, text: l, targets: [], do: d }); continue; }
    }
    if ((m = l.match(/^You may have ~ enter(?: tapped)? as a copy of (?:any|a) (.+?)(?:, except (.+?))?\.?$/))) { const n = noun(m[1].replace(/ on the battlefield$/, '')), plus = m[2]?.match(/(?:^|,? and )it enters with an additional \+1\/\+1 counter on it/), rest2 = m[2]?.replace(/(?:^|,? and )it enters with an additional \+1\/\+1 counter on it/, ''), x = rest2 ? exceptions(rest2) : undefined; if (n && !n.rest && !n.gy && (!rest2 || x)) { if (plus) out.ab.push({ k: 'trig', on: [{ e: 'enters', self: true }], text: 'It enters with an additional +1/+1 counter.', targets: [], do: [{ op: 'if', c: { c: 'is', o: me, f: { any: [{ types: ['creature'] }] } }, do: [{ op: 'ctr', o: me, kind: '+1/+1', n: 1 }] }] }); out.ab.push({ k: 'trig', on: [{ e: 'enters', self: true }], first: true, text: l, targets: [], do: [{ op: 'clone', f: n.f, mods: x ?? undefined }] }); continue; } }

    // Triggers
    if (spell && /^(?:When|Whenever|At) /.test(l) && !/^When you cast this spell/.test(l)) { const e = effects(l, sctx); if (e && !isX(e)) { main.do.push(...e); hasMain = true; continue; } }
    if ((m = l.match(/^(?:When|Whenever|At) (.+)$/)) && !/^Whenever (?:enchanted (?:land|Forest|permanent) is|you) tap/.test(l)) {
      const rest = m[1];
      let done = false, heard: Event[] | null = null;
      for (const cm of rest.matchAll(/, /g)) {
        const ev = event(rest.slice(0, cm.index));
        if (!ev) continue;
        heard = ev.on;
        const fl = flagsOff(rest.slice(cm.index! + 2)); let eff = fl.s, cd: Cond | undefined = max;
        if (/^if /.test(eff) && !/^if .+? would /.test(eff)) { let hit = false; for (const x of eff.matchAll(/, /g)) { const k = cond(eff.slice(3, x.index)); if (k) { const q = about(k, ev.it); cd = max ? { c: 'every', list: [max, q] } : q; eff = eff.slice(x.index! + 2); hit = true; break; } } if (!hit) break; }
        const self = ev.on.some(e => (e.e === 'enters' && 'self' in e && e.self) || e.e === 'castself');
        const b = body(eff, true, /^if (?:enchanted|equipped) /.test(fl.s) ? { k: 'attached' } : ev.it, ev.that, xIn && self);
        if (!b) break;
        out.ab.push({ k: 'trig', on: ev.on, cond: cd, once: ev.once || fl.once, twice: fl.twice, text: l, gy: /~ from your graveyard|~ is in your graveyard/.test(l) && !ev.on.some(e => 'self' in e && e.self) || undefined, ...b });
        done = true; break;
      }
      if (!done) { out.left.push(l); if (heard) guide(heard, l); }
      continue;
    }

    // Activated abilities
    if (!spell && (m = l.match(/^((?:\{|Tap |Sacrifice |Pay |Discard |Remove |Exile |Return |Mill |Collect |Put |Exert |Reveal |Waterbend )[^:"]*): (.+)$/))) {
      const k = cost(m[1]);
      let eff = m[2], sorcery = false, once = boast, early = false, only: Cond | undefined = max, step: 'upkeep' | 'combat' | undefined, bad = false, evr = ever, xOk = !!k?.mana?.includes('{X}') || !!k?.xOf;
      for (let am: RegExpMatchArray | null; (am = eff.match(/^(.*?)\.? ?(?:Activate(?: this ability)? only |This ability can['’]t be activated |and only )((?:as a sorcery|once each turn|once|during your turn, before attackers are declared|during your turn|during your upkeep|during combat|if .+?))(?: and only (once each turn|once|as a sorcery|if .+?))?\.?$/));) {
        eff = am[1] || eff; for (const w of [am[2], am[3]]) { if (!w) continue; if (w === 'as a sorcery') sorcery = true; else if (w === 'once each turn') once = true; else if (w === 'once') evr = true; else if (/before attackers/.test(w)) { early = true; only = only ?? { c: 'yourTurn' }; } else if (w === 'during your turn') only = only ? { c: 'every', list: [only, { c: 'yourTurn' }] } : { c: 'yourTurn' }; else if (/upkeep/.test(w)) step = 'upkeep'; else if (/combat/.test(w)) step = 'combat'; else { const c2 = cond(w.slice(3).replace(/^there are ((?!.* among ).+) cards in your graveyard$/, '$1 cards are in your graveyard')); if (!c2) { bad = true; break; } only = only ? { c: 'every', list: [only, c2] } : c2; } }
        if (bad) break;
      }
      if (bad || !k) { out.left.push(l); continue; }
      if (boast) only = { c: 'selfAttacked' };
      let cheaper: Amount | undefined; const ch = eff.match(/^(.+?)\.? This ability costs \{(\d+)\} less to activate for each (.+?)\.?$/); if (ch) { const a = countOf(ch[3]); if (a === null) { out.left.push(l); continue; } cheaper = mulBy(a, +ch[2]); eff = ch[1]; }
      const cc = eff.match(/^(.+?)\.? This ability costs \{(\d+)\} less to activate if (.+?)\.?$/); if (cc) { const q = cond(cc[3]); if (!q) { out.left.push(l); continue; } cheaper = { k: 'when', c: q, a: +cc[2] }; eff = cc[1]; }
      const cx = eff.match(/^(.+?)\.? This ability costs \{X\} less to activate, where X is (.+?)\.?$/); if (cx) { const a = valueOf(cx[2]); if (a === null) { out.left.push(l); continue; } cheaper = a; eff = cx[1]; }
      // Mana that can only be spent on some things.
      let bonus: Extract<Ability, { k: 'act' }>['bonus'];
      const ride = eff.match(/ (?:When (?:that mana is spent|you spend this mana) to cast (?:a|an) (.+?), (.+)|If (?:that mana|any of that mana|this mana) is spent (?:on|to cast) (?:a|an) (.+?), ((?:it|that (?:spell|creature)) (?:gains haste until end of turn|enters with an additional \+1\/\+1 counter on it)|scry \d))\.?$/);
      if (ride) {
        const kin = / that shares a creature type with your commander$/, raw = ride[1] ?? ride[3], n = noun(raw.replace(kin, '')), up = /haste|counter/.test(ride[4] ?? ''), d = ride[4] && /haste/.test(ride[4]) ? [{ op: 'pump', o: me, p: 0, t: 0, kw: ['haste'] } as Eff] : up ? [{ op: 'ctr', o: me, kind: '+1/+1', n: 1 } as Eff] : body((ride[2] ?? ride[4]) + '.', true)?.do;
        if (n && !n.rest && d) { bonus = { f: { ...n.f, ...(kin.test(raw) ? { kin: true } : {}) }, do: d, enters: up || undefined }; eff = eff.slice(0, ride.index); }
      }
      let onlyFor: { spell?: Filter; act?: Filter; any?: boolean; sure?: boolean } | undefined; const sure = /, and that spell can['’]t be countered\.?$/.test(eff); if (sure) eff = eff.replace(/, and that spell can['’]t be countered\.?$/, '.');
      const sp = eff.match(/^(Add .+?)\. Spend this mana only (?:to (cast (.+?)|activate abilities(?: of (.+?))?)(?: or (?:to )?activate (?:an ability|abilities)(?: of (.+?))?)?|on costs that .+?)\.?$/);
      if (sp) { const f = sp[3] ? noun(sp[3].replace(/^(?:an? )/, '')) : null, a = sp[4] ?? sp[5]; const g = a ? noun(a.replace(/^(?:an? )/, '').replace(/ sources?$/, ' permanent')) : null; if ((sp[3] && (!f || f.rest)) || (a && (!g || g.rest)) || (!sp[2])) { out.left.push(l); out.ab.push({ k: 'act', cost: k, text: l, targets: [], do: [{ op: 'byhand', text: eff }] }); continue; } onlyFor = { spell: f?.f, act: g ? { ...g.f, ctrl: undefined } : /abilit/.test(eff) ? { any: [{}] } : undefined }; if (sure) onlyFor.sure = true; eff = sp[1]; } else if (sure) { out.left.push(l); continue; }
      const b = body(eff, true, k.sac || k.discard || k.exileGy || k.tapOther ? { k: 'it' } : me, undefined, xOk);
      if (b) {
        const mn = b.do.length > 0 && b.do[0].op === 'mana' && b.targets.length === 0 && b.do.every(e => e.op === 'mana' || (e.op === 'dmg' && e.who === 'you') || (e.op === 'life' && e.who === 'you') || (e.op === 'pctr'));
        out.ab.push({ k: 'act', cost: k, sorcery: sorcery || undefined, once: once || undefined, ever: evr || undefined, early: early || undefined, cond: only, step, mana: mn || undefined, only: onlyFor, bonus: mn ? bonus : undefined, cheaper, from: k.exileSelfHand || /^Put ~ from your hand/.test(eff) ? 'hand' : k.exileSelfGy || (/from your graveyard/.test(eff) && /(?:Return|Put|Cast) ~/.test(eff)) ? 'gy' : k.discardSelf ? 'hand' : undefined, text: l, ...b });
        continue;
      }
      out.ab.push({ k: 'act', cost: k, sorcery: sorcery || undefined, once: once || undefined, cond: only, text: l, targets: [], do: [{ op: 'byhand', text: eff }] });
      out.left.push(l); continue;
    }

    if (spell) {
      const cs = statics(l);
      if (cs && !Array.isArray(cs) && ((cs.s === 'cost' && cs.on === 'self') || cs.r === 'uncounterable')) { out.ab.push(cs); continue; }
      const after = /^Exile ~\.?$/.test(l); if (after) { main.do.push({ op: 'pump', o: me, p: 0, t: 0, kw: ['exiled'] }); hasMain = true; continue; }
      const xIn2 = xIn || out.ab.some(a => a.k === 'addcost' && a.cost.xOf);
      const e = effects(l.replace(/(?<=\. )Exile ~\.?$/, () => { main.do.push({ op: 'pump', o: me, p: 0, t: 0, kw: ['exiled'] }); return ''; }).trim(), sctx);
      if (e && (xIn2 || !isX([e, sctx.targets]))) { main.do.push(...e); hasMain = true; continue; }
      out.left.push(l); continue;
    }

    const st = statics(l);
    if (st) { out.ab.push(...(Array.isArray(st) ? st : [st]).map(x => (max ? { ...x, cond: x.cond ? { c: 'every' as const, list: [max!, x.cond] } : max } : x))); continue; }
    // Two rules on one line.
    const parts = sentences(l);
    if (parts.length > 1) {
      const subj = parts[0].match(/^(?:Enchanted|Equipped|Fortified) \w+/)?.[0] ?? '~', all = parts.map((p, k) => statics(k && /^It /.test(p) ? p.replace(/^It /, subj + ' ') : p));
      if (all.every(Boolean)) { out.ab.push(...(all.flat() as Static[])); continue; }
      const sub = parts.map(p => parseCard('\u0001', type, p)); if (parts.every(p => /^(?:When|Whenever|At|~|Enchanted|Equipped|As|You|Creatures|Other|\{)/.test(p)) && sub.every(p => !p.left.length)) { out.ab.push(...sub.flatMap(p => p.ab)); continue; }
    }
    if (/This effect doesn['’]t remove (?:~|Auras)/.test(l)) { const q = statics(l.replace(/\.? This effect doesn['’]t remove .+$/, '')); if (q) { out.ab.push(...(Array.isArray(q) ? q : [q])); continue; } }
    out.left.push(l);
  }
  if (hasMain && sctx.targets.length > 1) main.do = tidy(main.do, sctx)!;
  if (hasMain) out.ab.unshift({ k: 'spell', targets: sctx.targets, do: main.do, modes: modal });
  if (spell && !hasMain && !out.left.length) out.left.push(text || 'No rules text');
  return out;
}

export function tapFor(opts: string[]): Ability {
  return { k: 'act', cost: { tap: true }, mana: true, targets: [], do: [{ op: 'mana', opts, n: 1 }], text: `{T}: Add ${opts.map(o => `{${o}}`).join(' or ')}.` };
}
