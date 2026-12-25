import { colorOf } from './text';
import { Game, joinBodies, type Act, type Agent, type Ask, type Ctx, type Step } from './game';
import { readCost, total } from './mana';
import { STRATEGIES, quality, type Strategy } from './strategy';
import type { Body, CardDef, Eff, Ref, Sel, StackItem } from './types';

const KW: Record<string, number> = { flying: 1.3, 'double strike': 2.5, 'first strike': 0.7, deathtouch: 1.4, lifelink: 1.2, menace: 0.8, trample: 0.7, vigilance: 0.4, haste: 0.3, hexproof: 0.9, indestructible: 2, ward: 0.6, unblockable: 1.6 };
const NEUTRAL: Strategy = STRATEGIES.value;
const strat = (g: Game, me: number) => STRATEGIES[g.P(me).brain] ?? NEUTRAL;

/** What a permanent is worth to whoever controls it. */
export function worth(g: Game, id: number): number {
  const d = g.def(id), i = g.i(id);
  if (g.isType(id, 'creature')) {
    const v = g.view(id);
    let n = Math.max(0, v.p) * 1.1 + Math.max(0, v.t) * 0.55 + 0.4;
    for (const k of v.kw) n += KW[k] ?? 0;
    n += Math.min(3, v.ab.filter(a => a.k === 'trig' || (a.k === 'act' && !a.mana) || a.k === 'static').length * 0.8);
    if (d.tags.includes('ramp')) n += 0.8;
    if (v.cant.has('attack')) n *= 0.35;
    if (i.cmdr) n += 1.5;
    if (i.token) n -= 0.3;
    return n;
  }
  if (d.types.includes('land')) return 2.2 + (d.ab.length > 1 ? 0.4 : 0);
  if (d.subs.includes('aura')) return d.tags.includes('removal') ? 3 : 1;
  return 1 + d.cmc * 0.7 + (d.tags.includes('anthem') ? 1.5 : 0) + (d.tags.includes('ramp') ? 0.6 : 0);
}
const board = (g: Game, p: number) => g.bf(p).filter(x => !g.def(x).types.includes('land')).reduce((n, x) => n + worth(g, x), 0);
/** The opponent most worth dealing with. */
export function threat(g: Game, me: number): number {
  const o = g.opps(me);
  return o.sort((a, b) => board(g, b.id) + b.hand.length * 0.5 - b.life * 0.12 - (board(g, a.id) + a.hand.length * 0.5 - a.life * 0.12))[0]?.id ?? me;
}

const reach = (g: Game, me: number) => g.bf(me).filter(x => g.isType(x, 'land')).length;

