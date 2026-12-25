import { LONG, RUNS } from './keywords';
import { parseCard } from './parse';
import type { Ability, Body, CardDef, Color, Eff, TokenSpec } from './types';

/** The parts of an API card object this game reads. */
export interface ApiCard {
  id: string; name: string; mana_cost?: string; cmc?: number; type_line?: string; oracle_text?: string;
  power?: string; toughness?: string; loyalty?: string; colors?: string[]; color_identity?: string[]; rarity?: string; edhrec_rank?: number;
  image_uris?: Record<string, string>; artist?: string; scryfall_uri?: string; layout?: string;
  card_faces?: { name: string; mana_cost?: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string; colors?: string[]; image_uris?: Record<string, string>; artist?: string }[];
}

/** What reading a card's rules text comes to. Worked out ahead of time for the published card files. */
export type Reading = [ab: Ability[], kw: string[], kwN: Record<string, number>, tags: string[]];

export function makeDef(a: {
  id: string; name: string; mana: string; cmc: number; type: string; text: string; power?: string; tough?: string; loyalty?: string;
  colors: Color[]; ci: Color[]; rarity?: string; rank?: number; img?: string; imgSmall?: string; imgBig?: string; uri?: string; token?: boolean;
}, done?: Reading): CardDef {
  const [front, back = ''] = a.type.split(' — ');
  const words = front.toLowerCase().split(/\s+/);
  const supers = words.filter(w => ['legendary', 'basic', 'snow', 'world', 'kindred', 'token'].includes(w));
  const types = words.filter(w => !supers.includes(w));
  const p = done ? { ab: done[0], kw: done[1], kwN: done[2], left: [] } : parseCard(a.name, a.type, a.text, a.mana);
  const left = [...p.left];
  if (!done) for (const k of p.kw) {
    // Shorthand whose wording needs an action no sentence spells out.
    if (k === 'renown') p.ab.push({ k: 'trig', on: [{ e: 'hits', self: true }], text: `Renown ${p.kwN[k]}`, targets: [], do: [{ op: 'if', c: { c: 'monstrous' }, not: true, do: [{ op: 'ctr', o: { k: 'self' }, kind: '+1/+1', n: p.kwN[k] }, { op: 'monstrous' }] }] });
    if (k === 'vanishing' || k === 'fading') { const c = k === 'fading' ? 'fade' : 'time'; p.ab.push({ k: 'static', s: 'etbCounters', n: p.kwN[k], counter: c }, { k: 'trig', on: [{ e: 'upkeep', who: 'you' }], text: `${k[0].toUpperCase() + k.slice(1)} ${p.kwN[k]}`, targets: [], do: [{ op: 'tick', c }] }); }
    if (RUNS.has(k) || k.startsWith('protection') || k.startsWith('hexproof from')) continue;
    if (LONG[k]) { const q = parseCard('\u0001', a.type, LONG[k](p.kwN[k] ?? 1)); p.ab.push(...q.ab); if (q.left.length) left.push(k); }
    else if (k !== 'renown') left.push(k);
  }
  if (done) { /* only cards that were read completely come this way */ } else if (types.includes('planeswalker') || types.includes('battle')) left.push('Loyalty and defense abilities');
  if (!done && a.power && !/^-?\d+$/.test(a.power) && !p.ab.some(x => x.k === 'static' && x.s === 'cda')) left.push('Variable power');
  // Cards about things this game leaves out would run, but never do anything.
  if (!done && /\bSagas?\b|(?<!or )(?<!and )(?<!non)\bplaneswalkers? (cards?|spells?|you control)\b/.test(a.text.replace(/\([^)]*\)/g, ''))) left.push('Sagas and planeswalkers');
  const d: CardDef = {
    id: a.id, name: a.name, mana: a.mana, cmc: a.cmc, type: a.type, types, subs: back.toLowerCase().split(/\s+/).filter(Boolean), supers,
    text: a.text, power: a.power, tough: a.tough, loyalty: a.loyalty, colors: a.colors, ci: a.ci, kw: p.kw, kwN: p.kwN,
    rarity: a.rarity ?? 'common', rank: a.rank ?? 99999, img: a.img ?? '', imgSmall: a.imgSmall ?? '', imgBig: a.imgBig ?? '', uri: a.uri ?? '',
    ab: p.ab, left, tags: done?.[3] ?? [], token: a.token,
  };
  if (!done) d.tags = tagsOf(d);
  return d;
}

export function fromApi(c: ApiCard): CardDef {
  const f = c.card_faces?.[0];
  const img = c.image_uris ?? f?.image_uris ?? {};
  const d = makeDef({
    id: c.id, name: f && !c.image_uris ? f.name : c.name, mana: c.mana_cost ?? f?.mana_cost ?? '', cmc: c.cmc ?? 0, type: (f?.type_line ?? c.type_line ?? '').split(' // ')[0],
    text: c.oracle_text ?? f?.oracle_text ?? '', power: c.power ?? f?.power, tough: c.toughness ?? f?.toughness, loyalty: c.loyalty,
    colors: (c.colors ?? f?.colors ?? []) as Color[], ci: (c.color_identity ?? []) as Color[], rarity: c.rarity, rank: c.edhrec_rank,
    // The older JPEG sizes go away on January 1, 2027, except the one now called "jpeg".
    img: img.grid ?? img.jpeg ?? img.normal, imgSmall: img.thumb, imgBig: img.display, uri: c.scryfall_uri,
  });
  if (c.card_faces && c.card_faces.length > 1) d.left.push('Other side of this card');
  return d;
}

