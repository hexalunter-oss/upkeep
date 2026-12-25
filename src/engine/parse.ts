import type { Ability, Amount, Body, Cond, Cost, Eff, Event, Filter, Sel, Static, TargetSpec, TokenSpec, Who } from './types';
import { colorOf, countOf, N, noun, num, sing, valueOf } from './text';

export const KEYWORDS = ['flying', 'reach', 'trample', 'deathtouch', 'lifelink', 'vigilance', 'haste', 'first strike', 'double strike', 'menace',
  'hexproof', 'shroud', 'indestructible', 'defender', 'flash', 'prowess', 'fear', 'intimidate', 'skulk', 'shadow', 'horsemanship', 'exalted', 'persist', 'undying',
  'changeling', 'devoid', 'infect', 'wither', 'battle cry', 'cascade', 'extort', 'melee', 'partner', 'training', 'mentor', 'riot', 'unleash', 'ingest', 'myriad',
  'islandwalk', 'swampwalk', 'forestwalk', 'mountainwalk', 'plainswalk', 'evolve', 'convoke', 'improvise', 'split second', 'storm', 'delve', 'flanking', 'living weapon', 'for mirrodin!'];
const KWN = ['ward', 'toxic', 'annihilator', 'bushido', 'afterlife', 'fabricate', 'rampage', 'poisonous', 'modular', 'renown', 'dredge', 'mobilize', 'crew', 'soulshift', 'bloodthirst', 'afflict', 'frenzy', 'vanishing', 'fading'];
const KWSET = new Set(KEYWORDS);

/** Keywords that only work when printed on the card, so handing them out can't be done automatically. */
const OWN = new Set(['infect', 'battle cry', 'cascade', 'extort', 'melee', 'partner', 'training', 'mentor', 'riot', 'unleash', 'ingest', 'myriad', 'evolve', 'convoke', 'improvise', 'split second', 'storm', 'delve', 'flanking', 'living weapon', 'for mirrodin!', 'prowess', 'exalted', 'undying', 'persist', 'changeling', 'devoid']);
const given = (s: string) => { const k = kwList(s); return k?.some(x => OWN.has(x)) ? null : k; };