/** Score for one effect, from `me`'s side, with targets already chosen. */
function effect(g: Game, me: number, e: Eff, c: Ctx, S: Strategy): number {
  const L = S.likes, amt = (a: Parameters<Game['amount']>[0]) => Math.max(0, g.amount(a, c));
  const side = (id: number) => (g.i(id).ctrl === me ? -1 : 1);
  const objs = (s?: Sel) => (s ? (s.k === 'pick' ? [] : g.sel(s, c)) : []).filter((r): r is { o: number; z: number } => 'o' in r && !!g.s.inst[r.o]).map(r => r.o);
  const people = (w: Parameters<Game['whos']>[0]) => g.whos(w, c);
  switch (e.op) {
    case 'draw': { const n = amt(e.n); return people(e.who).reduce((s, p) => s + (p === me ? 2.1 * n * (L.draw ?? 1) * (g.P(me).hand.length > 6 ? 0.4 : 1) : -1.6 * n), 0); }
    case 'discard': { const n = Math.min(4, amt(e.n)); return people(e.who).reduce((s, p) => s + Math.min(n, g.P(p).hand.length) * (p === me ? -1.3 : 1.5 * (L.discard ?? 1)), 0); }
    case 'seize': return people(e.who).some(p => g.P(p).hand.length) ? 2.6 * (L.discard ?? 1) : 0;
    case 'dmg': {
      const n = amt(e.n);
      let s = 0;
      const hit = (p: number) => { const l = g.P(p).life; s += p === me ? -(n >= l ? 100 : n * 0.5) : n >= l ? 60 : n * (l <= 12 ? 0.6 : 0.35) * (L.face ?? 1); };
      if (e.o) for (const r of e.o.k === 'pick' ? [] : g.sel(e.o, c)) {
        if ('p' in r) hit(r.p);
        else if (g.i(r.o).zone === 'bf') { const v = g.view(r.o), dies = n >= v.t - g.i(r.o).dmg && !v.kw.has('indestructible'); s += side(r.o) * (dies ? worth(g, r.o) * (L.removal ?? 1) : 0.15 * n); }
      } else people(e.who).forEach(hit);
      return s;
    }
    case 'destroy': return objs(e.o).reduce((s, x) => s + (g.has(x, 'indestructible') ? 0 : side(x) * worth(g, x) * (L.removal ?? 1)), 0);
    case 'exile': return objs(e.o).reduce((s, x) => s + (g.i(x).zone === 'bf' ? side(x) * (worth(g, x) + 0.3) * (L.removal ?? 1) : 0.4), 0);
    case 'totop': case 'tobottom': return objs(e.o).reduce((s, x) => s + side(x) * worth(g, x) * 0.9, 0);
    case 'bounce': return objs(e.o).reduce((s, x) => s + side(x) * (g.i(x).token ? worth(g, x) : worth(g, x) * 0.45 + (side(x) < 0 && g.def(x).tags.includes('etb') ? -2 : 0)), 0) - (e.o.k === 'pick' ? 1 : 0);
    case 'control': return objs(e.o).reduce((s, x) => s + (side(x) > 0 ? worth(g, x) * (e.eot ? 0.6 : 1.7) : 0), 0);
    case 'tap': case 'detain': case 'noblock': case 'stun': return objs(e.o).reduce((s, x) => s + (g.isType(x, 'creature') ? side(x) * worth(g, x) * (g.i(x).tapped ? 0.05 : 0.22) : 0), 0);
    case 'untap': return objs(e.o).reduce((s, x) => s - side(x) * (g.i(x).tapped ? 0.8 : 0), 0);
    case 'goad': return 1;
    case 'sac': return objs(e.o).reduce((s, x) => s + side(x) * worth(g, x), 0);
    case 'copy': { const l = e.o.k === 'self' ? [c.src] : objs(e.o); return l.filter(x => g.s.inst[x]).reduce((s, x) => s + (g.i(x).zone === 'bf' ? worth(g, x) : quality(g.def(x)) * 0.6 + g.def(x).cmc), 0) * (e.n === undefined ? 1 : Math.min(8, amt(e.n))) * (L.tokens ?? 1); }
    case 'pctr': return people(e.who).reduce((s, p) => s + (e.c === 'poison' ? (p === me ? -3 : g.pctr(p, 'poison') + amt(e.n) >= 10 ? 60 : 1.6) : e.c === 'rad' ? (p === me ? -0.8 : 0.8) : p === me ? 0.7 : -0.7) * Math.max(1, amt(e.n)), 0);
    case 'as': return people(e.who).reduce((s, p) => s + (p === me ? 1 : -1) * list(g, p, e.do, { ...c, me: p, that: me }, S), 0);
    case 'foreach': return Math.min(8, objs(e.o).length) * 0.8;
    case 'times': return Math.min(8, amt(e.n)) * list(g, me, e.do, c, S);
    case 'aim': { const q = appraise(g, me, e.b, c.src, c.x); return q.v === -99 ? 0 : q.v; }
    case 'modal': { const v = e.list.map(b => appraise(g, me, b, c.src, c.x).v).filter(v => v > -50).sort((a, b) => b - a); return v.slice(0, e.max).reduce((s, q, k) => s + (k < e.min || q > 0 ? q : 0), 0); }
    case 'peek': case 'rest': case 'link': case 'choose': case 'seehand': case 'suspend': return e.op === 'suspend' ? 2 : 0;
    case 'take': return (e.dest === 'bf' ? 3 : e.dest === 'hand' ? 2 : 0.3) * Math.min(4, amt(e.n)) * (e.f ? 0.7 : 1);
    case 'dig': return 1; case 'put': return e.dest === 'bf' ? 3 : e.dest === 'hand' ? 1.8 : e.o.k === 'target' ? objs(e.o).reduce((s, x) => s + side(x) * worth(g, x), 0) : 0.2;
    case 'exiletop': return people(e.who).reduce((s, p) => s + (p === me ? 0.2 : 0.3) * amt(e.n), 0);
    case 'playable': return e.o?.k === 'target' ? 1.5 : 1.4;
    case 'castnow': case 'castcopy': case 'discover': return 3; case 'freecast': return g.P(me).hand.length ? 3 : 0;
    case 'copyspell': return 3 * (e.n === undefined ? 1 : Math.min(5, amt(e.n)));
    case 'handto': return e.dest === 'bf' ? (g.P(me).hand.length ? 2.5 : 0) : -1.2 * amt(e.n);
    case 'learn': return 0.6; case 'connive': return 1.6 * amt(e.n); case 'endure': return 1.5 * amt(e.n); case 'manifest': return 2.2 * amt(e.n); case 'earthbend': return 1.3 * amt(e.n);
    case 'monarch': return people(e.who).reduce((s, p) => s + (g.s.monarch === p ? 0 : p === me ? 3 : -3), 0); case 'ring': return 1.8; case 'bless': case 'speed': return 0.8;
    case 'win': return people(e.who).includes(me) ? 200 : -200; case 'losegame': return people(e.who).includes(me) ? -200 : 200;
    case 'turn': return people(e.who).includes(me) ? 9 : -9; case 'combat': return g.creatures(me).length * 1.5;
    case 'setlife': { const n = amt(e.n); return people(e.who).reduce((s, p) => s + (n - g.P(p).life) * (p === me ? 0.4 : -0.4), 0); }
    case 'prevent': return e.o ? objs(e.o).reduce((s, x) => s + (e.by ? side(x) : -side(x)) * (g.i(x).atk >= 0 || g.i(x).blk ? 1.5 : 0.1), 0) : g.attackers().some(a => g.i(a).atk === me) ? 2 : 0.05;
    case 'fog': return g.attackers().filter(a => g.i(a).atk === me).reduce((s, a) => s + g.view(a).p, 0) * 0.5 - (g.s.active === me ? 3 : 0);
    case 'divide': { const r = c.tg[e.i] ?? []; const n = amt(e.n) / Math.max(1, r.length); return r.reduce((s, q) => s + ('p' in q ? (q.p === me ? -n : n * 0.4) : e.ctr ? -side(q.o) * n * 1.4 : side(q.o) * (n >= g.view(q.o).t - g.i(q.o).dmg ? worth(g, q.o) : n * 0.15)), 0); }
    case 'dblctr': return objs(e.o).reduce((s, x) => s - side(x) * (g.i(x).ctr['+1/+1'] ?? 0) * 1.3, 0); case 'rmctr': case 'movectr': return 0.3;
    case 'exchange': { const [a] = objs(e.a), [b] = objs(e.b); return a === undefined || b === undefined ? 0 : (side(b) > 0 ? worth(g, b) : 0) - (side(a) < 0 ? worth(g, a) : 0) + (side(a) > 0 ? worth(g, a) : 0) - (side(b) < 0 ? worth(g, b) : 0); }
    case 'shufflein': case 'suspect': case 'uncombat': case 'phase': return objs(e.o).reduce((s, x) => s + side(x) * (e.op === 'shufflein' ? worth(g, x) * 0.9 : 0.8), 0);
    case 'tapuntap': return objs(e.o).reduce((s, x) => s + (side(x) > 0 && !g.i(x).tapped ? 0.8 : side(x) < 0 && g.i(x).tapped ? 0.8 : -0.5), 0);
    case 'recycle': return people(e.who).reduce((s, p) => s + (p === me ? 1 : -1) * ((e.draw === undefined ? 0 : 5) - g.P(p).hand.length) * 0.7, 0);
    case 'flip': return (list(g, me, e.win, c, S) + list(g, me, e.lose, c, S)) / 2; case 'clash': return list(g, me, e.win, c, S) * 0.5; case 'roll': return e.table.reduce((s, r) => s + list(g, me, r.do, c, S), 0) / Math.max(1, e.table.length);
    case 'watch': return 0.8; case 'cipher': return 3; case 'clone': return 3; case 'nocast': case 'nolife': return people(e.who).includes(me) ? -0.5 : 0.8;
    case 'life': { const n = amt(e.n); return people(e.who).reduce((s, p) => s + (e.lose ? (p === me ? -(n >= g.P(me).life ? 100 : n * (g.P(me).life < 10 ? 0.7 : 0.25)) : n >= g.P(p).life ? 60 : n * 0.45 * (L.life ?? 1)) : (p === me ? 1 : -1) * n * (g.P(p).life < 12 ? 0.5 : 0.22) * (L.life ?? 1)), 0); }
    case 'token': {
      const n = Math.min(20, amt(e.n)), t = e.tok;
      const one = t.types.includes('creature') ? (t.p ?? 1) * 1 + (t.t ?? 1) * 0.5 + 0.3 + t.kw.reduce((s, k) => s + (KW[k] ?? 0) * 0.6, 0) : t.subs.includes('treasure') ? 1.4 : 0.9;
      return people(e.who).reduce((s, p) => s + (p === me ? 1 : -1) * one * n * (L.tokens ?? 1), 0);
    }
    case 'investigate': return 1.2;
    case 'ctr': { const n = amt(e.n); return objs(e.o).reduce((s, x) => s + (e.kind === '+1/+1' ? -side(x) * n * 1.5 * (L.counters ?? 1) : e.kind === '-1/-1' ? side(x) * (n >= g.view(x).t ? worth(g, x) : n * 1.2) : -side(x) * 0.6), 0) + (e.o.k === 'pick' ? n * 1.4 : 0); }
    case 'pump': {
      const p = g.amount(e.p, c) * (e.np ? -1 : 1), t = g.amount(e.t, c) * (e.nt ? -1 : 1), k = e.kw.reduce((s, q) => s + (KW[q] ?? 0.2), 0);
      const mine = g.s.active === me && g.s.phase === 'main1' && !g.s.attackDone;
      return objs(e.o).reduce((s, x) => {
        const dies = t < 0 && g.view(x).t + t - g.i(x).dmg <= 0;
        if (dies) return s + side(x) * worth(g, x) * (L.removal ?? 1);
        const live = e.forever ? 1 : mine && g.canAttack(x) ? 0.5 : g.i(x).atk >= 0 ? 0.4 : 0.04;
        const M = e.mods; let q = p * 0.8 + t * 0.3 + k + (M?.ab?.length ? 0.8 : 0);
        if (M?.cant?.length) q -= (M.cant.includes('blocked') ? -1.5 : 1.2) * (e.forever ? 3 : 1); if (M?.lose) q -= worth(g, x) * 0.5; if (M?.set && g.isType(x, 'creature') && typeof M.set.p === 'number') q += (M.set.p - g.view(x).p) * 0.8; else if (M?.set) q += 1.5; if (e.kw.includes('stays')) q -= worth(g, x) * 0.6;
        return s - side(x) * q * live * (L.pump ?? 1);
      }, 0);
    }
    case 'search': return e.dest === 'bf' && e.f.any.some(a => a.types?.includes('land') || a.supers || a.subs) ? e.n * (g.P(me).turns < 6 ? 3 : 1.4) * (L.ramp ?? 1) : 2.2 * e.n;
    case 'extraLand': return g.P(me).hand.some(h => g.def(h).types.includes('land')) ? 1.5 : 0;
    case 'handToLand': return g.P(me).hand.some(h => g.def(h).types.includes('land')) ? 2 * (L.ramp ?? 1) : 0;
    case 'scry': case 'surveil': return 0.35 * amt(e.n);
    case 'toplook': return 0.3;
    case 'explore': return 1.6;
    case 'mill': return people(e.who).reduce((s, p) => s + (p === me ? 0.1 : g.P(p).lib.length <= amt(e.n) ? 50 : 0.12) * amt(e.n), 0);
    case 'impulse': return 1.5 * amt(e.n);
    case 'look': return 2 * e.take;
    case 'gy': return objs(e.o).reduce((s, x) => s + (e.dest === 'bf' ? quality(g.def(x)) + g.def(x).cmc : 1.8) * (L.recursion ?? 1), 0);
    case 'edict': return people(e.who).reduce((s, p) => { const own = g.bf(p).filter(x => g.match(x, { ...e.f, ctrl: undefined }, p)).map(x => worth(g, x)).sort((a, b) => a - b); return s + (own[0] ?? 0) * (p === me ? -1 : 1) * Math.min(own.length, amt(e.n)); }, 0);
    case 'fight': { const [a] = objs(e.a), [b] = objs(e.b); if (a === undefined || b === undefined) return 0; const A = g.view(a), B = g.view(b); return (A.p >= B.t - g.i(b).dmg || A.kw.has('deathtouch') ? worth(g, b) : 0) * side(b) - (B.p >= A.t - g.i(a).dmg || B.kw.has('deathtouch') ? worth(g, a) : 0); }
    case 'mana': return 0.05;
    case 'counter': return 3;
    case 'proliferate': return g.bf(me).filter(x => g.i(x).ctr['+1/+1']).length * 1.3;
    case 'populate': return g.bf(me).some(x => g.i(x).token && g.isType(x, 'creature')) ? 2.5 : 0;
    case 'later': return list(g, me, e.do, c, S) * 0.8;
    case 'back': return 0.6;
    case 'amass': case 'bolster': return 1.6 * amt(e.n) * (L.counters ?? 1);
    case 'protect': return objs(e.o).reduce((s, x) => s - side(x) * 1.2, 0);
    case 'tick': return -1;
    case 'blink': return objs(e.o).reduce((s, x) => s + (side(x) > 0 ? 0.2 : g.def(x).tags.includes('etb') ? 2.5 : 0), 0);
    case 'attach': return 0.5;
    case 'exilegy': return 0.3;
    case 'wheel': return 1;
    case 'may': return Math.max(0, list(g, me, e.do, c, S) - (e.cost?.sac ? 1.5 : 0) - (e.cost?.discard ? 1.2 : 0) - (e.cost?.life ?? 0) * 0.25 - (e.cost?.mana ? total(readCost(e.cost.mana)) * 0.15 : 0) - (e.cost?.energy ?? 0) * 0.3);
    case 'if': return e.c.c === 'did' ? (e.not ? 0 : list(g, me, e.do, c, S) * 0.8) : g.check(e.c, c) !== !!e.not ? list(g, me, e.do, c, S) : e.else ? list(g, me, e.else, c, S) : 0;
    case 'unlesspay': return list(g, me, e.do, c, S) * 0.5;
    default: return 0.1;
  }
}
const list = (g: Game, me: number, es: Eff[], c: Ctx, S: Strategy): number => es.reduce((s, e) => s + effect(g, me, e, c, S), 0);

