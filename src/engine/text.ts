import type { Amount, Atom, Color, Filter } from './types';

export const NUM: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fifteen: 15, twenty: 20, another: 1,
};
export const num = (s: string) => NUM[s.toLowerCase()] ?? (/^\d+$/.test(s) ? +s : NaN);
export const N = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fifteen|twenty|\\d+)';
const COL: Record<string, Color> = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
export const colorOf = (s: string) => COL[s.toLowerCase()];

const IRR: Record<string, string> = {
  elves: 'elf', wolves: 'wolf', dwarves: 'dwarf', mice: 'mouse', werewolves: 'werewolf', allies: 'ally', harpies: 'harpy',
  mercenaries: 'mercenary', foxes: 'fox', sphinxes: 'sphinx', octopuses: 'octopus', heroes: 'hero', fungi: 'fungus',
  sorceries: 'sorcery', thieves: 'thief', oxen: 'ox', plains: 'plains', pegasus: 'pegasus', cyclops: 'cyclops', homunculus: 'homunculus',
  fungus: 'fungus', phoenix: 'phoenix', nautilus: 'nautilus', octopus: 'octopus', walrus: 'walrus', locus: 'locus', citizens: 'citizen',
  leeches: 'leech', nightmares: 'nightmare', phyrexians: 'phyrexian', faeries: 'faerie', zombies: 'zombie', treasures: 'treasure',
};
export const sing = (w: string) => {
  const l = w.toLowerCase();
  if (IRR[l]) return IRR[l];
  if (/ies$/.test(l)) return l.slice(0, -3) + 'y';
  if (/(ch|sh|ss|x)es$/.test(l)) return l.slice(0, -2);
  if (/[^su]s$/.test(l)) return l.slice(0, -1);
  return l;
};

const TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'card', 'spell', 'instant', 'sorcery', 'battle', 'token', 'historic']);
const NOTS = new Set(['nonland', 'noncreature', 'nonartifact', 'nonenchantment', 'nontoken', 'nonblack', 'nonwhite', 'nonblue', 'nonred', 'nongreen', 'nonlegendary', 'nonbasic', 'nonhuman']);
const SUPERS = new Set(['legendary', 'basic', 'snow']);
const NOTSUB = new Set(['the', 'you', 'your', 'each', 'when', 'whenever', 'at', 'if', 'target', 'x', 'until', 'it', 'that', 'this', 'then', 'they', 'those', 'all', 'as', 'for', 'choose', 'up', 'another', 'other']);