class Ctx {
  targets: TargetSpec[] = [];
  /** What "it" and "that player" point at right now. */
  it: Sel = { k: 'it' }; that: Who = 'that';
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

/** Reads "target creature…", "each creature…", "it", "~" and so on. */
function obj(s: string, c: Ctx): { o: Sel; rest: string; player?: boolean } | null {
  s = s.trim();
  let m: RegExpMatchArray | null;
  const after = (m: RegExpMatchArray) => s.slice(m[0].length).trim();
  if ((m = s.match(/^~(?=$|[\s.,])/))) { c.it = { k: 'self' }; return { o: { k: 'self' }, rest: after(m) }; }
  if ((m = s.match(/^(enchanted|equipped) (creature|permanent|artifact|land)(?=$|[\s.,])/))) { c.it = { k: 'attached' }; return { o: { k: 'attached' }, rest: after(m) }; }
  if ((m = s.match(/^(it|that (creature|permanent|artifact|land|card|token|enchantment)|them|those (creatures|tokens|cards|permanents|lands)|the token|the exiled card)(?=$|[\s.,])/))) return { o: c.it, rest: after(m) };
  if ((m = s.match(/^(any target|any other target)(?=$|[\s.,])/))) {
    c.targets.push({ what: 'any', min: 1, max: 1, other: /other/.test(m[1]) });
    c.it = { k: 'target', i: c.targets.length - 1 };
    return { o: c.it, rest: after(m) };
  }
  if ((m = s.match(/^(each of )?(up to )?(?:(one|two|three|four|five|X) )?(or two |other )?(another )?targets?(?= )/))) {
    const max = m[4]?.startsWith('or') ? 2 : m[3] ? (m[3] === 'X' ? 9 : num(m[3])) : 1;
    let r = after(m);
    let pm: RegExpMatchArray | null;
    if ((pm = r.match(/^(creature or player|player or planeswalker|opponent or planeswalker)(?=$|[\s.,])/))) {
      c.targets.push(pm[1][0] === 'c' ? { what: 'any', min: m[2] ? 0 : 1, max } : { what: 'player', who: pm[1][0] === 'o' ? 'opp' : 'any', min: 1, max: 1 });
      c.it = { k: 'target', i: c.targets.length - 1 };
      return { o: c.it, rest: r.slice(pm[0].length).trim(), player: pm[1][0] !== 'c' };
    }
    const n = noun(r);
    if (!n) return null;
    if (n.gy) {
      c.targets.push({ what: 'gy', f: n.f, who: n.gy === 'your' ? 'you' : 'any', min: m[2] ? 0 : 1, max });
    } else if (n.kind === 'spell') return null;
    else if (n.kind === 'card') return null;
    else c.targets.push({ what: 'obj', f: n.f, min: m[2] ? 0 : m[4]?.startsWith('or') ? 1 : max, max, other: !!m[5] || !!m[4]?.startsWith('other') || n.f.other });
    c.it = { k: 'target', i: c.targets.length - 1 };
    return { o: c.it, rest: n.rest };
  }
  if ((m = s.match(/^(a|an|another|two|three)(?= )/))) {
    const n = noun(after(m));
    if (!n || n.kind !== 'perm' || n.gy || n.f.ctrl !== 'you') return null;
    c.it = { k: 'it' };
    return { o: { k: 'pick', f: { ...n.f, other: n.f.other || m[1] === 'another' }, n: num(m[1]) }, rest: n.rest };
  }
  if ((m = s.match(/^(all|each)(?= )/))) {
    const n = noun(after(m));
    if (!n || n.kind !== 'perm' || n.gy) return null;
    c.it = { k: 'all', f: n.f };
    return { o: c.it, rest: n.rest };
  }
  return null;
}

/** Reads a player: "you", "each opponent", "target player"… */
function who(s: string, c: Ctx): { w: Who; rest: string } | null {
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^you(?=$|[\s.,])/i))) return { w: 'you', rest: s.slice(m[0].length).trim() };
  if ((m = s.match(/^(each|all) opponents?(?=$|[\s.,])/i))) { c.that = 'opps'; return { w: 'opps', rest: s.slice(m[0].length).trim() }; }
  if ((m = s.match(/^each player(?=$|[\s.,])/i))) { c.that = 'all'; return { w: 'all', rest: s.slice(m[0].length).trim() }; }
  if ((m = s.match(/^(that player|they|that opponent)(?=$|[\s.,])/i))) return { w: c.that, rest: s.slice(m[0].length).trim() };
  if ((m = s.match(/^defending player(?=$|[\s.,])/i))) return { w: 'defender', rest: s.slice(m[0].length).trim() };
  if ((m = s.match(/^(its|that creature['’]s|that permanent['’]s|that spell['’]s) (controller|owner)(?=$|[\s.,])/i))) return { w: 'ctrl', rest: s.slice(m[0].length).trim() };
  if ((m = s.match(/^target (player|opponent)(?=$|[\s.,])/i))) {
    c.targets.push({ what: 'player', who: m[1] === 'opponent' ? 'opp' : 'any', min: 1, max: 1 });
    const w: Who = { t: c.targets.length - 1 };
    c.that = w;
    return { w, rest: s.slice(m[0].length).trim() };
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
  powerstone: { name: 'Powerstone', types: ['artifact'], subs: ['powerstone'], colors: [], kw: [], text: '{T}: Add {C}.' },
};
export const knownToken = (n: string) => T_KNOWN[n];

function token(s: string): { tok: TokenSpec; n: Amount; tapped: boolean; attacking: boolean; rest: string } | null {
  let m = s.match(new RegExp(`^(?:${AM}|a number of) (tapped )?(Treasure|Food|Clue|Blood|Map|Powerstone|Lander) tokens?(?=$|[\\s.,])`));
  if (m) {
    const n = m[1] ? amt(m[1]) : null;
    if (n === null) return null;
    return { tok: T_KNOWN[m[3].toLowerCase()], n, tapped: !!m[2] || m[3] === 'Powerstone', attacking: false, rest: s.slice(m[0].length).trim() };
  }
  m = s.match(new RegExp(`^${AM} (tapped )?(?:([\\dX]+)/([\\dX]+) )?((?:white|blue|black|red|green|colorless|and|,| )*)((?:[A-Z][\\w'’-]* )+)((?:artifact|enchantment|land) )?creature tokens?(?: with ([a-z ,]+?))?( that(?:['’]s| are) tapped and attacking)?(?: named [A-Z][\\w' ]+?)?(?=$|[.,]| that| attached| and (?:you|each|draw|put|it|scry|target)| for each| equal| under| where)`));
  if (!m) return null;
  const n = amt(m[1]);
  if (n === null || !m[3] || m[3] === 'X' || m[4] === 'X') return null;
  let kws: string[] = [];
  if (m[8]) { const k = kwList(m[8]); if (!k) return null; kws = k; }
  const subs = m[6].trim().split(/\s+/);
  const colors = m[5].split(/[ ,]+/).map(colorOf).filter(Boolean);
  return {
    tok: { name: subs.join(' '), p: +m[3], t: +m[4], types: [...(m[7] ? [m[7].trim()] : []), 'creature'], subs: subs.map(sing), colors, kw: kws },
    n, tapped: !!m[2], attacking: !!m[9], rest: s.slice(m[0].length).trim(),
  };
}

const PT = /^gets? ([+-])(\d+|X)\/([+-])(\d+|X)/;
function pump(s: string, o: Sel, c: Ctx): Eff[] | null {
  let p: Amount = 0, t: Amount = 0, np = false, nt = false, kw: string[] = [], hit = false;
  let r = s.trim();
  const m = r.match(PT);
  if (m) {
    p = m[2] === 'X' ? { k: 'X' } : +m[2]; t = m[4] === 'X' ? { k: 'X' } : +m[4]; np = m[1] === '-'; nt = m[3] === '-';
    r = r.slice(m[0].length).trim(); hit = true;
  }
  const g = r.match(/^(?:and )?(?:gains?|has|have) ([a-z ,]+?)(?= until end of turn|$|\.| for each)/);
  if (g) { const k = given(g[1]); if (!k) return null; kw = k; r = r.slice(g[0].length).trim(); hit = true; }
  if (!hit) return null;
  if (!m && !r && o.k !== 'self') return [{ op: 'pump', o, p, t, kw, forever: true }];
  if (!/^until end of turn/.test(r)) return null;
  r = r.replace(/^until end of turn/, '').trim();
  const scale = (a: Amount | null): boolean => {
    if (!a || typeof a === 'number') return false;
    const mk = (x: Amount): Amount => x === 0 ? 0 : a.k === 'count' && typeof x === 'number' ? { ...a, mul: a.mul * x } : a;
    p = mk(p); t = mk(t); return true;
  };
  if (/^for each /.test(r)) { if (!scale(countOf(r.slice(9)))) return null; r = ''; }
  else if (/^, where X is /.test(r)) { if (!scale(valueOf(r.slice(13)))) return null; r = ''; }
  if (r) return null;
  return [{ op: 'pump', o, p, t, np, nt, kw }];
}

/** Applies a trailing "for each …" / "equal to …" / "where X is …" to an amount. */
function tail(n: Amount, r: string): Amount | null | undefined {
  r = r.replace(/^,/, '').trim();
  if (!r) return undefined;
  let m: RegExpMatchArray | null;
  if ((m = r.match(/^for each (.+)$/))) {
    const a = countOf(m[1]);
    if (!a || typeof a === 'number') return null;
    if (typeof n === 'number' && (a.k === 'count' || a.k === 'opps')) return { ...a, mul: a.mul * n };
    return n === 1 ? a : null;
  }
  if ((m = r.match(/^(?:where X is|equal to) (.+)$/))) return valueOf(m[1]);
  return null;
}
function withTail(n: Amount, r: string): Amount | null {
  const t = tail(n, r);
  return t === undefined ? n : t;
}

export function cond(s: string): Cond | null {
  s = s.trim().replace(/,$/, '');
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^you control another (.+)$/))) { const n = noun(m[1]); return n && !n.rest ? { c: 'control', f: { ...n.f, ctrl: 'you', other: true }, n: 1 } : null; }
  if ((m = s.match(new RegExp(`^you control (?:${N}|no|the|at least ${N}) ?(or more )?(.+)$`)))) {
    if (/^you control no /.test(s)) return null;
    const n = noun(m[4]);
    if (!n || n.rest || n.kind !== 'perm') return null;
    return { c: 'control', f: { ...n.f, ctrl: 'you', other: n.f.other || m[1] === 'another' }, n: num(m[1] ?? m[2] ?? 'a') || 1 };
  }
  if ((m = s.match(/^you have (\d+|five|ten) or (more|less) life$/))) return { c: 'life', n: num(m[1]), op: m[2] === 'more' ? '>=' : '<=' };
  if ((m = s.match(new RegExp(`^you have ${N} or (more|fewer) cards in (?:your )?hand$`)))) return { c: 'hand', n: num(m[1]), op: m[2] === 'more' ? '>=' : '<=' };
  if (/^you have no cards in hand$/.test(s)) return { c: 'hand', n: 0, op: '<=' };
  if (/^you attacked (with a creature )?this turn$/.test(s)) return { c: 'attacked' };
  if (/^a creature died this turn$/.test(s)) return { c: 'died' };
  if (/^it['’]s your turn$|^during your turn$/.test(s)) return { c: 'yourTurn' };
  if (/^it['’]s not your turn$/.test(s)) return { c: 'notYourTurn' };
  if (/^you gained life this turn$/.test(s)) return { c: 'gained' };
  if (/^an opponent lost life this turn$/.test(s)) return { c: 'lostLife' };
  if (/^(it|this spell|~) was kicked$/.test(s)) return { c: 'kicked' };
  if (/^you cast it$/.test(s)) return { c: 'wasCast' };
  if (/^(~|it) is attacking$|^it['’]s attacking$/.test(s)) return { c: 'selfAttacking' };
  if (/^(~|it) has a \+1\/\+1 counter on it$/.test(s)) return { c: 'hasCounter' };
  if (/^(~|it) is monstrous$/.test(s)) return { c: 'monstrous' };
  if ((m = s.match(new RegExp(`^(?:there are )?${N} or more (.+?) (?:are )?in your graveyard$`)))) {
    const n = noun(m[2]);
    return n && !n.rest ? { c: 'gy', f: n.f, n: num(m[1]) } : null;
  }
  if (/^you['’]ve cast another spell this turn$/.test(s)) return { c: 'cast', n: 2 };
  return null;
}

export function cost(s: string): Cost | null {
  const out: Cost = {};
  for (let p of s.split(/, (?=\{|T|Q|Sac|Pay|Disc|Rem|Exile|Tap)/)) {
    p = p.trim();
    let m: RegExpMatchArray | null;
    if (/^\{T\}$/.test(p)) out.tap = true;
    else if (/^(\{[^}]+\})+$/.test(p) && !/\{(T|Q|E|S|C?P)\}|\/P\}/.test(p)) out.mana = p;
    else if (/^Sacrifice (~|it)$/.test(p)) out.sacSelf = true;
    else if ((m = p.match(/^Sacrifice (?:a|an|another) (.+)$/))) {
      const n = noun(m[1]); if (!n || n.rest) return null;
      out.sac = { ...n.f, ctrl: 'you', other: /^Sacrifice another/.test(p) };
    } else if ((m = p.match(/^Pay (\d+) life$/))) out.life = +m[1];
    else if (/^Discard ~$/.test(p)) out.discardSelf = true;
    else if ((m = p.match(new RegExp(`^Discard ${N} cards?$`)))) out.discard = num(m[1]);
    else if ((m = p.match(new RegExp(`^Remove ${N} (\\S+) counters? from ~$`)))) out.removeCtr = { c: m[2], n: num(m[1]) };
    else if (/^Exile ~ from your graveyard$/.test(p)) out.exileSelfGy = true;
    else if ((m = p.match(new RegExp(`^Tap ${N} untapped (.+)$`)))) {
      const n = noun(m[2]); if (!n || n.rest) return null;
      out.tapOther = { f: { ...n.f, ctrl: 'you', tapped: false }, n: num(m[1]) };
    } else return null;
  }
  return out;
}

const LANDS: Record<string, string> = { plains: 'W', island: 'U', swamp: 'B', mountain: 'R', forest: 'G' };
export function manaOpts(s: string): { opts: string[]; n: Amount } | null {
  s = s.replace(/\.$/, '');
  let m: RegExpMatchArray | null;
  if (/^(one mana of any (one )?color|one mana of any color in your commander['’]s color identity|one mana of any color that a land you control could produce)$/.test(s)) return { opts: ['W', 'U', 'B', 'R', 'G'], n: 1 };
  if ((m = s.match(/^(two|three) mana (?:of any one color|in any combination of colors)$/))) return { opts: ['W', 'U', 'B', 'R', 'G'].map(c => c.repeat(num(m![1]))), n: 1 };
  if ((m = s.match(/^(\{[WUBRGC]\}) for each (.+)$/))) { const a = countOf(m[2]); return a ? { opts: [m[1][1]], n: a } : null; }
  const parts = s.replace(/,? or /g, '|').replace(/, /g, '|').split('|');
  if (parts.every(p => /^(\{[WUBRGC]\})+$/.test(p))) return { opts: parts.map(p => p.replace(/[{}]/g, '')), n: 1 };
  return null;
}

const VERB3: Record<string, string> = { draws: 'draw', discards: 'discard', loses: 'lose', gains: 'gain', creates: 'create', mills: 'mill', sacrifices: 'sacrifice', gets: 'get', puts: 'put', exiles: 'exile', shuffles: 'shuffle', reveals: 'reveal' };

const FUNC = /^(?!X\b)([A-Z][a-z]*)\b(?<=^(?:Amass|Bolster|Support|Prevent|Regenerate|Target|Each|All|Other|Creatures?|Attacking|Another|Up|You|Your|If|It|Its|They|That|Those|Them|Any|The|Until|Draw|Discard|Gain|Lose|Create|Put|Destroy|Exile|Return|Tap|Untap|Mill|Scry|Surveil|Sacrifice|Search|Shuffle|Investigate|Proliferate|Populate|Counter|Add|Attach|Goad|Detain|Equipped|Enchanted|Defending|Prevent|Look|Play|Regenerate|Adapt|Monstrosity|Nonland))/;

/** One clause → effects, or null when it isn't understood. */
function clause(src: string, c: Ctx): Eff[] | null {
  let s = src.trim().replace(/\.$/, '').trim();
  if (!s) return [];
  let m: RegExpMatchArray | null;
  if (FUNC.test(s)) s = s[0].toLowerCase() + s.slice(1);
  if ((m = s.match(/^until end of turn, (.+)$/)) && !/until end of turn/.test(m[1])) s = m[1] + ' until end of turn';

  if ((m = s.match(/^you may (.+)$/))) {
    const inner = m[1];
    const pay = inner.match(/^(pay (?:\{[^}]+\})+|pay \d+ life|sacrifice (?:a|an|another) [^.]+?|discard a card)\. (?:If|When) you do, (.+)$/);
    if (pay) {
      const k = cost(pay[1].replace(/^pay (\{)/, '$1').replace(/^pay/, 'Pay').replace(/^s/, 'S').replace(/^d/, 'D'));
      const d = k && effects(pay[2], c);
      return d ? [{ op: 'may', do: d, cost: k! }] : null;
    }
    const d = effects(inner, c);
    return d ? [{ op: 'may', do: d }] : null;
  }
  if ((m = s.match(/^(destroy .+?)\. (?:It|They) can['’]t be regenerated$/))) { const d = effects(m[1], c); d?.forEach(e => { if (e.op === 'destroy') e.hard = true; }); return d; }
  // Something that waits for the next end step or upkeep.
  if ((m = s.match(/^(.+?),? at the beginning of the next (end step|turn['’]s upkeep|upkeep)$/)) && !/\. /.test(m[1])) { const d = clause(m[1], c); return d ? [{ op: 'later', at: m[2] === 'end step' ? 'end' : 'upkeep', do: d }] : null; }
  // Tokens with an ability of their own.
  if ((m = s.match(/^(create [^"]+? creature tokens?(?: with [a-z ,]+?)?)(?: with|,? and|\. (?:It has|They have)) "([^"]+)"$/))) {
    const d = effects(m[1], c), t = d?.find(e => e.op === 'token');
    if (!d || t?.op !== 'token' || parseCard(t.tok.name, 'Creature', m[2]).left.length) return null;
    t.tok = { ...t.tok, text: m[2] };
    return d;
  }
  if ((m = s.match(/^target (player|opponent) reveals their hand[.,] [Yy]ou choose (?:a|an) (.+?) from it( with mana value \d+ or (?:greater|less))?(\. That player discards that card|(?:\.| and) [Ee]xile (?:that card|it))$/))) {
    const n = noun(m[2] + (m[3] ?? '')); if (!n || n.rest || n.kind !== 'card') return null;
    c.targets.push({ what: 'player', who: 'opp', min: 1, max: 1 });
    c.that = { t: c.targets.length - 1 };
    return [{ op: 'seize', f: n.f, who: c.that, exile: /xile/.test(m[4]) }];
  }
  if (!/would die this turn, exile it instead/.test(s) && (m = s.match(/^if (.+?), (.+)$/))) {
    if (!/ instead$| instead /.test(m[2])) {
      const k = cond(m[1]);
      if (k) { const d = effects(m[2], c); return d ? [{ op: 'if', c: k, do: d }] : null; }
    }
    return null;
  }
  if ((m = s.match(/^(.+?) if (.+)$/)) && !/instead/.test(s)) {
    const k = cond(m[2]);
    if (k) { const d = clause(m[1], c); if (d) return [{ op: 'if', c: k, do: d }]; }
  }
  if ((m = s.match(/^(.+) unless (that player|its controller|they|that spell's controller|you) pays? ((?:\{[^}]+\})+)$/)) && !/^counter/.test(s)) {
    const d = clause(m[1], c);
    return d ? [{ op: 'unlesspay', mana: m[3], who: m[2] === 'you' ? 'you' : c.that, do: d }] : null;
  }

  // Mana
  if ((m = s.match(/^add (.+)$/))) { const o = manaOpts(m[1]); return o ? [{ op: 'mana', ...o }] : null; }

  // Counterspells
  if ((m = s.match(/^counter target (.*?)spell(?: with mana value (\d+) or less)?(?: unless its controller pays \{(\d+|X)\})?$/))) {
    const f = m[1] ? noun(m[1].trim() + ' spell') : { f: { any: [{}] } as Filter, rest: '', kind: 'spell' };
    if (!f || f.rest) return null;
    if (m[2]) f.f.cmc = ['<=', +m[2]];
    c.targets.push({ what: 'spell', f: f.f, min: 1, max: 1 });
    c.it = { k: 'target', i: c.targets.length - 1 };
    return [{ op: 'counter', unless: m[3] ? (m[3] === 'X' ? 3 : +m[3]) : undefined }];
  }

  // Damage
  if ((m = s.match(new RegExp(`^(~|it|that creature|equipped creature|enchanted creature) deals? (?:${AM} damage|damage) (.+)$`)))) {
    const src: Sel | undefined = m[1] === '~' ? undefined : m[1] === 'it' ? (c.it.k === 'self' || c.it.k === 'it' ? undefined : c.it) : /^(eq|en)/.test(m[1]) ? { k: 'attached' } : c.it;
    let n: Amount | null = m[2] ? amt(m[2]) : null;
    let r = m[3];
    let e: RegExpMatchArray | null;
    if (!m[2]) {
      if (!(e = r.match(/^equal to (.+?) (to .+)$/))) {
        if (!(e = r.match(/^(to .+?) equal to (.+)$/))) return null;
        e = [e[0], e[2], e[1]] as unknown as RegExpMatchArray;
      }
      n = valueOf(e[1]);
      if (n && typeof n === 'object' && n.k === 'stat' && src) n = { ...n, of: src };
      else if (n && typeof n === 'object' && n.k === 'stat' && n.of.k === 'it') n = { ...n, of: c.it.k === 'target' ? c.it : { k: 'self' } };
      r = e[2];
    }
    if (n === null) return null;
    if (!r.startsWith('to ')) return null;
    r = r.slice(3);
    const w: Who | null = null;
    const two = r.match(/^each creature and each (player|opponent)$/);
    const twoK = r.match(/^each creature (with|without) flying and each player$/);
    if (twoK) return [{ op: 'dmg', n, o: { k: 'all', f: { any: [{ types: ['creature'] }], [twoK[1] === 'with' ? 'kw' : 'noKw']: 'flying' } }, src }, { op: 'dmg', n, who: 'all', src }];
    if (two) return [{ op: 'dmg', n, o: { k: 'all', f: { any: [{ types: ['creature'] }] } }, src }, { op: 'dmg', n, who: two[1] === 'player' ? 'all' : 'opps', src }];
    const twob = r.match(/^each opponent and each (creature|planeswalker|creature and planeswalker) they control$/);
    if (twob) return [{ op: 'dmg', n, who: 'opps', src }, { op: 'dmg', n, o: { k: 'all', f: { any: [{ types: ['creature'] }], ctrl: 'opp' } }, src }];
    const p = who(r, c);
    if (p) { const a = withTail(n, p.rest); return a === null ? null : [{ op: 'dmg', n: a, who: p.w, src }]; }
    if (/^(itself|~)$/.test(r)) return [{ op: 'dmg', n, o: { k: 'self' } }];
    const an = r.match(new RegExp(`^(any target|target creature) and ${N} damage to (any other target|another target creature|you)$`));
    if (an) {
      const a = obj(an[1], c)!;
      const b = an[3] === 'you' ? null : obj(an[3] === 'any other target' ? an[3] : an[3], c);
      return [{ op: 'dmg', n, o: a.o, src }, b ? { op: 'dmg', n: num(an[2]), o: b.o, src } : { op: 'dmg', n: num(an[2]), who: 'you', src }];
    }
    const o = obj(r, c);
    if (!o) return w;
    const a = withTail(n, o.rest);
    if (a === null) return null;
    if (o.player && o.o.k === 'target') return [{ op: 'dmg', n: a, who: { t: o.o.i }, src }];
    return [{ op: 'dmg', n: a, o: o.o, src }];
  }
  if ((m = s.match(/^(target creature you control|~|it|that creature) deals damage equal to its power to (target .+)$/))) {
    const a = obj(m[1], c); if (!a) return null;
    const b = obj(m[2], c); if (!b || b.rest) return null;
    return [{ op: 'dmg', n: { k: 'stat', s: 'power', of: a.o }, o: b.o, src: a.o }];
  }
  if ((m = s.match(/^(.+?) fights? (.+)$/))) {
    const a = obj(m[1], c); if (!a || a.rest) return null;
    const b = obj(m[2], c); if (!b || b.rest) return null;
    return [{ op: 'fight', a: a.o, b: b.o }];
  }

  // Players doing things
  const pl = who(s, c);
  let actor: Who = 'you', v = s;
  if (pl && pl.rest) {
    actor = pl.w; v = pl.rest.replace(/^(can|must|may) /, 'NO ');
    v = v.replace(/^(\w+)/, x => VERB3[x] ?? x);
    if (v === s) return null;
  }
  if ((m = v.match(new RegExp(`^draw ${AM} (additional )?cards?(.*)$`)))) {
    const n = amt(m[1]); if (n === null) return null;
    const a = withTail(n, m[3].trim());
    return a === null ? null : [{ op: 'draw', n: a, who: actor }];
  }
  if ((m = v.match(/^draw cards equal to (.+)$/))) { const a = valueOf(m[1]); return a ? [{ op: 'draw', n: a, who: actor }] : null; }
  if (/^discard (your|their) hand$/.test(v)) return [{ op: 'discard', n: 99, who: actor, all: true }];
  if ((m = v.match(new RegExp(`^discard ${AM} cards?( at random)?$`)))) return [{ op: 'discard', n: amt(m[1])!, who: actor, rand: !!m[2] }];
  if ((m = v.match(new RegExp(`^(gain|lose) ${AM} life(.*)$`)))) {
    const n = amt(m[2]); if (n === null) return null;
    const a = withTail(n, m[3].trim());
    return a === null ? null : [{ op: 'life', n: a, who: actor, lose: m[1] === 'lose' }];
  }
  if (/^gain life equal to the life lost this way$/.test(v)) return [{ op: 'life', n: { k: 'that' }, who: actor }];
  if ((m = v.match(/^(gain|lose) life equal to (.+)$/))) { const a = valueOf(m[2]); return a ? [{ op: 'life', n: a, who: actor, lose: m[1] === 'lose' }] : null; }
  if ((m = v.match(new RegExp(`^mill ${AM} cards?$`)))) return [{ op: 'mill', n: amt(m[1])!, who: actor }];
  if ((m = v.match(new RegExp(`^sacrifice ${AM} (.+?)(?: of (?:their|your) choice)?$`)))) {
    const n = noun(m[2]); if (!n || n.rest || n.kind !== 'perm') return null;
    return [{ op: 'edict', who: actor, f: n.f, n: amt(m[1])! }];
  }
  if ((m = v.match(/^create (.+)$/))) {
    const cp = m[1].match(/^a token that['’]s a copy of (.+)$/);
    if (cp) { const o = obj(cp[1], c); return o && !o.rest && actor === 'you' ? [{ op: 'copy', o: o.o }] : null; }
    const t = token(m[1]); if (!t) return null;
    const a = withTail(t.n, t.rest);
    if (a === null) return null;
    c.it = { k: 'it' };
    return [{ op: 'token', n: a, tok: t.tok, who: actor, tapped: t.tapped, attacking: t.attacking }];
  }
  if (pl && (m = v.match(/^(?:NO )?search (?:their|your) library for a basic land card, put it onto the battlefield( tapped)?, then shuffle$/))) return [{ op: 'search', who: actor, f: { any: [{ types: ['land'], supers: ['basic'] }] }, n: 1, dest: 'bf', tapped: !!m[1] }];
  if (pl && pl.w !== 'you') {
    if (/^exile (their|his or her) graveyard$/.test(v)) return [{ op: 'exilegy', who: actor }];
    return null;
  }

  // Your own actions
  if ((m = v.match(/^if (?:a creature dealt damage this way|that creature|it|a permanent dealt damage this way|a creature or planeswalker dealt damage this way|that creature or planeswalker) would die this turn, exile it instead$/))) return [{ op: 'exileIfDies', o: c.it }];
  if ((m = v.match(/^regenerate (.+)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'regen', o: o.o }] : null; }
  if ((m = v.match(new RegExp(`^look at the top ${N} cards of your library, then put them back in any order$`)))) return [{ op: 'toplook', n: num(m[1]) }];
  if ((m = v.match(new RegExp(`^(scry|surveil) ${AM}$`)))) return [{ op: m[1] as 'scry', n: amt(m[2])! }];
  if ((m = v.match(new RegExp(`^amass (?:([A-Z]\\w+) )?${AM}$`)))) return [{ op: 'amass', n: amt(m[2])!, sub: sing(m[1] ?? 'Zombies') }];
  if ((m = v.match(new RegExp(`^bolster ${AM}$`)))) return [{ op: 'bolster', n: amt(m[1])! }];
  if ((m = v.match(new RegExp(`^support ${N}$`)))) { c.targets.push({ what: 'obj', f: { any: [{ types: ['creature'] }] }, min: 0, max: num(m[1]), other: c.perm }); return [{ op: 'ctr', o: { k: 'target', i: c.targets.length - 1 }, kind: '+1/+1', n: 1 }]; }
  if (/^return (it|that card|them|those cards|the exiled cards?) to the battlefield under (its owner['’]s|their owners?['’]s?) control$/.test(v)) return [{ op: 'back', o: { k: 'it' } }];
  if ((m = v.match(/^shuffle (~|it) into its owner['’]s library$/))) return [{ op: 'shufflein', o: m[1] === '~' ? { k: 'self' } : c.it }];
  if (/^investigate$/.test(v)) return [{ op: 'investigate' }];
  if (/^proliferate$/.test(v)) return [{ op: 'proliferate' }];
  if (/^populate$/.test(v)) return [{ op: 'populate' }];
  if (/^shuffle$/.test(v) || /^shuffle your library$/.test(v)) return [{ op: 'shuffle' }];
  if (/^exile target player['’]s graveyard$/.test(v)) { c.targets.push({ what: 'player', who: 'any', min: 1, max: 1 }); return [{ op: 'exilegy', who: { t: c.targets.length - 1 } }]; }
  if (/^prevent all combat damage that would be dealt this turn$/.test(v)) return [{ op: 'fog' }];
  if (/^play an additional land this turn$/.test(v)) return [{ op: 'extraLand' }];
  if (/^put a land card from your hand onto the battlefield( tapped)?$/.test(v)) return [{ op: 'handToLand' }];
  if ((m = v.match(new RegExp(`^exile the top (?:${N} )?cards? of your library\\. (?:You may play (?:it|that card|those cards|them)(?: this turn)?|Until (?:the )?end of (?:turn|your next turn), you may play (?:it|that card|those cards|them))$`, 'i')))) return [{ op: 'impulse', n: num(m[1] ?? 'a'), long: /next turn/.test(v) }];
  if ((m = v.match(new RegExp(`^adapt ${N}$`)))) return [{ op: 'if', c: { c: 'hasCounter' }, not: true, do: [{ op: 'ctr', o: { k: 'self' }, kind: '+1/+1', n: num(m[1]) }] }];
  if ((m = v.match(new RegExp(`^monstrosity ${N}$`)))) return [{ op: 'if', c: { c: 'monstrous' }, not: true, do: [{ op: 'ctr', o: { k: 'self' }, kind: '+1/+1', n: num(m[1]) }, { op: 'monstrous' }] }];

  // Library searches
  if ((m = v.match(/^search your library for (?:(up to )?(\w+)) (.+?),? (?:reveal (?:it|them|that card|those cards), )?(?:and )?put (?:it|them|that card|those cards) (onto the battlefield|into your hand)( tapped)?,? ?(?:,? ?then shuffle)?$/))) {
    const k = num(m[2]), n = noun(m[3]);
    if (isNaN(k) || !n || n.rest) return null;
    return [{ op: 'search', f: n.f, n: k, dest: m[4][0] === 'o' ? 'bf' : 'hand', tapped: !!m[5] }];
  }
  if ((m = v.match(/^search your library for (?:a|an) (.+?),? (?:reveal (?:it|that card), )?(?:then )?shuffle and put (?:it|that card|the card) on top$/))) {
    const n = noun(m[1]); return n && !n.rest ? [{ op: 'search', f: n.f, n: 1, dest: 'top' }] : null;
  }
  if ((m = v.match(new RegExp(`^reveal the top ${N} cards of your library\\. Put all (.+?) revealed this way into your hand and the rest (on the bottom of your library(?: in (?:any|a random) order)?|into your graveyard)$`)))) {
    const n = noun(m[2]); return n && !n.rest ? [{ op: 'look', n: num(m[1]), take: 99, all: true, f: n.f, rest: /graveyard$/.test(m[3]) ? 'gy' : 'bottom' }] : null;
  }
  if ((m = v.match(new RegExp(`^(?:look at|reveal) the top ${N} cards of your library\\. (?:You may put|Put) (?:a|an|up to ${N}) (.+?) from among them onto the battlefield( tapped)?(?:\\. Put| and) the rest (on the bottom of your library(?: in (?:any|a random) order)?|into your graveyard)$`)))) {
    const n = noun(m[3]); return n && !n.rest ? [{ op: 'look', n: num(m[1]), take: num(m[2] ?? 'a'), dest: 'bf', tapped: !!m[4], f: n.f, rest: /graveyard$/.test(m[5]) ? 'gy' : 'bottom' }] : null;
  }
  if ((m = v.match(new RegExp(`^(?:look at|reveal) the top ${N} cards of your library(?:\\. |, then )(You may reveal|You may put|[Pp]ut) (?:${N} of (?:them|those cards)|(?:a|an) (.+?) from among them)(?: and put it)? into your hand(?:\\. (?:Then )?[Pp]ut| and) the (?:rest|other|others) (?:on the bottom of your library(?: in (?:any|a random) order)?|into your graveyard)$`)))) {
    let f: Filter | undefined;
    if (m[4]) { const n = noun(m[4]); if (!n || n.rest) return null; f = n.f; }
    return [{ op: 'look', n: num(m[1]), take: num(m[3] ?? 'a'), f, rest: /graveyard$/.test(v) ? 'gy' : 'bottom' }];
  }

  // Graveyard
  if ((m = v.match(/^return (target .+?|up to .+?) (to your hand|to the battlefield|onto the battlefield)( tapped)?( under your control)?$/))) {
    const save = c.targets.length;
    const o = obj(m[1], c);
    if (!o || o.rest) { c.targets.length = save; return null; }
    const t = c.targets[c.targets.length - 1];
    if (t.what === 'gy') return [{ op: 'gy', o: o.o, dest: m[2].endsWith('hand') ? 'hand' : 'bf', tapped: !!m[3], mine: true }];
    return m[2].endsWith('hand') ? [{ op: 'bounce', o: o.o }] : null;
  }
  if ((m = v.match(/^put (target .+? from (?:a|an opponent['’]s) graveyard) onto the battlefield under your control$/))) {
    const o = obj(m[1], c); return o && !o.rest ? [{ op: 'gy', o: o.o, dest: 'bf', mine: true }] : null;
  }
  if (/^return ~ (from your graveyard )?to (your|its owner['’]s) hand$/.test(v)) return [{ op: 'gy', o: { k: 'self' }, dest: 'hand' }];
  if (/^return (~|it) from your graveyard to the battlefield( tapped)?$/.test(v)) return [{ op: 'gy', o: { k: 'self' }, dest: 'bf', tapped: / tapped$/.test(v) }];
  if ((m = v.match(/^return (.+?) to (?:its owner['’]s hand|their owners['’] hands?|your hand|their owner['’]s hand)$/))) {
    const o = obj(m[1], c); return o && !o.rest ? [{ op: 'bounce', o: o.o }] : null;
  }
  if ((m = v.match(/^exile (.+?), then return (?:it|that card|them|those cards) to the battlefield under (?:its owner['’]s|their owner['’]s|your) control$/))) {
    const o = obj(m[1], c); return o && !o.rest ? [{ op: 'blink', o: o.o }] : null;
  }

  // Permanents
  if ((m = v.match(/^(destroy|exile|tap|untap|sacrifice|goad|detain) (.+)$/))) {
    if (m[1] === 'sacrifice' && !/^(~|it|them|the token|that (creature|token|permanent)|those (creatures|tokens))$/.test(m[2])) return null;
    const both = m[2].match(/^(target .+?) and (target .+)$/);
    if (both && m[1] !== 'sacrifice') {
      const a = obj(both[1], c), b = a && !a.rest ? obj(both[2], c) : null;
      return a && b && !b.rest ? [{ op: m[1] as 'tap', o: a.o }, { op: m[1] as 'tap', o: b.o }] : null;
    }
    const o = obj(m[2], c);
    if (!o) return null;
    let op = m[1] as 'destroy' | 'sac' | 'exile';
    if (m[1] === 'sacrifice') op = 'sac';
    if (o.rest === 'until ~ leaves the battlefield' && op === 'exile') return [{ op: 'exile', o: o.o, until: true }];
    if (o.rest) return null;
    if (op === 'exile' && o.o.k === 'target' && c.targets[o.o.i].what === 'gy') return [{ op: 'exile', o: o.o }];
    return [{ op, o: o.o }];
  }
  if ((m = v.match(/^gain control of (.+?)( until end of turn)?$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: 'control', o: o.o, eot: !!m[2] }] : null; }
  if ((m = v.match(new RegExp(`^put ${AM} (\\+1/\\+1|-1/-1|[a-z]+) counters? on (.+)$`)))) {
    if (/^(finality|level|poison|energy|rad|experience|strike)$/.test(m[2])) return null;
    const n = amt(m[1]); if (n === null) return null;
    const o = obj(m[3], c); if (!o) return null;
    const a = withTail(n, o.rest);
    return a === null ? null : [{ op: 'ctr', o: o.o, kind: m[2], n: a }];
  }
  if ((m = v.match(/^put (.+?) on (top|the bottom) of (?:its|their) owner['’]s (?:library|libraries)$/))) { const o = obj(m[1], c); return o && !o.rest ? [{ op: m[2] === 'top' ? 'totop' : 'tobottom', o: o.o }] : null; }
  if (/^attach (~|it) to target creature you control$/.test(v)) { const o = obj('target creature you control', c)!; return [{ op: 'attach', o: o.o }]; }
  if (/^attach ~ to it$/.test(v)) return [{ op: 'attach', o: c.it }];

  // "<object> gets/gains/can't…"
  if ((m = v.match(/^(creatures?|other creatures|[A-Z]\w+s|other [A-Z]\w+s|nonland|attacking creatures)\b/))) {
    const n = noun(v);
    if (n && n.kind === 'perm' && n.rest) { c.it = { k: 'all', f: n.f }; return pump(n.rest, c.it, c); }
    return null;
  }
  const o = obj(v, c);
  if (o && o.rest) {
    const p = pump(o.rest, o.o, c); if (p) return p;
    if ((m = v.match(/ (each )?(gets? .+|gains? .+) until end of turn$/)) && m[1]) return pump(m[2] + ' until end of turn', o.o, c);
    if (/^gains? protection from the color of your choice until end of turn$/.test(o.rest)) return [{ op: 'protect', o: o.o }];
    if (/^can['’]t block this turn$/.test(o.rest)) return [{ op: 'noblock', o: o.o }];
    if (/^can['’]t be blocked this turn$/.test(o.rest)) return [{ op: 'pump', o: o.o, p: 0, t: 0, kw: ['unblockable'] }];
    if (/^doesn['’]t untap during (its controller['’]s|their controllers?['’]s?|your) next untap step$/.test(o.rest)) return [{ op: 'stun', o: o.o }];
    if (/^explores?$/.test(o.rest)) return [{ op: 'explore' }];
    if (/^connives?$/.test(o.rest)) return [{ op: 'draw', n: 1, who: 'you' }, { op: 'discard', n: 1, who: 'you' }];
  }
  return null;
}

const VERBS = /^(draw|discard|gain|lose|create|put|destroy|exile|return|deal|tap|untap|mill|scry|surveil|sacrifice|search|shuffle|target|each|you|it|that|those|~|they|up to|investigate|proliferate|counter|add|attach|its|untap|all|goad|populate|defending)\b/;
const THIRD = /^(draws|discards|gains|loses|creates|mills|sacrifices|gets|puts|deals|fights|can['’]t|doesn['’]t|explores)\b/;

/** A run of text → effects. Backs out cleanly (targets included) when any part is unknown. */
export function effects(src: string, c: Ctx): Eff[] | null {
  const s = src.trim().replace(/\.$/, '');
  const snap = () => ({ t: [...c.targets], it: c.it, that: c.that });
  const back = (z: ReturnType<typeof snap>) => { c.targets = z.t; c.it = z.it; c.that = z.that; };
  const z = snap();
  const one = clause(s, c);
  if (one) return one;
  back(z);
  // Sentences first, then clauses joined by commas, "then" or "and".
  const cuts: [number, number][] = [];
  for (const re of [/\. (?=[A-Z~])/g, /, then /g, /; /g, /, and (?!where)/g, / and (?!where)/g, /, (?=[a-z~])/g]) for (const m of s.matchAll(re)) cuts.push([m.index!, m[0].length]);
  for (const [i, len] of cuts) {
    const left = s.slice(0, i); let right = s.slice(i + len);
    const dot = s.startsWith('. ', i);
    if (dot) right = right.replace(/^Then /, '');
    if (!dot && !VERBS.test(right) && !THIRD.test(right)) continue;
    const y = snap();
    const a = clause(left, c);
    if (a) {
      const tries = THIRD.test(right) ? [`that player ${right}`, `it ${right}`] : [right];
      for (const r of tries) {
        const w = snap();
        const b = effects(r, c);
        if (b) return [...a, ...b];
        back(w);
      }
    }
    back(y);
  }
  return null;
}

function body(s: string, perm: boolean, it?: Sel, that?: Who): Body | null {
  const c = new Ctx(perm);
  if (it) c.it = it;
  if (that) c.that = that;
  const e = effects(s, c);
  return e ? { targets: c.targets, do: e } : null;
}

export function event(s: string): { on: Event[]; it?: Sel; that?: Who; once?: boolean } | null {
  s = s.trim();
  let m: RegExpMatchArray | null;
  const isSelf = (x: string) => x === '~';
  if ((m = s.match(/^(~|.+?) (enters or attacks|enters or dies|attacks or blocks|enters or leaves the battlefield|attacks or dies|enters and whenever ~ attacks|enters and at the beginning of your upkeep)$/)) && isSelf(m[1])) {
    const e: Record<string, Event[]> = {
      'enters or attacks': [{ e: 'enters', self: true }, { e: 'attacks', self: true }], 'enters or dies': [{ e: 'enters', self: true }, { e: 'dies', self: true }],
      'attacks or blocks': [{ e: 'attacks', self: true }, { e: 'blocks', self: true }], 'attacks or dies': [{ e: 'attacks', self: true }, { e: 'dies', self: true }],
      'enters or leaves the battlefield': [{ e: 'enters', self: true }, { e: 'leaves', self: true }],
      'enters and whenever ~ attacks': [{ e: 'enters', self: true }, { e: 'attacks', self: true }],
      'enters and at the beginning of your upkeep': [{ e: 'enters', self: true }, { e: 'upkeep', who: 'you' }],
    };
    return { on: e[m[2]], it: { k: 'self' }, that: 'defender' };
  }
  if ((m = s.match(/^(you cast a spell that targets ~|~ becomes the target of (?:a|an instant or sorcery) spell(?: or ability)?( you control| an opponent controls)?)$/))) {
    const mine = s.startsWith('you'); return { on: [{ e: 'targeted', by: mine || m[2] === ' you control' ? 'you' : m[2] ? 'opp' : 'any', spell: !/ability/.test(s) }], it: { k: 'self' } };
  }
  if (/^you scry( or surveil)?$|^you surveil$/.test(s)) return { on: [{ e: 'scry' }] };
  if ((m = s.match(/^you cast your first (spell) during each opponent['’]s turn$/))) return { on: [{ e: 'cast', f: { any: [{}] }, who: 'you', nth: 1, away: true }] };
  if ((m = s.match(/^you cast (?:a|an) (.+?) from anywhere other than your hand$/))) { const n = noun(m[1]); return n && !n.rest && n.kind === 'spell' ? { on: [{ e: 'cast', f: n.f, who: 'you', notHand: true }] } : null; }
  if ((m = s.match(/^you cast (?:a|an) (.+?) that targets (?:a|an|one or more) (.+)$/))) { const n = noun(m[1]), t = noun(m[2]); return n && !n.rest && n.kind === 'spell' && t && !t.rest && t.kind === 'perm' ? { on: [{ e: 'cast', f: n.f, who: 'you', at: t.f }] } : null; }
  if ((m = s.match(new RegExp(`^you attack while creatures you control have total power ${N} or greater$`)))) return { on: [{ e: 'youattack', power: num(m[1]) }] };
  if ((m = s.match(/^an? (.+?) becomes blocked$/))) { const n = noun(m[1]); return n && !n.rest && n.kind === 'perm' ? { on: [{ e: 'blocked', f: n.f }], it: { k: 'it' } } : null; }
  if ((m = s.match(/^(an?|another) (.+?) is put into a graveyard from the battlefield$/))) { const n = noun(m[2]); return n && !n.rest && n.kind === 'perm' ? { on: [{ e: 'dies', f: { ...n.f, other: m[1] === 'another' || n.f.other } }], it: { k: 'it' } } : null; }
  if (/^~ attacks for the first time each turn$/.test(s)) return { on: [{ e: 'attacks', self: true }], it: { k: 'self' }, that: 'defender', once: true };
  if (/^the beginning of each of your postcombat main phases$/.test(s)) return { on: [{ e: 'main2', who: 'you' }] };
  if (/^you cycle ~$/.test(s)) return { on: [{ e: 'cycle' }], it: { k: 'self' } };
  if (/^you cycle a card$/.test(s)) return { on: [{ e: 'cycle', any: true }] };
  if (/^you cycle or discard a card$/.test(s)) return { on: [{ e: 'discard', who: 'you' }] };
  if (/^(enchanted|equipped) creature dies$/.test(s)) return { on: [{ e: 'dies', attached: true }], it: { k: 'it' }, that: 'that' };
  if (/^~ attacks and isn['’]t blocked$/.test(s)) return { on: [{ e: 'unblocked', self: true }], it: { k: 'self' }, that: 'defender' };
  if (/^~ becomes untapped$/.test(s)) return { on: [{ e: 'untapped', self: true }], it: { k: 'self' } };
  if (/^~ becomes monstrous$/.test(s)) return { on: [{ e: 'monstrous', self: true }], it: { k: 'self' } };
  if (/^~ deals combat damage to a creature$/.test(s)) return { on: [{ e: 'hitc', self: true }], it: { k: 'it' } };
  if (/^~ blocks a creature$/.test(s)) return { on: [{ e: 'blkc', self: true }], it: { k: 'it' } };
  if (/^~ becomes blocked by a creature$/.test(s)) return { on: [{ e: 'blkdc', self: true }], it: { k: 'it' } };
  if (/^~ blocks or becomes blocked by a creature$/.test(s)) return { on: [{ e: 'blkc', self: true }, { e: 'blkdc', self: true }], it: { k: 'it' } };
  if ((m = s.match(new RegExp(`^~ and at least ${N} other creatures attack$`)))) return { on: [{ e: 'attacks', self: true, with: num(m[1]) }], it: { k: 'self' }, that: 'defender' };
  if ((m = s.match(/^an? (.+?) attacks alone$/))) { const n = noun(m[1]); if (n && !n.rest && n.kind === 'perm') return { on: [{ e: 'attacks', f: n.f, alone: true }], it: { k: 'it' }, that: 'defender' }; }
  if (/^~ enters$/.test(s)) return { on: [{ e: 'enters', self: true }], it: { k: 'self' } };
  if (/^~ (dies|is put into a graveyard from the battlefield)$/.test(s)) return { on: [{ e: 'dies', self: true }], it: { k: 'self' } };
  if (/^~ leaves the battlefield$/.test(s)) return { on: [{ e: 'leaves', self: true }], it: { k: 'self' } };
  if (/^~ attacks$/.test(s)) return { on: [{ e: 'attacks', self: true }], it: { k: 'self' }, that: 'defender' };
  if (/^~ attacks alone$/.test(s)) return { on: [{ e: 'attacks', self: true, alone: true }], it: { k: 'self' }, that: 'defender' };
  if (/^a creature you control attacks alone$/.test(s)) return { on: [{ e: 'attacks', f: { any: [{ types: ['creature'] }], ctrl: 'you' }, alone: true }], it: { k: 'it' }, that: 'defender' };
  if (/^~ blocks or becomes blocked$/.test(s)) return { on: [{ e: 'blocks', self: true }, { e: 'blocked', self: true }], it: { k: 'self' } };
  if (/^you cast this spell$/.test(s)) return { on: [{ e: 'castself' }], it: { k: 'self' } };
  if (/^~ deals damage to (a player|an opponent)$/.test(s)) return { on: [{ e: 'hits', self: true }], it: { k: 'self' } };
  if (/^~ blocks$/.test(s)) return { on: [{ e: 'blocks', self: true }], it: { k: 'self' } };
  if (/^~ becomes blocked$/.test(s)) return { on: [{ e: 'blocked', self: true }], it: { k: 'self' } };
  if (/^~ becomes tapped$/.test(s)) return { on: [{ e: 'tapped', self: true }], it: { k: 'self' } };
  if (/^~ is dealt damage$/.test(s)) return { on: [{ e: 'damaged' }], it: { k: 'self' } };
  if (/^~ deals combat damage to (a player|an opponent)$/.test(s)) return { on: [{ e: 'hits', self: true }], it: { k: 'self' } };
  if (/^(equipped|enchanted) creature deals combat damage to (a player|an opponent)$/.test(s)) return { on: [{ e: 'hits', attached: true }], it: { k: 'attached' } };
  if (/^(equipped|enchanted) creature attacks$/.test(s)) return { on: [{ e: 'attacks', attached: true }], it: { k: 'attached' }, that: 'defender' };
  if ((m = s.match(/^one or more (.+?) deal combat damage to a player$/))) { const n = noun(m[1]); return n && !n.rest ? { on: [{ e: 'hits', f: n.f }], once: true } : null; }
  if ((m = s.match(/^(~ or another|another|an?) (.+?) (enters|dies|attacks|deals combat damage to a player|deals combat damage to an opponent|leaves the battlefield)(?: under your control)?$/))) {
    const n = noun(m[2]);
    if (!n || n.rest || n.kind !== 'perm') return null;
    const f = { ...n.f, other: m[1] === 'another' || n.f.other };
    if (/under your control$/.test(s)) f.ctrl = 'you';
    if (m[1].startsWith('~')) f.other = false;
    const e = ({ enters: 'enters', dies: 'dies', attacks: 'attacks', 'leaves the battlefield': 'leaves' } as Record<string, string>)[m[3]] ?? 'hits';
    const on = [{ e, f }] as Event[];
    if (m[1].startsWith('~')) on.push({ e, self: true } as Event);
    return { on, it: { k: 'it' } };
  }
  if ((m = s.match(/^you cast (?:a|an|another|your (first|second|third)) (.+?)( each turn)?$/))) {
    const n = noun(m[2]); if (!n || n.rest || n.kind !== 'spell') return null;
    return { on: [{ e: 'cast', f: n.f, who: 'you', nth: m[1] ? { first: 1, second: 2, third: 3 }[m[1]] : undefined }] };
  }
  if ((m = s.match(/^(an opponent|a player) casts (?:a|an) (.+?)$/))) {
    const n = noun(m[2]); if (!n || n.rest || n.kind !== 'spell') return null;
    return { on: [{ e: 'cast', f: n.f, who: m[1] === 'an opponent' ? 'opp' : 'any' }] };
  }
  if (/^you draw your second card each turn$/.test(s)) return { on: [{ e: 'draw', who: 'you', nth: 2 }] };
  if (/^you draw a card$/.test(s)) return { on: [{ e: 'draw', who: 'you' }] };
  if (/^an opponent draws a card$/.test(s)) return { on: [{ e: 'draw', who: 'opp' }] };
  if (/^you gain life$/.test(s)) return { on: [{ e: 'gain' }] };
  if (/^an opponent loses life$/.test(s)) return { on: [{ e: 'loselife', who: 'opp' }] };
  if (/^you attack$|^one or more creatures you control attack$/.test(s)) return { on: [{ e: 'youattack' }] };
  if ((m = s.match(new RegExp(`^you attack with ${N} or more creatures$`)))) return { on: [{ e: 'youattack', n: num(m[1]) }] };
  if (/^you discard a card$/.test(s)) return { on: [{ e: 'discard', who: 'you' }] };
  if (/^an opponent discards a card$/.test(s)) return { on: [{ e: 'discard', who: 'opp' }] };
  if ((m = s.match(/^you sacrifice (?:a|an|another) (.+)$/))) { const n = noun(m[1]); return n && !n.rest ? { on: [{ e: 'sac', f: { ...n.f, other: / another /.test(s) } }] } : null; }
  if (/^one or more \+1\/\+1 counters are put on ~$/.test(s)) return { on: [{ e: 'counters' }], it: { k: 'self' } };
  if ((m = s.match(/^the beginning of (your|each|each player['’]s|each opponent['’]s|the) (upkeep|end step|draw step|first main phase|precombat main phase)$/))) {
    const w = m[1] === 'your' ? 'you' : /opponent/.test(m[1]) ? 'opp' : 'any';
    const e = ({ upkeep: 'upkeep', 'end step': 'end', 'draw step': 'drawstep' } as Record<string, string>)[m[2]] ?? 'main';
    return { on: [{ e: e as 'upkeep', who: w }] };
  }
  if (/^the beginning of your (second|postcombat) main phase$/.test(s)) return { on: [{ e: 'main2', who: 'you' }] };
  if (/^the beginning of each combat$/.test(s)) return { on: [{ e: 'combat', who: 'any' }] };
  if (/^the beginning of combat on your turn$/.test(s)) return { on: [{ e: 'combat', who: 'you' }] };
  return null;
}

function modes(lines: string[], i: number): { m: { min: number; max: number; list: Body[]; labels: string[] } | null; used: number } | null {
  const h = lines[i].match(/choose (one|two|one or both|one or more|up to one|up to two|three)(?: —|\.)?$/i);
  if (!h) return null;
  const list: Body[] = [], labels: string[] = [];
  let j = i + 1, ok = true;
  for (; j < lines.length && lines[j].startsWith('•'); j++) {
    const t = lines[j].slice(1).trim().replace(/^[A-Z][\w' ]+ — /, '');
    const b = body(t, false);
    if (!b) ok = false; else { list.push(b); labels.push(t); }
  }
  if (j === i + 1) return null;
  const k = h[1].toLowerCase();
  const [min, max] = k === 'one' ? [1, 1] : k === 'two' ? [2, 2] : k === 'three' ? [3, 3] : k === 'one or both' ? [1, 2] : k === 'one or more' ? [1, list.length] : k === 'up to one' ? [0, 1] : [0, 2];
  return { m: ok ? { min, max, list, labels } : null, used: j - i };
}

/** A continuous bonus: "gets +1/+1 and has flying", "get +1/+1 for each…". */
function bonus(r: string): Partial<Static> | null {
  r = r.trim().replace(/\.$/, '');
  const out: Partial<Static> = { kw: [] };
  let hit = false;
  const m = r.match(/^gets? ([+-])(\d+|X)\/([+-])(\d+|X)/);
  if (m) {
    out.p = m[2] === 'X' ? { k: 'X' } : +m[2]; out.t = m[4] === 'X' ? { k: 'X' } : +m[4]; out.np = m[1] === '-'; out.nt = m[3] === '-';
    r = r.slice(m[0].length).trim(); hit = true;
    const fe = r.match(/^for each (.+)$/) ?? r.match(/^, where X is (.+)$/);
    if (fe) {
      const a = r.startsWith('for') ? countOf(fe[1]) : valueOf(fe[1]);
      if (!a || typeof a === 'number') return null;
      const mk = (x: Amount): Amount => (x === 0 ? 0 : a.k === 'count' && typeof x === 'number' ? { ...a, mul: x } : a);
      out.p = mk(out.p); out.t = mk(out.t); return out;
    }
  }
  const k = r.match(/^(?:,? ?and )?(?:has|have) ([a-z ,]+)$/);
  if (k) { const l = given(k[1]); if (!l) return null; out.kw = l; return out; }
  const cb = r.match(/^(?:,? ?and )?(can['’]t (?:be blocked|block|attack|attack or block)|can['’]t attack or block, and its activated abilities can['’]t be activated)$/);
  if (cb) {
    out.cant = /be blocked/.test(cb[1]) ? ['blocked'] : [...(/attack/.test(cb[1]) ? ['attack' as const] : []), ...(/block/.test(cb[1]) ? ['block' as const] : []), ...(/activated/.test(cb[1]) ? ['activate' as const] : [])];
    return out;
  }
  if (/^attacks each combat if able$/.test(r)) return null;
  return hit && !r ? out : null;
}

function statics(l: string): Static | Static[] | null {
  l = l.replace(/\.$/, '');
  let m: RegExpMatchArray | null;
  const S = (x: Partial<Static>): Static => ({ k: 'static', s: 'pump', ...x }) as Static;
  if ((m = l.match(new RegExp(`^As long as your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))? is less than ${N}, ~ isn['’]t a creature$`)))) return S({ s: 'god', n: num(m[3]), counter: colorOf(m[1]) + (m[2] ? colorOf(m[2]) : '') });
  let cd: Cond | undefined, r = l;
  if ((m = r.match(/^(?:As long as|During) (.+?), (.+)$/))) { const k = m[0].startsWith('During your turn') ? { c: 'yourTurn' as const } : cond(m[1]); if (!k) return null; cd = k; r = m[2].replace(/^it /, '~ '); }
  else if ((m = r.match(/^(.+) as long as (.+)$/))) { const k = cond(m[2]); if (!k) return null; cd = k; r = m[1]; }

  if (/^You control enchanted (creature|permanent|artifact|land)$/.test(r)) return S({ s: 'steal' });
  if ((m = r.match(/^Affinity for (.+)$/))) { const n = noun(m[1]); return n && !n.rest && n.kind === 'perm' ? S({ s: 'cost', on: 'self', n: { k: 'count', f: { ...n.f, ctrl: 'you' }, zone: 'bf', mul: 1 } }) : null; }
  if (/^~ enters tapped$/.test(r)) return S({ s: 'etbTapped' });
  if ((m = r.match(/^~ enters tapped unless (.+)$/))) {
    let u: RegExpMatchArray | null;
    if ((u = m[1].match(/^you control (?:(a|an|two or more|two or fewer|three or more) )(.+)$/))) {
      const n = noun(u[2]); if (!n || n.rest) return null;
      if (/fewer/.test(u[1])) return S({ s: 'etbTapped', unless: { f: { ...n.f, ctrl: 'you', other: true }, n: -2 } });
      return S({ s: 'etbTapped', unless: { f: { ...n.f, ctrl: 'you', other: true }, n: num(u[1].split(' ')[0]) } });
    }
    if (/^you have two or more opponents$/.test(m[1])) return S({ s: 'etbTapped', unless: { opps: 2 } });
    if (/^a player has 13 or less life$/.test(m[1])) return S({ s: 'etbTapped', unless: { life: 13 } });
    return null;
  }
  if ((m = r.match(/^As ~ enters, you may pay (\d) life\. If you don['’]t, it enters tapped$/))) return S({ s: 'etbTapped', unless: { reveal: true } });
  if ((m = r.match(new RegExp(`^~ enters with ${AM} (\\S+) counters? on it(.*)$`)))) {
    const n = amt(m[1]); if (n === null) return null;
    const ci = m[3].match(/^ if (.+)$/);
    if (ci) { const k = cond(ci[1]); return k ? S({ s: 'etbCounters', n, counter: m[2], cond: k }) : null; }
    const a = withTail(n, m[3].trim());
    return a === null ? null : S({ s: 'etbCounters', n: a, counter: m[2] });
  }
  if ((m = r.match(/^~['’]s power and toughness are each equal to (.+)$/))) { const a = valueOf(m[1]); return a ? S({ s: 'cda', p: a, t: a }) : null; }
  if ((m = r.match(/^~['’]s power is equal to (.+)$/))) { const a = valueOf(m[1]); return a ? S({ s: 'cda', p: a }) : null; }
  if (/^You may play an additional land on each of your turns$/.test(r)) return S({ s: 'extraLand', n: 1 });
  if (/^You have no maximum hand size$/.test(r)) return S({ s: 'noMaxHand' });
  if (/^(~ attacks each combat if able|~ attacks each turn if able)$/.test(r)) return S({ s: 'mustAttack', on: 'self' });
  if (/^~ can['’]t be countered$/.test(r) || /^This spell can['’]t be countered$/.test(r)) return S({ s: 'noMaxHand', n: 0, who: 'opp' });
  if (/^~ doesn['’]t untap during your untap step$/.test(r)) return S({ s: 'noUntap', on: 'self' });
  if (/^(Enchanted|Equipped) (creature|permanent|artifact) doesn['’]t untap during its controller['’]s untap step$/.test(r)) return S({ s: 'noUntap', on: 'attached' });
  if ((m = r.match(/^~ can['’]t be blocked by (creatures with .+|more than one creature)$/))) return S({ s: 'pump', on: 'self', kw: [/more/.test(m[1]) ? 'onlyone' : /less/.test(m[1]) ? 'skulk' : 'daunt'] });
  if (/^~ can['’]t be blocked except by two or more creatures$/.test(r)) return S({ s: 'pump', on: 'self', kw: ['menace'] });
  if (/^~ can['’]t be blocked except by creatures with flying or reach$/.test(r)) return S({ s: 'pump', on: 'self', kw: ['evade'] });
  if (/^~ can block only creatures with flying$/.test(r)) return S({ s: 'pump', on: 'self', kw: ['onlyfly'] });
  if (/^~ can block an additional creature each combat$/.test(r)) return S({ s: 'pump', on: 'self', kw: [] });
  if ((m = r.match(/^(.+?)(?: you cast)? costs? \{(\d)\} less to cast(?: for each (.+?))?(?: if (.+))?$/))) {
    if (m[4]) { const k = cond(m[4]); if (!k) return null; cd = k; }
    if (/^This spell$|^~$/.test(m[1])) {
      const a = m[3] ? countOf(m[3]) : 1; if (a === null) return null;
      return S({ s: 'cost', on: 'self', n: typeof a === 'object' && a.k === 'count' ? { ...a, mul: +m[2] } : typeof a === 'number' ? +m[2] : a, cond: cd });
    }
    const n = noun(m[1]);
    if (!n || n.rest || n.kind !== 'spell' || m[3]) return null;
    return S({ s: 'cost', f: n.f, n: +m[2], who: 'you', cond: cd });
  }
  if ((m = r.match(/^(~|(?:Enchanted|Equipped) (?:creature|permanent)) (.+)$/))) {
    const b = bonus(m[2]);
    return b ? S({ ...b, on: m[1] === '~' ? 'self' : 'attached', cond: cd }) : null;
  }
  const n = noun(r.replace(/^(Each|All) /, ''));
  if (n && n.kind === 'perm' && !n.gy && n.rest) {
    if (n.f.any.some(a => a.subs?.some(x => ['when', 'whenever', 'at', 'you', 'each', 'if', 'as'].includes(x)))) return null;
    const mana = n.rest.match(/^ha(?:s|ve) "\{T\}: Add (.+?)\.?"$/);
    if (mana) { const o = manaOpts(mana[1]); return o ? S({ s: 'grantMana', on: n.f, opts: o.opts, cond: cd }) : null; }
    const b = bonus(n.rest);
    return b ? S({ ...b, on: n.f, cond: cd }) : null;
  }
  return null;
}

export interface Parsed { ab: Ability[]; kw: string[]; kwN: Record<string, number>; left: string[] }

export function normalize(name: string, text: string, legendary: boolean): string[] {
  let t = text.replace(/\([^)]*\)/g, '').replace(/−/g, '-');
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  t = t.replace(new RegExp(esc(name), 'g'), '~');
  if (legendary) {
    const short = name.includes(',') ? name.split(',')[0] : name.split(/ (?:of|the|from) /)[0];
    if (short !== name && short.length > 2) t = t.replace(new RegExp(`(?<![\\w-])${esc(short)}(?![\\w-])`, 'g'), '~');
  }
  t = t.replace(/\b[Tt]his (creature|artifact|enchantment|land|Aura|Equipment|Vehicle|token|permanent|card)\b/g, '~')
    .replace(/enters the battlefield/g, 'enters').replace(/enters under your control/g, 'enters under your control')
    .replace(/leave the battlefield/g, 'leaves the battlefield')
    // Planeswalkers aren't in the game, so "player or planeswalker" is just "player".
    .replace(/\b(target player|target opponent|a player|an opponent|each opponent) or planeswalker\b/g, '$1')
    .replace(/\bcast or copy\b/g, 'cast').replace(/ and whenever you fully unlock a Room/g, '').replace(/^When ~ enter,/gm, 'When ~ enters,').replace(/^Whenever ~ attack,/gm, 'Whenever ~ attacks,').replace(/^When ~ die,/gm, 'When ~ dies,');
  return t.split('\n').map(x => x.trim()).filter(Boolean);
}

export function parseCard(name: string, type: string, text: string): Parsed {
  const out: Parsed = { ab: [], kw: [], kwN: {}, left: [] };
  const lines = normalize(name, text, /Legendary/.test(type));
  const spell = /Instant|Sorcery/.test(type);
  const main = { targets: [], do: [] } as Body;
  let hasMain = false, modal: { min: number; max: number; list: Body[]; labels: string[] } | undefined;
  let sctx = new Ctx(false);
  /** The game knows when this happens but not how to do it, so it stops there and shows you the words. */
  const guide = (on: Event[], text: string) => { if (!spell) out.ab.push({ k: 'trig', on, text, targets: [], do: [{ op: 'byhand', text }] }); };

  for (const [w, c] of Object.entries(LANDS)) if (new RegExp(`Land.*— .*\\b${w}\\b`, 'i').test(type)) out.ab.push(tapFor([c]));

  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    // Ability words carry no rules of their own.
    if (!/^(Choose|Ward|Equip|Cycling|Kicker|Flashback)/.test(l)) l = l.replace(/^[A-Z][A-Za-z'’ -]{2,28} — (?=[A-Z~{])/, '');
    let m: RegExpMatchArray | null;

    if (/choose (one|two|three|one or both|one or more|up to one|up to two)( —|\.)?$/i.test(l)) {
      const mo = modes(lines, i);
      if (mo) {
        i += mo.used - 1;
        if (!mo.m) {
          const head = lines[i - mo.used + 1], at = head.match(/^(?:When|Whenever|At) (.+?), /), known = at && event(at[1]);
          out.left.push(head); if (known) guide(known.on, lines.slice(i - mo.used + 1, i + 1).join(' ')); continue;
        }
        if (spell) { modal = mo.m; hasMain = true; continue; }
        const tm = l.match(/^(?:When|Whenever|At) (.+?), choose/);
        const ev = tm && event(tm[1]);
        if (ev) { out.ab.push({ k: 'trig', on: ev.on, targets: [], do: [], modes: mo.m, text: l }); continue; }
        out.left.push(l); continue;
      }
    }

    // Keyword lines
    const ks = splitKw(l.replace(/\.$/, '').replace(/;/g, ','));
    const kwOk = ks.every(k => {
      const lk = k.toLowerCase();
      return KWSET.has(lk) || KWN.some(q => new RegExp(`^${q} (\\d+|\\{\\d+\\})$`).test(lk)) || /^protection from /.test(lk) || /^ward—pay \d+ life$/.test(lk);
    });
    if (kwOk && !/^protection from .*,/i.test(l)) {
      let okAll = true;
      for (const k of ks) {
        const lk = k.toLowerCase();
        if (KWSET.has(lk)) { if (['myriad', 'ingest', 'split second'].includes(lk)) { okAll = false; continue; } out.kw.push(lk); }
        else if (/^protection from (white|blue|black|red|green)$/.test(lk)) out.kw.push(lk);
        else if (/^protection/.test(lk)) okAll = false;
        else if (/^ward—/.test(lk)) { out.kw.push('ward'); out.kwN.ward = 2; }
        else {
          const q = lk.match(/^(\w+) \{?(\d+)\}?$/)!;
          if (['rampage', 'poisonous', 'modular', 'dredge'].includes(q[1])) { okAll = false; continue; }
          out.kw.push(q[1]); out.kwN[q[1]] = +q[2];
          if (q[1] === 'crew') out.ab.push({ k: 'act', cost: {}, crew: +q[2], targets: [], do: [], text: l });
        }
      }
      if (!okAll) out.left.push(l);
      continue;
    }

    if ((m = l.match(/^Enchant (.+)$/))) {
      if (/^(player|opponent)$/.test(m[1])) { out.left.push(l); continue; }
      const n = noun(m[1]);
      if (n && !n.rest) { out.ab.push({ k: 'enchant', f: n.f }); continue; }
      out.left.push(l); continue;
    }
    if ((m = l.match(/^Equip(?: legendary creature)?(?:—| )((?:\{[^}]+\})+)$/))) {
      out.ab.push({ k: 'act', cost: { mana: m[1] }, sorcery: true, equip: true, targets: [{ what: 'obj', f: { any: [{ types: ['creature'] }], ctrl: 'you' }, min: 1, max: 1 }], do: [{ op: 'attach', o: { k: 'target', i: 0 } }], text: l });
      continue;
    }
    if ((m = l.match(/^Cycling ((?:\{[^}]+\})+)$/))) { out.ab.push({ k: 'act', from: 'hand', cost: { mana: m[1], discardSelf: true }, targets: [], do: [{ op: 'draw', n: 1, who: 'you' }], text: l }); continue; }
    if ((m = l.match(/^(Basic land|Plains|Island|Swamp|Mountain|Forest)cycling ((?:\{[^}]+\})+)$/))) {
      const f: Filter = m[1] === 'Basic land' ? { any: [{ types: ['land'], supers: ['basic'] }] } : { any: [{ subs: [m[1].toLowerCase()] }] };
      out.ab.push({ k: 'act', from: 'hand', cost: { mana: m[2], discardSelf: true }, targets: [], do: [{ op: 'search', f, n: 1, dest: 'hand' }], text: l }); continue;
    }
    if ((m = l.match(/^Flashback ((?:\{[^}]+\})+)$/))) { out.ab.push({ k: 'alt', from: 'gy', cost: m[1] }); continue; }
    if ((m = l.match(/^As an additional cost to cast (?:this spell|~), (.+?)\.?$/))) {
      const k = cost(m[1][0].toUpperCase() + m[1].slice(1));
      if (k) out.ab.push({ k: 'addcost', cost: k }); else out.left.push(l);
      continue;
    }
    if ((m = l.match(/^Buyback ((?:\{[^}]+\})+)$/))) { out.ab.push({ k: 'kicker', cost: m[1], back: true }); continue; }
    if ((m = l.match(/^Echo ((?:\{[^}]+\})+)$/))) { out.ab.push({ k: 'trig', on: [{ e: 'upkeep', who: 'you' }], cond: { c: 'fresh' }, text: l, targets: [], do: [{ op: 'unlesspay', mana: m[1], who: 'you', do: [{ op: 'sac', o: { k: 'self' } }] }] }); continue; }
    if ((m = l.match(/^Kicker ((?:\{[^}]+\})+)$/))) { out.ab.push({ k: 'kicker', cost: m[1] }); continue; }
    if ((m = l.match(/^Unearth ((?:\{[^}]+\})+)$/))) { out.ab.push({ k: 'act', from: 'gy', cost: { mana: m[1] }, sorcery: true, targets: [], do: [{ op: 'gy', o: { k: 'self' }, dest: 'bf' }, { op: 'pump', o: { k: 'self' }, p: 0, t: 0, kw: ['haste', 'unearthed'] }], text: l }); continue; }

    // Triggers
    if ((m = l.match(/^(?:When|Whenever|At) (.+)$/))) {
      const rest = m[1];
      let done = false, heard: Event[] | null = null;
      for (const cm of rest.matchAll(/, /g)) {
        const ev = event(rest.slice(0, cm.index));
        if (!ev) continue;
        heard = ev.on;
        let eff = rest.slice(cm.index! + 2), cd: Cond | undefined, once = ev.once;
        const om = eff.match(/^(.+?)\.? This ability triggers only once each turn\.?$/); if (om) { eff = om[1]; once = true; }
        const im = eff.match(/^if (.+?), (.+)$/);
        if (im) { const k = cond(im[1]); if (!k) break; cd = k; eff = im[2]; }
        const b = body(eff, true, ev.it, ev.that);
        if (!b) break;
        out.ab.push({ k: 'trig', on: ev.on, cond: cd, once, text: l, ...b });
        done = true; break;
      }
      if (!done) { out.left.push(l); if (heard) guide(heard, l); }
      continue;
    }

    // Activated abilities
    if (!spell && (m = l.match(/^((?:\{|Tap |Sacrifice |Pay |Discard |Remove |Exile ~)[^:"]*): (.+)$/))) {
      const k = cost(m[1]);
      let eff = m[2], sorcery = false, once = false;
      let early = false, only: Cond | undefined;
      const am = eff.match(/^(.+?)\.? Activate only (as a sorcery|once each turn|during your turn, before attackers are declared|during your turn)( and only once each turn)?\.?$/);
      if (am) { eff = am[1]; sorcery = am[2] !== 'once each turn'; early = /before/.test(am[2]); once = am[2] === 'once each turn' || !!am[3]; }
      const oi = eff.match(/^(.+?)\.? Activate only if (.+?)( and only as a sorcery)?\.?$/);
      if (oi) { const k2 = cond(oi[2].replace(/^there are (.+) cards in your graveyard$/, '$1 cards are in your graveyard')); if (!k2) { out.left.push(l); continue; } only = k2; eff = oi[1]; sorcery ||= !!oi[3]; }
      const b = k && body(eff, true, { k: 'self' });
      if (b) {
        const mana = b.do.length > 0 && b.do[0].op === 'mana' && b.targets.length === 0 && b.do.every(e => e.op === 'mana' || (e.op === 'dmg' && e.who === 'you') || e.op === 'life');
        out.ab.push({ k: 'act', cost: k!, sorcery, once, early: early || undefined, cond: only, mana, from: k!.exileSelfGy || /from your graveyard/.test(eff) && /~/.test(eff) ? 'gy' : k!.discardSelf ? 'hand' : undefined, text: l, ...b });
        continue;
      }
      if (k) out.ab.push({ k: 'act', cost: k, sorcery, once, cond: only, text: l, targets: [], do: [{ op: 'byhand', text: eff }] });
      out.left.push(l); continue;
    }

    if (spell) {
      if (/^This spell can['’]t be countered\.?$/.test(l)) continue;
      const cs = statics(l);
      if (cs && !Array.isArray(cs) && cs.s === 'cost' && cs.on === 'self') { out.ab.push(cs); continue; }
      const e = effects(l, sctx);
      if (e) { main.do.push(...e); hasMain = true; continue; }
      out.left.push(l); continue;
    }

    const st = statics(l);
    if (st) { out.ab.push(...(Array.isArray(st) ? st : [st])); continue; }
    // Two rules on one line.
    const parts = l.split(/(?<=\.) (?=[A-Z~])/);
    if (parts.length > 1) {
      const all = parts.map(statics);
      if (all.every(Boolean)) { out.ab.push(...(all.flat() as Static[])); continue; }
    }
    out.left.push(l);
  }
  if (hasMain) out.ab.unshift({ k: 'spell', targets: sctx.targets, do: main.do, modes: modal });
  if (spell && !hasMain && !out.left.length) out.left.push(text || 'No rules text');
  return out;
}

export function tapFor(opts: string[]): Ability {
  return { k: 'act', cost: { tap: true }, mana: true, targets: [], do: [{ op: 'mana', opts, n: 1 }], text: `{T}: Add ${opts.map(o => `{${o}}`).join(' or ')}.` };
}