/** Picks targets for a body and says what the result is worth. */
export function appraise(g: Game, me: number, b: Body, src: number, x = 0): { v: number; tg: Ref[][] } {
  const S = strat(g, me), c: Ctx = { ...g.ctx(me, src), x, that: threat(g, me) };
  const tg: Ref[][] = [];
  for (let n = 0; n < b.targets.length; n++) {
    let from = g.candidates(b.targets[n], me, src, x).filter(r => !tg.flat().some(q => JSON.stringify(q) === JSON.stringify(r)));
    if (!from.length) { if (b.targets[n].min) return { v: -99, tg }; tg.push([]); continue; }
    if (from.length > 24) from = from.sort((p, q) => ('o' in q ? worth(g, q.o) : 9) - ('o' in p ? worth(g, p.o) : 9)).slice(0, 24);
    const good = Game.helps(b, n);
    const scored = from.map(r => {
      const mine = 'p' in r ? r.p === me : g.i(r.o).ctrl === me;
      let v = list(g, me, b.do, { ...c, tg: [...tg, [r]] }, S);
      if (good !== mine && b.targets[n].what !== 'gy') v -= 3;
      if ('p' in r && !mine && r.p === c.that) v += 0.1;
      return { r, v };
    }).sort((p, q) => q.v - p.v);
    const max = Math.min(b.targets[n].max === 9 ? x || 1 : b.targets[n].max, scored.length);
    const base = b.targets[n].min;
    tg.push(scored.filter((s, k) => k < max && (k < base || s.v > 0.3)).map(s => s.r));
  }
  c.tg = tg;
  return { v: list(g, me, b.do, c, S), tg };
}

