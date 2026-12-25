import type { Amount, Atom, Color, Cond, Filter, Op, Sel, StatName, TurnStat, Who, Zoned } from './types';

export const NUM: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, another: 1, that: 1,
};
export const num = (s: string) => NUM[s.toLowerCase()] ?? (/^\d+$/.test(s) ? +s : NaN);
export const N = '(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|\\d+)';
const COL: Record<string, Color> = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
export const colorOf = (s: string) => COL[s.toLowerCase()];

const IRR: Record<string, string> = {
  elves: 'elf', wolves: 'wolf', dwarves: 'dwarf', mice: 'mouse', werewolves: 'werewolf', allies: 'ally', harpies: 'harpy',
  mercenaries: 'mercenary', foxes: 'fox', sphinxes: 'sphinx', octopuses: 'octopus', heroes: 'hero', fungi: 'fungus',
  sorceries: 'sorcery', thieves: 'thief', oxen: 'ox', plains: 'plains', pegasus: 'pegasus', cyclops: 'cyclops', homunculus: 'homunculus',
  fungus: 'fungus', phoenix: 'phoenix', nautilus: 'nautilus', octopus: 'octopus', walrus: 'walrus', locus: 'locus', citizens: 'citizen',
  leeches: 'leech', mongeese: 'mongoose', pegasi: 'pegasus', oozes: 'ooze', geese: 'goose', cards: 'card', calves: 'calf', sheep: 'sheep', fish: 'fish', merfolk: 'merfolk', plainses: 'plains', wall: 'wall', 'urza’s': 'urza’s', "urza's": "urza's", dwarfs: 'dwarf', slivers: 'sliver', aliens: 'alien', robots: 'robot', nightmares: 'nightmare', phyrexians: 'phyrexian', faeries: 'faerie', zombies: 'zombie', treasures: 'treasure',
};
export const sing = (w: string) => {
  const l = w.toLowerCase();
  if (IRR[l]) return IRR[l];
  if (/ies$/.test(l)) return l.slice(0, -3) + 'y';
  if (/(ch|sh|ss|x)es$/.test(l)) return l.slice(0, -2);
  if (/[^su]s$/.test(l)) return l.slice(0, -1);
  return l;
};

const TYPES = new Set(['creature', 'artifact', 'enchantment', 'land', 'planeswalker', 'permanent', 'card', 'spell', 'instant', 'sorcery', 'battle', 'token', 'historic', 'commander', 'source']);
const NOTS = new Set(['nonland', 'noncreature', 'nonartifact', 'nonenchantment', 'nontoken', 'nonblack', 'nonwhite', 'nonblue', 'nonred', 'nongreen', 'nonlegendary', 'nonbasic', 'nonhuman', 'nonplaneswalker', 'nonsnow', 'noncommander', 'nonmulticolored', 'noninstant', 'nonsorcery', 'noncolorless', 'nonaura', 'nonlair', 'nonequipment']);
const SUPERS = new Set(['legendary', 'basic', 'snow']);
const NOTSUB = new Set(['the', 'you', 'your', 'each', 'when', 'whenever', 'at', 'if', 'target', 'x', 'until', 'it', 'that', 'this', 'then', 'they', 'those', 'all', 'as', 'for', 'choose', 'up', 'another', 'other', 'put', 'draw', 'destroy', 'exile', 'return', 'create', 'its', 'their', 'after', 'any', 'an', 'a', 'other', 'otherwise', 'activate', 'gain', 'lose', 'untap', 'tap', 'search', 'reveal', 'counter', 'discard', 'sacrifice']);
const FLAGS: Record<string, (f: Filter) => void> = {
  tapped: f => { f.tapped = true; }, untapped: f => { f.tapped = false; }, attacking: f => { f.attacking = true; }, blocking: f => { f.blocking = true; }, unblocked: f => { f.unblocked = true; },
  'face-down': f => { f.down = true; }, 'face-up': f => { f.down = false; }, enchanted: f => { f.enchanted = true; }, equipped: f => { f.equipped = true; }, modified: f => { f.counter = 'mod'; }, monstrous: f => { f.monstrous = true; }, goaded: f => { f.goaded = true; },
};
const OUTLAWS = ['assassin', 'mercenary', 'pirate', 'rogue', 'warlock'];
export interface Noun { f: Filter; rest: string; kind: 'perm' | 'card' | 'spell'; gy?: 'your' | 'any' | 'opp' | 'that'; zone?: 'hand' | 'exile' | 'lib' | 'set' | 'linked' }

const EVKW = 'flying|reach|trample|deathtouch|lifelink|vigilance|haste|first strike|double strike|menace|defender|hexproof|indestructible|flash|shadow|horsemanship|infect|toxic|prowess|skulk|fear|intimidate|islandwalk|swampwalk|forestwalk|mountainwalk|plainswalk|wither|persist|undying|exalted|banding|flanking|changeling';
const CMPW: Record<string, Op> = { 'less than or equal to': '<=', 'greater than or equal to': '>=', 'less than': '<', 'greater than': '>', 'equal to': '=', 'that’s less than': '<' };
/** Reads the longest amount at the start of `s`. */
function leading(s: string): { a: Amount; rest: string } | null {
  const ends = [...s.matchAll(/(?=[\s.,;:])|$/g)].map(m => m.index!).filter(i => i > 0).slice(0, 26);
  for (const i of ends.reverse()) { const a = valueOf(s.slice(0, i)); if (a !== null) return { a, rest: s.slice(i).trimStart() }; }
  return null;
}