/** Reads a noun phrase ("nontoken creature an opponent controls with flying"). `rest` is whatever follows it. */
export function noun(src: string): { f: Filter; rest: string; kind: 'perm' | 'card' | 'spell'; gy?: 'your' | 'any' } | null {
  let s = src.trim();
  const f: Filter = { any: [] };
  if (/^[Cc]ommander creatures? you (own|control)/.test(s)) return { f: { any: [{ types: ['creature'] }], ctrl: 'you', cmdr: true }, rest: s.replace(/^\w+ \w+ you \w+ ?/, ''), kind: 'perm' };
  const hist = s.match(/^historic (spell|permanent|card)s?(?=$|[\s.,])/);
  if (hist) return { f: { any: [{ types: ['artifact'] }, { supers: ['legendary'] }, { subs: ['saga'] }], ctrl: /^\S+ \S+ you control/.test(s) ? 'you' : undefined }, rest: s.slice(hist[0].length).replace(/^ you control/, '').trim(), kind: hist[1] === 'permanent' ? 'perm' : hist[1] as 'card' };
  if (/^attacking or blocking /.test(s)) { f.combat = true; s = s.slice(22); }
  let cur: Atom = {};
  let kind: 'perm' | 'card' | 'spell' = 'perm';
  let typed = false, seen = false;
  const push = () => { if (Object.keys(cur).length) f.any.push(cur); cur = {}; };
  for (;;) {
    const m = s.match(/^([A-Za-z'’\-]+)(,?)(\s+|$|(?=[.,;:]))/);
    if (!m) break;
    const raw = m[1], l = raw.toLowerCase(), one = sing(raw);
    let ok = true;
    if (l === 'or' || l === 'and/or' || (l === 'and' && typed)) {
      // Only a list separator when another noun word follows.
      const nx = s.slice(m[0].length).match(/^([A-Za-z'’\-]+)/);
      const nl = nx ? nx[1].toLowerCase() : '';
      const nounish = nx && (TYPES.has(sing(nl)) || NOTS.has(nl) || SUPERS.has(nl) || COL[nl] || nl === 'token' || nl === 'other' || (/^[A-Z]/.test(nx[1]) && !NOTSUB.has(nl)));
      if (!nounish || !seen) break;
      push();
    } else if (l === 'other' || l === 'another') f.other = true;
    else if (NOTS.has(l)) (cur.not ??= []).push(l.slice(3));
    else if (/^non-/.test(l)) (cur.not ??= []).push(sing(l.slice(4)));
    else if (SUPERS.has(l)) (cur.supers ??= []).push(l);
    else if (COL[l]) (cur.colors ??= []).push(COL[l]);
    else if (l === 'colorless') cur.colorless = true;
    else if (l === 'multicolored') cur.multi = true;
    else if (l === 'tapped') f.tapped = true;
    else if (l === 'untapped') f.tapped = false;
    else if (l === 'attacking') f.attacking = true;
    else if (l === 'blocking') f.blocking = true;
    else if (l === 'enchanted' || l === 'equipped' || l === 'modified') return null;
    else if (one === 'token') { f.token = true; typed = true; }
    else if (one === 'permanent') typed = true;
    else if (one === 'historic') return null;
    else if (TYPES.has(one)) {
      typed = true;
      if (one === 'card') kind = 'card'; else if (one === 'spell') kind = 'spell'; else (cur.types ??= []).push(one);
    } else if (/^[A-Z]/.test(raw) && !NOTSUB.has(l)) (cur.subs ??= []).push(one);
    else ok = false;
    if (!ok) break;
    seen = true;
    const word = m[0];
    s = s.slice(word.length);
    if (m[2]) {
      // A comma continues the phrase only when another noun word follows it.
      const nx = s.match(/^(or |and |and\/or )?([A-Za-z'’\-]+)/);
      const nl = nx ? nx[2].toLowerCase() : '';
      const more = nx && (TYPES.has(sing(nl)) || NOTS.has(nl) || (/^[A-Z]/.test(nx[2]) && !NOTSUB.has(nl) && typed === false && (cur.subs || []).length));
      if (!more) { s = ', ' + s; break; }
      if (cur.types || cur.subs) push();
    }
  }
  if (!seen) return null;
  push();
  if (!f.any.length) f.any.push({});
  const last = f.any[f.any.length - 1];
  for (const a of f.any) if (!a.types && !a.subs && (last.types || last.subs) && a !== last) { a.types = last.types; }
  // Suffixes, in any order.
  let gy: 'your' | 'any' | undefined;
  for (let go = true; go;) {
    go = false;
    const eat = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
      const m = s.match(re);
      if (m) { fn(m); s = s.slice(m[0].length).trimStart(); go = true; }
    };
    const B = '(?=$|[\\s.,;:])';
    eat(new RegExp('^you control' + B), () => (f.ctrl = 'you'));
    eat(new RegExp("^(an opponent controls|your opponents control|you don['’]t control|a player other than you controls)" + B), () => (f.ctrl = 'opp'));
    eat(new RegExp('^(that player controls|defending player controls|they control)' + B), () => (f.ctrl = 'that'));
    eat(new RegExp('^you own' + B), () => (f.ctrl = 'you'));
    eat(new RegExp('^(from|in) your graveyard' + B), () => (gy = 'your'));
    eat(new RegExp("^(from|in) (a|an opponent['’]s) graveyard" + B), () => (gy = 'any'));
    eat(new RegExp('^with power ' + N + ' or (greater|less)' + B), m => (f.pow = [m[2] === 'greater' ? '>=' : '<=', num(m[1])]));
    eat(new RegExp('^with toughness ' + N + ' or (greater|less)' + B), m => (f.tou = [m[2] === 'greater' ? '>=' : '<=', num(m[1])]));
    eat(new RegExp('^with mana value ' + N + ' or (greater|less)' + B), m => (f.cmc = [m[2] === 'greater' ? '>=' : '<=', num(m[1])]));
    eat(new RegExp('^with mana value X or less' + B), () => (f.cmcX = true));
    eat(new RegExp('^with mana value ' + N + B), m => (f.cmc = ['=', num(m[1])]));
    eat(/^with a \+1\/\+1 counter on (it|them)(?=$|[\s.,;:])/, () => (f.counter = '+1/+1'));
    eat(/^with \+1\/\+1 counters on them(?=$|[\s.,;:])/, () => (f.counter = '+1/+1'));
    eat(/^with (flying|reach|trample|deathtouch|lifelink|vigilance|haste|first strike|double strike|menace|defender|hexproof|indestructible|flash)(?=$|[\s.,;:])/, m => (f.kw = m[1]));
    eat(/^without (flying|reach|trample|deathtouch|defender)(?=$|[\s.,;:])/, m => (f.noKw = m[1]));
    eat(/^that was dealt damage this turn(?=$|[\s.,;:])/, () => (f.damaged = true));
  }
  return { f, rest: s, kind, gy };
}

/** "for each creature you control", "equal to its power"… */
export function countOf(s: string): Amount | null {
  s = s.trim().replace(/\.$/, '');
  if (/^(opponent you have|opponent|of your opponents)$/.test(s)) return { k: 'opps', mul: 1 };
  const c = s.match(/^\+1\/\+1 counter on (~|it)$/);
  if (c) return { k: 'counters', of: { k: 'self' }, c: '+1/+1' };
  if (/^cards? in your hand$/.test(s)) return { k: 'count', f: { any: [{}] }, zone: 'hand', mul: 1 };
  const n = noun(s);
  if (!n || n.rest) return null;
  if (n.gy === 'your') return { k: 'count', f: n.f, zone: 'gy', mul: 1 };
  if (n.gy || n.kind !== 'perm') return null;
  return { k: 'count', f: n.f, zone: 'bf', mul: 1 };
}

/** The value after "equal to …" or a "where X is …" clause. */
export function valueOf(s: string): Amount | null {
  s = s.trim().replace(/\.$/, '');
  const m = s.match(/^(?:twice )?the number of (.+)$/);
  if (m) {
    const a = countOf(m[1].replace(/^cards in your hand$/, 'card in your hand'));
    if (a && typeof a === 'object' && a.k === 'count' && s.startsWith('twice')) a.mul = 2;
    return a;
  }
  if (/^(~['’]s|its) power$/.test(s)) return { k: 'stat', s: 'power', of: { k: s.startsWith('~') ? 'self' : 'it' } };
  if (/^(that (creature|card)['’]s|the sacrificed creature['’]s) power$/.test(s)) return { k: 'stat', s: 'power', of: { k: 'it' } };
  if (/^(its|that creature['’]s) toughness$/.test(s)) return { k: 'stat', s: 'toughness', of: { k: 'it' } };
  if (/^(its|that (creature|card|permanent|spell)['’]s) mana value$/.test(s)) return { k: 'stat', s: 'cmc', of: { k: 'it' } };
  const dv = s.match(/^your devotion to (white|blue|black|red|green)$/);
  if (dv) return { k: 'devotion', c: COL[dv[1]] };
  if (/^the (greatest|highest) power among creatures you control$/.test(s)) return { k: 'maxpow' };
  return null;
}