/** Value of casting a card from where it is. */
function castValue(g: Game, me: number, id: number): { v: number; x: number } {
  const d = g.def(id), S = strat(g, me), i = g.i(id), L = S.likes;
  let x = 0;
  if (readCost(d.mana).x) { while (x < 20 && g.plan(me, g.price(me, id, { x: x + 1 }))) x++; if (!x) return { v: -9, x }; }
  let v = 0;
  const spell = d.ab.find(a => a.k === 'spell');
  if (spell && spell.k === 'spell') {
    if (spell.modes) {
      const vs = spell.modes.list.map(b => appraise(g, me, b, id, x).v).sort((a, b) => b - a);
      v += vs.slice(0, spell.modes.max).reduce((s, q, k) => s + (k < spell.modes!.min || q > 0 ? q : 0), 0);
    }
    v += appraise(g, me, spell, id, x).v;
    // Holding a spell has some value; don't fire it off for nothing.
    v -= 1 + d.cmc * 0.25;
    if (d.tags.includes('wipe') && !d.tags.includes('creature')) { if (v < 3) return { v: -5, x }; v *= L.wipe ?? 1; }
    if (d.tags.includes('trick') && !d.tags.includes('removal') && !d.tags.includes('draw')) v -= 2;
  } else if (d.types.includes('creature') || d.subs.includes('vehicle')) {
    const p = parseInt(d.power ?? '0') || 0, t = parseInt(d.tough ?? '0') || 0;
    v += (p * 1.1 + t * 0.6 + 1 + d.kw.reduce((s, k) => s + (KW[k] ?? 0), 0)) * (L.creature ?? 1);
    v += x * 1.5;
    if (i.cmdr) v += 2.5 * (L.commander ?? 1);
  } else if (d.subs.includes('aura')) {
    const bad = d.tags.includes('removal');
    const en = d.ab.find(a => a.k === 'enchant');
    if (en && en.k === 'enchant') {
      const from = g.candidates({ what: 'obj', f: en.f, min: 1, max: 1 }, me, id).filter(r => 'o' in r && (g.i(r.o).ctrl === me) !== bad) as { o: number }[];
      const best = Math.max(0, ...from.map(r => worth(g, r.o)));
      if (!from.length) return { v: -9, x };
      v += bad ? best * (L.removal ?? 1) : 1.2 + best * 0.25 * (L.equip ?? 1);
    }
  } else if (d.subs.includes('equipment')) v += (g.creatures(me).length ? 2.4 : 0.8) * (L.equip ?? 1);
  else v += 1.6 + (d.tags.includes('anthem') ? g.creatures(me).length : 0);
  if (d.tags.includes('ramp') && !d.types.includes('land')) v += Math.max(0, 5 - g.P(me).turns * 0.6) * (L.ramp ?? 1);
  for (const a of d.ab) if (a.k === 'trig' && a.on.some(e => e.e === 'enters' && e.self)) {
    const bs = a.modes ? a.modes.list : [a];
    const e = Math.max(...bs.map(b => { const q = appraise(g, me, b, id, x).v; return q === -99 ? -0.5 : q; }));
    v += e;
  } else if (a.k === 'trig') v += 0.8; else if (a.k === 'static' && a.s === 'pump' && typeof a.on === 'object') v += 1;
  for (const a of d.ab) if (a.k === 'addcost') v -= a.cost.sac ? 1.5 : a.cost.discard ? 1.5 : 0.5;
  return { v, x };
}