export function tokenDef(t: TokenSpec): CardDef {
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  const text = [t.kw.map(cap).join(', '), t.text ?? ''].filter(Boolean).join('\n');
  const key = `tok:${t.name}:${t.p ?? ''}/${t.t ?? ''}:${t.colors.join('')}:${t.kw.join(',')}:${t.types.join(' ')}:${t.text ?? ''}`;
  return makeDef({
    id: key, name: t.name, mana: '', cmc: 0, type: `${t.types.map(cap).join(' ')} — ${t.subs.map(cap).join(' ')}`, text,
    power: t.p?.toString(), tough: t.t?.toString(), colors: t.colors, ci: t.colors, token: true,
  });
}

/* ---------- What a card is good for (deck building and AI) ---------- */

export function* bodies(ab: Ability[]): Generator<{ b: Body; a: Ability }> {
  for (const a of ab) {
    if (a.k !== 'spell' && a.k !== 'trig' && a.k !== 'act') continue;
    yield { b: a, a };
    if (a.k !== 'act' && a.modes) for (const b of a.modes.list) yield { b, a };
  }
}
export function* walk(es: Eff[]): Generator<Eff> {
  for (const e of es) { yield e; if ('do' in e) yield* walk(e.do); }
}

function tagsOf(d: CardDef): string[] {
  const t = new Set<string>();
  const cr = d.types.includes('creature');
  if (d.types.includes('land')) t.add('land');
  if (cr) t.add('creature');
  if (d.types.includes('instant')) t.add('instant');
  if (d.types.includes('instant') || d.types.includes('sorcery')) t.add('spell');
  if (d.subs.includes('equipment')) t.add('equipment');
  if (d.subs.includes('aura')) t.add('aura');
  if (d.subs.includes('vehicle')) t.add('vehicle');
  if (d.types.includes('artifact')) t.add('artifact');
  for (const k of d.kw) if (['flying', 'menace', 'skulk', 'shadow', 'fear', 'intimidate', 'horsemanship'].includes(k)) t.add('evasive');
  if (d.kw.includes('haste')) t.add('haste');
  if (cr && d.cmc >= 5) t.add('big');
  if (d.cmc <= 2 && !t.has('land')) t.add('cheap');
  for (const { b, a } of bodies(d.ab)) for (const e of walk(b.do)) {
    const tgt = 'o' in e && e.o && e.o.k === 'target' ? b.targets[e.o.i] : undefined;
    const all = 'o' in e && e.o && e.o.k === 'all';
    switch (e.op) {
      case 'destroy': case 'exile': if (all) t.add('wipe'); else if (tgt?.what === 'obj') t.add('removal'); break;
      case 'control': t.add('removal'); break;
      case 'dmg': if (all) t.add('wipe'); else if (tgt || e.who === 'opps' || (typeof e.who === 'object')) { t.add('burn'); if (tgt) t.add('removal'); } break;
      case 'bounce': if (tgt) t.add('bounce'); break;
      case 'tap': case 'stun': if (tgt) t.add('tapper'); break;
      case 'pump': if (tgt && (e.np || e.nt)) t.add('removal'); else if (tgt) t.add('trick'); else if (all) t.add('anthem'); break;
      case 'counter': t.add('counter'); break;
      case 'draw': if (e.who === 'you') t.add('draw'); break;
      case 'impulse': case 'look': case 'investigate': t.add('draw'); break;
      case 'token': t.add(e.tok.subs.includes('treasure') ? 'ramp' : 'tokens'); break;
      case 'copy': case 'populate': t.add('tokens'); break;
      case 'search': t.add(e.dest === 'bf' && e.f.any.some(x => x.types?.includes('land') || x.supers?.includes('basic') || x.subs) ? 'ramp' : 'tutor'); break;
      case 'mana': if (!t.has('land') && a.k === 'act') t.add('ramp'); break;
      case 'extraLand': case 'handToLand': t.add('ramp'); break;
      case 'life': if (e.lose && e.who !== 'you') t.add('drain'); else if (!e.lose && e.who === 'you') t.add('lifegain'); break;
      case 'edict': if (e.who !== 'you') t.add('removal'); break;
      case 'discard': case 'seize': if (e.op === 'seize' || e.who !== 'you') t.add('discard'); break;
      case 'mill': case 'surveil': t.add('graveyard'); break;
      case 'gy': t.add('recursion'); break;
      case 'ctr': if (e.kind === '+1/+1') t.add('counters'); break;
      case 'fight': t.add('removal'); break;
      case 'proliferate': t.add('counters'); break;
    }
    if (a.k === 'act' && a.cost.sac) t.add('sacoutlet');
  }
  for (const a of d.ab) {
    if (a.k === 'trig') for (const e of a.on) {
      if (e.e === 'enters' && 'f' in e && e.f?.any.some(x => x.types?.includes('land'))) t.add('landfall');
      if (e.e === 'dies' && !e.self) t.add('deaths');
      if (e.e === 'cast') t.add('spellslinger');
      if (e.e === 'enters' && e.self) t.add('etb');
      if (e.e === 'gain') t.add('lifegain');
      if (e.e === 'attacks' || e.e === 'youattack' || e.e === 'hits') t.add('attacker');
    }
    if (a.k === 'static' && a.s === 'pump' && typeof a.on === 'object' && !a.np) t.add('anthem');
    if (a.k === 'static' && a.s === 'pump' && a.on === 'attached' && (a.np || a.cant?.length)) t.add('removal');
    if (a.k === 'static' && a.s === 'cost' && a.on !== 'self') t.add('ramp');
    if (a.k === 'static' && a.s === 'extraLand') t.add('ramp');
    if (a.k === 'static' && a.s === 'steal') t.add('removal');
  }
  return [...t];
}