/** Reads a noun phrase ("nontoken creature an opponent controls with flying"). `rest` is whatever follows it. */
export function noun(src: string): Noun | null {
  let s = src.trim();
  const f: Filter = { any: [] };
  if (/^[Cc]ommander creatures? you (own|control)/.test(s)) return { f: { any: [{ types: ['creature'] }], ctrl: 'you', cmdr: true }, rest: s.replace(/^\w+ \w+ you \w+ ?/, ''), kind: 'perm' };
  if (/^attacking or blocking /.test(s)) { f.combat = true; s = s.slice(22); }
  let cur: Atom = {};
  let kind: 'perm' | 'card' | 'spell' = 'perm';
  let typed = false, seen = false, outlaw = false, perm = false, listing = false, hist = false;
  { const m = s.match(/^(\d+)\/(\d+) (?=[a-zA-Z])/); if (m) { f.pow = ['=', +m[1]]; f.tou = ['=', +m[2]]; s = s.slice(m[0].length); } }
  const push = () => { if (Object.keys(cur).length) f.any.push(cur); cur = {}; };
  for (;;) {
    const m = s.match(/^(and\/or|[A-Za-z'’\-]+)(,?)(\s+|$|(?=[.,;:]))/);
    if (!m) break;
    const raw = m[1], l = raw.toLowerCase(), one = sing(raw);
    let ok = true;
    if (l === 'or' || l === 'and/or' || (l === 'and' && (typed || listing || !!cur.subs))) {
      // Only a list separator when another noun word follows.
      const nx = s.slice(m[0].length).match(/^([A-Za-z'’\-]+)/);
      const nl = nx ? nx[1].toLowerCase() : '';
      const nounish = nx && (TYPES.has(sing(nl)) || NOTS.has(nl) || SUPERS.has(nl) || COL[nl] || nl === 'token' || nl === 'other' || nl === 'another' || nl === 'colorless' || nl === 'multicolored' || /^non-/.test(nl) || (/^[A-Z]/.test(nx[1]) && !NOTSUB.has(nl)));
      if (!nounish || !seen) break;
      push();
    } else if (/^(a|an)$/.test(l) && seen && !Object.keys(cur).length && f.any.length) { s = s.slice(m[0].length); continue; }
    else if (l === 'other' || l === 'another') f.other = true;
    else if (NOTS.has(l)) (cur.not ??= []).push(l.slice(3));
    else if (/^non-/.test(l)) (cur.not ??= []).push(sing(l.slice(4)));
    else if (SUPERS.has(l)) (cur.supers ??= []).push(l);
    else if (COL[l]) (cur.colors ??= []).push(COL[l]);
    else if (l === 'colorless') cur.colorless = true;
    else if (l === 'multicolored') cur.multi = true;
    else if (l === 'monocolored') cur.mono = true;
    else if (l === 'blocking' && /^blocking (?:it|~|that)/.test(s)) ok = false;
    else if (FLAGS[l] && !(l === 'enchanted' && /^enchanted (creature|permanent|land|artifact)(?=[.,']|$| (gets|has|is|can|deals|dies|attacks|becomes|and|doesn))/.test(s))) FLAGS[l](f);
    else if (one === 'outlaw') { outlaw = true; typed = true; }
    else if (one === 'token') { if (!Object.keys(cur).length && f.any.length) return null; f.token = true; typed = true; }
    else if (one === 'permanent') { typed = true; perm = true; }
    else if (one === 'historic') hist = true;
    else if (one === 'commander') { f.cmdr = true; typed = true; }
    else if (one === 'source') typed = true;
    else if (TYPES.has(one)) {
      typed = true;
      if (one === 'card') kind = 'card'; else if (one === 'spell') kind = 'spell'; else (cur.types ??= []).push(one);
    } else if (/^[A-Z]/.test(raw) && !NOTSUB.has(l)) (cur.subs ??= []).push(one);
    else ok = false;
    if (!ok) break;
    seen = true;
    s = s.slice(m[0].length);
    if (m[2]) {
      // A comma continues the phrase only when another noun word follows it.
      const nx = s.match(/^(or |and |and\/or )?(?:an? )?([A-Za-z'’\-]+)/);
      const nl = nx ? nx[2].toLowerCase() : '';
      const more = nx && (TYPES.has(sing(nl)) || NOTS.has(nl) || (/^[A-Z]/.test(nx[2]) && !NOTSUB.has(nl) && (cur.subs || []).length) || (COL[nl] && !!cur.colors));
      const mixed = nx && nx[1] && /^[A-Z]/.test(nx[2]) && !NOTSUB.has(nl) && (cur.types || cur.subs || listing);
      if (!more && !mixed) { s = ', ' + s; break; }
      listing = true;
      if (cur.types || cur.subs || cur.colors) push();
    }
  }
  if (!seen) return null;
  push();
  // A permanent card is any card that isn't an instant or sorcery.
  if (perm && kind !== 'perm') { if (!f.any.length) f.any.push({}); for (const a of f.any) if (!a.types) a.not = [...(a.not ?? []), 'instant', 'sorcery']; }
  if (hist) { if (!f.any.length) f.any.push({}); f.any = f.any.flatMap(a => [{ ...a, types: [...(a.types ?? []), 'artifact'] }, { ...a, supers: [...(a.supers ?? []), 'legendary'] }, { ...a, subs: [...(a.subs ?? []), 'saga'] }]); }
  if (outlaw) { const b = f.any.pop() ?? {}; f.any.push(...OUTLAWS.map(x => ({ ...b, subs: [x] }))); }
  if (!f.any.length) f.any.push({});
  const last = f.any[f.any.length - 1];
  // "White or blue creature" means creatures of either color, but "red or artifact source" is two different things.
  const hue = (a: Atom) => !!(a.colors || a.multi || a.mono || a.colorless);
  for (const a of f.any) if (!a.types && !a.subs && (last.types || last.subs) && a !== last && (hue(a) ? hue(last) : a.supers ? !!(last.supers || last.not) : true)) { a.types = last.types; }
  // "noncreature, nonland" and "nontoken" cover every alternative that follows.
  // Suffixes, in any order.
  let gy: Noun['gy'], zone: Noun['zone'];
  for (let go = true; go;) {
    go = false;
    const eat = (re: RegExp, fn: (m: RegExpMatchArray) => void | false) => {
      const m = s.match(re);
      if (m && fn(m) !== false) { s = s.slice(m[0].length).trimStart(); go = true; }
    };
    const B = '(?=$|[\\s.,;:])', R = (x: string) => new RegExp('^' + x + B);
    eat(R('you control'), () => { f.ctrl = 'you'; });
    eat(R('you both own and control'), () => { f.ctrl = 'you'; f.own = 'you'; });
    eat(R("(an opponent controls|your opponents control|you don['’]t control|a player other than you controls|opponents control)"), () => { f.ctrl = 'opp'; });
    eat(R('(that player controls|defending player controls|they control|that opponent controls|its controller controls|enchanted player controls)'), () => { f.ctrl = 'that'; });
    eat(R('(you own but don[\'’]t control)'), () => { f.own = 'you'; f.ctrl = 'opp'; });
    eat(R('(an opponent owns|you don[\'’]t own|your opponents own)'), () => { f.own = 'opp'; });
    eat(R('you own'), () => { if (kind === 'perm') f.own = 'you'; else f.ctrl = 'you'; });
    eat(R('(from|in) your graveyard'), () => { gy = 'your'; });
    eat(R("(from|in) (?:a|a single|all|any) graveyards?"), () => { gy = 'any'; });
    eat(R("(from|in) (?:an opponent['’]s graveyard|(?:your )?opponents['’] graveyards|graveyards of your opponents)"), () => { gy = 'opp'; });
    eat(R("(from|in) (?:that player['’]s|their|defending player['’]s|its owner['’]s) graveyard"), () => { gy = 'that'; });
    eat(R('(from|in) your hand'), () => { zone = 'hand'; });
    eat(R('in exile'), () => { zone = 'exile'; });
    eat(R('(?:from )?among (?:them|those cards|the milled cards|the exiled cards|the revealed cards|cards milled this way)'), () => { zone = 'set'; });
    eat(R('(?:revealed|milled|exiled) this way'), () => { zone = 'set'; });
    eat(R('exiled with ~'), () => { zone = 'linked'; });
    eat(R('on the battlefield'), () => {});
    eat(R('(?:of the chosen type|of that type)'), () => { f.chosen = 'type'; });
    eat(R("that (?:aren['’]t|isn['’]t) of the chosen type"), () => { f.notChosen = 'type'; });
    eat(R("that (?:aren['’]t|isn['’]t) (?:of )?the chosen color"), () => { f.notChosen = 'color'; });
    eat(R('that (?:are|is) one or more colors'), () => { for (const a of f.any) (a.not ??= []).push('colorless'); });
    { const m = s.match(/^with (?:one or more )?\{X\} in its mana cost(?=$|[\s.,])/); if (m) { f.xcost = true; s = s.slice(m[0].length).trimStart(); go = true; } }
    eat(R('with power or toughness ' + N + ' or less'), m => { f.small = num(m[1]); });
    eat(R('with a single target'), () => { f.single = true; });
    eat(R("(?:of the chosen color|that['’]s the chosen color|of that color)"), () => { f.chosen = 'color'; });
    eat(R('with power ' + N + ' or (greater|less)'), m => { f.pow = [m[2] === 'greater' ? '>=' : '<=', num(m[1])]; });
    eat(R('with toughness ' + N + ' or (greater|less)'), m => { f.tou = [m[2] === 'greater' ? '>=' : '<=', num(m[1])]; });
    eat(R('(?:with|that has) mana value ' + N + ' or (greater|less)'), m => { f.cmc = [m[2] === 'greater' ? '>=' : '<=', num(m[1])]; });
    eat(R('with (power|toughness|mana value) X or (greater|less)'), m => { (f.vs ??= []).push({ s: m[1] === 'mana value' ? 'cmc' : m[1] as StatName, op: m[2] === 'less' ? '<=' : '>=', n: { k: 'X' } }); });
    eat(R('with (power|toughness|mana value) X'), m => { (f.vs ??= []).push({ s: m[1] === 'mana value' ? 'cmc' : m[1] as StatName, op: '=', n: { k: 'X' } }); });
    eat(R('with mana value ' + N), m => { f.cmc = ['=', num(m[1])]; });
    eat(R('with power ' + N), m => { f.pow = ['=', num(m[1])]; });
    eat(R('with (an? |no )?(\\S+ )?counters? on (it|them)'), m => { const c = m[2]?.trim() ?? '*'; if (m[1] === 'no ') f.noCounter = c; else f.counter = c; });
    eat(R('with (power|toughness|mana value) (?=less than|greater than|equal to)'), () => false);
    { const m = s.match(/^with (power|toughness|mana value|lesser power|greater power) ?(less than or equal to|greater than or equal to|less than|greater than|equal to) /); if (m) { const v = leading(s.slice(m[0].length)); if (v) { (f.vs ??= []).push({ s: m[1] === 'mana value' ? 'cmc' : m[1] as StatName, op: CMPW[m[2]], n: v.a }); s = v.rest; go = true; } } }
    { const m = s.match(/^with (power|toughness|mana value) (.+? (?:plus|minus) (?:one|two|\d) or (?:less|greater))(?=$|[\s.,])/); if (m) { const v = valueOf(m[2].replace(/ or (less|greater)$/, '')); if (v !== null) { (f.vs ??= []).push({ s: m[1] === 'mana value' ? 'cmc' : m[1] as StatName, op: / less$/.test(m[2]) ? '<=' : '>=', n: v }); s = s.slice(m[0].length).trimStart(); go = true; } } }
    { const m = s.match(/^(?:with|that has) the (greatest|highest|least|lowest) (power|toughness|mana value) among /); if (m) { const n = noun(s.slice(m[0].length)); if (n && n.kind !== 'spell' && !n.gy) { (f.vs ??= []).push({ s: m[2] === 'mana value' ? 'cmc' : m[2] as StatName, op: /least|lowest/.test(m[1]) ? '<=' : '>=', n: { k: 'top', s: m[2] === 'mana value' ? 'cmc' : m[2] as StatName, f: n.f, min: /least|lowest/.test(m[1]) || undefined } }); s = n.rest; go = true; } } }
    eat(R(`with (${EVKW})(?:,? (?:and\\/)?or (${EVKW}))`), m => { f.kwAny = [m[1], m[2]]; });
    eat(R(`(?:with|that has) (${EVKW})`), m => { if (f.kw) return false; f.kw = m[1]; });
    eat(R(`without (${EVKW})`), m => { f.noKw = m[1]; });
    eat(R('with (cycling|flashback|morph|madness|kicker|unearth|suspend|ninjutsu|landcycling|escape|foretell|a mana ability|mutate|dash|bestow|encore|embalm|disguise|plot|warp|evoke|crew|convoke|delve|cascade)'), m => { f.text = m[1]; });
    eat(R('that was dealt damage this turn'), () => { f.damaged = true; });
    eat(R('dealt damage by ~ this turn'), () => { f.hurtBy = true; });
    eat(R('that entered (?:the battlefield )?this turn'), () => { f.fresh = true; });
    eat(R('that attacked this turn'), () => { f.attacked = true; });
    eat(R("(?:that['’]s |that are )?(attacking|blocking|tapped|untapped|enchanted|equipped|modified|attacking you)"), m => { if (m[1] === 'attacking you') { f.attacking = true; f.atYou = true; } else FLAGS[m[1]](f); });
    eat(R("that(?:['’]s| is| are) (?:enchanted or equipped)"), () => { f.counter = 'gear'; });
    eat(R('attacking you or a planeswalker you control'), () => { f.attacking = true; f.atYou = true; });
    eat(R('(?:blocking or blocked by|blocked by|blocking|that blocked|that['+"'’"+']s blocking) (?:~|it)(?: this turn)?'), () => { f.vsSelf = true; });
    eat(R('(?:that are |that['+"'’"+']s )?attached to (?:~|it)'), () => { f.onSelf = true; });
    eat(R('other than ~'), () => { f.other = true; });
    eat(R("that (?:isn['’]t|aren['’]t|is not) (?:an? )?(enchanted|equipped)"), m => { if (m[1] === 'enchanted') f.enchanted = false; else f.equipped = false; });
    { const m = s.match(/^(?:that (?:isn['’]t|aren['’]t|is not|are not) |other than )(?:an? )?/); if (m) { const n = noun(s.slice(m[0].length)); if (n && n.f.any.length === 1 && !n.f.ctrl && (n.rest === '' || /^[.,]|^(to|from|into|onto|gets?|until|you)/.test(n.rest))) { const a = n.f.any[0]; const not = [...(a.types ?? []), ...(a.subs ?? []), ...(a.supers ?? []), ...(a.colors ?? []).map(c => Object.keys(COL).find(k => COL[k] === c)!), ...(n.f.token ? ['token'] : [])]; if (not.length === 1) { for (const x of f.any) (x.not ??= []).push(not[0]); s = n.rest; go = true; } } } }
    { const m = s.match(/^(?:that['’]s|that is|that are) (?:an? )?(?!put|dealt|the |each)/); if (m) { const n = noun(s.slice(m[0].length)); if (n && Object.keys(n.f).length === 1) { f.any = f.any.flatMap(a => n.f.any.map(b => ({ ...a, ...b, types: [...(a.types ?? []), ...(b.types ?? [])], subs: [...(a.subs ?? []), ...(b.subs ?? [])] }))).map(a => { if (!a.types.length) delete (a as Atom).types; if (!a.subs.length) delete (a as Atom).subs; return a; }); s = n.rest; go = true; } } }
    { const m = s.match(/^(not )?named ~(?=$|[\s.,])/); if (m) { if (m[1]) f.notNamed = '~'; else f.named = '~'; s = s.slice(m[0].length).trimStart(); go = true; } }
    { const m = s.match(/^(?:not )?named ((?:[A-Z~][\w'’,\-]*|of|the|and|in|to|a)(?: (?:[A-Z][\w'’,\-]*|of|the|and|in|to|a|for|from))*)(?=$|[\s.,])/); if (m) { const w = m[1].replace(/[, ]+$/, ''); if (/^not/.test(s)) f.notNamed = w; else f.named = w; s = s.slice(m[0].length).trimStart(); go = true; } }
  }
  return { f, rest: s, kind, gy, zone };
}

const TURN: [RegExp, TurnStat, Who][] = [
  [/^(?:other )?spells? you(?:['’]ve| have)? cast (?:before it )?this turn$/, 'cast', 'you'], [/^cards? you(?:['’]ve| have) drawn this turn$/, 'drew', 'you'], [/^creatures? you attacked with this turn$/, 'attacked', 'you'],
  [/^creatures? that died this turn$/, 'diedAll', 'you'], [/^creatures? that died under your control this turn$/, 'died', 'you'], [/^cards? you(?:['’]ve| have) discarded this turn$/, 'discarded', 'you'], [/^permanents? you(?:['’]ve| have)? sacrificed this turn$/, 'sacked', 'you'],
  [/^opponents? who lost life this turn$/, 'lostLife', 'opps'], [/^lands? that entered (?:the battlefield )?under your control this turn$/, 'landed', 'you'], [/^noncreature spells? you(?:['’]ve| have) cast this turn$/, 'castNon', 'you'], [/^instant (?:and|or) sorcery spells? you(?:['’]ve| have) cast this turn$/, 'castIS', 'you'],
  [/^creatures? that entered (?:the battlefield )?under your control this turn$/, 'crin', 'you'], [/^(?:nonland )?permanents? that left the battlefield this turn$/, 'left', 'all'],
];
const PEOPLE: [RegExp, Who][] = [[/^your opponents['’]?$|^your opponents'$/, 'opps'], [/^your$/, 'you'], [/^(?:that player|that opponent|their)(?:['’]s)?$/, 'that'], [/^(?:its controller|that creature['’]s controller)['’]s$/, 'ctrl'], [/^defending player['’]s$/, 'defender'], [/^(?:each|all) players['’]?$/, 'all'], [/^enchanted player['’]s$/, 'host'], [/^the active player['’]s$/, 'active']];
const whose = (s: string): Who | null => PEOPLE.find(([re]) => re.test(s.trim()))?.[1] ?? null;
const POSS = "(your opponents['’]|your|that player['’]s|that opponent['’]s|their|its controller['’]s|defending player['’]s|enchanted player['’]s|all players['’])";
const Z: Record<string, Zoned> = { your: 'gy', any: 'allgy', opp: 'opgy', that: 'opgy' };
const PCTR = 'poison|energy|experience|rad|ticket';

/** "for each creature you control", "equal to its power"… */
export function countOf(s: string): Amount | null {
  s = s.trim().replace(/\.$/, '');
  let m: RegExpMatchArray | null;
  if (/^(opponents? you have|opponent|of your opponents|opponents)$/.test(s)) return { k: 'opps', mul: 1 };
  if ((m = s.match(/^(\S+) counters? on (~|it|equipped creature|enchanted creature|that creature|them)$/)) || (m = s.match(/^(counters?) on (~|it|equipped creature|enchanted creature|that creature)$/))) return { k: 'counters', of: /^eq|^en/.test(m[2]) ? { k: 'attached' } : m[2] === '~' ? { k: 'self' } : { k: 'it' }, c: /^counters?$/.test(m[1]) ? '*' : m[1] };
  if ((m = s.match(new RegExp(`^(?:(\\S+) )?counters? (?:on|among) (.+)$`)))) { const n = noun(m[2]); if (n && !n.rest && n.kind === 'perm' && !n.gy) return { k: 'counters', of: { k: 'all', f: n.f }, c: m[1] ?? '*' }; }
  if ((m = s.match(new RegExp(`^(${PCTR}) counters? you have$`)))) return { k: 'pctr', c: m[1], who: 'you' };
  if ((m = s.match(new RegExp(`^poison counters? (?:that player|defending player) has$`)))) return { k: 'pctr', c: 'poison', who: 'that' };
  if (/^poison counters? your opponents have$/.test(s)) return { k: 'pctr', c: 'poison', who: 'opps' };
  if ((m = s.match(new RegExp(`^cards? in ${POSS} (hands?|library)$`)))) { const w = whose(m[1]); return w ? { k: m[2] === 'library' ? 'lib' : 'hand', who: w } : null; }
  if (/^times? (?:it|~|this spell|this creature) was kicked$/.test(s)) return { k: 'kicks' };
  if (/^times? you(?:['’]ve| have) cast (?:your|a) commander from the command zone this game$/.test(s)) return { k: 'cmdcasts' };
  if (/^colors? of mana spent to cast (?:it|~|this spell)$/.test(s)) return { k: 'colorsSpent' };
  if (/^mana spent to cast (?:it|~|this spell)$/.test(s)) return { k: 'spent' };
  if (/^(?:1|one|\{1\}) life you gained this turn$|^life you gained this turn$/.test(s)) return { k: 'turn', s: 'gained', who: 'you' };
  if (/^creatures? in your party$/.test(s)) return { k: 'party' };
  if (/^(?:card|counter|token)s? (?:exiled|discarded|returned|milled|removed|drawn|created|revealed)(?: from (?:their|your|that player['’]s) hand| from .+?)? this way$/.test(s) || /^cards? put into (?:your|a|their) (?:graveyard|hand) this way$/.test(s)) return { k: 'that' };
  // Typed counts look back at what was just affected.
  if ((m = s.match(/^(.+?) (?:destroyed|exiled|sacrificed|discarded|returned|tapped|milled|died|revealed|returned to (?:its|their) owners?['’]s? hands?)(?: this way)$/))) { const n = noun(m[1]); return n && !n.rest && !n.gy ? { k: 'count', f: n.f, zone: 'it', mul: 1 } : null; }
  if ((m = s.match(/^basic land types? among (.+)$/))) { const n = noun(m[1]); return n && !n.rest ? { k: 'kinds', what: 'basics', f: n.f, zone: 'bf' } : null; }
  if ((m = s.match(/^(colors?|card types?|different mana values?|different powers?) among (.+)$/))) { const n = noun(m[2]); if (!n || n.rest) return null; const w = m[1]; return { k: 'kinds', what: /color/.test(w) ? 'colors' : /type/.test(w) ? 'types' : /power/.test(w) ? 'power' : 'cmc', f: n.f, zone: n.gy ? Z[n.gy] : n.zone === 'linked' ? 'linked' : 'bf' }; }
  if (/^of (?:its|that spell['’]s) colors$/.test(s)) return { k: 'stat', s: 'colors' as StatName, of: { k: 'it' } };
  for (const [re, t, who] of TURN) if (re.test(s)) return { k: 'turn', s: t, who };
  if ((m = s.match(/^differently named (.+)$/))) { const n = noun(m[1]); return n && !n.rest ? { k: 'kinds', what: 'names', f: n.f, zone: n.gy ? Z[n.gy] : 'bf' } : null; }
  const n = noun(s);
  if (!n || n.rest) return null;
  if (n.zone === 'hand') return { k: 'count', f: { ...n.f, ctrl: undefined }, zone: 'hand', mul: 1 };
  if (n.zone === 'linked') return { k: 'count', f: n.f, zone: 'linked', mul: 1 };
  if (n.zone === 'set') return { k: 'count', f: n.f, zone: 'set', mul: 1 };
  if (n.zone === 'exile') return n.f.ctrl === 'you' || n.f.own === 'you' ? { k: 'count', f: { ...n.f, ctrl: undefined, own: undefined }, zone: 'exile', mul: 1 } : null;
  if (n.gy) return { k: 'count', f: n.f, zone: Z[n.gy], mul: 1 };
  if (n.kind !== 'perm') return null;
  return { k: 'count', f: n.f, zone: 'bf', mul: 1 };
}

const mulBy = (a: Amount, by: number): Amount => (typeof a === 'number' ? a * by : a.k === 'count' || a.k === 'opps' ? { ...a, mul: a.mul * by } : { k: 'mul', a, by });
export { mulBy };
const OF: [RegExp, Sel][] = [[/^(?:~['’]s|this creature['’]s)$/, { k: 'self' }], [/^(?:equipped|enchanted) (?:creature|permanent|artifact|land)['’]s$/, { k: 'attached' }], [/^the sacrificed (?:creature|card|permanent|artifact|land)['’]s$/, { k: 'paid' }], [/^(?:its|that (?:creature|card|permanent|spell|land|artifact|token)['’]s|the (?:exiled|discarded|returned|destroyed|revealed|milled) (?:creature|card|permanent|artifact|spell|land)['’]s|their)$/, { k: 'it' }], [/^the (?:creature|card) exiled with ~['’]s$/, { k: 'linked' }]];

/** The value after "equal to …" or a "where X is …" clause. */
export function valueOf(s: string): Amount | null {
  s = s.trim().replace(/\.$/, '');
  let m: RegExpMatchArray | null;
  if (!isNaN(num(s)) && s !== 'that' && s !== 'another') return num(s);
  if (s === 'X') return { k: 'X' };
  if ((m = s.match(/^the number of colors that spell is$/))) return { k: 'stat', s: 'colors' as StatName, of: { k: 'it' } };
  if (/^that (?:much|many|number)$|^the (?:amount of |number of )?(?:damage|life|mana|cards|counters) (?:dealt|lost|gained|prevented|removed|paid|spent|discarded|exiled|drawn|milled) this way$|^the damage dealt$|^the amount of (?:damage dealt|life lost|life gained)(?: this way)?$|^the damage prevented this way$|^(?:that|the excess) damage$|^the (?:result|roll)$/.test(s)) return { k: 'that' };
  if ((m = s.match(/^(twice|three times|four times|five times|ten times) (.+)$/))) { const a = valueOf(m[2]); return a === null ? null : mulBy(a, { twice: 2, 'three times': 3, 'four times': 4, 'five times': 5, 'ten times': 10 }[m[1]]!); }
  if ((m = s.match(/^half (.+?),? rounded (up|down)$/))) { const a = valueOf(m[1]); return a === null ? null : { k: 'half', a, up: m[2] === 'up' }; }
  if ((m = s.match(new RegExp(`^(?:${N}|X) plus (.+)$`)))) { const a = s.startsWith('X') ? { k: 'X' } as Amount : num(m[1]), b = valueOf(m[2]); return b === null ? null : { k: 'sum', list: [a, b] }; }
  if ((m = s.match(new RegExp(`^(.+) plus (.+)$`)))) { const a = valueOf(m[1]), b = valueOf(m[2]); if (a !== null && b !== null) return { k: 'sum', list: [a, b] }; }
  if ((m = s.match(/^(.+) minus (.+)$/))) { const a = valueOf(m[1]), b = valueOf(m[2]); if (a !== null && b !== null) return { k: 'less', a, b }; }
  if (/^the number of cards in your hand$/.test(s)) return { k: 'count', f: { any: [{}] }, zone: 'hand', mul: 1 };
  if ((m = s.match(/^the (?:total )?number of (.+)$/))) return countOf(m[1]);
  if ((m = s.match(/^(.+?) (power|toughness|mana value)$/))) { const o = OF.find(([re]) => re.test(m![1])); if (o) return { k: 'stat', s: m[2] === 'mana value' ? 'cmc' : m[2] as StatName, of: o[1] }; }
  if ((m = s.match(/^the (power|toughness|mana value) of (~|it|that creature|that card|that spell|the sacrificed creature|the exiled card|equipped creature|enchanted creature)$/))) return { k: 'stat', s: m[1] === 'mana value' ? 'cmc' : m[1] as StatName, of: m[2] === '~' ? { k: 'self' } : /^e/.test(m[2]) ? { k: 'attached' } : /sacrificed/.test(m[2]) ? { k: 'paid' } : { k: 'it' } };
  if (/^your devotion to that color$/.test(s)) return { k: 'devotion', c: 'H' };
  if ((m = s.match(/^your devotion to (white|blue|black|red|green)(?: and (white|blue|black|red|green))?$/))) return { k: 'devotion', c: COL[m[1]] + (m[2] ? COL[m[2]] : '') };
  if (/^the (greatest|highest) power among creatures you control$/.test(s)) return { k: 'maxpow' };
  if ((m = s.match(/^the (?:greatest|highest) (power|toughness|mana value) among (.+)$/))) { const n = noun(m[2]); return n && !n.rest && n.kind !== 'spell' ? { k: 'top', s: m[1] === 'mana value' ? 'cmc' : m[1] as StatName, f: n.f, zone: n.gy ? Z[n.gy] : n.zone === 'linked' || n.zone === 'set' ? n.zone : undefined } : null; }
  if ((m = s.match(/^the total (power|toughness|mana value) of (.+)$/))) { const n = noun(m[2]); return n && !n.rest && n.kind !== 'spell' ? { k: 'total', s: m[1] === 'mana value' ? 'cmc' : m[1] as StatName, f: n.f, zone: n.gy ? Z[n.gy] : n.zone === 'linked' || n.zone === 'set' ? n.zone : undefined } : null; }
  if ((m = s.match(new RegExp(`^${POSS} life totals?$`)))) { const w = whose(m[1]); return w ? { k: 'life', who: w } : null; }
  if (/^your starting life total$/.test(s)) return { k: 'start', who: 'you' };
  if ((m = s.match(/^the (?:total )?(?:amount of )?life (you|your opponents|that player|an opponent) (?:gained|lost) this turn$/))) return { k: 'turn', s: / gained /.test(s) ? 'gained' : 'lostLife', who: m[1] === 'you' ? 'you' : m[1] === 'that player' ? 'that' : 'opps' };
  if (/^the (?:total )?(?:amount of )?mana spent to cast (?:it|~|this spell|that spell)$/.test(s)) return { k: 'spent' };
  if (/^your speed$/.test(s)) return { k: 'speed' };
  if (/^the (?:greatest )?mana value of (?:a|your) commander(?: you own on the battlefield or in the command zone)?$/.test(s)) return { k: 'top', s: 'cmc', f: { any: [{}], cmdr: true, own: 'you' }, zone: 'cmdr' };
  if (/^the chosen number$/.test(s)) return { k: 'chosenNum' };
  return null;
}

/* ---------- conditions ---------- */

const NUMC = (s: string): { op: Op; n: Amount; rest: string } | null => {
  let m: RegExpMatchArray | null;
  if ((m = s.match(new RegExp(`^(?:at least )${N} (?:or more )?(.+)$`)))) return { op: '>=', n: num(m[1]), rest: m[2] };
  if ((m = s.match(new RegExp(`^${N} or (more|fewer|less) (.+)$`)))) return { op: m[2] === 'more' ? '>=' : '<=', n: num(m[1]), rest: m[3] };
  if ((m = s.match(new RegExp(`^exactly ${N} (.+)$`)))) return { op: '=', n: num(m[1]), rest: m[2] };
  if ((m = s.match(/^no (.+)$/))) return { op: '=', n: 0, rest: m[1] };
  if ((m = s.match(new RegExp(`^(?:the|another|${N}) (.+)$`)))) return { op: '>=', n: /^another/.test(s) ? 1 : num(m[1] ?? 'a'), rest: /^another/.test(s) ? 'other ' + m[2] : m[2] };
  return null;
};
const cmpr = (a: Amount, op: Op, b: Amount): Cond => ({ c: 'cmp', a, op, b });
const self: Sel = { k: 'self' }, itS: Sel = { k: 'it' };
const PHR: [RegExp, Cond | ((m: RegExpMatchArray) => Cond | null)][] = [
  [/^you attacked (?:with a creature )?this turn$/, { c: 'attacked' }], [/^a creature died this turn$/, { c: 'died' }], [/^it['’]s your turn$|^during your turn$/, { c: 'yourTurn' }], [/^it['’]s not your turn$|^during turns other than yours$/, { c: 'notYourTurn' }],
  [/^you gained life this turn$/, { c: 'gained' }], [/^an opponent lost life this turn$/, { c: 'lostLife' }], [/^(?:it|this spell|~|that spell) was kicked$/, { c: 'kicked' }], [/^(?:it|this spell|~) was(?:n['’]t| not) kicked$/, { c: 'not', q: { c: 'kicked' } }], [/^(?:it|this spell|~) was bargained$/, { c: 'kicked' }], [/^it was kicked with its ((?:\{[^}]+\})+) kicker$/, m => ({ c: 'way', w: 'kick:' + m[1] })], [/^the gift was promised$/, { c: 'way', w: 'gift' }], [/^the gift wasn['’]t promised$/, { c: 'not', q: { c: 'way', w: 'gift' } }],
  [/^you cast (?:it|~|this spell)$|^it was cast$/, { c: 'wasCast' }], [/^you cast (?:it|~|this spell) from your hand$|^it was cast from your hand$/, { c: 'from', z: 'hand' }], [/^(?:it|~|this spell) was cast from (?:your|a) graveyard$|^you cast (?:it|~) from your graveyard$/, { c: 'from', z: 'gy' }], [/^(?:it|~|this spell) was cast from exile$|^you cast (?:it|~) from exile$/, { c: 'from', z: 'exile' }], [/^you cast it from your graveyard$/, { c: 'from', z: 'gy' }], [/^it wasn['’]t cast$|^you didn['’]t cast it$/, { c: 'not', q: { c: 'wasCast' } }], [/^you didn['’]t cast it from your hand$|^it wasn['’]t cast from your hand$/, { c: 'not', q: { c: 'from', z: 'hand' } }],
  [/^(?:~|it) is attacking$|^it['’]s attacking$/, { c: 'selfAttacking' }], [/^(?:~|it) is (?:not|n['’]t) attacking$/, { c: 'not', q: { c: 'selfAttacking' } }], [/^(?:~|it) has a \+1\/\+1 counter on it$/, { c: 'hasCounter' }], [/^(?:~|it) is monstrous$|^~ is renowned$/, { c: 'monstrous' }],
  [/^(?:~|it) is (tapped|untapped)$|^it['’]s (tapped|untapped)$/, m => ({ c: 'is', o: self, f: { any: [{}], tapped: (m[1] ?? m[2]) === 'tapped' } })], [/^(?:~|it) (?:is|['’]s) (equipped|enchanted|modified)$|^it['’]s (equipped|enchanted|modified)$/, m => { const f: Filter = { any: [{}] }; FLAGS[m[1] ?? m[2]](f); return { c: 'is', o: self, f }; }], [/^~ is enchanted or equipped$/, { c: 'is', o: self, f: { any: [{}], counter: 'gear' } }],
  [/^(?:~|it) is (?:in|on) (?:your graveyard|the battlefield)$|^it['’]s on the battlefield$/, { c: 'every', list: [] }], [/^you['’]ve cast another spell this turn$/, { c: 'cast', n: 2 }],
  [/^you['’]re the monarch$/, { c: 'monarch', who: 'you' }], [/^there is no monarch$/, { c: 'monarch', who: 'none' }], [/^an opponent is the monarch$/, { c: 'monarch', who: 'opps' }], [/^you have the city['’]s blessing$/, { c: 'blessed' }], [/^you (?:have|control) a full party$|^you have a full party$/, cmpr({ k: 'party' }, '>=', 4)],
  [/^it doesn['’]t have the same name as another creature you control or a creature card in your graveyard$/, { c: 'is', o: itS, f: { any: [{}], uniq: true } }], [/^that player controls more lands than you$/, cmpr({ k: 'count', f: { any: [{ types: ['land'] }], ctrl: 'opp' }, zone: 'bf', mul: 1 }, '>', { k: 'count', f: { any: [{ types: ['land'] }], ctrl: 'you' }, zone: 'bf', mul: 1 } as never)],
  [/^it['’]s your first, second, or third turn of the game$/, { c: 'early', n: 3 }], [/^you put an? (.+) onto the battlefield this way$/, m => { const n = noun(m[1]); return n && !n.rest ? { c: 'is', o: itS, f: n.f } : null; }],
  [/^you have max speed$/, cmpr({ k: 'speed' }, '>=', 4)], [/^it['’]s (?:your|a) main phase$/, { c: 'main' }], [/^it['’]s the first combat phase of the turn$/, { c: 'firstCombat' }], [/^it had no counters on it$/, cmpr({ k: 'counters', of: itS, c: '*' }, '=', 0)], [/^it had (?:one or more )?counters on it$|^it had a counter on it$/, cmpr({ k: 'counters', of: itS, c: '*' }, '>=', 1)],
  [/^it had an? (\S+) counter on it$/, m => cmpr({ k: 'counters', of: itS, c: m[1] }, '>=', 1)], [/^it had no (\S+) counters on it$/, m => cmpr({ k: 'counters', of: itS, c: m[1] }, '=', 0)], [/^(?:~|it) has no (\S+) counters on it$|^there are no (\S+) counters on ~$/, m => cmpr({ k: 'counters', of: self, c: m[1] ?? m[2] }, '=', 0)], [/^(?:~|it) has an? (\S+) counter on it$|^there is an? (\S+) counter on ~$/, m => cmpr({ k: 'counters', of: self, c: m[1] ?? m[2] }, '>=', 1)], [/^(?:~|it) has (?:a counter|counters|one or more counters) on it$/, cmpr({ k: 'counters', of: self, c: '*' }, '>=', 1)],
  [new RegExp(`^(?:~|it) has ${N} or more (\\S+) counters on it$`), m => cmpr({ k: 'counters', of: self, c: m[2] }, '>=', num(m[1]))], [new RegExp(`^there are ${N} or more (\\S+) counters on ~$`), m => cmpr({ k: 'counters', of: self, c: m[2] }, '>=', num(m[1]))], [new RegExp(`^(?:~|it) has ${N} or more counters on it$`), m => cmpr({ k: 'counters', of: self, c: '*' }, '>=', num(m[1]))], [new RegExp(`^(?:~|it) has fewer than ${N} (\\S+) counters on it$`), m => cmpr({ k: 'counters', of: self, c: m[2] }, '<', num(m[1]))],
  [/^a permanent (?:left the battlefield under your control|you controlled left the battlefield) this turn$/, cmpr({ k: 'turn', s: 'left', who: 'you' }, '>=', 1)], [/^you['’]ve cast a noncreature spell this turn$/, cmpr({ k: 'turn', s: 'castNon', who: 'you' }, '>=', 1)], [/^you['’]ve cast an instant or sorcery spell this turn$/, cmpr({ k: 'turn', s: 'castIS', who: 'you' }, '>=', 1)], [/^you descended this turn$/, cmpr({ k: 'turn', s: 'descended', who: 'you' }, '>=', 1)], [/^you['’]ve committed a crime this turn$/, cmpr({ k: 'turn', s: 'crimes', who: 'you' }, '>=', 1)],
  [/^a card left your graveyard this turn$/, cmpr({ k: 'turn', s: 'gyleft', who: 'you' }, '>=', 1)], [/^a creature died under your control this turn$/, cmpr({ k: 'turn', s: 'died', who: 'you' }, '>=', 1)], [/^(?:an|another) artifact entered (?:the battlefield )?under your control this turn$/, cmpr({ k: 'turn', s: 'artin', who: 'you' }, '>=', 1)], [/^another creature entered (?:the battlefield )?under your control this turn$/, cmpr({ k: 'turn', s: 'crin', who: 'you' }, '>=', 2)], [/^a creature entered (?:the battlefield )?under your control this turn$|^you had a creature enter the battlefield under your control this turn$/, cmpr({ k: 'turn', s: 'crin', who: 'you' }, '>=', 1)], [/^a land entered (?:the battlefield )?under your control this turn$|^you had a land enter the battlefield under your control this turn$/, cmpr({ k: 'turn', s: 'landed', who: 'you' }, '>=', 1)],
  [/^a nonland permanent left the battlefield this turn or a spell was warped this turn$/, cmpr({ k: 'turn', s: 'left', who: 'all' }, '>=', 1)], [/^you gained or lost life this turn$/, { c: 'some', list: [{ c: 'gained' }, cmpr({ k: 'turn', s: 'lostLife', who: 'you' }, '>=', 1)] }], [/^you lost life this turn$/, cmpr({ k: 'turn', s: 'lostLife', who: 'you' }, '>=', 1)], [/^you sacrificed (?:a|another) permanent this turn$/, cmpr({ k: 'turn', s: 'sacked', who: 'you' }, '>=', 1)], [/^you put (?:a|one or more) (?:\+1\/\+1 )?counters? on a (?:creature|permanent) this turn$/, cmpr({ k: 'turn', s: 'counters', who: 'you' }, '>=', 1)], [/^you created a token this turn$/, cmpr({ k: 'turn', s: 'tokens', who: 'you' }, '>=', 1)],
  [/^an opponent was dealt damage this turn$|^you['’]ve dealt damage to an opponent this turn$/, cmpr({ k: 'turn', s: 'dealt', who: 'you' }, '>=', 1)], [/^(?:an opponent|a player) was dealt combat damage (?:by a creature )?this turn$/, cmpr({ k: 'turn', s: 'cdealt', who: 'you' }, '>=', 1)], [/^you discarded a card this turn$|^you['’]ve discarded a card this turn$/, cmpr({ k: 'turn', s: 'discarded', who: 'you' }, '>=', 1)], [/^you didn['’]t attack (?:with a creature )?this turn$/, { c: 'not', q: { c: 'attacked' } }], [/^~ (?:didn['’]t attack|hasn['’]t attacked) this turn$/, { c: 'not', q: { c: 'selfAttacked' } }], [/^~ attacked this turn$|^it attacked this turn$/, { c: 'selfAttacked' }], [/^(?:~|it) entered this turn$/, { c: 'enteredNow' }], [/^you had a land enter (?:the battlefield )?under your control this turn$/, cmpr({ k: 'turn', s: 'landed', who: 'you' }, '>=', 1)], [new RegExp(`^(?:there are )?${N} or more cards (?:are |have been )?exiled with ~$`), m => cmpr({ k: 'count', f: { any: [{}] }, zone: 'linked', mul: 1 }, '>=', num(m[1]))], [/^you(?:['’]ve| have) put (?:one or more|a) (?:\+1\/\+1 )?counters? on a (?:creature|permanent) this turn$/, cmpr({ k: 'turn', s: 'counters', who: 'you' }, '>=', 1)], [/^you(?:['’]ve| have) (?:sacrificed|created) (?:a|one or more) (token|permanent)s? this turn$/, m => cmpr({ k: 'turn', s: /created/.test(m[0]) ? 'tokens' : 'sacked', who: 'you' }, '>=', 1)], [/^any player controls (?:a|an) (.+)$/, m => { const n = noun(m[1]); return n && !n.rest ? cmpr({ k: 'count', f: n.f, zone: 'bf', mul: 1 }, '>=', 1) : null; }], [new RegExp(`^you attacked with ${N} or more (.+) this turn$`), m => { const n = noun(m[2]); return n && !n.rest ? cmpr({ k: 'count', f: { ...n.f, ctrl: 'you', attacked: true }, zone: 'bf', mul: 1 }, '>=', num(m[1])) : null; }], [/^another Aura is attached to enchanted creature$/, cmpr({ k: 'count', f: { any: [{ subs: ['aura'] }], onHost: true, other: true }, zone: 'bf', mul: 1 }, '>=', 1)],
  [/^(?:it|~) was a creature$|^it['’]s a creature$/, { c: 'is', o: itS, f: { any: [{ types: ['creature'] }] } }], [/^(?:it['’]s|it was) not a token$|^it (?:isn['’]t|wasn['’]t) a token$/, { c: 'is', o: itS, f: { any: [{}], token: false } }], [/^~ is an enchantment$/, { c: 'is', o: self, f: { any: [{ types: ['enchantment'] }] } }], [/^~ is (?:a creature|an artifact creature)$/, { c: 'is', o: self, f: { any: [{ types: ['creature'] }] } }], [/^~ (?:isn['’]t|is not) a creature$/, { c: 'not', q: { c: 'is', o: self, f: { any: [{ types: ['creature'] }] } } }], [/^~ is saddled$|^it['’]s saddled$/, { c: 'saddled' }], [/^~ is paired with another creature$/, { c: 'paired' }], [/^~ is your ring-bearer$/i, { c: 'ring' }], [/^~ is attached to a creature$/, { c: 'attachedHost' }],
  [/^its (evoke|prowl|surge|madness|spectacle|blitz|dash|sneak|freerunning|mayhem|warp|escape|emerge|web-slinging) cost was paid$/, m => ({ c: 'way', w: m[1] })], [/^this spell['’]s (\w+) cost was paid$/, m => ({ c: 'way', w: m[1] })], [/^(?:it|~) escaped$/, { c: 'way', w: 'escape' }], [/^tribute wasn['’]t paid$/, { c: 'not', q: { c: 'monstrous' } }], [/^evidence was collected$|^(?:it|~|this spell) was cast using teamwork$/, { c: 'kicked' }], [/^you sacrificed a (?:permanent|creature|token) this way$/, { c: 'did' }], [new RegExp(`^(?:there are )?${N} or more (creatures|lands|artifacts|enchantments|permanents)$`), m => { const n = noun(m[2]); return n ? cmpr({ k: 'count', f: n.f, zone: 'bf', mul: 1 }, '>=', num(m[1])) : null; }], [/^X is (\d+) or (more|less)$/, m => cmpr({ k: 'X' }, m[2] === 'more' ? '>=' : '<=', +m[1])], [/^X is greater than or equal to (.+)$/, m => { const v = valueOf(m[1]); return v === null ? null : cmpr({ k: 'X' }, '>=', v); }], [/^you control the (creature|artifact|permanent) with the greatest (power|mana value)(?: or tied for the greatest (?:power|mana value))?$/, m => { const f: Filter = { any: [{ types: m[1] === 'permanent' ? undefined : [m[1]] }] }, s2 = m[2] === 'power' ? 'power' as const : 'cmc' as const; return cmpr({ k: 'top', s: s2, f: { ...f, ctrl: 'you' } }, '>=', { k: 'top', s: s2, f }); }], [/^it['’]s the first time ~ has attacked this turn$/, { c: 'every', list: [] }], [/^a creature is destroyed this way$|^a (?:creature|permanent|card) (?:was|is) (?:destroyed|exiled|sacrificed|returned|discarded) this way$/, { c: 'did' }], [/^this spell was cast during your main phase$|^you cast this spell during your main phase$/, { c: 'every', list: [{ c: 'yourTurn' }, { c: 'main' }] }],
  [/^((?:\{[WUBRG]\})+) was spent to cast (?:it|~|this spell)$/, m => ({ c: 'spentOf', col: m[1][1], n: m[1].length / 3 })], [new RegExp(`^at least ${N} (white|blue|black|red|green) mana was spent to cast (?:it|~|this spell)$`), m => ({ c: 'spentOf', col: COL[m[2]], n: num(m[1]) })], [new RegExp(`^(?:at least )?${N} (?:or more )?mana was spent to cast (?:it|~|this spell|that spell)$`), m => cmpr({ k: 'spent' }, '>=', num(m[1]))], [/^no mana was spent to cast (?:it|that spell)$/, cmpr({ k: 'spent' }, '=', 0)],
  [/^an opponent controls more (creatures|lands) than you$/, m => ({ c: 'opp', q: cmpr({ k: 'count', f: { any: [{ types: [sing(m[1])] }], ctrl: 'you' }, zone: 'bf', mul: 1 }, '>', { k: 'count', f: { any: [{ types: [sing(m[1])] }], ctrl: 'that' }, zone: 'bf', mul: 1 }) })], [/^you control more (creatures|lands|artifacts) than each opponent$/, m => ({ c: 'not', q: { c: 'opp', q: cmpr({ k: 'count', f: { any: [{ types: [sing(m[1])] }], ctrl: 'you' }, zone: 'bf', mul: 1 }, '>=', { k: 'count', f: { any: [{ types: [sing(m[1])] }], ctrl: 'that' }, zone: 'bf', mul: 1 }) } })],
  [/^you have more life than (?:each|an) opponent$/, m => (/each/.test(m[0]) ? { c: 'not', q: { c: 'opp', q: cmpr({ k: 'life', who: 'you' }, '>=', { k: 'life', who: 'that' }) } } : { c: 'opp', q: cmpr({ k: 'life', who: 'you' }, '<', { k: 'life', who: 'that' }) })], [/^an opponent has more life than you$/, { c: 'opp', q: cmpr({ k: 'life', who: 'you' }, '>', { k: 'life', who: 'that' }) }], [/^you have more cards in hand than each opponent$/, { c: 'not', q: { c: 'opp', q: cmpr({ k: 'hand', who: 'you' }, '>=', { k: 'hand', who: 'that' }) } }], [/^an opponent has more cards in hand than you$/, { c: 'opp', q: cmpr({ k: 'hand', who: 'you' }, '>', { k: 'hand', who: 'that' }) }],
  [new RegExp(`^(that player|an opponent|defending player) has ${N} or (more|fewer) cards in hand$`), m => { const q = cmpr({ k: 'hand', who: m[1] === 'an opponent' ? 'you' : 'that' }, m[3] === 'more' ? '>=' : '<=', num(m[2])); return m[1] === 'an opponent' ? { c: 'opp', q } : q; }], [/^(that player|an opponent|defending player) has no cards in hand$/, m => { const q = cmpr({ k: 'hand', who: m[1] === 'an opponent' ? 'you' : 'that' }, '=', 0); return m[1] === 'an opponent' ? { c: 'opp', q } : q; }],
  [new RegExp(`^(?:an opponent|that player|defending player) has ${N} or more poison counters$`), m => ({ c: 'poisoned', n: num(m[1]) })], [/^(?:an opponent|that player|defending player) is poisoned$/, { c: 'poisoned', n: 1 }], [new RegExp(`^an opponent has ${N} or (more|less) life$`), m => ({ c: 'opp', q: cmpr({ k: 'life', who: 'you' }, m[2] === 'more' ? '>=' : '<=', num(m[1])) })], [new RegExp(`^(?:an opponent has ${N} or more cards in (?:their|his or her) graveyard|there are ${N} or more cards in an opponent['’]s graveyard)$`), m => ({ c: 'opp', q: { c: 'gy', f: { any: [{}] }, n: num(m[1] ?? m[2]) } })],
  [/^you have less life than an opponent$/, { c: 'opp', q: cmpr({ k: 'life', who: 'you' }, '>', { k: 'life', who: 'that' }) }], [new RegExp(`^you have at least ${N} life more than your starting life total$`), m => cmpr({ k: 'life', who: 'you' }, '>=', { k: 'sum', list: [{ k: 'start', who: 'you' }, num(m[1])] })], [/^your life total is greater than your starting life total$/, cmpr({ k: 'life', who: 'you' }, '>', { k: 'start', who: 'you' })], [/^your life total is (?:less than or equal to|at or below) half your starting life total$/, cmpr({ k: 'mul', a: { k: 'life', who: 'you' }, by: 2 }, '<=', { k: 'start', who: 'you' })], [/^no creatures are on the battlefield$/, cmpr({ k: 'count', f: { any: [{ types: ['creature'] }] }, zone: 'bf', mul: 1 }, '=', 0)],
  [/^that creature (?:has|had) (?:greater power or toughness|a greater power or toughness) than ~$/, { c: 'bigger' }], [new RegExp(`^creatures you control have total power ${N} or greater$`), m => cmpr({ k: 'total', s: 'power', f: { any: [{ types: ['creature'] }], ctrl: 'you' } }, '>=', num(m[1]))], [new RegExp(`^you control creatures with total power ${N} or greater$`), m => cmpr({ k: 'total', s: 'power', f: { any: [{ types: ['creature'] }], ctrl: 'you' } }, '>=', num(m[1]))], [new RegExp(`^you attacked with creatures with total power ${N} or greater this combat$`), m => cmpr({ k: 'total', s: 'power', f: { any: [{ types: ['creature'] }], ctrl: 'you', attacking: true } }, '>=', num(m[1]))],
  [new RegExp(`^you control ${N} or more (.+) with different (names|powers|mana values)$`), m => { const n = noun(m[2]); return n && !n.rest ? cmpr({ k: 'kinds', what: m[3] === 'names' ? 'names' : m[3] === 'powers' ? 'power' : 'cmc', f: { ...n.f, ctrl: 'you' }, zone: 'bf' }, '>=', num(m[1])) : null; }], [new RegExp(`^there are ${N} or more card types among cards in your graveyard$`), m => cmpr({ k: 'kinds', what: 'types', f: { any: [{}] }, zone: 'gy' }, '>=', num(m[1]))], [new RegExp(`^you attacked with ${N} or more creatures this turn$`), m => cmpr({ k: 'turn', s: 'attacked', who: 'you' }, '>=', num(m[1]))],
  [new RegExp(`^you(?:['’]ve| have) cast ${N} or more spells this turn$`), m => ({ c: 'cast', n: num(m[1]) })], [new RegExp(`^you(?:['’]ve| have) drawn ${N} or more cards this turn$`), m => cmpr({ k: 'turn', s: 'drew', who: 'you' }, '>=', num(m[1]))], [new RegExp(`^you gained ${N} or more life this turn$`), m => cmpr({ k: 'turn', s: 'gained', who: 'you' }, '>=', num(m[1]))], [new RegExp(`^an opponent lost ${N} or more life this turn$`), m => ({ c: 'opp', q: cmpr({ k: 'turn', s: 'lostLife', who: 'you' }, '>=', num(m[1])) })], [new RegExp(`^${N} or more (nonland )?permanents entered (?:the battlefield )?under your control this turn$`), m => cmpr({ k: 'turn', s: 'entered', who: 'you' }, '>=', num(m[1]))], [new RegExp(`^${N} or more creatures died this turn$`), m => cmpr({ k: 'turn', s: 'diedAll', who: 'you' }, '>=', num(m[1]))],
  [/^you haven['’]t cast a spell (?:from your hand )?this turn$/, cmpr({ k: 'turn', s: 'cast', who: 'you' }, '=', 0)], [/^that player lost life this turn$/, cmpr({ k: 'turn', s: 'lostLife', who: 'that' }, '>=', 1)], [/^it['’]s not their turn$/, { c: 'every', list: [] }], [new RegExp(`^(?:~|it)['’]?s? power is ${N} or (greater|less)$|^its power is ${N} or (greater|less)$`), m => cmpr({ k: 'stat', s: 'power', of: self }, (m[2] ?? m[4]) === 'greater' ? '>=' : '<=', num(m[1] ?? m[3]))],
  [new RegExp(`^(?:you have )?(\\{E\\}|${N}) or more (?:\\{E\\}|energy)$`), m => cmpr({ k: 'pctr', c: 'energy', who: 'you' }, '>=', num(m[2] ?? '1'))], [/^you can['’]t$|^you don['’]t$|^they don['’]t$|^they can['’]t$|^the player doesn['’]t$|^no one does$/, { c: 'not', q: { c: 'did' } }], [/^you do$|^they do$|^the player does$|^that player does$|^a player does$/, { c: 'did' }],
  [/^a card is exiled with ~$|^a card is exiled with it$/, cmpr({ k: 'count', f: { any: [{}] }, zone: 'linked', mul: 1 }, '>=', 1)], [/^you control your commander$/, { c: 'control', f: { any: [{}], ctrl: 'you', cmdr: true }, n: 1 }], [/^you control a commander$/, { c: 'control', f: { any: [{}], ctrl: 'you', cmdr: true }, n: 1 }], [/^you(?:['’]ve| have) (?:completed a dungeon|the initiative)$/, () => null],
];

export function cond(s: string): Cond | null {
  s = s.trim().replace(/[,.]$/, '').replace(/ as you cast (?:this spell|~)$/, '').replace(/ on the battlefield$/, x => (/there are|or more/.test(s) ? '' : x));
  let m: RegExpMatchArray | null;
  for (const [re, c] of PHR) if ((m = s.match(re))) { const k = typeof c === 'function' ? c(m) : c; if (k) return k; }
  if ((m = s.match(/^you control another (.+)$/))) { const n = noun(m[1]); if (n && !n.rest) return { c: 'control', f: { ...n.f, ctrl: 'you', other: true }, n: 1 }; }
  if ((m = s.match(/^(you|an opponent|defending player|that player|your opponents|enchanted player) (?:control|own)s? (.+)$/))) {
    const q = NUMC(m[2]), who = m[1];
    if (q) { const n = noun(q.rest); if (n && !n.rest && n.kind === 'perm' && !n.gy) { const f: Filter = { ...n.f, ctrl: who === 'you' ? 'you' : who === 'an opponent' || who === 'your opponents' ? 'opp' : 'that' }; if (q.op === '>=' && who === 'you') return { c: 'control', f, n: q.n as number }; return cmpr({ k: 'count', f, zone: 'bf', mul: 1 }, q.op, q.n); } }
  }
  if ((m = s.match(/^you have (\d+|five|ten) or (more|less) life$/))) return { c: 'life', n: num(m[1]), op: m[2] === 'more' ? '>=' : '<=' };
  if ((m = s.match(new RegExp(`^you have ${N} or (more|fewer) cards in (?:your )?hand$`)))) return { c: 'hand', n: num(m[1]), op: m[2] === 'more' ? '>=' : '<=' };
  if ((m = s.match(new RegExp(`^you have (?:exactly ${N}|fewer than ${N}) cards in hand$`)))) return m[1] ? cmpr({ k: 'hand', who: 'you' }, '=', num(m[1])) : { c: 'hand', n: num(m[2]) - 1, op: '<=' };
  if (/^you have no cards in hand$/.test(s)) return { c: 'hand', n: 0, op: '<=' };
  if (/^you have a card in hand$/.test(s)) return { c: 'hand', n: 1, op: '>=' };
  if ((m = s.match(new RegExp(`^(?:there (?:are|is) )?(.+?) (?:is |are )?in your graveyard$`)))) { const q = NUMC(m[1]); if (q) { const n = noun(q.rest); if (n && !n.rest && !n.gy) return q.op === '>=' ? { c: 'gy', f: n.f, n: q.n as number } : cmpr({ k: 'count', f: n.f, zone: 'gy', mul: 1 }, q.op, q.n); } }
  if ((m = s.match(new RegExp(`^${N} or more cards are in all graveyards$`)))) return cmpr({ k: 'count', f: { any: [{}] }, zone: 'allgy', mul: 1 }, '>=', num(m[1]));
  // "it's a land card", "that creature has flying", "enchanted creature is red"
  if ((m = s.match(/^(~|it|that (?:creature|card|permanent|spell|land|artifact)|the (?:exiled|discarded|sacrificed|revealed|milled|destroyed) (?:card|creature|permanent)|(?:enchanted|equipped) (?:creature|permanent|artifact|land)|they)(['’]s| is| was| has| had| isn['’]t| wasn['’]t| are)? (?:not )?(?:an? |the )?(.+)$/)) && m[2]) {
    const o: Sel = m[1] === '~' ? self : /^e/.test(m[1]) ? { k: 'attached' } : /^the sacrificed/.test(m[1]) ? { k: 'paid' } : /^that /.test(m[1]) ? { k: 'it', that: true } as Sel : itS, no = /n['’]t|^\S+ (?:is|was) not/.test(m[2] + (/ (?:is|was) not /.test(s) ? "n't" : ''));
    const w = m[3].match(/ha[sd]/) ? '' : m[3], has = / ha[sd]$/.test(m[2]);
    const wrap = (f: Filter): Cond => (no ? { c: 'not', q: { c: 'is', o, f } } : { c: 'is', o, f });
    if (has) { const n = noun('permanent with ' + m[3]); if (n && !n.rest) return wrap(n.f); }
    else if (w === 'red' || COL[w]) return wrap({ any: [{ colors: [COL[w]] }] });
    else if (w === 'legendary') return wrap({ any: [{ supers: ['legendary'] }] });
    else if (w === 'colorless') return wrap({ any: [{ colorless: true }] });
    else if (w === 'multicolored') return wrap({ any: [{ multi: true }] });
    else if (FLAGS[w]) { const f: Filter = { any: [{}] }; FLAGS[w](f); return wrap(f); }
    else { const n = noun(w); if (n && !n.rest && !n.gy && !n.zone) return wrap({ ...n.f, ctrl: n.f.ctrl }); }
  }
  if ((m = s.match(/^(~['’]s|its|that (?:creature|card|spell)['’]s|(?:enchanted|equipped) creature['’]s) (power|toughness|mana value) (?:is|was) (?:(less than or equal to|greater than or equal to|less than|greater than|equal to) )?(.+?)(?: or (greater|less|more))?$/))) { const b = valueOf(m[4]), op = m[3] ? CMPW[m[3]] : m[5] === 'less' ? '<=' : m[5] ? '>=' : '='; if (b !== null) return cmpr({ k: 'stat', s: m[2] === 'mana value' ? 'cmc' : m[2] as StatName, of: m[1][0] === '~' ? self : /^e/.test(m[1]) ? { k: 'attached' } : itS }, op, b); }
  // Two conditions at once.
  for (const [w, c] of [[' and ', 'every'], [' or ', 'some']] as const) for (const x of s.matchAll(new RegExp(w, 'g'))) { const a = cond(s.slice(0, x.index)), rest = s.slice(x.index! + w.length), b = a && (cond(rest) ?? (/^you control /.test(s) ? cond('you control ' + rest) : null)); if (a && b) return { c, list: [a, b] }; }
  return null;
}