function actValue(g: Game, me: number, id: number, n: number): number {
  const a = g.ab(id)[n] as Act, S = strat(g, me);
  if (a.mana) return -9;
  if (a.saddle) return g.canAttack(id) && !g.s.attackDone && g.s.active === me && g.creatures(me).filter(x => x !== id && !g.i(x).tapped && (g.i(x).sick || g.view(x).p < 2)).reduce((s, x) => s + g.view(x).p, 0) >= a.saddle ? 1.2 : -9;
  if (a.crew) return g.canAttack(id) || g.i(id).tapped || g.s.attackDone || g.s.active !== me ? -9 : 1;
  if (a.equip) {
    const from = g.creatures(me); if (!from.length || g.s.attackDone) return -9;
    const best = bestCarrier(g, me), now = g.i(id).attached;
    if (now === best) return -9;
    if (now && g.s.inst[now]?.zone === 'bf' && g.i(now).ctrl === me && worth(g, now) * 1.3 > worth(g, best)) return -9;
    return 2 * (S.likes.equip ?? 1);
  }
  let v = appraise(g, me, a, id).v;
  if (v === -99) return v;
  const c = a.cost;
  if (c.mana) v -= total(readCost(c.mana)) * 0.25;
  if (c.sac) { const from = g.s.bf.filter(x => g.match(x, c.sac!, me, c.sac!.other ? id : 0)); v -= Math.min(...from.map(x => worth(g, x)), 99) * 1.05; }
  if (c.sacSelf) v -= worth(g, id) * 0.9;
  if (c.discard) v -= 1.4 * c.discard;
  if (c.discardSelf) v -= quality(g.def(id)) * 0.4 + 1;
  if (c.life) v -= c.life * (g.P(me).life < 10 ? 1 : 0.35);
  if (c.bounce) v -= 1; if (c.energy) v -= c.energy * 0.25; if (c.exilePerm) v -= 2; if (c.exert) v -= 0.8; if (c.exileSelf) v -= worth(g, id) * 0.9; if (c.bounceSelf) v -= 1; if (c.discardAll) v -= g.P(me).hand.length * 1.2; if (c.blight) v -= 1.5; if (c.removeFrom) v -= c.removeFrom.n;
  if (c.tap && g.canAttack(id) && !g.s.attackDone && g.s.phase === 'main1') v -= g.view(id).p * 0.4;
  if (c.removeCtr) v -= 1 * c.removeCtr.n;
  return v;
}
function bestCarrier(g: Game, me: number): number {
  const S = strat(g, me);
  const score = (x: number) => worth(g, x) + (g.i(x).cmdr ? 3 * (S.likes.commander ?? 1) : 0) + (g.canAttack(x) ? 1.5 : 0) + (['flying', 'menace', 'trample', 'unblockable'].some(k => g.has(x, k)) ? 1.5 : 0);
  return g.creatures(me).sort((a, b) => score(b) - score(a))[0] ?? 0;
}

type Play = { v: number; kind: 'cast'; id: number } | { v: number; kind: 'act'; id: number; n: number };
function plays(g: Game, me: number, instantOnly: boolean, skip: Set<string>): Play[] {
  const P = g.P(me), out: Play[] = [], S = strat(g, me);
  const cards = [...P.hand, ...P.cmd, ...g.elsewhere(me)];
  const noise = () => (g.rnd() - 0.5) * (1 - P.skill) * 4;
  for (const id of cards) {
    const d = g.def(id);
    if (d.types.includes('land') || skip.has('c' + id) || g.whyNot(me, id)) continue;
    if (d.tags.includes('counter') && d.types.includes('instant')) continue;
    if (!instantOnly && S.patient && P.skill > 0.35 && (d.types.includes('instant') || d.kw.includes('flash')) && !d.tags.includes('ramp')) continue;
    const { v } = castValue(g, me, id);
    if (v > 0.6) out.push({ v: v + noise() + d.cmc * 0.35, kind: 'cast', id });
  }
  for (const id of [...g.bf(me), ...P.hand, ...P.gy]) g.ab(id).forEach((a, n) => {
    if (a.k !== 'act' || a.mana || skip.has(`a${id}.${n}`) || g.whyNotAct(me, id, n)) return;
    if (instantOnly && a.sorcery) return;
    if (a.from === 'hand' && !instantOnly && P.hand.length < 5 && reach(g, me) < 6 && !(g.def(id).cmc > reach(g, me) + 2)) return;
    const v = actValue(g, me, id, n);
    if (v > 0.8) out.push({ v: v + noise() * 0.5, kind: 'act', id, n });
  });
  return out.sort((a, b) => b.v - a.v);
}

function pickLand(g: Game, me: number, from: number[]): number {
  const P = g.P(me);
  const have = new Set(g.sources(me).flatMap(s => [...s.opts.join('')]));
  for (const x of g.bf(me)) for (const a of g.def(x).ab) if (a.k === 'act' && a.mana && a.do[0].op === 'mana') a.do[0].opts.forEach(o => [...o].forEach(k => have.add(k)));
  const want = [...P.hand, ...P.cmd].flatMap(h => readCost(g.def(h).mana).pips.map(p => p[0]));
  const score = (id: number) => {
    const d = g.def(id);
    let v = 0;
    const makes = new Set<string>();
    for (const a of d.ab) if (a.k === 'act' && a.mana && a.do[0].op === 'mana') a.do[0].opts.forEach(o => [...o].forEach(k => makes.add(k)));
    for (const k of makes) { v += want.filter(w => w === k).length * (have.has(k) ? 0.2 : 2) + 0.1; }
    const slow = d.ab.some(a => a.k === 'static' && a.s === 'etbTapped' && !a.unless);
    const tight = [...P.hand, ...P.cmd].some(h => !g.def(h).types.includes('land') && g.def(h).cmc === reach(g, me) + 1);
    if (slow) v += tight ? -2 : 1;
    return v;
  };
  return [...from].sort((a, b) => score(b) - score(a))[0];
}

/* ---------- combat ---------- */

/** Would `a` attacking into `b` kill, die, or bounce off? */
function duel(g: Game, a: number, b: number) {
  const A = g.view(a), B = g.view(b);
  const fast = (v: typeof A) => v.kw.has('first strike') || v.kw.has('double strike');
  let aDies = (B.p >= A.t - g.i(a).dmg || (B.kw.has('deathtouch') && B.p > 0)) && !A.kw.has('indestructible');
  let bDies = (A.p * (A.kw.has('double strike') ? 2 : 1) >= B.t - g.i(b).dmg || (A.kw.has('deathtouch') && A.p > 0)) && !B.kw.has('indestructible');
  if (fast(A) && !fast(B) && bDies && (A.p >= B.t || A.kw.has('deathtouch'))) aDies = false;
  if (fast(B) && !fast(A) && aDies) bDies = false;
  return { aDies, bDies };
}

export function planAttack(g: Game, me: number): { id: number; at: number }[] {
  const S = strat(g, me), P = g.P(me), mine = g.creatures(me).filter(x => g.canAttack(x));
  if (!mine.length) return [];
  const foes = g.opps(me);
  const pow = (x: number) => Math.max(0, g.view(x).p) * (g.has(x, 'double strike') ? 2 : 1);
  const wall = (p: number) => g.creatures(p).filter(x => !g.i(x).tapped);
  const probe = (a: number, p: number) => { const keep = g.i(a).atk; g.i(a).atk = p; const bs = wall(p).filter(b => g.canBlock(b, a)); g.i(a).atk = keep; return bs; };
  // Someone can be finished off right now.
  for (const f of [...foes].sort((a, b) => a.life - b.life)) {
    const list = mine.map(a => ({ a, bs: probe(a, f.id).length })).sort((x, y) => pow(y.a) - pow(x.a));
    const free = list.filter(l => !l.bs).reduce((s, l) => s + pow(l.a), 0);
    const held = list.filter(l => l.bs).slice(wall(f.id).length).reduce((s, l) => s + pow(l.a), 0);
    if (free + held >= f.life) return mine.map(id => ({ id, at: f.id }));
  }
  const goaded = (x: number) => g.i(x).goad >= 0;
  const must = (x: number) => goaded(x) || g.mustAttack(x);
  // Prefer whoever is both dangerous and open.
  const mark = (x: number) => [...foes].filter(f => foes.length === 1 || g.i(x).goad !== f.id).sort((a, b) => rate(x, b.id) - rate(x, a.id))[0]?.id ?? foes[0].id;
  const rate = (x: number, p: number) => {
    const bs = probe(x, p);
    return (bs.length ? 0 : pow(x) * 0.8) + board(g, p) * 0.12 + Math.max(0, 14 - g.P(p).life) * 0.25 + (p === threat(g, me) ? 1 : 0);
  };
  const out: { id: number; at: number }[] = [];
  const cares = P.skill > 0.2;
  for (const a of mine.sort((x, y) => pow(y) - pow(x))) {
    const at = mark(a);
    if (must(a)) { out.push({ id: a, at }); continue; }
    if (pow(a) < 1) continue;
    const bs = probe(a, at);
    const bad = bs.filter(b => duel(g, a, b).aDies);
    let v = pow(a) * (0.25 + S.aggression * 0.35);
    if (!bs.length) v += 1.5;
    else if (!bad.length) v += 0.8;
    else {
      const trade = bad.some(b => duel(g, a, b).bDies && worth(g, b) >= worth(g, a) * 0.8);
      const clean = bad.some(b => !duel(g, a, b).bDies);
      v -= clean ? worth(g, a) * (1.2 - S.aggression * 0.75) : trade ? worth(g, a) * (0.5 - S.aggression * 0.45) : worth(g, a) * (0.8 - S.aggression * 0.5);
      // Defenders can only stop so many.
      if (out.length >= bs.length) v += 1.2;
    }
    if (g.def(a).tags.includes('attacker')) v += 0.6;
    if (g.i(a).cmdr) v += S.likes.commander && S.likes.commander > 1 ? 1.5 : -0.5;
    v += (g.rnd() - 0.5) * (1 - P.skill) * 2;
    if (v > 0.4) out.push({ id: a, at });
  }
  // Hold enough back to live through the return swing.
  if (cares) {
    const back = foes.reduce((s, f) => s + g.creatures(f.id).filter(x => !g.view(x).cant.has('attack')).reduce((n, x) => n + pow(x), 0), 0);
    const stay = () => g.creatures(me).filter(x => !out.some(o => o.id === x) || g.has(x, 'vigilance')).reduce((n, x) => n + Math.max(1.5, g.view(x).t), 0);
    const dealt = out.reduce((n, o) => n + pow(o.id), 0);
    const racing = foes.length === 1 && dealt * 2 >= foes[0].life && P.life > back;
    const margin = P.life * (0.35 + S.aggression * 0.45);
    while (!racing && out.length && back - stay() > margin) {
      const k = out.map((o, i) => ({ o, i })).filter(({ o }) => !must(o.id) && !g.has(o.id, 'vigilance') && probe(o.id, o.at).length).sort((a, b) => pow(a.o.id) - pow(b.o.id))[0];
      if (!k) break;
      out.splice(k.i, 1);
    }
  }
  return out;
}

export function planBlocks(g: Game, me: number, atk: number[]): [number, number][] {
  const P = g.P(me), out: [number, number][] = [], used = new Set<number>();
  const pow = (x: number) => Math.max(0, g.view(x).p) * (g.has(x, 'double strike') ? 2 : 1);
  const free = () => g.creatures(me).filter(x => !g.i(x).tapped && !used.has(x));
  const put = (b: number, a: number) => { out.push([b, a]); used.add(b); };
  const open = () => atk.filter(a => !out.some(o => o[1] === a));
  const lethalCmd = (a: number) => g.i(a).cmdr && (P.cdmg[a] ?? 0) + pow(a) >= 21;
  const order = [...atk].sort((a, b) => worth(g, b) - worth(g, a));
  const S = strat(g, me);
  for (const a of order) {
    const bs = free().filter(b => g.canBlock(b, a));
    const menace = g.has(a, 'menace');
    const rated = bs.map(b => ({ b, ...duel(g, a, b) }));
    if (!menace) {
      const win = rated.filter(r => r.aDies && !r.bDies).sort((x, y) => worth(g, x.b) - worth(g, y.b))[0];
      const hold = rated.filter(r => !r.aDies && !r.bDies).sort((x, y) => worth(g, x.b) - worth(g, y.b))[0];
      const trade = rated.filter(r => r.aDies && r.bDies && worth(g, r.b) <= worth(g, a) * (P.life < 12 ? 1.4 : 1.05)).sort((x, y) => worth(g, x.b) - worth(g, y.b))[0];
      const r = win ?? hold ?? trade;
      if (r) { put(r.b, a); continue; }
    }
    // Two on one, when it kills something worthwhile.
    if (bs.length >= 2 && P.skill > 0.3) {
      const [x, y] = [...bs].sort((p, q) => pow(q) - pow(p));
      const A = g.view(a), kills = pow(x) + pow(y) >= A.t - g.i(a).dmg && !A.kw.has('indestructible');
      const lose = A.kw.has('deathtouch') || A.p >= g.view(x).t + g.view(y).t ? worth(g, x) + worth(g, y) : Math.max(...[x, y].map(q => (A.p >= g.view(q).t ? worth(g, q) : 0)));
      if (kills && lose < worth(g, a) * 1.05) { put(x, a); put(y, a); continue; }
    }
  }
  // Chump only when the alternative is worse.
  const coming = () => open().reduce((s, a) => s + pow(a), 0);
  const floor = S.aggression > 0.8 ? 1 : 3;
  for (const a of [...atk].sort((x, y) => Number(lethalCmd(y)) - Number(lethalCmd(x)) || pow(y) - pow(x))) {
    if (out.some(o => o[1] === a)) continue;
    if (P.life - coming() >= floor && !lethalCmd(a)) break;
    const bs = free().filter(b => g.canBlock(b, a)).sort((x, y) => worth(g, x) - worth(g, y));
    if (g.has(a, 'menace')) { if (bs.length > 1) { put(bs[0], a); put(bs[1], a); } } else if (bs[0]) put(bs[0], a);
  }
  return g.cleanBlocks(out);
}

/* ---------- answers ---------- */

const keepScore = (g: Game, me: number, id: number) => {
  const d = g.def(id), L = reach(g, me), lands = g.P(me).hand.filter(h => g.def(h).types.includes('land')).length;
  if (d.types.includes('land')) return L + lands <= 5 ? 9 : L >= 7 ? 0 : 2.5;
  return 3 + quality(d) * 0.6 - Math.max(0, d.cmc - L - 2);
};

/** Answers any question the engine asks. Also powers the player's "Auto" button. */
export function autoAnswer(g: Game, me: number, q: Ask): any {
  switch (q.t) {
    case 'targets': {
      const b: Body = q.body, pre: Ref[][] = [];
      const { tg } = appraise(g, me, b, q.src, q.x);
      let pick = (tg[q.index] ?? []).filter(r => q.from.some(f => JSON.stringify(f) === JSON.stringify(r)));
      if (pick.length < q.spec.min) {
        const val = (r: Ref) => ('p' in r ? (r.p === me) === q.good ? 5 : -5 : ((g.i(r.o).ctrl === me) === q.good ? 1 : -1) * (g.i(r.o).zone === 'bf' ? worth(g, r.o) : quality(g.def(r.o))));
        pick = [...q.from].sort((x, y) => val(y) - val(x)).slice(0, Math.max(1, q.spec.min));
      }
      void pre;
      return pick.slice(0, q.spec.max);
    }
    case 'pick': {
      const f = [...q.from];
      if (q.why === 'discard') return f.sort((a, b) => keepScore(g, me, a) - keepScore(g, me, b)).slice(0, q.min);
      if (q.why === 'sacrifice') return f.sort((a, b) => worth(g, a) - worth(g, b)).slice(0, q.min);
      if (q.why === 'seize') return f.sort((a, b) => quality(g.def(b)) + g.def(b).cmc * 0.4 - quality(g.def(a)) - g.def(a).cmc * 0.4).slice(0, q.min);
      if (q.why === 'look') return [];
      if (q.why === 'copy') return f.sort((a, b) => worth(g, b) - worth(g, a)).slice(0, 1);
      if (q.why === 'tap') return f.sort((a, b) => worth(g, a) - worth(g, b)).slice(0, Math.max(q.min, q.good && q.max ? 1 : 0));
      if (q.why === 'exile' || q.why === 'return') return f.sort((a, b) => (g.i(a).zone === 'bf' ? worth(g, a) - (g.def(a).tags.includes('etb') ? 2 : 0) : keepScore(g, me, a)) - (g.i(b).zone === 'bf' ? worth(g, b) - (g.def(b).tags.includes('etb') ? 2 : 0) : keepScore(g, me, b))).slice(0, q.min);
      if (q.why === 'land') { const out: number[] = []; const pool = [...f]; while (out.length < q.max && pool.length) { const x = pickLand(g, me, pool); out.push(x); pool.splice(pool.indexOf(x), 1); } return out; }
      if (q.why === 'choose') { const side = (x: number) => (g.i(x).zone === 'bf' && g.i(x).ctrl !== me ? -1 : 1), w = (x: number) => (g.i(x).zone === 'bf' ? worth(g, x) : quality(g.def(x))) * side(x); return f.sort((a, b) => (q.good ? w(b) - w(a) : side(a) - side(b) || (side(a) < 0 ? worth(g, b) - worth(g, a) : Number(g.i(b).tapped) - Number(g.i(a).tapped) || worth(g, a) - worth(g, b)))).slice(0, q.min || (q.max && (q.good ? w(f[0]) > 0 : side(f[0]) < 0) ? q.max : 0)); }
      return f.sort((a, b) => keepScore(g, me, b) + quality(g.def(b)) - keepScore(g, me, a) - quality(g.def(a))).slice(0, q.max);
    }
    case 'yes': {
      if (!q.body.do.length) return true;
      const c = { ...g.ctx(me, 0), that: threat(g, me) };
      try { return list(g, me, q.body.do, c, strat(g, me)) > -0.5; } catch { return true; }
    }
    case 'mode': {
      if (q.ways) {
        // Whichever way does the most for its cost. Dearer ways are usually stronger, face down is a last resort.
        const v = (w: NonNullable<typeof q.ways>[number]) => (w.way === 'down' ? 0.5 : w.free || w.way === 'free' ? 9 : ['overload', 'awaken', 'bestow', 'escape', 'emerge'].includes(w.way) ? 5 : w.way === '' ? 4 : w.way === 'evoke' ? 1.5 : ['spectacle', 'surge', 'prowl', 'freerunning', 'instead', 'web-slinging'].includes(w.way) ? 4.5 : 3) - total(readCost(w.mana || '')) * 0.05 - (w.extra?.sac ? 1 : 0);
        return [q.ways.map((w, i) => ({ i, v: v(w) })).sort((a, b) => b.v - a.v)[0].i];
      }
      if (q.hint === 'mine') { const own = [...g.P(me).hand, ...g.P(me).cmd, ...g.creatures(me)]; const at = q.labels.map(l => colorOf(l) ?? (/^\{([WUBRG])\}/.exec(l)?.[1])), n = at.map(c => own.reduce((s, x) => s + readCost(g.def(x).mana).pips.filter(p => !!c && p.includes(c)).length, 0)); return [n.indexOf(Math.max(...n))]; }
      if (q.hint === 'type' || q.hint === 'split') return [0];
      if (!q.list.length) {
        // Naming a color: whichever one is pointed at us right now.
        const at = q.labels.map(l => colorOf(l)); if (!at[0]) return [0];
        const seen = [...g.opps(me).flatMap(o => g.creatures(o.id)), ...g.s.stack.filter(k => k.by !== me && k.card).flatMap(k => Array(9).fill(k.card!))].flatMap(x => g.def(x).colors);
        return [at.map((c, i) => ({ i, n: seen.filter(x => x === c).length })).sort((a, b) => b.n - a.n)[0].i];
      }
      const v = q.list.map((b, i) => ({ i, v: appraise(g, me, b, q.src).v })).sort((a, b) => b.v - a.v);
      return v.filter((x, k) => k < q.max && (k < q.min || x.v > 0)).map(x => x.i);
    }
    case 'x': return q.max > 0 ? q.max : null;
    case 'top': return q.cards.filter(id => keepScore(g, me, id) < 3.2 || (reach(g, me) < 4 && g.def(id).cmc > 5));
    case 'block': return planBlocks(g, me, q.attackers);
  }
}

/** A computer opponent. It plays its own turns and reacts on everyone else's. */
export class Bot implements Agent {
  async ask(g: Game, me: number, q: Ask) { return autoAnswer(g, me, q); }

  private async spend(g: Game, me: number, instantOnly: boolean, floor = 0) {
    const skip = new Set<string>(), S = strat(g, me), P = g.P(me);
    for (let n = 0; n < 40; n++) {
      if (g.s.over) return;
      // Patient players leave mana up for the counterspell they're holding.
      const counters = S.patient && P.skill > 0.3 && !instantOnly ? P.hand.filter(h => g.def(h).tags.includes('counter') && g.def(h).types.includes('instant')).map(h => g.def(h).cmc) : [];
      const hold = counters.length && P.turns > 3 ? Math.min(...counters) : 0;
      const all = plays(g, me, instantOnly, skip).filter(p => p.v > floor);
      const best = all.find(p => { if (!hold || p.kind !== 'cast') return true; return g.ready(me) - total(g.price(me, p.id)) >= hold || p.v > 9; });
      if (!best) return;
      const ok = best.kind === 'cast' ? await g.cast(me, best.id) : await g.activate(me, best.id, best.n);
      if (!ok) skip.add(best.kind === 'cast' ? 'c' + best.id : `a${best.id}.${best.n}`);
      else if (best.kind === 'act' && (!(g.ab(best.id)[best.n] as Act | undefined)?.cost?.mana)) skip.add(`a${best.id}.${best.n}`);
      else if (best.kind === 'act' && n > 12) skip.add(`a${best.id}.${best.n}`);
    }
  }
  private async lands(g: Game, me: number) {
    for (let n = 0; n < 5; n++) {
      const from = [...g.P(me).hand, ...g.elsewhere(me)].filter(h => g.def(h).types.includes('land') && !g.whyNot(me, h));
      if (!from.length) return;
      await g.playLand(me, pickLand(g, me, from));
    }
  }
  async main(g: Game, me: number) {
    await this.lands(g, me);
    await this.spend(g, me, false);
    await this.lands(g, me);
    for (let n = 0; n < 5 && !g.s.attackDone; n++) {
      await g.startCombat();
      const a = planAttack(g, me);
      if (!a.length) break;
      await g.attack(me, a);
      if (g.s.over) return;
    }
    g.s.phase = 'main2';
    await this.lands(g, me);
    await this.spend(g, me, false);
  }

  async respond(g: Game, me: number, item: StackItem) {
    const P = g.P(me);
    if (item.countered || item.by === me || !item.card) return;
    const d = g.s.defs[item.def];
    const scary = quality(d) * 0.5 + d.cmc * 0.8 + (item.tg.flat().some(r => 'o' in r && g.s.inst[r.o]?.ctrl === me) ? 2 : 0) + (d.tags.includes('wipe') ? 4 : 0);
    if (scary < 3.4 + (1 - P.skill) * 3) return;
    const c = P.hand.find(h => g.def(h).tags.includes('counter') && g.def(h).types.includes('instant') && !g.whyNot(me, h));
    if (c !== undefined) await g.cast(me, c, { aim: { o: item.card!, z: g.i(item.card!).zc } });
  }

  async window(g: Game, me: number, when: Step) {
    const P = g.P(me), S = strat(g, me);
    if (P.skill < 0.25 || g.s.over || when === 'upkeep' && g.s.active !== me || when === 'draw' || when === 'combat') return;
    if (when === 'upkeep') { await this.spend(g, me, true, 1.5); return; }
    if (when === 'end') {
      const live = g.alive().map(p => p.id), after = live[(live.indexOf(g.s.active) + 1) % live.length];
      if (after === me) await this.spend(g, me, true, 0.8);
      return;
    }
    // Ninjas come out once an attacker has got through.
    if (when === 'blocks' && g.s.active === me && g.attackers().some(a => !g.i(a).blocked)) { const h = P.hand.find(x => g.def(x).ab.some((a, n) => a.k === 'act' && a.way === 'ninjutsu' && !g.whyNotAct(me, x, n)) || (g.def(x).ab.some(a => a.k === 'alt' && a.step === 'blocks') && !g.whyNot(me, x))); if (h !== undefined) { const n = g.def(h).ab.findIndex((a, k) => a.k === 'act' && a.way === 'ninjutsu' && !g.whyNotAct(me, h, k)); if (n >= 0) await g.activate(me, h, n); else await g.cast(me, h, { way: 'sneak' }); return; } }
    if (when === 'attacks') { if (g.attackers().some(a => g.i(a).atk === me)) await this.spend(g, me, true, S.patient ? 2.2 : 3); return; }
    // A combat trick, if it changes how a fight ends.
    const tricks = P.hand.filter(h => g.def(h).tags.includes('trick') && g.def(h).types.includes('instant') && !g.whyNot(me, h));
    for (const t of tricks) {
      const sp = g.def(t).ab.find(a => a.k === 'spell'); if (!sp || sp.k !== 'spell') continue;
      const e = sp.do.find(x => x.op === 'pump'); if (!e || e.op !== 'pump' || typeof e.p !== 'number' || typeof e.t !== 'number') continue;
      for (const x of g.fighters().filter(f => g.i(f).ctrl === me)) {
        const foe = g.i(x).atk >= 0 ? g.s.bf.find(b => g.i(b).blk === x) : g.i(x).blk || undefined;
        if (foe === undefined || !g.s.inst[foe] || g.i(foe).zone !== 'bf') continue;
        const X = g.view(x), F = g.view(foe);
        const saves = F.p >= X.t - g.i(x).dmg && F.p < X.t - g.i(x).dmg + e.t, kills = X.p < F.t - g.i(foe).dmg && X.p + e.p >= F.t - g.i(foe).dmg;
        if ((saves || kills) && worth(g, x) + worth(g, foe) > 4) { await g.cast(me, t, { aim: g.ref(x) }); return; }
      }
    }
  }
}
export { joinBodies };
export const describe = (d: CardDef) => d.type.replace(/^Legendary /, '');
