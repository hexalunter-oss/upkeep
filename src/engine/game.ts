import { tokenDef } from './cards';
import { more } from './effects';
import { LONG } from './keywords';
import { parseCard } from './parse';
import { readCost, solve, total, type Need, type Plan, type Source } from './mana';
import { sing } from './text';
import type { Ability, Amount, Body, CardDef, Color, Cond, Cost, Eff, Filter, Inst, Live, Mods, Modes, Op, Player, Ref, Rule, Sel, StackItem, State, Static, TargetSpec, TurnStat, Until, Who, Zone, Zoned } from './types';

export type Act = Extract<Ability, { k: 'act' }>;
export type Trig = Extract<Ability, { k: 'trig' }>;
type Alt = Extract<Ability, { k: 'alt' }>;

/** Every decision the engine can ask a player for. */
export type Ask =
  | { t: 'targets'; spec: TargetSpec; from: Ref[]; card: string; good: boolean; text: string; body: Body; index: number; src: number; cancel: boolean; x: number }
  | { t: 'pick'; from: number[]; min: number; max: number; why: 'discard' | 'sacrifice' | 'search' | 'take' | 'legend' | 'seize' | 'choose' | 'land' | 'look' | 'exile' | 'tap' | 'return' | 'copy' | 'pile'; card: string; good: boolean }
  | { t: 'yes'; text: string; card: string; body: Body }
  | { t: 'mode'; labels: string[]; min: number; max: number; card: string; list: Body[]; src: number; ways?: Way[]; hint?: 'mine' | 'theirs' | 'type' | 'split'; title?: string }
  | { t: 'x'; max: number; card: string; id: number; title?: string }
  | { t: 'top'; cards: number[]; to: 'bottom' | 'gy' }
  | { t: 'block'; attackers: number[] };

/** The points in a turn where everyone gets a chance to act. */
export type Step = 'upkeep' | 'draw' | 'combat' | 'attacks' | 'blocks' | 'end';
export interface Agent {
  main(g: Game, me: number): Promise<void>;
  ask(g: Game, me: number, q: Ask): Promise<any>;
  /** Priority: a chance to act on someone else's spell or ability, or as a step of the turn goes by. */
  respond(g: Game, me: number, item: StackItem): Promise<void>;
  window(g: Game, me: number, when: Step): Promise<void>;
  /** Something the engine can't do by itself just happened. Shows it, and waits while it's done by hand. */
  guide?(g: Game, me: number, text: string, src: number): Promise<void>;
}

/** `set` holds the cards being looked at, and `did` whether the last optional or conditional thing happened. */
export interface Ctx { me: number; src: number; x: number; tg: Ref[][]; it: Ref[]; that?: number; amt: number; kicked?: boolean; body?: Body; lki?: { p: number; t: number }; set?: number[]; did?: boolean; item?: StackItem; paid?: Ref[] /** Something looked for "it" and there was nothing. */; none?: boolean }
export interface View {
  p: number; t: number; kw: Set<string>; cant: Set<string>; types: string[]; subs: string[]; supers: string[]; colors: Color[]; all?: boolean; ab: Ability[];
  noBy: Filter[]; onlyBy: Filter[]; cantBlock: Filter[]; minBlock: number; lost?: boolean; lent?: { f: Filter; me: number; src: number }[];
}
/** One way of casting a card: as printed, or with flashback, dash, evoke and so on. */
export interface Way { way: string; label: string; mana: string; free?: boolean; extra?: Cost; ab?: Alt; any?: boolean }

/** Counters that hand out the keyword they're named after. */
const KWCTR = new Set(['flying', 'indestructible', 'trample', 'deathtouch', 'lifelink', 'vigilance', 'haste', 'menace', 'reach', 'hexproof', 'first strike', 'double strike', 'shadow']);
/** Marks the engine keeps among the keywords. They aren't words on a card, so nothing shows them. */
export const MARKS = new Set(['crewed', 'unearthed', 'exiled', 'stays', 'mustattack', 'mustblock', 'mustbeblocked', 'lure', 'assault', 'through', 'butts', 'blocksmore', 'onlyone', 'onlyfly', 'evade', 'daunt', 'goaded']);
const clone = <T,>(x: T): T => structuredClone(x);
export const pname = (p: Player) => (p.human ? 'You' : p.name);
const fresh = (): Live => ({ p: 0, t: 0, kw: [], cant: [] });
const CR: Filter = { any: [{ types: ['creature'] }] };
const RING = parseCard('\u0001', 'Creature', 'Whenever ~ attacks, draw a card, then discard a card.\nWhenever ~ deals combat damage to a player, each opponent loses 3 life.').ab;
const long = new Map<string, Ability[]>();
/** The ability a keyword stands for, when it's handed to a permanent that didn't have it printed. */
const spelled = (k: string): Ability[] => { let a = long.get(k); if (!a) long.set(k, a = LONG[k] ? parseCard('\u0001', 'Creature', LONG[k](1)).ab : []); return a; };
const stats = new WeakMap<CardDef, boolean>();
const stateful = (d: CardDef) => { let k = stats.get(d); if (k === undefined) stats.set(d, k = d.ab.some(a => a.k === 'trig' && a.on.some(w => w.e === 'state'))); return k; };
const gyHears = new WeakMap<CardDef, boolean>();
const hearsFromGy = (d: CardDef) => { let k = gyHears.get(d); if (k === undefined) gyHears.set(d, k = d.ab.some(a => a.k === 'trig' && a.gy)); return k; };

export class GameOver extends Error {}
export type Helper = boolean | 'artifact' | 'both';
type Info = Partial<Ctx> & { pl?: number; nth?: number; alone?: boolean; count?: number; spell?: boolean; from?: string; at?: number[]; kicked?: boolean; combat?: boolean; to?: number; kind?: string; nthNon?: number; nthIS?: number; first?: boolean };

export class Game {
  views = new Map<number, View>();
  private dirty = true; private computing = false;
  private queue: { a: Trig; src: number; me: number; ctx: Info }[] = [];
  private depth = 0; private chain = 0; private table = new Map<string, { st: Static; id: number }[]>();
  onChange: () => void = () => {};
  /** Lets the interface pace what the opponents do. */
  beat: (kind: string, info?: { id?: number; ids?: number[]; text?: string; by?: number }) => Promise<void> = async () => {};

  constructor(public s: State, public agents: Agent[]) {}

  /* ---------- basics ---------- */
  rnd() { let t = (this.s.seed += 0x6d2b79f5); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  shuffle<T>(a: T[]) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  def(id: number): CardDef { return this.s.defs[this.s.inst[id].def]; }
  i(id: number): Inst { return this.s.inst[id]; }
  P(p: number): Player { return this.s.players[p]; }
  touch() { this.dirty = true; this.onChange(); }
  log(by: number, text: string, card?: string) { this.s.log.push({ n: this.s.turn, by, text, card }); if (this.s.log.length > 400) this.s.log.splice(0, 100); }
  alive() { return this.s.players.filter(p => !p.lost); }
  opps(me: number) { return this.s.players.filter(p => p.id !== me && !p.lost); }
  ref(id: number): Ref { return { o: id, z: this.s.inst[id]?.zc ?? 0 }; }
  ok(r: Ref): boolean { return 'p' in r ? !this.P(r.p).lost : !!this.s.inst[r.o] && this.s.inst[r.o].zc === r.z; }
  bf(p?: number) { return this.s.bf.filter(id => p === undefined || this.i(id).ctrl === p); }
  isType(id: number, t: string) { return this.what(id).types.includes(t); }
  creatures(p?: number) { return this.bf(p).filter(id => this.isType(id, 'creature')); }
  /** A permanent's abilities, counting any it was given and leaving out any it lost. */
  ab(id: number): Ability[] { const i = this.s.inst[id]; return !i ? [] : i.zone === 'bf' ? this.view(id).ab : this.def(id).ab; }
  /** Types, colors and so on, as they are right now. */
  what(id: number): { types: string[]; subs: string[]; supers: string[]; colors: Color[]; kw: { has(k: string): boolean }; all?: boolean } {
    const i = this.s.inst[id], d = this.s.defs[i.def];
    if (i.zone === 'bf') { if (this.dirty && !this.computing) this.compute(); const v = this.views.get(id); if (v) return v; }
    return { types: d.types, subs: d.subs, supers: d.supers, colors: d.colors, kw: { has: k => d.kw.includes(k) } };
  }
  zone(p: number, z: Zone): number[] {
    const P = this.P(p);
    return z === 'bf' ? this.s.bf : z === 'lib' ? P.lib : z === 'hand' ? P.hand : z === 'gy' ? P.gy : z === 'exile' ? P.exile : z === 'cmd' ? P.cmd : [];
  }
  /** Adds to what's counted over a turn. */
  tally(p: number, k: TurnStat, n = 1) { const t = this.P(p).t; t[k] = (t[k] ?? 0) + n; }
  pctr(p: number, k: string) { return this.P(p).ctr?.[k] ?? 0; }

  make(defKey: string, owner: number, zone: Zone, token = false): number {
    const id = this.s.next++;
    this.s.inst[id] = {
      id, zc: 0, token, def: defKey, owner, ctrl: owner, zone, tapped: false, sick: true, dmg: 0, dtDmg: false, ctr: {},
      eot: fresh(), forever: fresh(), attached: 0, cmdr: false, atk: -1, blk: 0, blocked: false,
      once: 0, goad: -1, playUntil: 0, kicked: false, stun: 0, monstrous: false, wasCast: false,
    };
    return id;
  }

  /* ---------- characteristics ---------- */
  view(id: number): View {
    if (this.dirty && !this.computing) this.compute();
    const v = this.views.get(id);
    if (v) return v;
    if (!this.s.inst[id]) return { p: 0, t: 0, kw: new Set(), cant: new Set(), types: [], subs: [], supers: [], colors: [], ab: [], noBy: [], onlyBy: [], cantBlock: [], minBlock: 0 };
    const n = this.start(id); this.size(id, n); return n;
  }
  /** What a permanent is before anything else on the table has its say. */
  private start(id: number): View {
    const d = this.def(id), i = this.i(id);
    const v: View = { p: parseInt(d.power ?? '0') || 0, t: parseInt(d.tough ?? '0') || 0, kw: new Set(d.kw), cant: new Set(), types: [...d.types], subs: [...d.subs], supers: [...d.supers], colors: [...d.colors], ab: d.ab, noBy: [], onlyBy: [], cantBlock: [], minBlock: 0 };
    if (d.kw.includes('changeling')) v.all = true;
    if (i.ctr.sunburst && d.types.includes('creature')) { /* counts as +1/+1 counters, handled as it enters */ }
    if (i.eot.kw.includes('crewed') && !v.types.includes('creature')) v.types.push('creature');
    if (i.attached && (i.best || d.ab.some(a => a.k === 'note' && a.what === 'reconfigure'))) { v.types = v.types.filter(t => t !== 'creature'); if (i.best) v.subs.push('aura'); }
    if (i.way === 'impending' && i.ctr.time > 0) v.types = v.types.filter(t => t !== 'creature');
    return v;
  }
  private lives(id: number): Live[] { const i = this.i(id); return [i.forever, ...(i.while ?? []).filter(w => !w.tapped || !w.src || this.s.inst[w.src]?.tapped), i.eot]; }
  /** Changes what something is: types, colors, and the abilities it has lost or gained. */
  private recast(v: View, m: Mods | Live, src?: number) {
    if (m.lose) { v.ab = []; v.kw = new Set(); v.lost = true; }
    m.loseKw?.forEach(k => v.kw.delete(k));
    if (m.notType) { v.types = v.types.filter(t => t !== m.notType); v.supers = v.supers.filter(t => t !== m.notType); }
    if (m.only && m.types) { v.types = [...m.types]; v.subs = v.subs.filter(s => !v.types.includes('creature') ? false : LANDTYPES.has(s) && v.types.includes('land')); }
    else if (m.types) for (const t of m.types) if (!v.types.includes(t)) v.types.push(t);
    if (m.onlySubs) v.subs = v.subs.filter(s => (m.subs?.some(x => LANDTYPES.has(x)) ? !BASICS.includes(s) : LANDTYPES.has(s)));
    if (m.subs) for (const s of m.subs) if (!v.subs.includes(s)) v.subs.push(s);
    if (m.supers) for (const s of m.supers) if (!v.supers.includes(s)) v.supers.push(s);
    if (m.colors) v.colors = m.addColors ? [...new Set([...v.colors, ...m.colors])] : [...m.colors];
    if (m.allTypes) v.all = true;
    if (m.isChosen && src !== undefined) { const ch = this.s.inst[src]?.chosen; if (m.isChosen === 'type' && ch?.type) v.subs.push(ch.type); if (m.isChosen === 'color' && ch?.color) v.colors = [ch.color]; }
    if (m.ab?.length) v.ab = [...v.ab, ...m.ab];
  }
  private lend(v: View, m: Mods | Live, src: number, me: number) {
    m.kw?.forEach(k => {
      if (/ from the chosen color$/.test(k)) { const c = this.s.inst[src]?.chosen?.color; if (c) v.kw.add(k.replace('the chosen color', COLW[c])); return; }
      if (LONG[k] && !v.kw.has(k) && k !== 'myriad' && k !== 'enlist') v.ab = [...v.ab, ...spelled(k)];
      v.kw.add(k);
    });
    m.cant?.forEach(k => v.cant.add(k));
    if (m.noBy || m.onlyBy || m.cantBlock) { const own = (f: Filter): Filter => (f.vs || f.chosen || f.ctrl ? { ...f, lent: { me, src } } as Filter : f); if (m.noBy) v.noBy.push(...m.noBy.map(own)); if (m.onlyBy) v.onlyBy.push(...m.onlyBy.map(own)); if (m.cantBlock) v.cantBlock.push(...m.cantBlock.map(own)); }
    if (m.minBlock) v.minBlock = Math.max(v.minBlock, m.minBlock);
  }
  /** Power and toughness from counters and changes for the turn, once the base is known. */
  private size(id: number, v: View) {
    const i = this.i(id);
    for (const l of this.lives(id)) { if (l.set?.p !== undefined) v.p = l.set.p; if (l.set?.t !== undefined) v.t = l.set.t; }
    const n = (k: string) => i.ctr[k] ?? 0, c = n('+1/+1') - n('-1/-1');
    v.p += c + n('+1/+0') + n('+2/+2') * 2; v.t += c - n('-0/-1') + n('+2/+2') * 2 + n('+0/+1');
    for (const l of this.lives(id)) { v.p += l.p; v.t += l.t; }
  }
  /** Which permanents a standing rule covers. */
  private covers(st: Static, id: number, me: number): number[] {
    if (st.on === 'self') return [id];
    if (st.on === 'attached') { const a = this.i(id).attached; return a && this.views.has(a) ? [a] : []; }
    if (st.on === 'paired') { const a = this.i(id).pair; return a && this.views.has(a) ? [a] : []; }
    return this.s.bf.filter(x => this.match(x, st.on as Filter, me, id));
  }
  statics(kind: Static['s']): { st: Static; id: number }[] { if (this.dirty && !this.computing) this.compute(); return this.table.get(kind) ?? []; }
  /** Rules in force for a player: their own permanents' by default, or their opponents'. */
  rules(r: Rule, p?: number): { st: Static; id: number }[] {
    if (this.dirty && !this.computing) this.compute();
    return (this.table.get('rule:' + r) ?? []).filter(({ st, id }) => (p === undefined || st.who === 'all' || (st.who === 'opp') === (this.i(id).ctrl !== p)) && (!st.cond || this.check(st.cond, this.ctx(this.i(id).ctrl, id))));
  }
  private compute() {
    this.computing = true;
    this.views.clear();
    for (const id of this.s.bf) { const v = this.start(id); this.views.set(id, v); for (const l of this.lives(id)) this.recast(v, l, id); }
    // What things are comes first, since later rules ask about it.
    for (const id of this.s.bf) for (const a of this.def(id).ab) {
      if (a.k !== 'static' || this.views.get(id)!.lost) continue;
      const me = this.i(id).ctrl;
      if (a.s === 'god') { if (this.amount({ k: 'devotion', c: a.counter! }, this.ctx(me, id)) < (a.n as number)) this.views.get(id)!.types = this.views.get(id)!.types.filter(t => t !== 'creature'); continue; }
      if (a.s !== 'pump' || !(a.types || a.subs || a.supers || a.colors || a.notType || a.lose || a.allTypes || a.isChosen || a.loseKw)) continue;
      if (a.cond && !this.check(a.cond, this.ctx(me, id))) continue;
      const { ab: _, ...m } = a; void _;
      for (const x of this.covers(a, id, me)) this.recast(this.views.get(x)!, m, id);
    }
    for (const id of this.s.bf) if (this.i(id).ringed) { const v = this.views.get(id)!, lv = this.P(this.i(id).ctrl).ring ?? 0; if (!v.supers.includes('legendary')) v.supers.push('legendary'); v.kw.add('skulk'); if (lv > 1) v.ab = [...v.ab, RING[0], ...(lv > 3 ? [RING[1]] : [])]; }
    // Then abilities handed out by other cards.
    for (const id of this.s.bf) for (const a of [...this.views.get(id)!.ab]) {
      if (a.k !== 'static' || a.s !== 'pump' || !a.ab?.length) continue;
      const me = this.i(id).ctrl; if (a.cond && !this.check(a.cond, this.ctx(me, id))) continue;
      for (const x of this.covers(a, id, me)) { const v = this.views.get(x)!; v.ab = [...v.ab, ...a.ab]; }
    }
    for (const id of this.s.bf) {
      const v = this.views.get(id)!, i = this.i(id);
      for (const c of Object.keys(i.ctr)) if (i.ctr[c] > 0 && KWCTR.has(c)) v.kw.add(c);
      for (const l of this.lives(id)) this.lend(v, l, id, i.ctrl);
      if (i.suspected) { v.kw.add('menace'); v.cant.add('block'); }
      if (this.s.start.twist === 'haste') v.kw.add('haste');
    }
    this.table = new Map();
    for (const id of this.s.bf) for (const a of this.views.get(id)!.ab) if (a.k === 'static') { const k = a.s === 'rule' ? 'rule:' + a.r : a.s, l = this.table.get(k); if (l) l.push({ st: a, id }); else this.table.set(k, [{ st: a, id }]); }
    for (const { st, id } of this.table.get('cda') ?? []) { const v = this.views.get(id)!, ctx = this.ctx(this.i(id).ctrl, id); if (st.p !== undefined) v.p = this.amount(st.p, ctx); if (st.t !== undefined) v.t = this.amount(st.t, ctx); }
    const pumps = (this.table.get('pump') ?? []).filter(({ st, id }) => !st.cond || this.check(st.cond, this.ctx(this.i(id).ctrl, id)));
    for (const { st, id } of pumps) if (st.set) { const ctx = this.ctx(this.i(id).ctrl, id); for (const x of this.covers(st, id, ctx.me)) { const v = this.views.get(x)!; if (st.set.p !== undefined) v.p = this.amount(st.set.p, ctx); if (st.set.t !== undefined) v.t = this.amount(st.set.t, ctx); } }
    for (const id of this.s.bf) this.size(id, this.views.get(id)!);
    for (const { st, id } of pumps) {
      const me = this.i(id).ctrl, ctx = this.ctx(me, id), on = this.covers(st, id, me);
      if (!on.length) continue;
      const p = st.p === undefined ? 0 : this.amount(st.p, ctx) * (st.np ? -1 : 1), t = st.t === undefined ? 0 : this.amount(st.t, ctx) * (st.nt ? -1 : 1);
      for (const x of on) { const v = this.views.get(x)!; v.p += p; v.t += t; this.lend(v, st, id, me); }
    }
    for (const id of this.s.bf) if (this.lives(id).filter(l => l.sw).length % 2) { const v = this.views.get(id)!; [v.p, v.t] = [v.t, v.p]; }
    this.computing = false; this.dirty = false;
  }
  has(id: number, k: string) { return this.view(id).kw.has(k); }

  /** How many colors a player's commander has. */
  private shades(p: number): number { return new Set(Object.values(this.s.inst).filter(x => x.cmdr && x.owner === p).flatMap(x => this.s.defs[x.orig ?? x.def].ci)).size; }
  /** Whether a card shares a creature type with its player's commander. */
  private kin(p: number, d: CardDef): boolean { const all = Object.values(this.s.inst).filter(x => x.cmdr && x.owner === p).map(x => this.s.defs[x.orig ?? x.def]); return d.types.includes('creature') && all.some(k => k.kw.includes('changeling') || d.kw.includes('changeling') || k.subs.some(s => d.subs.includes(s))); }
  match(id: number, f: Filter, me: number, src = 0, that?: number, x?: Ctx): boolean {
    const i = this.s.inst[id]; if (!i) return false;
    const lent = (f as { lent?: { me: number; src: number } }).lent; if (lent) { me = lent.me; src = lent.src; }
    const d = this.s.defs[i.def], bf = i.zone === 'bf';
    if (f.other && id === src) return false;
    if (f.ctrl === 'you' && i.ctrl !== me) return false;
    if ((f.ctrl === 'opp' || f.ctrl === 'notyou') && i.ctrl === me) return false;
    if (f.ctrl === 'that' && that !== undefined && i.ctrl !== that) return false;
    if (f.own && (f.own === 'you') !== (i.owner === me)) return false;
    if (f.token !== undefined && i.token !== f.token) return false;
    if (f.cmdr && !i.cmdr) return false;
    if (f.tapped !== undefined && i.tapped !== f.tapped) return false;
    if (f.attacking && i.atk < 0) return false;
    if (f.atYou && i.atk !== me) return false;
    if (f.unblocked && (i.atk < 0 || i.blocked)) return false;
    if (f.blocking && !i.blk) return false;
    if (f.combat && i.atk < 0 && !i.blk) return false;
    if (f.vsSelf && !(i.blk === src || this.s.inst[src]?.blk === id)) return false;
    if (f.damaged && !i.dmg) return false;
    if (f.hurtBy && !i.hurtBy?.includes(src)) return false;
    if (f.fresh && i.born !== this.s.turn) return false;
    if (f.attacked && i.attackedOn !== this.s.turn) return false;
    if (f.down !== undefined && !!i.down !== f.down) return false;
    if (f.monstrous && !i.monstrous) return false;
    if (f.goaded && i.goad < 0) return false;
    if (f.onSelf && i.attached !== src) return false;
    if (f.onHost && (!i.attached || i.attached !== this.s.inst[src]?.attached)) return false;
    if (f.xcost && !d.mana.includes('{X}')) return false;
    if (f.small !== undefined) { const v = bf ? this.view(id) : { p: parseInt(d.power ?? '0') || 0, t: parseInt(d.tough ?? '0') || 0 }; if (v.p > f.small && v.t > f.small) return false; }
    if (f.named && d.name !== f.named && !(f.named === '~' && this.s.inst[src] && d.name === this.def(src).name)) return false;
    if (f.notNamed && (d.name === f.notNamed || (f.notNamed === '~' && this.s.inst[src] && d.name === this.def(src).name))) return false;
    if (f.drawn && i.drew !== this.s.turn) return false;
    if (f.kin && !this.kin(i.owner, d)) return false;
    if (f.uniq && [...this.creatures(i.ctrl), ...this.P(i.ctrl).gy].some(x => x !== id && this.isType(x, 'creature') && this.def(x).name === d.name)) return false;
    if (f.enchanted !== undefined && this.gear(id, 'aura') !== f.enchanted) return false;
    if (f.equipped !== undefined && this.gear(id, 'equipment') !== f.equipped) return false;
    if (f.counter) {
      const any = Object.values(i.ctr).some(n => n > 0) || i.stun > 0;
      if (f.counter === 'gear' ? !this.gear(id, 'aura') && !this.gear(id, 'equipment') : f.counter === 'mod' ? !any && !this.gear(id, 'equipment') && !this.gear(id, 'aura', i.ctrl) : f.counter === '*' ? !any : f.counter === 'stun' ? !(i.stun > 0) : !(i.ctr[f.counter] > 0)) return false;
    }
    if (f.noCounter && (f.noCounter === '*' ? Object.values(i.ctr).some(n => n > 0) : (i.ctr[f.noCounter] ?? 0) > 0)) return false;
    if (f.text && !hasWord(d, f.text)) return false;
    if (f.cmc && !cmp(d.cmc, f.cmc)) return false;
    if (f.pow || f.tou || f.vs) {
      const v = bf ? this.view(id) : { p: parseInt(d.power ?? '0') || 0, t: parseInt(d.tough ?? '0') || 0 };
      if (f.pow && !cmp(v.p, f.pow)) return false;
      if (f.tou && !cmp(v.t, f.tou)) return false;
      if (f.vs) { const c = x ?? { ...this.ctx(me, src), that, it: [this.ref(id)] }; for (const q of f.vs) if (!cmp(q.s === 'cmc' ? d.cmc : q.s === 'power' ? v.p : v.t, [q.op, this.amount(q.n, c)])) return false; }
    }
    const w = this.what(id);
    if (f.kw && !this.wears(w, f.kw)) return false;
    if (f.kwAny && !f.kwAny.some(k => this.wears(w, k))) return false;
    if (f.noKw && this.wears(w, f.noKw)) return false;
    if (f.notChosen) { const c = this.s.inst[src]?.chosen; if (f.notChosen === 'type' ? !!c?.type && (w.subs.includes(c.type) || !!w.all) : !!c?.color && w.colors.includes(c.color)) return false; }
    if (f.chosen) { const c = this.s.inst[src]?.chosen; if (f.chosen === 'type' ? !c?.type || !(w.subs.includes(c.type) || (w.all || w.kw.has('changeling'))) : !c?.color || !w.colors.includes(c.color)) return false; }
    return f.any.some(a => {
      if (a.types && !a.types.every(t => w.types.includes(t))) return false;
      if (a.subs && !a.subs.every(t => w.subs.includes(t) || ((w.all || w.kw.has('changeling')) && !LANDTYPES.has(t)))) return false;
      if (a.supers && !a.supers.every(t => w.supers.includes(t))) return false;
      if (a.colors && !a.colors.some(c => w.colors.includes(c))) return false;
      if (a.colorless && w.colors.length) return false;
      if (a.multi && w.colors.length < 2) return false;
      if (a.mono && w.colors.length !== 1) return false;
      if (a.not?.some(n => (n === 'token' ? i.token : n === 'commander' ? i.cmdr : n === 'colorless' ? !w.colors.length : n === 'multicolored' ? w.colors.length > 1 : w.types.includes(n) || w.supers.includes(n) || w.subs.includes(n) || (!!COLN[n] && w.colors.includes(COLN[n] as Color))))) return false;
      return true;
    });
  }
  private wears(w: { kw: { has(k: string): boolean } }, k: string) { return w.kw.has(k) || ((k === 'toxic' || k === 'ward') && w.kw instanceof Set && [...w.kw as Set<string>].some(q => q.startsWith(k + ':'))); }
  /** Whether an Aura or Equipment is on this. */
  private gear(id: number, sub: string, by?: number) { return this.s.bf.some(x => this.i(x).attached === id && (by === undefined || this.i(x).ctrl === by) && (this.def(x).subs.includes(sub) || (sub === 'aura' && !!this.i(x).best))); }

  ctx(me: number, src: number): Ctx { return { me, src, x: 0, tg: [], it: [], amt: 0 }; }
  /** The cards a count or choice looks through. */
  pile(z: Zoned | undefined, c: Ctx): number[] {
    const me = this.P(c.me), gone = (l: number[]) => l.filter(x => !this.i(x).token);
    switch (z) {
      case undefined: case 'bf': return this.s.bf;
      case 'gy': return gone(me.gy); case 'hand': return me.hand; case 'exile': return me.exile; case 'cmd': return me.cmd;
      case 'opgy': return gone(this.s.players.filter(p => (c.that !== undefined && c.that !== c.me ? p.id === c.that : p.id !== c.me)).flatMap(p => p.gy));
      case 'allgy': return gone(this.s.players.flatMap(p => p.gy));
      case 'linked': return (this.s.inst[c.src]?.link ?? []).filter(x => this.s.inst[x]?.zone === 'exile');
      case 'set': return (c.set ?? []).filter(x => !!this.s.inst[x]);
      case 'cmdr': return [...me.cmd, ...this.s.bf.filter(x => this.i(x).cmdr && this.i(x).owner === c.me)];
      case 'it': return c.it.flatMap(r => ('o' in r && this.s.inst[r.o] ? [r.o] : []));
    }
  }

  amount(a: Amount, c: Ctx): number {
    if (typeof a === 'number') return a;
    const sum = (w: Who, f: (p: Player) => number) => this.whos(w, c).reduce((n, p) => n + f(this.P(p)), 0);
    switch (a.k) {
      case 'X': return c.x;
      case 'that': return c.amt;
      case 'opps': return this.opps(c.me).length * a.mul;
      case 'maxpow': return Math.max(0, ...this.creatures(c.me).map(x => this.view(x).p));
      case 'devotion': if (a.c === 'H') { const h = this.s.inst[c.src]?.chosen?.color; return h ? this.amount({ k: 'devotion', c: h }, c) : 0; } return this.bf(c.me).reduce((n, x) => { const q = readCost(this.def(x).mana); return n + [...q.pips, ...(q.phy ?? [])].filter(p => [...a.c].some(x => p.includes(x))).length; }, 0);
      case 'counters': return this.sel(a.of, c, true).reduce((n, r) => { if (!('o' in r)) return n; const i = this.i(r.o), l = i?.zone !== 'bf' ? this.lki.get(r.o)?.ctr : undefined, k = l ?? i?.ctr ?? {}; return n + (a.c === '*' ? Object.values(k).reduce((q, v) => q + v, 0) + (i?.stun ?? 0) : a.c === 'stun' ? i?.stun ?? 0 : k[a.c] ?? 0); }, 0);
      case 'count': {
        if (a.zone === 'it') return c.it.filter(r => 'o' in r && this.was(r.o, a.f, c)).length * a.mul;
        const any = a.zone === 'hand' && !a.f.any[0].types && !a.f.any[0].subs && !a.f.any[0].colors && !a.f.any[0].not;
        return this.pile(a.zone, c).filter(x => any || this.match(x, a.zone === 'bf' ? a.f : { ...a.f, ctrl: undefined }, c.me, c.src, c.that, c)).length * a.mul + (a.plus ?? 0);
      }
      case 'stat': {
        const r = this.sel(a.of, c, true)[0] ?? (a.of.k === 'it' && c.src ? { o: c.src, z: 0 } : undefined);
        if (!r || !('o' in r) || !this.s.inst[r.o]) return 0;
        return this.stat(r.o, a.s);
      }
      case 'life': return sum(a.who, p => p.life);
      case 'hand': return sum(a.who, p => p.hand.length);
      case 'lib': return sum(a.who, p => p.lib.length);
      case 'start': return this.s.start.life;
      case 'pctr': return sum(a.who, p => p.ctr?.[a.c] ?? 0);
      case 'turn': return a.s === 'diedAll' ? this.s.died : sum(a.who, p => p.t[a.s] ?? 0);
      case 'top': { const l = this.pile(a.zone, c).filter(x => this.match(x, a.f, c.me, c.src, c.that)).map(x => this.stat(x, a.s)); return !l.length ? (a.min ? 99 : 0) : a.min ? Math.min(...l) : Math.max(...l); }
      case 'total': return this.pile(a.zone, c).filter(x => this.match(x, a.f, c.me, c.src, c.that)).reduce((n, x) => n + this.stat(x, a.s), 0);
      case 'kinds': {
        const l = this.pile(a.zone, c).filter(x => this.match(x, a.zone === 'bf' ? a.f : { ...a.f, ctrl: undefined }, c.me, c.src, c.that));
        const pick = (x: number): (string | number)[] => (a.what === 'types' ? this.what(x).types : a.what === 'colors' ? this.what(x).colors : a.what === 'basics' ? this.what(x).subs.filter(s => BASICS.includes(s)) : a.what === 'names' ? [this.def(x).name] : a.what === 'power' ? [this.stat(x, 'power')] : [this.def(x).cmc]);
        return new Set(l.flatMap(pick)).size;
      }
      case 'when': return this.check(a.c, c) ? this.amount(a.a, c) : a.b === undefined ? 0 : this.amount(a.b, c);
      case 'sum': return a.list.reduce<number>((n, q) => n + this.amount(q, c), 0);
      case 'mul': return this.amount(a.a, c) * a.by;
      case 'half': { const n = this.amount(a.a, c) / 2; return a.up ? Math.ceil(n) : Math.floor(n); }
      case 'less': return Math.max(0, this.amount(a.a, c) - this.amount(a.b, c));
      case 'atmost': return Math.min(a.n, this.amount(a.a, c));
      case 'party': { const l = this.creatures(c.me), used = new Set<number>(); let n = 0; for (const s of ['cleric', 'rogue', 'warrior', 'wizard']) { const x = l.find(q => !used.has(q) && this.match(q, { any: [{ subs: [s] }] }, c.me)); if (x) { used.add(x); n++; } } return n; }
      case 'spent': { const k = c.it.find(r => 'o' in r && this.s.inst[r.o]?.zone === 'stack'); const i = this.s.inst[k && 'o' in k ? k.o : c.src]; return i?.spent?.length ?? 0; }
      case 'colorsSpent': return new Set([...(this.s.inst[c.src]?.spent ?? '')].filter(x => 'WUBRG'.includes(x))).size;
      case 'kicks': return this.s.inst[c.src]?.kicks ?? 0;
      case 'cmdcasts': return Object.values(this.P(c.me).tax).reduce((n, q) => n + q, 0);
      case 'speed': return this.P(c.me).speed ?? 0;
      case 'chosenNum': return this.s.inst[c.src]?.chosen?.num ?? 0;
    }
  }
  /** Whether something matches, judged as it was if it has left the battlefield. */
  was(id: number, f: Filter, x: Ctx): boolean {
    const i = this.s.inst[id]; if (!i) return false;
    const l = i.zone !== 'bf' && i.zone !== 'stack' ? this.lki.get(id) : undefined;
    if (!l?.v) return this.match(id, f, x.me, x.src, x.that);
    const z = i.zone, k = [i.ctrl, i.ctr, i.tapped] as const, busy = this.computing; this.views.set(id, l.v); i.zone = 'bf'; i.ctrl = l.ctrl; i.ctr = l.ctr; i.tapped = !!l.tapped; this.computing = true;
    try { return this.match(id, f, x.me, x.src, x.that); } finally { this.computing = busy; i.zone = z; [i.ctrl, i.ctr, i.tapped] = k; this.views.delete(id); }
  }
  /** A power, toughness or mana value, as it was if the thing has left. */
  stat(id: number, s: 'power' | 'toughness' | 'cmc'): number {
    if (s === 'cmc') return this.def(id).cmc;
    if ((s as string) === 'colors') return this.what(id).colors.length;
    const i = this.i(id), d = this.def(id), v = i.zone === 'bf' ? this.view(id) : this.lki.get(id) ?? { p: parseInt(d.power ?? '0') || 0, t: parseInt(d.tough ?? '0') || 0 };
    return Math.max(0, s === 'power' ? v.p : v.t);
  }
  lki = new Map<number, { p: number; t: number; ctrl: number; attached: number; ctr: Record<string, number>; v?: View; tapped?: boolean }>();

  check(c: Cond, x: Ctx): boolean {
    const on = c.it ? x.it.find(r => 'o' in r) : undefined, P = this.P(x.me), I = this.s.inst[on && 'o' in on ? on.o : x.src];
    switch (c.c) {
      case 'control': return this.s.bf.filter(i => this.match(i, c.f, x.me, x.src, x.that)).length >= c.n;
      case 'life': return c.op === '>=' ? P.life >= c.n : P.life <= c.n;
      case 'hand': return c.op === '>=' ? P.hand.length >= c.n : P.hand.length <= c.n;
      case 'attacked': return P.t.attacked > 0;
      case 'died': return this.s.died > 0;
      case 'yourTurn': return this.s.active === x.me;
      case 'notYourTurn': return this.s.active !== x.me;
      case 'gained': return P.t.gained > 0;
      case 'lostLife': return this.opps(x.me).some(o => o.t.lostLife > 0);
      case 'kicked': return (!c.it && !!x.kicked) || !!I?.kicked;
      case 'wasCast': return !!I?.wasCast;
      case 'gy': return P.gy.filter(i => this.match(i, { ...c.f, ctrl: undefined }, x.me, x.src)).length >= c.n;
      case 'cast': return P.t.cast >= c.n;
      case 'selfAttacking': return (I?.atk ?? -1) >= 0;
      case 'selfAttacked': return I?.attackedOn === this.s.turn;
      case 'hasCounter': return (I?.ctr['+1/+1'] ?? 0) > 0;
      case 'monstrous': return !!I?.monstrous;
      case 'early': return P.turns <= c.n;
      case 'fresh': return P.turns - (I?.came ?? -9) === 1;
      case 'cmp': return cmp(this.amount(c.a, x), [c.op, this.amount(c.b, x)]);
      case 'is': {
        const r = this.sel(c.o, x, true).find(r => 'o' in r); if (!r || !('o' in r) || !this.s.inst[r.o]) return false;
        return this.was(r.o, c.f, x);
      }
      case 'did': return !!x.did;
      case 'not': return !this.check(c.q, x);
      case 'every': return c.list.every(q => this.check(q, x));
      case 'some': return c.list.some(q => this.check(q, x));
      case 'way': return I?.way === c.w || !!I?.opts?.includes(c.w);
      case 'from': return !!I?.wasCast && I.from === c.z;
      case 'monarch': return c.who === 'none' ? this.s.monarch === undefined : c.who === 'you' ? this.s.monarch === x.me : this.s.monarch !== undefined && this.s.monarch !== x.me;
      case 'blessed': return !!P.blessed;
      case 'spentOf': return [...(I?.spent ?? '')].filter(q => q === c.col).length >= c.n;
      case 'main': return this.s.phase === 'main1' || this.s.phase === 'main2';
      case 'combat': return this.s.phase === 'combat';
      case 'upkeep': return this.s.step === 'upkeep';
      case 'firstCombat': return (this.s.combats ?? 0) <= 1;
      case 'zone': return I?.zone === c.z;
      case 'attachedHost': return !!I?.attached;
      case 'bigger': { const r = x.it.find(q => 'o' in q); if (!r || !('o' in r) || !I) return false; const a = this.view(r.o), b = this.view(x.src); return a.p > b.p || a.t > b.t; }
      case 'saddled': return I?.saddled === this.s.turn;
      case 'paired': return !!I?.pair;
      case 'ring': return !!I?.ringed;
      case 'enteredNow': return I?.born === this.s.turn;
      case 'poisoned': return (x.that !== undefined && x.that !== x.me ? [this.P(x.that)] : this.opps(x.me)).some(o => (o.ctr?.poison ?? 0) >= c.n);
      // Read from the opponent's side, with "that player" as you.
      case 'opp': return this.opps(x.me).some(o => this.check(c.q, { ...x, me: o.id, that: x.me }));
    }
  }

  sel(s: Sel, c: Ctx, gone = false): Ref[] {
    switch (s.k) {
      case 'target': return (c.tg[s.i] ?? []).filter(r => gone || this.ok(r));
      case 'self': return this.s.inst[c.src] ? [this.ref(c.src)] : [];
      case 'attached': { const i = this.s.inst[c.src]; if (i?.host !== undefined) return [{ p: i.host }]; const a = i?.attached || (i && i.zone !== 'bf' ? this.lki.get(c.src)?.attached : 0); return a && this.s.inst[a]?.zone === 'bf' ? [this.ref(a)] : []; }
      case 'it': return c.it.length ? c.it.filter(r => gone || this.ok(r)) : c.none ? [] : this.s.inst[c.src] ? [this.ref(c.src)] : [];
      case 'all': return this.pile(s.zone, c).filter(x => this.match(x, s.zone && s.zone !== 'bf' ? { ...s.f, ctrl: undefined } : s.f, c.me, c.src, c.that, c)).map(x => this.ref(x));
      case 'pick': return [];
      case 'set': return (c.set ?? []).filter(x => !!this.s.inst[x]).map(x => this.ref(x));
      case 'linked': return this.pile('linked', c).map(x => this.ref(x));
      case 'paired': { const p = this.s.inst[c.src]?.pair; return p ? [this.ref(p)] : []; }
      case 'both': return s.list.flatMap(q => this.sel(q, c, gone));
      case 'paid': return (c.paid ?? c.it).filter(r => gone || this.ok(r));
    }
  }
  whos(w: Who | undefined, c: Ctx): number[] {
    const live = (x: number | undefined) => (x !== undefined && !this.P(x).lost ? [x] : []);
    if (w === undefined || w === 'you') return live(c.me);
    if (w === 'opps' || w === 'others') return this.opps(c.me).map(p => p.id);
    if (w === 'all') return this.alive().map(p => p.id).sort((a, b) => Number(b === this.s.active) - Number(a === this.s.active));
    if (typeof w === 'object') { return (c.tg[w.t] ?? []).flatMap(r => ('p' in r ? live(r.p) : this.s.inst[r.o] ? live(this.i(r.o).ctrl) : [])); }
    if (w === 'active') return live(this.s.active);
    if (w === 'host') { const h = this.s.inst[c.src]?.host; return h !== undefined ? live(h) : this.s.inst[c.src]?.attached ? live(this.s.inst[this.i(c.src).attached]?.ctrl) : []; }
    if (w === 'chosen') return live(this.s.inst[c.src]?.chosen?.player);
    if (w === 'rand') { const o = this.opps(c.me); return o.length ? [o[Math.floor(this.rnd() * o.length)].id] : []; }
    if (w === 'defender') { const d = this.s.inst[c.src]?.atk ?? -1; return live(d >= 0 ? d : c.that); }
    if (w === 'ctrl' || w === 'owner') { const r = c.tg.flat().find(q => 'o' in q) ?? c.it[0] ?? c.tg.flat()[0]; return r && 'o' in r ? live(w === 'owner' ? this.s.inst[r.o]?.owner : this.s.stack.find(k => k.card === r.o)?.by ?? (this.s.inst[r.o]?.zone === 'bf' ? this.i(r.o).ctrl : this.lki.get(r.o)?.ctrl ?? this.s.inst[r.o]?.ctrl)) : r && 'p' in r ? live(r.p) : []; }
    return live(c.that ?? this.opps(c.me)[0]?.id);
  }
  /** Settles a change's numbers, so it stays put once made. */
  settle(m: Mods, c: Ctx): Live {
    const out: Live = { ...m, p: 0, t: 0, kw: [], cant: [...(m.cant ?? [])], set: m.set ? { p: m.set.p === undefined ? undefined : this.amount(m.set.p, c), t: m.set.t === undefined ? undefined : this.amount(m.set.t, c) } : undefined };
    const ch = this.s.inst[c.src]?.chosen;
    if (m.isChosen === 'color') { out.colors = ch?.color ? [ch.color] : undefined; delete out.isChosen; }
    if (m.isChosen === 'type') { out.subs = ch?.type ? [ch.type] : undefined; delete out.isChosen; }
    return out;
  }
  /** Applies a change to a permanent for as long as it should last. */
  alter(id: number, m: Live, until: Until, c: Ctx) {
    const i = this.i(id); if (!i) return;
    const into = (b: Live) => {
      b.p += m.p; b.t += m.t; b.kw.push(...m.kw); b.cant.push(...m.cant);
      if (m.set) b.set = { ...b.set, ...Object.fromEntries(Object.entries(m.set).filter(([, v]) => v !== undefined)) };
      if (m.sw) b.sw = !b.sw;
      for (const k of ['lose', 'only', 'onlySubs', 'allTypes', 'addColors', 'notType'] as const) if (m[k]) (b as unknown as Record<string, unknown>)[k] = m[k];
      if (m.colors) b.colors = m.colors;
      for (const k of ['types', 'subs', 'supers', 'loseKw', 'ab', 'noBy', 'onlyBy', 'cantBlock'] as const) if (m[k]) (b as unknown as Record<string, unknown[]>)[k] = [...((b as unknown as Record<string, unknown[]>)[k] ?? []), ...(m[k] as unknown[])];
      if (m.minBlock) b.minBlock = m.minBlock;
    };
    if (until === 'ever') into(i.forever);
    else if (until === 'next' || until === 'src' || until === 'tapped') (i.while ??= []).push({ ...m, ...(until === 'next' ? { who: c.me } : { src: c.src, tapped: until === 'tapped' || undefined }) });
    else into(i.eot);
    this.touch();
  }

  /* ---------- moving cards ---------- */
  detach(id: number) {
    const i = this.i(id), from = this.zone(i.owner, i.zone);
    const k = from.indexOf(id); if (k >= 0) from.splice(k, 1);
  }
  move(id: number, to: Zone, opt: { bottom?: boolean; ctrl?: number; tapped?: boolean; quiet?: boolean } = {}): void {
    const i = this.i(id); if (!i) return;
    const was = i.zone;
    if (to === 'gy' && !i.token) {
      if (i.eot.exile || i.forever.kw.includes('exiled') || (was === 'stack' && i.eot.kw.includes('exiled')) || i.ctr.finality > 0) to = 'exile';
      else if (was === 'bf' ? this.rules('exileinstead').some(({ st, id: g }) => (st.to === 'self' ? g === id : this.match(id, st.f!, this.i(g).ctrl, g))) : false) to = 'exile';
      else if (this.rules('graveopen').some(({ st, id: g }) => g !== id && (st.who === 'all' || this.i(g).ctrl !== i.owner))) to = 'exile';
    }
    if (was === 'bf') {
      const v = this.view(id);
      this.lki.set(id, { p: v.p, t: v.t, ctrl: i.ctrl, attached: i.attached, ctr: { ...i.ctr }, v, tapped: i.tapped });
      const ctx = { it: [{ o: id, z: i.zc + 1 }] as Ref[], that: i.ctrl };
      this.tally(i.ctrl, 'left'); this.s.left = (this.s.left ?? 0) + 1;
      if (to === 'gy') {
        if (v.types.includes('creature')) { this.s.died++; this.tally(i.ctrl, 'died'); this.emit('dies', id, ctx); }
        else this.emit('gone', id, ctx);
      }
      if (to === 'exile') this.emit('exiled', id, ctx);
      if (to !== 'bf') this.emit('leaves', id, ctx);
    }
    if (was === 'gy' && to !== 'gy') { this.tally(i.owner, 'gyleft'); this.emit('gyleft', id, { pl: i.owner }); }
    this.detach(id);
    i.zc++;
    if (was === 'bf' && i.cmdr && (to === 'gy' || to === 'exile' || to === 'lib')) { to = 'cmd'; }
    if (was === 'stack' && i.cmdr && (to === 'gy' || to === 'exile')) to = 'cmd';
    i.zone = to;
    const keep = to === 'bf' && was === 'stack';
    const cast = keep ? { kicked: i.kicked, wasCast: i.wasCast, way: i.way, from: i.from, spent: i.spent, kicks: i.kicks, opts: i.opts } : { kicked: false, wasCast: false, way: undefined, from: undefined, spent: undefined, kicks: undefined, opts: undefined };
    Object.assign(i, { tapped: !!opt.tapped, sick: true, dmg: 0, dtDmg: false, ctr: {}, eot: fresh(), forever: fresh(), while: undefined, attached: 0, atk: -1, blk: 0, blocked: false, once: 0, goad: -1, playUntil: 0, stun: 0, monstrous: false, onces: undefined, evenOnce: undefined, hurtBy: undefined, attackedOn: undefined, saddled: undefined, host: undefined, best: undefined, suspected: undefined, ringed: undefined, play: undefined, chosen: undefined, born: undefined, code: undefined, ...cast });
    if (i.pair) { const q = this.s.inst[i.pair]; if (q) q.pair = undefined; i.pair = undefined; }
    if (was === 'bf' && to !== 'bf') { if (i.orig) { i.def = i.orig; i.orig = undefined; } i.down = undefined; }
    i.ctrl = to === 'bf' ? opt.ctrl ?? i.ctrl : i.owner;
    if (i.token && to !== 'bf') i.zone = 'exile';
    else {
      const z = this.zone(i.owner, to);
      if (to === 'lib' && !opt.bottom) z.unshift(id); else z.push(id);
    }
    if (was === 'bf') {
      for (const x of this.s.bf) {
        const q = this.i(x); if (q.attached === id) q.attached = 0;
        // Whatever lasted only while this was around ends now.
        if (q.while?.some(w => w.src === id)) { for (const w of q.while) if (w.src === id && w.ctrlBack !== undefined) { q.ctrl = w.ctrlBack; q.sick = true; q.atk = -1; q.blk = 0; } q.while = q.while.filter(w => w.src !== id); }
      }
      // Letting go of something this was in control of.
      const held = this.lki.get(id)!.attached;
      if (held && this.s.inst[held]?.zone === 'bf' && this.s.defs[i.def].ab.some(a => a.k === 'static' && a.s === 'steal')) { const h = this.i(held); h.ctrl = h.owner; h.sick = true; h.atk = -1; h.blk = 0; }
      for (const l of this.s.links.filter(l => l.src === id)) for (const e of l.ids) if (this.s.inst[e]?.zone === 'exile' && !this.i(e).token) { const hand = this.i(e).from === 'hand'; if (hand) this.move(e, 'hand'); else this.enter(e, this.i(e).owner); }
      this.s.links = this.s.links.filter(l => l.src !== id);
    }
    if (to === 'gy' && !i.token && !opt.quiet) { if (!this.def(id).types.includes('instant') && !this.def(id).types.includes('sorcery')) this.tally(i.owner, 'descended'); this.emit('milled', id, { pl: i.owner, from: was, it: [this.ref(id)] }); }
    this.touch();
  }

  enter(id: number, ctrl: number, opt: { tapped?: boolean; on?: number; host?: number; x?: number; best?: boolean } = {}) {
    const from = this.i(id).zone;
    this.move(id, 'bf', { ctrl, tapped: opt.tapped });
    const i = this.i(id), c = { ...this.ctx(ctrl, id), x: opt.x ?? 0, kicked: i.kicked };
    i.born = this.s.turn; i.link = undefined; if (opt.best) i.best = true;
    if (opt.on && this.s.inst[opt.on]?.zone === 'bf') i.attached = opt.on;
    if (opt.host !== undefined) i.host = opt.host;
    this.arrive(id, c);
    i.came = this.P(ctrl).turns;
    if (i.attached && this.def(id).ab.some(a => a.k === 'static' && a.s === 'steal')) { const h = this.i(i.attached); if (h.ctrl !== ctrl) { h.ctrl = ctrl; h.sick = true; h.atk = -1; h.blk = 0; } }
    this.touch();
    const w = this.what(id);
    if (!w.types.includes('land')) this.tally(ctrl, 'entered');
    if (w.types.includes('land')) this.tally(ctrl, 'landed'); if (w.types.includes('artifact')) this.tally(ctrl, 'artin'); if (w.types.includes('creature')) this.tally(ctrl, 'crin');
    this.emit('enters', id, { it: [this.ref(id)], that: ctrl, x: opt.x, from });
    if (w.types.includes('creature') || w.kw.has('start your engines!')) { if (w.kw.has('start your engines!') && !this.P(ctrl).speed) this.P(ctrl).speed = 1; }
  }
  /** Everything a permanent does as it enters: tapped or not, and with which counters. */
  arrive(id: number, c: Ctx) {
    const i = this.i(id), ctrl = c.me;
    for (const a of this.def(id).ab) {
      if (a.k === 'note' && a.what === 'impending' && i.way === 'impending') i.ctr.time = a.n!;
      if (a.k !== 'static') continue;
      if (a.s === 'etbTapped' && (!a.cond || this.check(a.cond, c))) {
        const u = a.unless;
        if (!u) i.tapped = true;
        else if (u.reveal) i.tapped = true;
        else if (u.cond) i.tapped ||= !this.check(u.cond, c);
        else if (u.opps) i.tapped = this.opps(ctrl).length < u.opps;
        else if (u.life) i.tapped = !this.alive().some(p => p.life <= u.life!);
        else { const n = this.s.bf.filter(x => this.match(x, u.f!, ctrl, id)).length; i.tapped = u.n! < 0 ? n > -u.n! : n < u.n!; }
      }
      if (a.s === 'etbCounters' && (!a.cond || this.check(a.cond, c))) { const k = a.counter === 'sunburst' ? (this.def(id).types.includes('creature') ? '+1/+1' : 'charge') : a.counter!; const n = this.boost(id, k, this.amount(a.n!, c)); if (k === 'stun') i.stun += n; else i.ctr[k] = (i.ctr[k] ?? 0) + n; }
    }
    this.touch();
    for (const { st, id: g } of this.rules('enterwith')) if (g !== id && this.match(id, st.f!, this.i(g).ctrl, g)) this.addCtr(id, st.counter!, this.amount(st.n!, this.ctx(this.i(g).ctrl, g)), this.i(g).ctrl);
    if (this.rules('entertapped').some(({ st, id: g }) => g !== id && this.match(id, st.f!, this.i(g).ctrl, g))) i.tapped = true;
    if (this.rules('enteruntapped').some(({ st, id: g }) => this.match(id, st.f!, this.i(g).ctrl, g))) i.tapped = false;
  }

  createToken(d: CardDef, ctrl: number, opt: { tapped?: boolean; attacking?: number; on?: number } = {}): number {
    this.s.defs[d.id] ??= d;
    const id = this.make(d.id, ctrl, 'exile', true);
    this.P(ctrl).s.tokens++; this.tally(ctrl, 'tokens');
    this.P(ctrl).exile.push(id);
    this.enter(id, ctrl, { tapped: opt.tapped, on: opt.on });
    if (opt.attacking !== undefined && opt.attacking >= 0) { this.i(id).atk = opt.attacking; this.i(id).tapped = true; }
    this.emit('token', id, { pl: ctrl, it: [this.ref(id)] });
    return id;
  }
  /** How many tokens really appear, with doublers around. */
  tokens(p: number, n: number, d: CardDef): number { for (const { st } of this.rules('double', p)) if (st.what === 'token' && (!st.f || st.f.any.some(a => a.types?.every(t => d.types.includes(t))))) n *= st.mul ?? 1; return n; }
  /** How many counters really go on. */
  boost(id: number, kind: string, n: number): number { if (n <= 0 || this.view(id).cant.has('counters')) return 0; for (const { st, id: g } of this.rules('double')) if (st.what === 'counter' && (!st.counter || st.counter === kind) && this.match(id, { ...st.f!, other: undefined }, this.i(g).ctrl, g)) n = n * (st.mul ?? 1) + (st.add ?? 0); return n; }
  /** Puts counters on something, or takes them off again as opposites meet. */
  addCtr(id: number, kind: string, n: number, by = this.i(id).ctrl): number {
    const i = this.i(id); if (i.zone !== 'bf') return 0; n = this.boost(id, kind, n); if (!n) return 0;
    if (kind === 'stun') i.stun += n; else i.ctr[kind] = (i.ctr[kind] ?? 0) + n;
    this.tally(by, 'counters'); this.emit('counters', id, { amt: n, it: [this.ref(id)], kind, pl: by }); this.touch(); return n;
  }

  /* ---------- events and triggers ---------- */
  emit(e: string, id: number | null, info: Info = {}) {
    const scan = [...this.s.bf];
    if ((e === 'castself' || e === 'cycle' || e === 'discardself' || e === 'milled') && id && this.i(id).zone !== 'bf') scan.push(id);
    for (const p of this.s.players) for (const x of p.gy) if (x !== id && hearsFromGy(this.def(x))) scan.push(x);
    let twice = 0;
    if (e === 'enters' && id) {
      if (this.rules('noetb').some(({ st, id: g }) => this.match(id, st.f!, this.i(g).ctrl, g))) return;
      twice = 1;
    }
    for (const src of scan) {
      const i = this.i(src), me = i.zone === 'bf' || i.zone === 'stack' ? i.ctrl : i.owner, bf = i.zone === 'bf';
      for (const a of bf ? this.ab(src) : this.def(src).ab) {
        if (a.k !== 'trig' || (!bf && !a.gy && src !== id)) continue;
        if (!bf && e === 'milled' && !a.on.some(w => w.e === 'gone2')) continue;
        if (a.gy && bf) continue;
        if (!a.on.some(w => this.hears(w, e, src, me, id, info))) continue;
        if (a.once || a.twice) { const o = (i.onces ??= {}), k = a.text, n = o[k] ?? 0, t = Math.floor(n / 10), c = t === this.s.turn ? n % 10 : 0; if (c >= (a.twice ? 2 : 1)) continue; o[k] = this.s.turn * 10 + c + 1; }
        // "Enchanted creature's controller": what's meant by "that creature" is the one wearing this.
        const on = info.it || !a.on.some(q => 'who' in q && q.who === 'host') ? 0 : this.i(src).attached; if (on && this.s.inst[on]) info = { ...info, it: [this.ref(on)] };
        this.queue.push({ a, src, me, ctx: info });
        if (!a.first && bf) for (const { st, id: g } of this.rules('trigtwice')) if (this.i(g).ctrl === me && this.match(src, st.f!, me, g)) this.queue.push({ a, src, me, ctx: info });
        if (twice && !a.first) for (const { st, id: g } of this.rules('etbtwice')) if (this.i(g).ctrl === me && this.match(id!, st.f!, me, g)) this.queue.push({ a, src, me, ctx: info });
      }
    }
    for (const w of this.s.watch ?? []) if (w.a.on.some(q => this.hears(q, e, w.id ?? w.src, w.me, id, info))) { this.queue.push({ a: w.a, src: w.id !== undefined ? w.id : w.src, me: w.me, ctx: info }); if (w.once) w.until = 0; }
    if (this.s.watch?.some(w => !w.until)) this.s.watch = this.s.watch.filter(w => w.until);
    if (e === 'dies' && id) {
      const i = this.i(id), l = this.lki.get(id)!;
      for (const [k, c] of [['undying', '+1/+1'], ['persist', '-1/-1']] as const) if (l.v?.kw.has(k) && !(l.ctr[c] > 0) && !i.token && !i.cmdr) this.queue.push({ src: id, me: i.owner, ctx: { it: [{ o: id, z: i.zc + 1 }] }, a: { k: 'trig', on: [], text: k, targets: [], do: [{ op: 'gy', o: { k: 'self' }, dest: 'bf' }, { op: 'ctr', o: { k: 'self' }, kind: c, n: 1 }] } });
    }
  }
  private hears(w: Trig['on'][number], e: string, src: number, me: number, id: number | null, info: Info): boolean {
    const self = 'self' in w && w.self, who = (q?: string) => q === 'any' || (q === undefined || q === 'you' ? info.pl === me : info.pl !== me && info.pl !== undefined);
    if (w.e !== e && !(w.e === 'dies' && e === 'gone' && (self || ('attached' in w && w.attached) || !w.f?.any.some(a => a.types?.includes('creature'))))
      && !(w.e === 'gone2' && e === 'milled') && !(w.e === 'sacked' && e === 'sac') && !(w.e === 'surveil' && e === 'surveil')) return false;
    const it = (f?: Filter) => !f || (id !== null && this.match(id, f, me, src));
    switch (w.e) {
      case 'upkeep': case 'end': case 'combat': case 'drawstep': case 'main': case 'main2': case 'endcombat': {
        if (w.who === 'host') { const i = this.i(src), h = i.host ?? (i.attached ? this.s.inst[i.attached]?.ctrl : undefined); return h === this.s.active; }
        return w.who === 'any' || (w.who === 'you') === (this.s.active === me);
      }
      case 'cast': return who(w.who) && (!w.nth || w.nth === (w.nthOf === 'non' ? info.nthNon : w.nthOf === 'is' ? info.nthIS : info.nth)) && (!w.away || this.s.active !== me) && (!w.mineOnly || this.s.active === info.pl) && (!w.notHand || info.from !== 'hand') && (!w.hand || info.from === 'hand') && (!w.gy || info.from === 'gy') && (!w.kicked || !!info.kicked)
        && (!w.at || !!info.at?.some(x => (w.at!.notIt ? x === src : this.match(x, w.at!, me, src)))) && it({ ...w.f, ctrl: undefined });
      case 'scry': return info.pl === me; case 'surveil': return info.pl === me;
      case 'castself': case 'unblocked': case 'monstrous': return id === src;
      case 'blkc': case 'blkdc': { const r = info.it?.[0]; return id === src && (!w.bf || (!!r && 'o' in r && this.match(r.o, w.bf, me, src))); }
      case 'gone2': case 'discardself': return id === src;
      case 'cycle': return w.any ? (w.all || info.pl === me) && id !== src : id === src;
      case 'targeted': return (w.f ? it(w.f) : w.attached ? this.i(src).attached === id : id === src) && (w.by === 'any' || (w.by === 'you') === (info.pl === me)) && (!w.spell || !!info.spell);
      case 'draw': return who(w.who) && (!w.nth || w.nth === info.nth) && (!w.notFirst || !info.first);
      case 'gain': return who(w.who);
      case 'loselife': return who(w.who);
      case 'discard': return who(w.who) && it(w.f && { ...w.f, ctrl: undefined });
      case 'youattack': return (w.opp ? info.pl !== me : info.pl === me) && (info.count ?? 0) >= (w.n ?? 1) && (!w.power || this.creatures(me).reduce((n, x) => n + Math.max(0, this.view(x).p), 0) >= w.power);
      case 'sac': return who(w.who) && it(w.f);
      case 'sacked': return id === src;
      case 'counters': return (!w.kind || w.kind === info.kind) && (w.f ? it(w.f) : id === src);
      case 'milled': return (w.who !== 'you' || info.pl === me) && (w.who !== 'opp' || info.pl !== me) && (!w.away || info.from !== 'bf') && (!w.c || info.from === w.c) && it(w.f && { ...w.f, ctrl: undefined });
      case 'gyleft': return info.pl === me && it(w.f && { ...w.f, ctrl: undefined });
      case 'expend': return info.pl === me && info.nth === w.n;
      case 'pctr': return info.pl === me && w.c === info.kind;
      case 'crime': case 'ringtempts': case 'proliferated': case 'search': case 'monarch': case 'flipwin': case 'clashed': case 'speedup': case 'coin': case 'foretold': return who(w.who ?? 'you');
      case 'token': case 'landed': return who(w.who) && it(w.f && { ...w.f, ctrl: undefined });
      case 'deals': {
        if (w.combat !== undefined && w.combat !== !!info.combat) return false;
        if (w.to === 'creature' ? info.to !== undefined : w.to === 'player' ? info.to === undefined : w.to === 'opp' ? info.to === undefined || info.to === me : w.to === 'you' ? info.to !== me : false) return false;
        return self ? id === src : w.attached ? this.i(src).attached === id : it(w.f);
      }
      case 'hits': if (w.you ? info.that !== me : info.that === me && !self && !w.attached) return false; return self ? id === src : w.attached ? this.i(src).attached === id : it(w.f);
      case 'enters': if ((w.from && info.from !== w.from) || (w.untapped && this.i(id!).tapped)) return false; return self ? id === src : w.attached ? this.i(src).attached === id : it(w.f);
      case 'attacks':
        if (w.alone && !info.alone) return false;
        if (w.with && (info.count ?? 0) <= w.with) return false;
        if (w.you && info.that !== me) return false;
        if (w.saddled && this.i(id!).saddled !== this.s.turn) return false;
        if (w.while && !this.check(w.while, this.ctx(me, src))) return false;
        return self ? id === src : w.attached ? this.i(src).attached === id : it(w.f);
      default: {
        if (self) return id === src;
        if ('attached' in w && w.attached) return id !== null && this.i(src).attached === id;
        // Control is read as it was, for things that have already left.
        return id !== null && it('f' in w ? w.f : undefined);
      }
    }
  }

  async flush() {
    if (this.depth > 12) return;
    if (!this.depth) this.chain = 0;
    this.depth++;
    try {
      for (;;) {
        // Choices made as something enters come before anything else, even before it could die.
        const k = this.queue.findIndex(q => q.a.first);
        if (k < 0) { this.sba(); this.states(); this.end(); }
        if (!this.queue.length) break;
        // Some cards can set each other off without end. That has to stop somewhere.
        if (++this.chain > 500) { this.queue = []; this.log(this.s.active, 'That would go on forever, so it stops here'); break; }
        const q = k >= 0 ? this.queue.splice(k, 1)[0] : this.queue.sort((a, b) => Number(a.me !== this.s.active) - Number(b.me !== this.s.active)).shift()!;
        if (!this.s.inst[q.src] || this.P(q.me).lost) continue;
        const c: Ctx = { ...this.ctx(q.me, q.src), ...q.ctx, me: q.me, src: q.src, tg: [] };
        if (q.a.cond && !this.check(q.a.cond, c)) continue;
        const body = q.a.modes ? await this.pickModes(q.a.modes, c) : q.a;
        if (!body) continue;
        const tg = await this.aim(body, c, q.a.text, false);
        if (!tg) continue;
        c.tg = tg; c.body = body; c.that ??= this.meant(tg);
        if (!q.a.first) {
          this.log(q.me, `${this.def(q.src).name} triggers`, this.i(q.src).def);
          await this.beat('trigger', { id: q.src, by: q.me });
          this.pointed(tg, q.me, false);
          if (!(await this.answered(q.me, q.src, body, tg, c.x, q.a.text))) continue;
        }
        await this.run(body.do, c);
      }
    } finally { this.depth--; }
  }
  /** Triggers that fire when something becomes true, like having no Islands. */
  private states() {
    for (const id of this.s.bf) { if (!stateful(this.def(id))) continue; const i = this.i(id); for (const a of this.ab(id)) if (a.k === 'trig') for (const w of a.on) if (w.e === 'state') { const k = 'state:' + a.text, now = this.check(w.is, this.ctx(i.ctrl, id)); if (now && !i.onces?.[k]) { (i.onces ??= {})[k] = 1; this.queue.push({ a, src: id, me: i.ctrl, ctx: { it: [this.ref(id)] } }); } else if (!now && i.onces?.[k]) delete i.onces[k]; } }
  }
  /** Lets the player answer an opponent's ability before it happens. Says whether it still should. */
  private async answered(by: number, src: number, body: Body, tg: Ref[][], x: number, text: string): Promise<boolean> {
    const h = this.s.players.find(p => p.human);
    if (!h || h.lost || h.id === by || !this.s.inst[src]) return true;
    const item: StackItem = { id: this.s.next++, name: this.def(src).name, def: this.i(src).def, by, body, x, tg, text, src };
    this.s.stack.push(item);
    try { await this.agents[h.id].respond(this, h.id, item); } finally { this.s.stack = this.s.stack.filter(k => k !== item); }
    // With every target gone, there's nothing left for it to do.
    return !item.countered && !(body.targets.length > 0 && tg.flat().length > 0 && !tg.flat().some(r => this.ok(r)));
  }
  /** Who "that player" is when nothing else said: the player targeted, or whoever controls what was. */
  private meant(tg: Ref[][]): number | undefined { const r = tg.flat(), p = r.find(q => 'p' in q); if (p && 'p' in p) return p.p; const o = r.find(q => 'o' in q); return o && 'o' in o && this.s.inst[o.o] ? (this.i(o.o).zone === 'gy' ? this.i(o.o).owner : this.i(o.o).ctrl) : undefined; }
  /** Tells permanents they've just been targeted, and notices crimes. */
  pointed(tg: Ref[][], pl: number, spell: boolean) {
    let crime = false;
    for (const r of tg.flat()) { if ('o' in r) { if (this.s.inst[r.o]?.zone === 'bf') this.emit('targeted', r.o, { pl, spell, it: [r] }); if (this.s.inst[r.o] && (this.i(r.o).zone === 'gy' ? this.i(r.o).owner : this.i(r.o).ctrl) !== pl) crime = true; } else if (r.p !== pl) crime = true; }
    if (crime) { this.tally(pl, 'crimes'); this.emit('crime', null, { pl }); }
  }
  end() {
    const live = this.alive();
    if (!this.s.over && live.length <= 1) { this.s.over = true; this.s.winner = live[0]?.id ?? -1; this.touch(); }
    const h = this.s.players.find(p => p.human);
    if (!this.s.over && h?.lost) { this.s.over = true; this.s.winner = live[0]?.id ?? -1; this.touch(); }
    if (this.s.over) throw new GameOver();
  }

  sba() {
    for (let again = true, n = 0; again && n < 50; n++) {
      again = false;
      for (const p of this.s.players) if (!p.lost && ((p.life <= 0 && !this.rules('lifefloor', p.id).length) || (p.ctr?.poison ?? 0) >= 10 || Object.values(p.cdmg).some(d => d >= 21)) && !this.rules('cantlose', p.id).length) {
        p.lost = true; this.log(p.id, `${pname(p)} ${p.human ? 'are' : 'is'} out`); again = true;
        for (const id of [...this.s.bf]) if (this.s.inst[id].owner === p.id) { this.detach(id); this.i(id).zone = 'exile'; }
        this.dirty = true;
      }
      const legends = new Map<string, number>();
      for (const id of [...this.s.bf]) {
        const i = this.s.inst[id]; if (!i || i.zone !== 'bf') continue;
        const d = this.def(id), v = this.view(id);
        const a = i.ctr['+1/+1'] ?? 0, b = i.ctr['-1/-1'] ?? 0;
        if (a > 0 && b > 0) { const m = Math.min(a, b); i.ctr['+1/+1'] = a - m; i.ctr['-1/-1'] = b - m; this.dirty = true; }
        if (v.types.includes('creature')) {
          if (v.t <= 0) { this.move(id, 'gy'); again = true; continue; }
          if ((i.dmg >= v.t || i.dtDmg) && !v.kw.has('indestructible')) { this.kill(id); again = true; continue; }
        }
        if (i.host !== undefined ? this.P(i.host).lost : d.subs.includes('aura') && !this.hosted(id)) { this.move(id, 'gy'); again = true; continue; }
        if (i.best && !this.hosted(id)) { i.best = undefined; i.attached = 0; this.dirty = true; again = true; continue; }
        if (i.attached && d.subs.includes('equipment') && (this.s.inst[i.attached]?.zone !== 'bf' || !this.isType(i.attached, 'creature') || v.types.includes('creature') && !d.types.includes('creature'))) { i.attached = 0; this.dirty = true; }
        if (v.supers.includes('legendary') && !this.rules('legendok', i.ctrl).length) {
          const k = i.ctrl + d.name;
          if (legends.has(k)) { this.move(legends.get(k)!, 'gy'); again = true; }
          legends.set(k, id);
        }
      }
      for (const { id } of this.table.get('rule:nowin') ?? []) void id;
      for (const p of this.s.players) if (!p.lost && !p.blessed && this.bf(p.id).length >= 10 && this.bf(p.id).some(x => this.def(x).kw.includes('ascend'))) p.blessed = true;
    }
  }
  /** Whether an Aura still has something it can be on. */
  private hosted(id: number): boolean {
    const i = this.i(id), a = i.attached; if (!a || this.s.inst[a]?.zone !== 'bf') return false;
    return !this.guards(a, id) || / doesn['’]t remove/.test(this.def(id).text);
  }
  /** Whether protection keeps this source off that permanent. */
  guards(id: number, src: number): boolean {
    for (const k of this.view(id).kw) if (k.startsWith('protection from ') && this.fits(k.slice(16), src)) return true;
    return false;
  }
  private fits(w: string, src: number): boolean {
    if (!this.s.inst[src]) return false; const q = this.what(src), c = COLN[w] as Color | undefined, one = sing(w);
    return c ? q.colors.includes(c) : w === 'everything' ? true : w === 'multicolored' ? q.colors.length > 1 : w === 'monocolored' ? q.colors.length === 1 : w === 'colorless' ? !q.colors.length : q.types.includes(one) || q.subs.includes(one) || (!!q.all && !['artifact', 'creature', 'enchantment', 'instant', 'sorcery', 'land'].includes(one));
  }
  /** Destroy, honouring regeneration, umbra armor and exile-instead effects. */
  kill(id: number) {
    const i = this.i(id);
    if (i.eot.regen && !i.eot.cant.includes('regenerated')) { i.eot.regen--; i.tapped = true; i.dmg = 0; i.dtDmg = false; i.atk = -1; i.blk = 0; this.touch(); return; }
    const u = this.s.bf.find(x => this.i(x).attached === id && (this.def(x).kw.includes('umbra armor') || this.def(x).kw.includes('totem armor')));
    if (u) { i.dmg = 0; i.dtDmg = false; this.log(this.i(u).ctrl, `${this.def(u).name} is destroyed instead`, this.i(u).def); this.move(u, 'gy'); return; }
    if (i.ctr.shield > 0) { i.ctr.shield--; i.dmg = 0; i.dtDmg = false; this.touch(); return; }
    this.log(i.ctrl, `${this.def(id).name} ${i.eot.exile ? 'is exiled' : this.isType(id, 'creature') ? 'dies' : 'is destroyed'}`, i.def);
    this.move(id, 'gy');
  }
  /* ---------- targets ---------- */
  legal(r: Ref, spec: TargetSpec, me: number, src: number, x = 0): boolean {
    if ('p' in r) {
      if (spec.what !== 'player' && spec.what !== 'any') return false;
      if (this.P(r.p).lost || (spec.who === 'opp' && r.p === me) || (spec.who === 'you' && r.p !== me)) return false;
      if (r.p !== me && Math.max(this.P(r.p).guard ?? -1, this.P(r.p).safe ?? -1) >= this.s.turn) return false;
      return !(r.p !== me && this.rules('hexproof', r.p).length) && !this.rules('shroud', r.p).length;
    }
    const i = this.s.inst[r.o]; if (!i) return false;
    const c: Ctx = { ...this.ctx(me, src), x };
    if (spec.what === 'gy') {
      if (i.zone !== 'gy' || i.token || (spec.who === 'you' && i.owner !== me) || (spec.who === 'opp' && i.owner === me)) return false;
      return this.match(r.o, { ...spec.f!, ctrl: undefined }, me, src, undefined, c);
    }
    if (spec.what === 'obj' || spec.what === 'any') {
      if (i.zone !== 'bf') return false;
      if (spec.other && r.o === src) return false;
      const v = this.view(r.o);
      if (v.kw.has('shroud') || (v.kw.has('hexproof') && i.ctrl !== me)) return false;
      if (this.guards(r.o, src)) return false;
      for (const k of v.kw) if ((k.startsWith('hexproof from ') && i.ctrl !== me && this.fits(k.slice(14), src)) || (k.startsWith('protected from ') && this.fits(k.slice(15), src))) return false;
      if (spec.what === 'any') return v.types.includes('creature') || v.types.includes('planeswalker');
      return this.match(r.o, spec.f!, me, src, undefined, c);
    }
    return false;
  }
  candidates(spec: TargetSpec, me: number, src: number, x = 0): Ref[] {
    if (spec.what === 'spell') {
      const f = spec.f!, aims = f.aims;
      return this.s.stack.filter(k => k.card && k.card !== src && (f.ctrl === 'you' ? k.by === me : k.by !== me) && this.match(k.card, { ...f, ctrl: undefined, aims: undefined }, me, src, undefined, { ...this.ctx(me, src), x })
        && (!f.single || k.tg.flat().length === 1) && (!aims || k.tg.flat().some(r => (aims === 'you' ? 'p' in r && r.p === me : 'o' in r && this.match(r.o, aims, me, src))))).map(k => ({ o: k.card!, z: this.i(k.card!).zc }));
    }
    const out: Ref[] = [];
    if (spec.what === 'player' || spec.what === 'any') for (const p of this.alive()) out.push({ p: p.id });
    if (spec.what === 'obj' || spec.what === 'any') for (const id of this.s.bf) out.push(this.ref(id));
    if (spec.what === 'gy') for (const p of this.s.players) for (const id of p.gy) out.push(this.ref(id));
    return out.filter(r => this.legal(r, spec, me, src, x));
  }
  /** Is being hit by target slot `n` a good thing for that target? */
  static helps(b: Body, n: number): boolean {
    const at = (s?: Sel): boolean => (s?.k === 'both' ? s.list.some(at) : s?.k === 'target' && s.i === n), wh = (w?: Who) => typeof w === 'object' && w.t === n;
    const bad = (es: Eff[]): boolean => es.some(e => {
      if ('do' in e && Array.isArray(e.do) && bad(e.do)) return true;
      switch (e.op) {
        case 'dmg': return at(e.o) || wh(e.who);
        case 'destroy': case 'exile': case 'bounce': case 'tap': case 'stun': case 'noblock': case 'goad': case 'totop': case 'tobottom': case 'detain': case 'control': case 'exileIfDies': case 'shufflein': case 'uncombat': case 'suspect': return at(e.o);
        case 'put': return at(e.o) && e.dest !== 'bf' && e.dest !== 'hand';
        case 'pump': return at(e.o) && (!!(e.np || e.nt) || !!e.mods?.cant?.length || !!e.mods?.lose || e.kw.some(k => k === 'stays' || k === 'mustattack' || k === 'lure') || (typeof e.mods?.set?.p === 'number' && e.mods.set.p <= 1 && !e.mods.types));
        case 'prevent': return at(e.o) && !!e.by;
        case 'ctr': return at(e.o) && ['-1/-1', 'stun', '-0/-1', 'bounty'].includes(e.kind);
        case 'divide': return e.i === n && !e.ctr;
        case 'fight': return at(e.b);
        case 'life': return !!e.lose && wh(e.who);
        case 'pctr': return ['poison', 'rad'].includes(e.c) && wh(e.who);
        case 'discard': case 'mill': case 'edict': case 'exilegy': case 'seize': case 'losegame': case 'seehand': case 'nocast': case 'exiletop': return wh(e.who);
        case 'counter': return true;
        default: return false;
      }
    });
    return !bad(b.do);
  }
  async aim(b: Body, c: Ctx, text: string, cancel: boolean, by = c.me): Promise<Ref[][] | null> {
    const out: Ref[][] = [];
    for (let n = 0; n < b.targets.length; n++) {
      const spec = b.targets[n];
      let from = this.candidates(spec, c.me, c.src, c.x);
      if (spec.f?.ctrl === 'that') from = from.filter(r => 'p' in r || (c.that !== undefined ? this.i(r.o).ctrl === c.that : this.i(r.o).ctrl !== c.me));
      if (n > 0 && spec.other) from = from.filter(r => !out.flat().some(q => same(q, r)));
      if (!from.length) { if (spec.min === 0) { out.push([]); continue; } return null; }
      const good = Game.helps(b, n);
      const max = Math.min(spec.max === 9 ? c.x || (spec.min === 0 ? 0 : 1) : spec.max, from.length); if (!max) { out.push([]); continue; }
      const min = spec.max === 9 && spec.min === 9 ? max : Math.min(spec.min, max);
      const r: Ref[] | null = await this.agents[by].ask(this, by, { t: 'targets', spec: { ...spec, max, min }, from, card: this.s.inst[c.src] ? this.i(c.src).def : '', good, text, body: b, index: n, src: c.src, cancel, x: c.x });
      if (!r) return null;
      if (r.length < min) return null;
      out.push(r);
    }
    return out;
  }
  /** Picks modes. `spare` says how much extra mana could go on modes that cost more. */
  async pickModes(m: Modes, c: Ctx, afford?: (extra: string[]) => boolean): Promise<Body | null> {
    const seen = this.s.inst[c.src], tag = (i: number) => `mode:${m.unique === 'turn' ? this.s.turn : 'game'}:${m.labels[i]}`;
    const okay = m.list.map((b, i) => ({ b, i })).filter(({ b, i }) => (!m.unique || !seen?.evenOnce?.includes(tag(i))) && b.targets.every(t => t.min === 0 || this.candidates(t, c.me, c.src, c.x).length) && (!m.costs || !afford || afford([m.costs[i]])));
    if (!okay.length) return null;
    let max = m.more && this.check(m.more.cond, c) ? Math.max(m.max, m.more.max) : m.max, min = m.min;
    if (m.more && max > m.max) min = Math.min(max, okay.length);
    max = m.again ? max : Math.min(max, okay.length); min = Math.min(min, max);
    if (m.costs && afford) { let n = 1; while (n < max && afford([...okay.map(o => m.costs![o.i])].sort((a, b) => a.length - b.length).slice(0, n + 1))) n++; max = n; }
    const label = (i: number) => (m.costs ? `${m.costs[i]}: ` : '') + m.labels[i];
    let list = okay; if (m.again) list = okay.flatMap(o => Array.from({ length: max }, () => o)).sort((a, b) => a.i - b.i);
    const pick: number[] | null = okay.length === 1 && min >= 1 && !m.again ? [0] : await this.agents[c.me].ask(this, c.me, { t: 'mode', labels: list.map(o => label(o.i)), min, max, card: this.s.inst[c.src] ? this.i(c.src).def : '', list: list.map(o => o.b), src: c.src });
    if (!pick || !pick.length) return null;
    if (m.costs) this.modeCost = pick.map(k => m.costs![list[k].i]);
    if (m.unique && seen) (seen.evenOnce ??= []).push(...pick.map(k => tag(list[k].i)));
    return joinBodies(pick.sort((a, b) => a - b).map(k => list[k].b));
  }
  private modeCost: string[] = [];

  /* ---------- mana ---------- */
  /** Turns "any color your lands could make" and the like into actual colors. */
  paint(o: string, p: number, id: number, among?: Filter): string[] {
    if (o === 'F') { const from = among?.text === 'linked' ? this.i(id).link ?? [] : this.s.bf.filter(x => this.match(x, among ?? { any: [{}] }, p, id)); return [...new Set(from.flatMap(x => (this.s.inst[x] ? this.what(x).colors : [])))]; }
    if (!/[HILO]/.test(o)) return [o];
    const all = (who: (c: number) => boolean) => { const s = new Set<string>(); for (const x of this.s.bf) if (who(this.i(x).ctrl) && x !== id && this.isType(x, 'land')) for (const a of this.ab(x)) if (a.k === 'act' && a.mana && a.do[0].op === 'mana') for (const q of a.do[0].opts) if (!/[HILO]/.test(q)) [...q].forEach(k => s.add(k)); return [...s]; };
    if (o === 'I') return [...new Set([...this.P(p).cmd, ...this.s.bf.filter(x => this.i(x).cmdr && this.i(x).owner === p), ...Object.keys(this.P(p).tax).map(Number)].flatMap(x => (this.s.inst[x] ? this.def(x).ci : [])))] as string[];
    if (o === 'L') return all(c => c === p);
    if (o === 'O') return all(c => c !== p);
    const ch = this.i(id).chosen?.color; return ch ? [o.replace(/H/g, ch)] : [];
  }
  private mixes(e: Extract<Eff, { op: 'mana' }>, n: number, p: number, id: number): string[] {
    const base = [...new Set(e.opts.flatMap(o => this.paint(o, p, id, e.among)))];
    if (!e.combo || n < 2) return base.map(o => o.repeat(n));
    let out = base; for (let k = 1; k < Math.min(n, 3); k++) out = [...new Set(out.flatMap(a => base.map(b => [...a + b].sort().join(''))))];
    return n > 3 ? out.map(o => o + o[0].repeat(n - 3)) : out;
  }
  sources(p: number, opt: { convoke?: Helper; keep?: Set<number>; use?: { spell?: number; act?: number } } = {}): Source[] {
    const out: Source[] = [], extra = this.rules('moremana'), grants = this.statics('grantMana');
    for (const id of this.bf(p)) {
      if (opt.keep?.has(id)) continue;
      const i = this.i(id);
      if (i.tapped) continue;
      const v = this.view(id), creature = v.types.includes('creature');
      if (v.cant.has('activate') && !v.types.includes('land')) continue;
      const slow = creature && i.sick && !v.kw.has('haste');
      let best: Source | null = null;
      v.ab.forEach((a, n) => {
        if (a.k !== 'act' || !a.mana || !a.cost.tap || slow) return;
        if (a.cost.sac || a.cost.discard || a.cost.tapOther || a.cost.removeCtr || a.cost.energy || a.cost.exileGy || a.cost.bounce || a.cost.removeFrom || a.cost.exert || a.cost.mill || a.cost.xOf) return;
        if (a.only && !this.spendable(a.only, opt.use, id)) return;
        if (a.cond && !this.check(a.cond, this.ctx(p, id))) return;
        if (a.once && i.onces?.[a.text] === this.s.turn) return;
        const e = a.do[0]; if (e.op !== 'mana') return;
        const k = this.amount(e.n, this.ctx(p, id));
        if (k < 1) return;
        let opts = this.mixes(e, k, p, id); if (!opts.length) return;
        // "{1}, {T}: Add {W}{U}" nets one mana, so count it as that.
        if (a.cost.mana) { if (total(readCost(a.cost.mana)) !== 1 || opts[0].length < 2) return; opts = [...new Set(opts.flatMap(o => [...o]))]; }
        for (const { st, id: g } of extra) if (st.on === 'attached' ? this.i(g).attached === id : this.match(id, st.on as Filter, this.i(g).ctrl, g)) opts = st.opts ? [...new Set(opts.flatMap(o => st.opts!.flatMap(q => this.paint(q, p, g)).map(q => o + q)))] : opts.map(o => o + o[0].repeat((st.mul ?? 2) - 1));
        const hurt = a.do.length > 1 || !!a.cost.life;
        const src: Source = { id, ab: n, opts, hold: (a.cost.sacSelf ? 40 : 0) + (hurt ? 8 : 0) + (creature ? 10 : 0) + opts.length - (a.only ? 6 : 0) };
        if (!best || src.opts.length > best.opts.length || src.opts[0].length > best.opts[0].length) {
          best = best && !hurt && best.opts[0].length === src.opts[0].length ? { ...src, opts: [...new Set([...best.opts, ...src.opts])] } : best && hurt ? { ...best, opts: [...new Set([...best.opts, ...src.opts])], hold: best.hold + 1 } : src;
        } else best = { ...best, opts: [...new Set([...best.opts, ...src.opts])] };
      });
      if (!best && !slow) for (const { st, id: g } of grants) if ((!st.cond || this.check(st.cond, this.ctx(this.i(g).ctrl, g))) && this.match(id, st.on as Filter, this.i(g).ctrl, g)) best = { id, ab: -1, opts: st.opts!.flatMap(o => this.paint(o, p, g)), hold: 15 };
      // Snow mana is any mana from a snow permanent.
      if (best && v.supers.includes('snow') && (best as Source).opts[0].length === 1) best = { ...(best as Source), opts: [...(best as Source).opts, 'S'] };
      if (best) out.push(best);
      else if ((opt.convoke === 'artifact' || opt.convoke === 'both') && v.types.includes('artifact')) out.push({ id, ab: -1, opts: ['C'], hold: 55, convoke: true });
      else if (opt.convoke && opt.convoke !== 'artifact' && creature) out.push({ id, ab: -1, opts: opt.convoke !== 'both' && v.colors.length ? [...v.colors] : ['C'], hold: 60, convoke: true });
    }
    return out;
  }
  /** Whether mana with strings attached can go on this. */
  private spendable(only: NonNullable<Act['only']>, use: { spell?: number; act?: number } | undefined, src: number): boolean {
    if (!use) return false;
    if (use.spell !== undefined) return !!only.spell && this.match(use.spell, { ...only.spell, ctrl: undefined }, this.i(src).ctrl, src);
    return use.act !== undefined && !!only.act && this.match(use.act, only.act, this.i(src).ctrl, src);
  }
  /** How much mana this player could make right now. */
  ready(p: number) { return this.sources(p).reduce((n, s) => n + s.opts[0].length, 0) + Object.values(this.P(p).mana).reduce((a, b) => a + b, 0); }

  price(p: number, id: number, opt: { x?: number; kick?: boolean; flash?: string; way?: string } = {}): Need {
    const d = this.def(id), P = this.P(p), i = this.i(id);
    const need = readCost(opt.flash ?? d.mana);
    need.generic += need.x * (opt.x ?? 0);
    if (opt.kick) { const k = d.ab.find(a => a.k === 'kicker'); if (k && k.k === 'kicker') addNeed(need, k.cost); }
    let less = 0;
    const self = this.ctx(p, id);
    for (const a of d.ab) if (a.k === 'static' && a.s === 'cost' && a.on === 'self' && a.what !== 'aim' && (!a.cond || this.check(a.cond, self))) less += this.amount(a.n!, self) * (a.more ? -1 : 1);
    for (const { st, id: g } of this.statics('cost')) {
      if (st.on === 'self' || st.what === 'act') continue; const me = this.i(g).ctrl;
      if ((st.who === 'opp') === (me === p) && st.who !== 'all') continue;
      if (st.from && !st.from.includes(i.zone)) continue;
      if (st.what === 'first' || st.what === 'second') { if (this.s.active !== p && st.what === 'first') { /* counts on any turn */ } const seen = P.t.cast; if (st.f!.any.some(a => a.types || a.subs) && st.what === 'first' ? this.castBefore(p, st.f!, g) : seen !== (st.what === 'first' ? 0 : 1)) continue; }
      if (!this.match(id, { ...st.f!, ctrl: undefined }, me, g) || (st.cond && !this.check(st.cond, this.ctx(me, g)))) continue;
      less += this.amount(st.n!, this.ctx(me, g)) * (st.more ? -1 : 1);
    }
    if (d.kw.includes('undaunted')) less += this.opps(p).length;
    if (i.cmdr && i.zone === 'cmd') { if (this.s.start.twist !== 'notax') need.generic += 2 * (P.tax[id] ?? 0); less += P.discount; }
    need.generic = Math.max(0, need.generic - less);
    return need;
  }
  private castBefore(p: number, f: Filter, g: number): boolean { return this.s.log.some(l => l.n === this.s.turn && l.by === p && !!l.card && / cast/.test(l.text) && !!this.s.defs[l.card] && this.fitsDef(this.s.defs[l.card], f)) && g > 0; }
  private fitsDef(d: CardDef, f: Filter) { return f.any.some(a => (!a.types || a.types.every(t => d.types.includes(t))) && (!a.subs || a.subs.every(t => d.subs.includes(t)))); }
  /** What can be tapped to help pay for a card, besides mana. */
  private helper(d: CardDef): Helper { return d.kw.includes('convoke') ? true : d.kw.includes('improvise') ? 'artifact' : false; }
  /** Delve: trims the cost by as few graveyard cards as it takes. Returns how many to exile. */
  private delve(p: number, d: CardDef, need: Need, opt: { convoke?: Helper; use?: { spell?: number } }): number {
    let k = 0;
    if (d.kw.includes('delve')) while (need.generic > 0 && k < this.P(p).gy.length && !this.plan(p, need, opt)) { need.generic--; k++; }
    return k;
  }
  plan(p: number, need: Need, opt: { convoke?: Helper; keep?: Set<number>; use?: { spell?: number; act?: number } } = {}): (Plan & { life?: number }) | null {
    const phy = need.phy ?? [], src = this.sources(p, opt);
    // Phyrexian mana is paid with life only when there isn't enough mana.
    for (let k = 0; k <= phy.length && (!k || k * 2 < this.P(p).life); k++) { const r = solve({ pips: [...need.pips, ...phy.slice(k)], generic: need.generic, x: need.x }, this.P(p).mana, src); if (r) return { ...r, life: k * 2 }; }
    return null;
  }
  /** Pays a cost. Says what mana went into it, or null when it can't be paid. */
  async pay(p: number, need: Need, opt: { convoke?: Helper; keep?: Set<number>; use?: { spell?: number; act?: number } } = {}): Promise<string | null> {
    const plan = this.plan(p, need, opt);
    if (!plan) return null;
    const P = this.P(p), had = Object.entries(P.mana).flatMap(([c, n]) => Array(Math.max(0, n)).fill(c) as string[]), made = plan.use.flatMap(u => [...u.opt]), left = [...plan.float];
    P.mana = {};
    for (const c of plan.float) P.mana[c] = (P.mana[c] ?? 0) + 1;
    for (const { src } of plan.use) { const q = src.ab >= 0 ? this.ab(src.id)[src.ab] : undefined; if (q?.k === 'act' && q.only?.sure && opt.use?.spell) this.i(opt.use.spell).eot.cant.push('countered'); if (q?.k === 'act' && q.bonus && opt.use?.spell && this.match(opt.use.spell, { ...q.bonus.f, ctrl: undefined }, p, src.id)) { const id = opt.use.spell, a: Trig = { k: 'trig', on: [{ e: 'enters', self: true }], text: q.text, targets: [], do: q.bonus.do }; if (q.bonus.enters) (this.s.watch ??= []).push({ a, me: p, src: src.id, id, once: true, until: this.s.turn + 1 }); else this.queue.push({ a, src: src.id, me: p, ctx: {} }); } this.spendSource(src, p); }
    if (plan.life) this.loseLife(p, plan.life);
    this.touch();
    return [...had, ...made].filter(c => { const k = left.indexOf(c); if (k >= 0) { left.splice(k, 1); return false; } return true; }).join('');
  }
  private spendSource(src: Source, p: number) {
    const i = this.i(src.id);
    i.tapped = true;
    if (src.ab >= 0) {
      const a = this.ab(src.id)[src.ab] as Act;
      if (a.once) (i.onces ??= {})[a.text] = this.s.turn;
      for (const e of a.do.slice(1)) if (e.op === 'dmg' || (e.op === 'life' && e.lose)) this.loseLife(p, this.amount(e.n, this.ctx(p, src.id)));
      if (a.cost.life) this.loseLife(p, a.cost.life);
      if (a.cost.sacSelf) this.sacrifice(src.id);
      else if (a.cost.exileSelf) this.move(src.id, 'exile');
    }
    this.emit('tapped', src.id, {});
  }
  sacrifice(id: number) { const p = this.i(id).ctrl; if (this.view(id).cant.has('sacrificed')) return; this.tally(p, 'sacked'); if (this.def(id).subs.includes('food')) this.tally(p, 'food'); this.emit('sac', id, { pl: p, it: [{ o: id, z: this.i(id).zc + 1 }] }); this.move(id, 'gy'); }

  /* ---------- playing cards ---------- */
  sorceryOk(p: number) { return this.s.active === p && !this.s.stack.length && (this.s.phase === 'main1' || this.s.phase === 'main2'); }
  private tapPool(p: number, id: number, f: Filter) { return this.s.bf.filter(x => x !== id && !this.i(x).tapped && this.match(x, { ...f, tapped: undefined }, p, id)); }
  costOk(p: number, id: number, c: Cost): boolean {
    const i = this.i(id), P = this.P(p), hand = P.hand.filter(h => h !== id), gy = P.gy.filter(h => h !== id && !this.i(h).token);
    if (c.tap && (i.tapped || (this.isType(id, 'creature') && i.sick && !this.has(id, 'haste')))) return false;
    if (c.untap && (!i.tapped || (this.isType(id, 'creature') && i.sick && !this.has(id, 'haste')))) return false;
    if (c.xOf) { const { xOf: _, sac: _s, ...r } = c; void _; void _s; return this.costOk(p, id, r); }
    if (c.lifeCi && P.life <= this.shades(p)) return false;
    if (c.life && P.life <= c.life) return false;
    if (c.discard && hand.filter(h => !c.discardF || this.match(h, { ...c.discardF, ctrl: undefined }, p, id)).length < c.discard) return false;
    if (c.sac && this.s.bf.filter(x => x !== (c.sacSelf ? id : 0) && this.match(x, c.sac!, p, c.sac!.other ? id : 0)).length < (c.sacN ?? 1)) return false;
    if (c.removeCtr && (c.removeCtr.c === '*' ? Object.values(i.ctr).reduce((n, q) => n + q, 0) : i.ctr[c.removeCtr.c] ?? 0) < c.removeCtr.n) return false;
    if (c.removeFrom && this.s.bf.filter(x => this.match(x, c.removeFrom!.f, p, id)).reduce((n, x) => n + this.ctrOn(x, c.removeFrom!.c), 0) < c.removeFrom.n) return false;
    if (c.tapOther && this.tapPool(p, id, c.tapOther.f).length < c.tapOther.n) return false;
    if (c.tapPower && this.creatures(p).filter(x => x !== id && !this.i(x).tapped).reduce((n, x) => n + Math.max(0, this.view(x).p), 0) < c.tapPower) return false;
    if (c.exileGy && gy.filter(h => this.match(h, { ...c.exileGy!.f, ctrl: undefined }, p, id)).length < c.exileGy.n) return false;
    if (c.evidence && gy.reduce((n, h) => n + this.def(h).cmc, 0) < c.evidence) return false;
    if (c.exileHand && hand.filter(h => this.match(h, { ...c.exileHand!.f, ctrl: undefined }, p, id)).length < c.exileHand.n) return false;
    if (c.reveal && hand.filter(h => this.match(h, { ...c.reveal!.f, ctrl: undefined }, p, id)).length < c.reveal.n) return false;
    if (c.exilePerm && this.s.bf.filter(x => x !== id && this.match(x, c.exilePerm!.f, p, id)).length < c.exilePerm.n) return false;
    if (c.bounce && this.s.bf.filter(x => this.match(x, c.bounce!.f, p, id)).length < c.bounce.n) return false;
    if (c.energy && this.pctr(p, 'energy') < c.energy) return false;
    if (c.mill && P.lib.length < c.mill) return false;
    if (c.tapHost && (!i.attached || this.i(i.attached).tapped)) return false;
    if (c.blight && !this.creatures(p).length) return false;
    return true;
  }
  ctrOn(id: number, k: string) { const i = this.i(id); return k === '*' ? Object.values(i.ctr).reduce((n, q) => n + q, 0) : k === 'stun' ? i.stun : i.ctr[k] ?? 0; }
  /** The most X could be when X is life, sacrifices and the like. */
  private xMost(p: number, id: number, c: Cost): number {
    const P = this.P(p);
    switch (c.xOf) { case 'life': return Math.max(0, P.life - 1); case 'energy': return this.pctr(p, 'energy'); case 'sac': return this.s.bf.filter(x => this.match(x, c.sac!, p, id)).length; case 'discard': return P.hand.filter(h => h !== id).length; case 'ctr': return this.ctrOn(id, c.removeCtr!.c); case 'gy': return P.gy.filter(h => h !== id && this.match(h, { ...c.exileGy!.f, ctrl: undefined }, p, id)).length; case 'tap': return this.tapPool(p, id, c.tapOther!.f).length; default: return 0; }
  }
  /** Asks for X and turns the cost into an ordinary one. */
  private async settleX(p: number, id: number, k: Cost, c: Ctx): Promise<Cost | null> {
    if (!k.xOf) return k; const max = this.xMost(p, id, k), x: number | null = !max ? 0 : this.P(p).human ? await this.agents[p].ask(this, p, { t: 'x', max, card: this.i(id).def, id, title: { life: 'How much life?', energy: 'How much energy?', sac: 'Sacrifice how many?', discard: 'Discard how many?', ctr: 'Remove how many counters?', gy: 'Exile how many?', tap: 'Tap how many?' }[k.xOf] }) : k.xOf === 'life' ? Math.min(max, Math.max(1, Math.floor(this.P(p).life / 4))) : k.xOf === 'sac' || k.xOf === 'discard' ? Math.min(max, 2) : max;
    if (x === null) return null; c.x = x; const { xOf, ...r } = k;
    return xOf === 'life' ? { ...r, life: x || undefined } : xOf === 'energy' ? { ...r, energy: x || undefined } : xOf === 'sac' ? (x ? { ...r, sacN: x } : { ...r, sac: undefined }) : xOf === 'discard' ? { ...r, discard: x || undefined } : xOf === 'ctr' ? { ...r, removeCtr: x ? { c: r.removeCtr!.c, n: x } : undefined } : xOf === 'gy' ? { ...r, exileGy: x ? { f: r.exileGy!.f, n: x } : undefined } : { ...r, tapOther: x ? { f: r.tapOther!.f, n: x } : undefined };
  }
  /** Pays everything about a cost that isn't mana. */
  async payExtras(p: number, id: number, c: Cost, card: string): Promise<{ ok: boolean; it?: Ref[]; amt?: number }> {
    const P = this.P(p); let it: Ref[] | undefined, amt = 0;
    const pick = async (from: number[], n: number, why: 'sacrifice' | 'discard' | 'exile' | 'tap' | 'return' | 'choose'): Promise<number[] | null> => { if (from.length < n) return null; const l: number[] = from.length === n && why !== 'sacrifice' && why !== 'return' ? from : await this.agents[p].ask(this, p, { t: 'pick', from, min: n, max: n, why, card, good: false }) ?? []; return l.length < n ? null : l; };
    const gone = (x: number): Ref => ({ o: x, z: this.i(x).zc + 1 });
    if (c.sac) { const l = await pick(this.s.bf.filter(x => (x !== id || !c.sacSelf) && this.match(x, c.sac!, p, c.sac!.other ? id : 0)), c.sacN ?? 1, 'sacrifice'); if (!l) return { ok: false }; it = l.map(gone); amt = l.length; for (const x of l) this.sacrifice(x); }
    if (c.bounce) { const l = await pick(this.s.bf.filter(x => this.match(x, c.bounce!.f, p, id)), c.bounce.n, 'return'); if (!l) return { ok: false }; this.freed = this.i(l[0]).atk; it ??= l.map(gone); for (const x of l) this.move(x, 'hand'); }
    if (c.exilePerm) { const l = await pick(this.s.bf.filter(x => x !== id && this.match(x, c.exilePerm!.f, p, id)), c.exilePerm.n, 'exile'); if (!l) return { ok: false }; it = l.map(gone); for (const x of l) this.move(x, 'exile'); }
    if (c.exileGy) { const l = await pick(P.gy.filter(h => h !== id && !this.i(h).token && this.match(h, { ...c.exileGy!.f, ctrl: undefined }, p, id)), c.exileGy.n, 'exile'); if (!l) return { ok: false }; it ??= l.map(gone); for (const x of l) this.move(x, 'exile'); }
    if (c.evidence) { let n = 0; for (const x of [...P.gy].filter(h => h !== id).sort((a, b) => this.def(b).cmc - this.def(a).cmc)) { if (n >= c.evidence) break; n += this.def(x).cmc; if (this.def(x).cmc) this.move(x, 'exile'); } }
    if (c.exileHand) { const l = await pick(P.hand.filter(h => h !== id && this.match(h, { ...c.exileHand!.f, ctrl: undefined }, p, id)), c.exileHand.n, 'exile'); if (!l) return { ok: false }; for (const x of l) this.move(x, 'exile'); }
    if (c.discardAll) { amt = P.hand.filter(h => h !== id).length; for (const x of [...P.hand].filter(h => h !== id)) this.discard(p, x); }
    if (c.discard) {
      const from = P.hand.filter(h => h !== id && (!c.discardF || this.match(h, { ...c.discardF, ctrl: undefined }, p, id)));
      const xs = c.discardRand ? this.shuffle([...from]).slice(0, c.discard) : await pick(from, c.discard, 'discard'); if (!xs || xs.length < c.discard) return { ok: false };
      it ??= xs.map(gone); amt ||= xs.length; for (const x of xs) this.discard(p, x);
    }
    if (c.tapOther) { const from = this.tapPool(p, id, c.tapOther.f), l = from.length === c.tapOther.n || !P.human ? [...from].sort((a, b) => this.view(a).p - this.view(b).p).slice(0, c.tapOther.n) : await pick(from, c.tapOther.n, 'tap'); if (!l) return { ok: false }; it ??= l.map(x => this.ref(x)); for (const x of l) { this.i(x).tapped = true; this.emit('tapped', x, {}); } }
    if (c.tapPower) { let need = c.tapPower; for (const x of this.creatures(p).filter(x => x !== id && !this.i(x).tapped).sort((a, b) => this.view(a).p - this.view(b).p)) { if (need <= 0) break; if (this.view(x).p < 1) continue; this.i(x).tapped = true; need -= this.view(x).p; } }
    if (c.tapHost) { const h = this.i(id).attached; if (h) { this.i(h).tapped = true; this.emit('tapped', h, {}); } }
    if (c.life || c.lifeCi) this.loseLife(p, (c.life ?? 0) + (c.lifeCi ? this.shades(p) : 0));
    if (c.energy) this.addPctr(p, 'energy', -c.energy);
    if (c.mill) for (let k = 0; k < c.mill && P.lib.length; k++) this.move(P.lib[0], 'gy');
    if (c.blight) { const l = await pick(this.creatures(p), 1, 'choose'); if (!l) return { ok: false }; this.addCtr(l[0], '-1/-1', c.blight); }
    if (c.tap) { this.i(id).tapped = true; this.emit('tapped', id, {}); }
    if (c.untap) this.untap(id);
    if (c.exert) this.i(id).stun++;
    if (c.addCtr) this.addCtr(id, c.addCtr, 1);
    if (c.removeCtr) { let n = c.removeCtr.n; const q = this.i(id).ctr; amt ||= n; for (const k of c.removeCtr.c === '*' ? Object.keys(q) : [c.removeCtr.c]) { const t = Math.min(n, q[k] ?? 0); q[k] -= t; n -= t; } }
    if (c.removeFrom) { let n = c.removeFrom.n; amt ||= n; for (const x of this.s.bf.filter(x => this.match(x, c.removeFrom!.f, p, id)).sort((a, b) => this.ctrOn(b, c.removeFrom!.c) - this.ctrOn(a, c.removeFrom!.c))) { const q = this.i(x).ctr; for (const k of c.removeFrom.c === '*' ? Object.keys(q) : [c.removeFrom.c]) { const t = Math.min(n, q[k] ?? 0); if (t > 0) { q[k] -= t; n -= t; } } if (!n) break; } }
    if (c.sacSelf) this.sacrifice(id);
    if (c.bounceSelf) this.move(id, 'hand');
    if (c.discardSelf) this.discard(p, id);
    if (c.exileSelfGy || c.exileSelf || c.exileSelfHand) { this.move(id, 'exile'); if (c.exileSelf) it ??= [this.ref(id)]; }
    this.touch();
    return { ok: true, it, amt };
  }
  /** Who the creature returned for ninjutsu was attacking. */
  freed = -1;
  addPctr(p: number, k: string, n: number) { const c = (this.P(p).ctr ??= {}); c[k] = Math.max(0, (c[k] ?? 0) + n); if (n > 0) this.emit('pctr', null, { pl: p, kind: k, amt: n }); this.touch(); }

  /** Every way this card could be cast from where it is. */
  ways(p: number, id: number, opt: { free?: boolean } = {}): Way[] {
    const i = this.i(id), d = this.def(id), z = i.zone, out: Way[] = [], c = this.ctx(p, id);
    const alts = d.ab.filter((a): a is Alt => a.k === 'alt');
    const add = (a: Alt) => { if (a.way === 'mayhem' ? !(this.P(p).t.discarded && i.evenOnce?.includes('t' + this.s.turn)) : a.cond && !this.check(a.cond, c)) return; out.push({ way: a.way, label: a.label, mana: a.printed ? d.mana + (a.cost ?? '') : a.cost, extra: a.extra, ab: a }); };
    const plain = (x: Partial<Way> = {}): Way => ({ way: '', label: d.mana ? `Cast for ${d.mana}` : 'Cast', mana: d.mana, ...x });
    if (z === 'hand' || z === 'cmd') {
      if (d.mana || d.types.includes('land') || opt.free || d.cmc) out.push(plain()); if (z === 'hand' || i.cmdr) for (const a of alts) if (a.from === 'hand' && a.way !== 'miracle') add(a);
      if (d.ab.some(a => a.k === 'note' && ['morph', 'megamorph', 'disguise'].includes(a.what))) out.push({ way: 'down', label: 'Face down for {3}', mana: '{3}' });
    }
    if (out.length && z === 'hand') { const f = d.ab.find(a => a.k === 'note' && a.what.startsWith('flashfor:')); if (f && f.k === 'note' && !this.sorceryOk(p)) out.push(plain({ way: 'flash', label: `At instant speed for ${d.mana}${f.what.slice(9)}`, mana: d.mana + f.what.slice(9) })); }
    if (z === 'gy' && i.owner === p) {
      for (const a of alts) if (a.from === 'gy') add(a);
      if (i.eot.kw.includes('flashback') && !out.length) out.push({ way: 'flashback', label: `Flashback ${d.mana}`, mana: d.mana });
      const from = this.rules('playgy', p).find(({ st, id: g }) => this.match(id, { ...st.f!, ctrl: undefined }, p, g) && !(st.n && this.i(g).onces?.playgy === this.s.turn)); if (from) out.push(plain(from.st.extra ? { extra: from.st.extra, label: `Cast for ${d.mana || '{0}'} and more` } : {}));
    } else if (z === 'exile') {
      const y = i.play; if (y && y.who === p && this.s.turn >= (y.after ?? 0) && this.s.turn <= y.until) { const a = alts.find(a => a.way === y.way); out.push(plain({ way: y.way ?? '', mana: y.cost ?? d.mana, free: y.free, any: y.any, ab: a })); }
      else if (i.playUntil >= this.s.turn && i.owner === p) out.push(plain());
      else if (i.owner === p) for (const a of alts) if (a.from === 'exile' && a.way === 'again') add(a);
    } else if (z === 'lib' && i.owner === p && this.P(p).lib[0] === id && !!d) { const top = this.rules('playtop', p).filter(({ st, id: g }) => this.match(id, st.f!, p, g)).sort((a, b) => (a.st.life ?? 0) - (b.st.life ?? 0))[0]; if (top) out.push(plain(top.st.life && !d.types.includes('land') ? { mana: '{0}', extra: { life: d.cmc }, label: `Cast for ${d.cmc} life` } : {})); }
    return opt.free ? out.slice(0, 1).map(w => ({ ...w, free: true })) : out;
  }
  /** Cards outside the hand this player could play about now. */
  elsewhere(p: number): number[] { const P = this.P(p); return [...P.exile.filter(x => this.i(x).playUntil >= this.s.turn || this.i(x).play || this.def(x).ab.some(a => a.k === 'alt' && a.way === 'again')), ...this.s.players.filter(q => q.id !== p).flatMap(q => q.exile.filter(x => this.i(x).play?.who === p)), ...P.gy, ...P.lib.slice(0, 1)].filter(x => !this.i(x).token && this.ways(p, x).length > 0); }

  private quick(p: number, id: number, w?: Way): boolean {
    const d = this.def(id); if (d.types.includes('instant') || d.kw.includes('flash')) return true;
    if (w?.way === 'flash' || w?.way === 'sneak' || w?.way === 'madness' || w?.way === 'miracle') return true;
    if (this.P(p).flash === this.s.turn) return true;
    if (this.rules('flashy', p).some(({ st, id: g }) => this.match(id, { ...st.f!, ctrl: undefined }, p, g))) return true;
    return d.ab.some(a => a.k === 'only' && a.step === 'flash' && (!a.cond || this.check(a.cond, this.ctx(p, id))));
  }
  /** Why a card can't be played right now, or null when it can. */
  whyNot(p: number, id: number, opt: { free?: boolean; anytime?: boolean } = {}): string | null {
    const i = this.i(id), d = this.def(id), P = this.P(p);
    if (i.owner !== p && i.zone !== 'bf' && i.play?.who !== p) return 'Not yours';
    const ways = this.ways(p, id, opt);
    if (!ways.length) return 'Not in a zone you can play from';
    if (d.types.includes('land')) {
      if (!this.sorceryOk(p)) return 'Lands go down in your main phase';
      if (P.landsLeft < 1 && !opt.free) return 'You already played a land';
      return null;
    }
    if (P.nocast === this.s.turn || this.rules('nocast', p).some(({ st, id: g }) => !st.f || this.match(id, { ...st.f, ctrl: undefined }, p, g))) return 'You can’t cast that now';
    if (i.zone !== 'hand' && !d.types.includes('land') && this.rules('handonly', p).length) return 'Only from your hand for now';
    if (this.rules('castlimit', p).some(({ st }) => P.t.cast >= (st.n as number))) return 'No more spells this turn';
    for (const a of d.ab) if (a.k === 'only' && a.step !== 'flash' && !opt.free && ((a.cond && !this.check(a.cond, this.ctx(p, id))) || (a.step === 'attacks' && this.s.step !== 'attacks') || (a.step === 'combat' && this.s.phase !== 'combat'))) return 'Not at this point';
    let why: string | null = 'Not now';
    for (const w of ways) { why = this.whyNotWay(p, id, w, opt); if (!why) return null; }
    return why;
  }
  /** The body of a spell cast a particular way. */
  private bodyOf(d: CardDef, w: Way): { body: Body & { modes?: Modes } } {
    const spell = d.ab.find(a => a.k === 'spell'), en = d.ab.find(a => a.k === 'enchant');
    if (w.way === 'down') return { body: { targets: [], do: [] } };
    if (w.way === 'bestow') return { body: { targets: [{ what: 'obj', f: CR, min: 1, max: 1 }], do: [] } };
    if (en && en.k === 'enchant') return { body: { targets: [en.gy ? { what: 'gy', f: en.f, who: 'any', min: 1, max: 1 } : en.player ? { what: 'player', who: en.player, min: 1, max: 1 } : { what: 'obj', f: en.f, min: 1, max: 1 }], do: d.tags.includes('removal') ? [{ op: 'detain', o: { k: 'target', i: 0 } }] : [] } };
    if (!spell || spell.k !== 'spell') return { body: { targets: [], do: [] } };
    if (w.ab?.body) return { body: w.ab.body };
    if (w.way === 'overload') { const all = JSON.parse(JSON.stringify(spell.do), (_, v) => (v && v.k === 'target' ? { k: 'all', f: spell.targets[v.i].f ?? CR } : v)) as Eff[]; return { body: { targets: [], do: all } }; }
    if (w.way === 'awaken') { const n = (d.ab.find(a => a.k === 'note' && a.what === 'awaken') as { n?: number } | undefined)?.n ?? 1, k = spell.targets.length, o: Sel = { k: 'target', i: k }; return { body: { targets: [...spell.targets, { what: 'obj', f: { any: [{ types: ['land'] }], ctrl: 'you' }, min: 1, max: 1 }], do: [...spell.do, { op: 'ctr', o, kind: '+1/+1', n }, { op: 'pump', o, p: 0, t: 0, kw: ['haste'], forever: true, mods: { types: ['creature'], subs: ['elemental'], set: { p: 0, t: 0 } } }], modes: spell.modes } }; }
    return { body: spell };
  }
  private wayNeed(p: number, id: number, w: Way, x = 0): Need {
    const n = w.way === 'down' ? { ...readCost('{3}') } : this.price(p, id, { flash: w.mana, x });
    if (w.free) { n.pips = []; n.phy = []; n.generic = 0; }
    if (w.any) { n.generic += n.pips.length + (n.phy?.length ?? 0); n.pips = []; n.phy = []; }
    if (w.way === 'emerge') { const best = Math.max(0, ...this.creatures(p).map(q => this.def(q).cmc)); n.generic = Math.max(0, n.generic - best); }
    if (w.way === 'harmonize') { const best = Math.max(0, ...this.creatures(p).filter(q => !this.i(q).tapped).map(q => this.view(q).p)); n.generic = Math.max(0, n.generic - best); }
    return n;
  }
  private whyNotWay(p: number, id: number, w: Way, opt: { free?: boolean; anytime?: boolean }): string | null {
    const d = this.def(id), i = this.i(id);
    if (w.ab?.step === 'blocks' && this.s.step !== 'blocks') return 'After blockers are chosen';
    if (!opt.anytime && !this.quick(p, id, w) && !this.sorceryOk(p)) return 'Wait for your main phase';
    if (w.way === 'plot' && !this.sorceryOk(p)) return 'Wait for your main phase';
    const { body } = this.bodyOf(d, w), okT = (b: Body) => b.targets.every(t => t.min === 0 || this.candidates(t, p, id, 9).length > 0);
    if (!okT(body)) return d.subs.includes('aura') ? 'Nothing to enchant' : 'No legal target';
    if (body.modes && body.modes.list.filter(okT).length < Math.max(1, body.modes.again ? 1 : body.modes.min)) return 'No legal target';
    if (w.extra && !this.costOk(p, id, w.extra)) return 'Can’t pay the extra cost';
    for (const a of d.ab) if (a.k === 'addcost' && !opt.free && w.way !== 'down') { if (!this.costOk(p, id, a.cost) && !(a.or && this.costOk(p, id, a.or))) return 'Can’t pay the extra cost'; }
    if (!opt.free) {
      const need = this.wayNeed(p, id, w), o = { convoke: this.helper(d), use: { spell: id } };
      if (w.way !== 'down') for (const a of d.ab) if (a.k === 'addcost' && a.cost.mana && !a.or) addNeed(need, a.cost.mana);
      if (body.modes?.costs) addNeed(need, [...body.modes.costs].sort((a, b) => a.length - b.length)[0]);
      if (i.zone === 'cmd' && w.way !== '' && this.s.start.twist !== 'notax') { /* tax is already in price */ }
      this.delve(p, d, need, o);
      if (!this.plan(p, need, o)) { const short = total(need) - this.ready(p); return short > 0 ? `Needs ${short} more mana` : 'Missing a color of mana'; }
    }
    return null;
  }

  async playLand(p: number, id: number, free = false) {
    if (!free) this.P(p).landsLeft--;
    this.log(p, `${pname(this.P(p))} play${this.P(p).human ? '' : 's'} ${this.def(id).name}`, this.i(id).def);
    this.emit('landed', id, { pl: p, it: [this.ref(id)] });
    this.enter(id, p);
    await this.beat('land', { id, by: p });
    await this.flush();
  }

  async cast(p: number, id: number, opt: { free?: boolean; anytime?: boolean; aim?: Ref; way?: string } = {}): Promise<boolean> {
    if (this.whyNot(p, id, opt)) return false;
    const i = this.i(id), P = this.P(p), agent = this.agents[p];
    if (this.def(id).types.includes('land')) { await this.playLand(p, id, opt.free); return true; }
    // Choosing how to cast it only comes up when there's more than one way that works.
    const ways = this.ways(p, id, opt).filter(w => !this.whyNotWay(p, id, w, opt));
    let w = opt.way !== undefined ? ways.find(q => q.way === opt.way) : ways[0];
    if (opt.way === undefined && ways.length > 1) { const k: number[] | null = await agent.ask(this, p, { t: 'mode', labels: ways.map(q => q.label), min: 1, max: 1, card: i.def, list: [], src: id, ways, title: 'How do you want to cast it?' }); if (!k?.length) return false; w = ways[k[0]]; }
    if (!w) return false;
    const real = i.def, d = this.def(id), down = w.way === 'down';
    const convoke = this.helper(d), use = { spell: id }, pay = { convoke, use };
    const c = this.ctx(p, id);
    // X, extras, modes and targets are all settled before anything is spent.
    if (!down && readCost(w.mana || '').x) {
      let max = 0;
      while (max < 30 && this.plan(p, this.wayNeed(p, id, w, max + 1), pay)) max++;
      if (opt.free || w.free) max = 0;
      else { const x = await agent.ask(this, p, { t: 'x', max, card: i.def, id }); if (x === null) return false; c.x = x; }
    }
    const adds: Cost[] = []; if (!opt.free && !down) for (const a of d.ab) if (a.k === 'addcost') { if (a.or && this.costOk(p, id, a.or) && this.costOk(p, id, a.cost) && (!a.or.mana || this.plan(p, addNeed(this.wayNeed(p, id, w, c.x), a.or.mana), pay))) { const k: number[] | null = await agent.ask(this, p, { t: 'mode', labels: [costText(a.cost), costText(a.or)], min: 1, max: 1, card: i.def, list: [], src: id }); if (!k?.length) return false; adds.push(k[0] ? a.or : a.cost); } else adds.push(a.or && !this.costOk(p, id, a.cost) ? a.or : a.cost); }
    if (w.extra) adds.push(w.extra);
    for (let k = 0; k < adds.length; k++) if (adds[k].xOf) { const q = await this.settleX(p, id, adds[k], c); if (!q) return false; adds[k] = q; }
    const need = this.wayNeed(p, id, w, c.x); for (const a of adds) if (a.mana) addNeed(need, a.mana);
    const can = (more: string[]) => { const n: Need = { ...need, pips: [...need.pips], phy: [...(need.phy ?? [])] }; more.forEach(m => addNeed(n, m)); return !!this.plan(p, n, pay); };
    // Kicker and its relatives, whenever they can be afforded.
    let kicked = false, kicks = 0, back = false; const opts: string[] = [], extras: Cost[] = [];
    if (!down) for (const a of d.ab) if (a.k === 'kicker') {
      if (opt.free && a.cost) continue;
      if (a.cost && !can([a.cost])) continue; if (a.extra && !this.costOk(p, id, a.extra)) continue;
      if ((a.extra || a.way === 'gift') && !(await agent.ask(this, p, { t: 'yes', text: a.way === 'gift' ? 'Promise a gift?' : a.way === 'casualty' ? 'Sacrifice a creature to copy this?' : `${costText(a.extra!)}?`, card: i.def, body: { targets: [], do: a.extra?.sac ? [{ op: 'may', do: [{ op: 'draw', n: 1, who: 'you' }], cost: a.extra }] : [] } }))) continue;
      let n = 1; if (a.multi) while (n < 20 && can(Array(n + 1).fill(a.cost))) n++;
      if (a.multi && P.human && n > 1) { const q: number | null = await agent.ask(this, p, { t: 'x', max: n, card: i.def, id, title: 'How many times?' }); n = q ?? 0; if (!n) continue; }
      for (let k = 0; k < n; k++) if (a.cost) addNeed(need, a.cost);
      if (a.extra) extras.push(a.extra); if (a.back) back = true;
      if (!['offspring', 'squad', 'replicate', 'buyback'].includes(a.way ?? '')) kicked = true;
      kicks += n; opts.push(a.way ?? 'kicker');
    }
    c.kicked = kicked; i.kicked = kicked; i.opts = opts; i.kicks = kicks; i.way = w.way || undefined;
    const undo = () => { i.kicked = false; i.opts = undefined; i.kicks = undefined; i.way = undefined; return false; };
    const got = this.bodyOf(d, w).body; let body: Body = got;
    if (got.modes) {
      const m = { ...got.modes }, ent = d.ab.find(a => a.k === 'note' && a.what.startsWith('entwine:')), esc = d.ab.find(a => a.k === 'note' && a.what.startsWith('escalate:'));
      const more = (a?: Ability) => (a && a.k === 'note' ? a.what.split(':')[1] : '');
      if (ent && can([more(ent)])) { m.min = m.max = m.list.length; addNeed(need, more(ent)); }
      if (esc) { let n = 0; while (n < m.list.length - 1 && can(Array(n + 1).fill(more(esc)))) n++; m.max = 1 + n; }
      this.modeCost = [];
      const q = await this.pickModes(m, c, can); if (!q) return undo();
      this.modeCost.forEach(x => addNeed(need, x)); if (esc) for (let k = 1; k < q.do.length && k < m.max; k++) addNeed(need, more(esc));
      body = joinBodies([{ targets: got.targets, do: got.do }, q]);
    }
    const strive = d.ab.find(a => a.k === 'note' && a.what.startsWith('strive:')), each = strive && strive.k === 'note' ? strive.what.slice(7) : '';
    if (each && body.targets.length) { let n = 0; while (n < 6 && can(Array(n + 1).fill(each))) n++; body = { ...body, targets: body.targets.map((t, k) => (k ? t : { ...t, max: Math.min(t.max, 1 + n) })) }; }
    let tg: Ref[][] | null;
    if (opt.aim && body.targets.length && this.candidates(body.targets[0], p, id, c.x).some(r => same(r, opt.aim!))) {
      const restB: Body = { targets: body.targets.slice(1), do: body.do };
      const more = restB.targets.length ? await this.aim(restB, c, d.text, true) : [];
      tg = more && [[opt.aim], ...more];
    } else tg = await this.aim(body, c, d.text, true);
    if (!tg) return undo();
    if (each) for (let k = 1; k < tg.flat().length; k++) addNeed(need, each);
    // Things that care what a spell is aimed at.
    let taxes = 0, warded = false;
    for (const a of d.ab) if (a.k === 'static' && a.s === 'cost' && a.on === 'self' && a.what === 'aim' && tg.flat().some(r => 'o' in r && this.match(r.o, a.acts!, p, id))) need.generic = Math.max(0, need.generic - this.amount(a.n!, c) * (a.more ? -1 : 1));
    for (const { st, id: g } of this.rules('targettax')) if (this.i(g).ctrl !== p && tg.flat().some(r => 'o' in r && (st.to === 'self' ? r.o === g : this.match(r.o, st.f!, this.i(g).ctrl, g)))) taxes += st.n as number;
    need.generic += taxes;
    // Ward is paid automatically when there's mana for it.
    const dug = opt.free ? 0 : this.delve(p, d, need, pay);
    if (!opt.free) {
      let q = 0;
      for (const r of tg.flat()) if ('o' in r && this.i(r.o).zone === 'bf' && this.i(r.o).ctrl !== p) q += this.wardOf(r.o);
      if (q) { if (this.plan(p, { ...need, generic: need.generic + q }, pay)) need.generic += q; else warded = true; }
      if (!this.plan(p, need, pay)) return undo();
    }
    let spent = '';
    for (let k = 0; k < extras.length; k++) if (extras[k].xOf) { const q = await this.settleX(p, id, extras[k], c); if (!q) return undo(); extras[k] = q; }
    for (const a of [...adds, ...extras]) { const r = await this.payExtras(p, id, { ...a, mana: undefined }, i.def); if (!r.ok) return undo(); if (r.it) c.it = c.paid = r.it; if (r.amt) c.amt = r.amt; }
    if (w.way === 'harmonize') { const h = this.creatures(p).filter(q => !this.i(q).tapped).sort((a, b) => this.view(b).p - this.view(a).p)[0]; if (h !== undefined && this.view(h).p > 0) this.i(h).tapped = true; }
    if (!opt.free) {
      const got2 = await this.pay(p, need, pay); if (got2 === null) return undo(); spent = got2;
      // Lands and cheap cards go first.
      for (const x of [...P.gy].filter(x => x !== id).sort((a, b) => this.def(a).cmc - this.def(b).cmc).slice(0, dug)) this.move(x, 'exile');
    }
    if (i.cmdr && i.zone === 'cmd') { P.tax[id] = (P.tax[id] ?? 0) + 1; if (!P.s.cmdTurn) P.s.cmdTurn = P.turns; }
    if (i.zone === 'gy' && !w.way) { const g = this.rules('playgy', p).find(({ st, id: q }) => st.n && this.match(id, { ...st.f!, ctrl: undefined }, p, q)); if (g) (this.i(g.id).onces ??= {}).playgy = this.s.turn; }
    const from = i.zone, freed = this.freed;
    if (down) this.hide(id, d.ab.some(a => a.k === 'note' && a.what === 'disguise') ? 'cloak' : 'morph', true);
    const D = this.def(id), non = !D.types.includes('creature'), is = D.types.includes('instant') || D.types.includes('sorcery');
    this.detach(id); i.zone = 'stack'; i.ctrl = p; i.zc++; i.wasCast = true; i.from = from; i.spent = spent; i.play = undefined;
    P.t.cast++; if (non) this.tally(p, 'castNon'); if (is) this.tally(p, 'castIS'); P.s.maxCast = Math.max(P.s.maxCast, P.t.cast);
    const was = P.t.spent ?? 0; this.tally(p, 'spent', spent.length);
    const item: StackItem = { id: this.s.next++, card: id, name: D.name, def: i.def, by: p, body, x: c.x, tg };
    this.s.stack.push(item);
    this.log(p, `${pname(P)} cast${P.human ? '' : 's'} ${D.name}${c.x ? ` for X = ${c.x}` : ''}${tg.flat().length ? ` on ${tg.flat().map(r => this.nameOf(r)).join(', ')}` : ''}`, i.def);
    this.touch();
    this.emit('cast', id, { pl: p, nth: P.t.cast, nthNon: non ? P.t.castNon : 0, nthIS: is ? P.t.castIS : 0, it: [this.ref(id)], from, that: p, kicked, at: tg.flat().flatMap(r => ('o' in r ? [r.o] : [])), x: c.x });
    this.emit('castself', id, { pl: p, it: [this.ref(id)], x: c.x });
    for (let n = was + 1; n <= was + spent.length; n++) this.emit('expend', null, { pl: p, nth: n });
    this.pointed(tg, p, true);
    const before = this.s.players.reduce((n, q) => n + q.t.cast, 0) - 1;
    await this.beat('cast', { id, by: p });
    await this.flush();
    if (!warded && !(await this.settleWard(p, id, tg))) warded = true;
    if (warded) { item.countered = true; this.log(p, `Ward counters ${D.name}`); }
    if (D.kw.includes('cascade')) await this.cascade(p, D.cmc);
    if (!D.kw.includes('split second')) for (let k = 1; k < this.s.players.length; k++) {
      const q = (p + k) % this.s.players.length;
      if (!this.P(q).lost && !item.countered) await this.agents[q].respond(this, q, item);
    }
    this.s.stack = this.s.stack.filter(x => x !== item);
    if (item.countered) {
      const to = item.to ?? 'gy'; if (i.zone === 'stack') { if (down) this.show(id); this.move(id, w.ab?.exile ? 'exile' : to === 'top' || to === 'bottom' ? 'lib' : to === 'hand' ? 'hand' : to === 'exile' ? 'exile' : 'gy', { bottom: to === 'bottom' }); }
      await this.beat('countered', { id, by: p });
    } else {
      const perm = !D.types.includes('instant') && !D.types.includes('sorcery');
      if (perm) {
        // Raised by the Aura itself: the creature comes back first, then the Aura goes on it.
        if (D.ab.some(a => a.k === 'enchant' && a.gy)) { const r = tg[0]?.[0]; if (r && 'o' in r && this.ok(r) && this.i(r.o).zone === 'gy') { this.enter(r.o, p); if (this.i(r.o).zone === 'bf') r.z = this.i(r.o).zc; } }
        const aura = (D.subs.includes('aura') && !D.ab.some(a => a.k === 'enchant' && a.player)) || w.way === 'bestow', on = aura || D.subs.includes('aura') ? tg[0]?.[0] : undefined;
        if (D.subs.includes('aura') && !(on && this.ok(on))) this.move(id, 'gy');
        else {
          const bestow = w.way === 'bestow' && !!on && this.ok(on), sneak = w.way === 'sneak' && freed >= 0 && D.types.includes('creature');
          this.enter(id, p, { on: on && 'o' in on && this.ok(on) ? on.o : undefined, host: on && 'p' in on ? on.p : undefined, x: c.x, tapped: sneak, best: bestow });
          if (sneak) this.i(id).atk = freed;
          this.settleWay(p, id, w.way);
        }
        await this.beat('resolve', { id, by: p });
      } else {
        c.tg = tg; c.body = body; c.item = item; c.that ??= this.meant(tg);
        tg = c.tg = item.tg;
        const fizz = body.targets.length > 0 && tg.flat().length > 0 && !tg.flat().some(r => this.ok(r) || this.s.stack.some(k => 'o' in r && k.card === r.o));
        if (!fizz) { await this.gift(p, id, opts); await this.run(body.do, c); }
        // Storm: again for each spell that came before it this turn.
        if (D.kw.includes('storm')) for (let k = 0; k < Math.min(before, 30); k++) { c.it = []; await this.run(body.do, c); }
        if (this.i(id).zone === 'stack') {
          const rebound = D.kw.includes('rebound') && from === 'hand', code = D.ab.some(a => a.k === 'note' && a.what === 'cipher');
          this.move(id, w.ab?.exile || rebound || w.way === 'flashback' ? 'exile' : back ? 'hand' : 'gy');
          if (rebound && this.i(id).zone === 'exile') (this.s.later ??= []).push({ at: 'myupkeep', not: this.s.turn, me: p, src: id, it: [this.ref(id)], tg: [], amt: 0, x: 0, do: [{ op: 'castnow', o: { k: 'it' }, free: true }] });
          if (code && !fizz) await this.run([{ op: 'cipher' }], c);
        }
        await this.beat('resolve', { id, by: p });
      }
    }
    void real;
    this.touch();
    await this.flush();
    return true;
  }
  /** What casting a permanent a certain way does once it lands. */
  private settleWay(p: number, id: number, way: string) {
    const i = this.i(id), me: Sel = { k: 'self' }, later = (at: 'end', d: Eff[]) => (this.s.later ??= []).push({ at, not: this.s.phase === 'end' ? this.s.turn : 0, me: p, src: id, it: [this.ref(id)], tg: [], amt: 0, x: 0, do: d });
    if (way === 'evoke') this.queue.push({ src: id, me: p, ctx: { it: [this.ref(id)] }, a: { k: 'trig', on: [], text: 'Evoke', targets: [], do: [{ op: 'sac', o: me }] } });
    if (way === 'dash') { i.forever.kw.push('haste'); later('end', [{ op: 'bounce', o: { k: 'it' } }]); }
    if (way === 'blitz') { i.forever.kw.push('haste'); i.forever.ab = [...(i.forever.ab ?? []), ...parseCard('\u0001', 'Creature', 'When ~ dies, draw a card.').ab]; later('end', [{ op: 'sac', o: { k: 'it' } }]); }
    if (way === 'warp') later('end', [{ op: 'exile', o: { k: 'it' } }, { op: 'playable', until: 'ever', o: { k: 'it' } }]);
    if (way === 'escape') i.eot.kw.push();
    this.touch();
  }
  private async gift(p: number, id: number, opts: string[]) {
    if (!opts.includes('gift')) return; const n = this.def(id).ab.find(a => a.k === 'note' && a.what.startsWith('gift:')), o = this.opps(p)[0]; if (!n || n.k !== 'note' || !o) return;
    const what = n.what.slice(5); if (what === 'card') this.draw(o.id, 1); else this.createToken(tokenDef(what === 'fish' ? { name: 'Fish', p: 1, t: 1, types: ['creature'], subs: ['fish'], colors: ['U'], kw: [] } : { name: what === 'food' ? 'Food' : 'Treasure', types: ['artifact'], subs: [what], colors: [], kw: [], text: what === 'food' ? '{2}, {T}, Sacrifice ~: You gain 3 life.' : '{T}, Sacrifice ~: Add one mana of any color.' }), o.id, { tapped: what === 'fish' });
  }
  /** Turns a card face down: a plain 2/2 that knows what it really is. */
  hide(id: number, how: 'morph' | 'cloak' | 'manifest', cast = false) {
    const i = this.i(id), d = this.def(id), mine = this.P(i.owner).human, key = `down:${i.def}:${how}${mine ? ':me' : ''}`;
    if (!this.s.defs[key]) {
      const up = d.ab.find(a => a.k === 'act' && a.way === 'up') as Act | undefined, cost: Cost | null = up ? up.cost : how !== 'morph' && d.types.includes('creature') && d.mana ? { mana: d.mana } : null;
      const ab: Ability[] = cost ? [{ k: 'act', cost, targets: [], do: up?.do ?? [{ op: 'faceup', o: { k: 'self' } }], text: `${costText(cost).replace(/^Pay (?=\{)/, '')}: Turn it face up.` }] : [];
      this.s.defs[key] = { ...d, id: key, name: 'Face-down creature', mana: '', cmc: 0, type: 'Creature', types: ['creature'], subs: [], supers: [], text: mine ? `This is ${d.name}.${cost ? ` ${costText(cost).replace(/^Pay (?=\{)/, '')}: Turn it face up.` : ''}` : '', power: '2', tough: '2', colors: [], kw: how === 'cloak' ? ['ward'] : [], kwN: how === 'cloak' ? { ward: 2 } : {}, img: '', imgSmall: '', imgBig: '', uri: '', ab, left: [], tags: ['creature'] };
    }
    i.orig ??= i.def; i.def = key; i.down = how; if (!cast) this.touch();
  }
  show(id: number) { const i = this.i(id); if (!i.down) return; i.def = i.orig ?? i.def; i.orig = undefined; i.down = undefined; this.touch(); }
  /** Ward paid in something other than mana. */
  private wardCosts(id: number): Cost[] { return this.ab(id).flatMap(a => (a.k === 'note' && a.what === 'ward' && a.cost ? [a.cost] : [])); }
  /** Pays any such ward on what's being targeted, or says it wasn't. */
  private async settleWard(p: number, id: number, tg: Ref[][]): Promise<boolean> {
    for (const r of tg.flat()) if ('o' in r && this.s.inst[r.o]?.zone === 'bf' && this.i(r.o).ctrl !== p) for (const k of this.wardCosts(r.o)) { if (!this.costOk(p, id, k) || !(await this.agents[p].ask(this, p, { t: 'yes', text: `${costText(k)} for ${this.def(r.o).name}’s ward?`, card: this.i(r.o).def, body: { targets: [], do: [] } })) || !(await this.payExtras(p, id, k, this.i(r.o).def)).ok) return false; }
    return true;
  }
  wardOf(id: number): number { const v = this.view(id); if (!v.kw.has('ward') && ![...v.kw].some(k => k.startsWith('ward:'))) return 0; const n = [...v.kw].filter(k => k.startsWith('ward:')).map(k => +k.slice(5)); return (v.kw.has('ward') ? this.def(id).kwN.ward ?? 2 : 0) + n.reduce((a, b) => a + b, 0); }
  nameOf(r: Ref) { return 'p' in r ? (this.P(r.p).human ? 'you' : this.P(r.p).name) : this.s.inst[r.o] ? this.def(r.o).name : 'nothing'; }

  /** Reveals cards until one costs less, then casts it free. */
  async cascade(p: number, cmc: number, orLess = false): Promise<void> {
    const P = this.P(p), seen: number[] = [];
    while (P.lib.length) {
      const id = P.lib[0]; this.detach(id); this.i(id).zone = 'exile';
      const d = this.def(id);
      if (!d.types.includes('land') && (orLess ? d.cmc <= cmc : d.cmc < cmc) && !d.left.length) {
        P.exile.push(id); this.i(id).playUntil = this.s.turn;
        const did = await this.cast(p, id, { free: true, anytime: true });
        if (this.i(id).zone === 'exile') { if (orLess && !did) this.move(id, 'hand'); else { this.detach(id); seen.push(id); } }
        break;
      }
      seen.push(id);
    }
    for (const id of this.shuffle(seen)) { this.i(id).zone = 'lib'; P.lib.push(id); }
    this.touch();
  }

  actCost(p: number, id: number, a: Act): Need {
    const q = readCost(a.cost.mana ?? ''); let less = a.cheaper !== undefined ? this.amount(a.cheaper, this.ctx(p, id)) : 0, min = 0;
    for (const { st, id: g } of this.statics('cost')) { if (st.what !== 'act' || this.i(g).ctrl !== p && !st.more) continue; if (st.equipOnly && !a.equip) continue; if (st.acts && !this.match(id, st.acts, this.i(g).ctrl, g)) continue; if (a.mana || (st.cond && !this.check(st.cond, this.ctx(this.i(g).ctrl, g)))) continue; less += (st.n as number) * (st.more ? -1 : 1); min = Math.max(min, st.min ?? 0); }
    if (a.equip && this.rules('equip0', p).length) return readCost('');
    q.generic = Math.max(0, q.generic - less); if (min && total(q) < min) q.generic += min - total(q);
    return q;
  }
  whyNotAct(p: number, id: number, n: number): string | null {
    const i = this.i(id), a = this.ab(id)[n];
    if (!a || a.k !== 'act') return 'No such ability';
    if (a.way === 'up') return 'Only while face down';
    const from = a.from ?? 'bf';
    if (i.zone !== from || (from === 'bf' ? i.ctrl : i.owner) !== p) return 'Not available';
    if (from === 'bf' && this.view(id).cant.has('activate') && !a.mana) return 'Its abilities are locked';
    if (a.sorcery && !this.sorceryOk(p)) return 'Wait for your main phase';
    if (a.way === 'foretell' && this.s.active !== p) return 'On your turn';
    if (a.early && this.s.attackDone) return 'Only before attacking';
    if (a.step === 'blocks' && this.s.step !== 'blocks') return 'After blockers are chosen';
    if (a.step === 'upkeep' && !(this.s.step === 'upkeep' && this.s.active === p)) return 'During your upkeep';
    if (a.step === 'combat' && this.s.phase !== 'combat') return 'During combat';
    if (a.only) return 'Used by itself when you pay for something';
    if (!a.mana && from === 'bf' && this.rules('noact', p).length) return 'Its abilities are locked';
    if (a.cond && !this.check(a.cond, this.ctx(p, id))) return 'Not yet. Check what it needs';
    if (a.once && i.onces?.[a.text] === this.s.turn) return 'Once each turn';
    if (a.ever && i.evenOnce?.includes(a.text)) return 'Only once';
    if (a.crew || a.saddle) {
      if (a.crew ? i.eot.kw.includes('crewed') : i.saddled === this.s.turn) return a.crew ? 'Already crewed' : 'Already saddled';
      const pw = this.creatures(p).filter(x => x !== id && !this.i(x).tapped).reduce((s, x) => s + this.crewPower(x), 0);
      return pw >= (a.crew ?? a.saddle)! ? null : 'Not enough crew';
    }
    if (!this.costOk(p, id, a.cost)) return a.cost.tap && i.tapped ? 'Already tapped' : 'Can’t pay the cost';
    if (!a.targets.every(t => t.min === 0 || this.candidates(t, p, id, 9).length)) return 'No legal target';
    if (a.cost.mana && !this.plan(p, this.actCost(p, id, a), { keep: new Set(a.cost.tap || a.cost.sacSelf ? [id] : []), use: { act: id }, convoke: a.cost.helpers ? 'both' : undefined })) return 'Not enough mana';
    return null;
  }
  private crewPower(x: number) { const e = this.ab(x).reduce((n, a) => n + (a.k === 'static' && a.r === 'crewplus' ? a.n as number : 0), 0); return Math.max(0, this.view(x).p) + e; }
  async activate(p: number, id: number, n: number, aim?: Ref): Promise<boolean> {
    if (this.whyNotAct(p, id, n)) return false;
    const a = this.ab(id)[n] as Act, i = this.i(id), c = this.ctx(p, id);
    if (a.crew || a.saddle) {
      let need = (a.crew ?? a.saddle)!;
      for (const x of this.creatures(p).filter(x => x !== id && !this.i(x).tapped).sort((q, r) => this.view(q).p - this.view(r).p)) { if (need <= 0) break; const k = this.crewPower(x); if (k < 1) continue; this.i(x).tapped = true; need -= k; }
      if (a.crew) i.eot.kw.push('crewed'); else i.saddled = this.s.turn; this.log(p, `${this.def(id).name} is ${a.crew ? 'crewed' : 'saddled'}`, i.def); this.touch(); return true;
    }
    const keep = new Set(a.cost.tap || a.cost.sacSelf ? [id] : []), pay = { keep, use: { act: id }, convoke: a.cost.helpers ? 'both' as const : undefined };
    // A land that turns into a creature shouldn't be tapped to pay for it when something else could be.
    if (!keep.size && a.cost.mana && this.plan(p, this.actCost(p, id, a), { ...pay, keep: new Set([id]) })) keep.add(id);
    if (a.cost.mana && readCost(a.cost.mana).x) {
      let max = 0; const q = this.actCost(p, id, a);
      while (max < 30 && this.plan(p, { ...q, generic: q.generic + q.x * (max + 1) }, pay)) max++;
      const x = await this.agents[p].ask(this, p, { t: 'x', max, card: i.def, id }); if (x === null) return false;
      c.x = x;
    }
    let bill = a.cost; if (bill.xOf) { const q = await this.settleX(p, id, bill, c); if (!q) return false; bill = q; }
    if (a.way === 'unattach') { i.attached = 0; if (a.cost.mana) await this.pay(p, this.actCost(p, id, a), pay); this.touch(); return true; }
    let tg: Ref[][] | null = aim && a.targets.length === 1 && this.candidates(a.targets[0], p, id, c.x).some(r => same(r, aim)) ? [[aim]] : null;
    tg ??= await this.aim(a, c, a.text, true);
    if (!tg) return false;
    if (a.cost.mana) {
      const q = this.actCost(p, id, a); q.generic += q.x * c.x;
      if ((await this.pay(p, q, pay)) === null) return false;
    }
    if (a.once) (i.onces ??= {})[a.text] = this.s.turn; if (a.ever) (i.evenOnce ??= []).push(a.text);
    const r = await this.payExtras(p, id, bill, i.def);
    if (!r.ok) return false;
    if (r.it) c.it = c.paid = r.it; if (r.amt) c.amt = r.amt;
    if (a.cost.discardSelf && /cycling/i.test(a.text)) this.emit('cycle', id, { pl: p });
    c.tg = tg; c.body = a; c.that ??= this.meant(tg);
    this.pointed(tg, p, false);
    if (a.mana && a.cost.tap) for (const { st, id: g } of this.rules('moremana')) if (st.on === 'attached' ? this.i(g).attached === id : this.match(id, st.on as Filter, this.i(g).ctrl, g)) { const o = st.opts ? this.paint(st.opts[0], p, g)[0] : a.do[0].op === 'mana' ? this.paint(a.do[0].opts[0], p, id)[0]?.[0] : undefined; if (o) for (const k of o) this.P(p).mana[k] = (this.P(p).mana[k] ?? 0) + (st.opts ? 1 : (st.mul ?? 2) - 1); }
    if (!a.mana) {
      this.log(p, `${pname(this.P(p))} use${this.P(p).human ? '' : 's'} ${this.def(id).name}${tg.flat().length ? ` on ${tg.flat().map(x => this.nameOf(x)).join(', ')}` : ''}`, i.def);
      await this.beat('activate', { id, by: p });
    }
    let warded = false; if (!a.mana) for (const q of tg.flat()) if ('o' in q && this.s.inst[q.o]?.zone === 'bf' && this.i(q.o).ctrl !== p) { const k = this.wardOf(q.o); if (k && (await this.pay(p, { pips: [], generic: k, x: 0 })) === null) warded = true; }
    if (!a.mana && !warded && !(await this.settleWard(p, id, tg))) warded = true;
    if (warded) this.log(p, 'Ward counters the ability');
    else if (a.mana || await this.answered(p, id, a, tg, c.x, a.text)) { c.body = a; await this.run(a.do, c); }
    this.touch();
    await this.flush();
    return true;
  }

  /* ---------- effects ---------- */
  loseLife(p: number, n: number) { const P = this.P(p); if (n <= 0 || P.lost || (P.still ?? -1) >= this.s.turn) return; P.life -= n; P.t.lostLife += n; this.sped(p); this.emit('loselife', null, { pl: p, amt: n, that: p }); this.touch(); }
  /** Speed goes up once on each of your turns when an opponent loses life. */
  private sped(p: number) { const a = this.P(this.s.active); if (a.id !== p && a.speed && a.speed < 4 && a.sped !== this.s.turn) { a.speed++; a.sped = this.s.turn; } }
  gain(p: number, n: number) {
    const P = this.P(p); if (n <= 0 || P.lost || P.nogain === this.s.turn || (P.still ?? -1) >= this.s.turn || this.rules('nogain', p).length) return;
    for (const { st } of this.rules('gainmod', p)) n = n * (st.mul ?? 1) + (st.add ?? 0);
    P.life += n; P.t.gained += n; P.s.gained += n; this.emit('gain', null, { pl: p, amt: n, that: p }); this.touch();
  }
  draw(p: number, n = 1, step = false) {
    const P = this.P(p);
    for (const { st } of this.rules('drawmod', p)) if (!(st.what === 'extra' && step)) n *= st.mul ?? 1;
    for (let k = 0; k < n; k++) {
      // Dredge, when there's something in the graveyard worth having back.
      const g = P.gy.find(x => this.def(x).ab.some(a => a.k === 'note' && a.what === 'dredge' && a.n! <= P.lib.length - 8)); if (g !== undefined && !P.human && P.lib.length > 20) { const q = this.def(g).ab.find(a => a.k === 'note' && a.what === 'dredge') as { n: number }; for (let j = 0; j < q.n; j++) this.move(P.lib[0], 'gy'); this.move(g, 'hand'); continue; }
      const id = P.lib.shift();
      if (id === undefined) { if (this.rules('labman', p).length) { for (const o of this.opps(p)) if (!this.rules('cantlose', o.id).length) o.lost = true; break; } if (this.rules('cantlose', p).length) break; P.life = Math.min(P.life, 0); P.lost = P.life <= 0 && !!this.rules('lifefloor', p).length ? true : P.lost; this.log(p, `${pname(P)} ran out of cards`); break; }
      this.i(id).zone = 'hand'; this.i(id).zc++; this.i(id).drew = this.s.turn; P.hand.push(id); P.t.drew++; P.s.drew++;
      // Miracle: the first card drawn in a turn can be cast right away.
      const mir = P.t.drew === 1 && this.def(id).ab.find((a): a is Alt => a.k === 'alt' && a.way === 'miracle'); if (mir) { this.i(id).play = { who: p, until: this.s.turn, cost: mir.cost, way: 'miracle' }; this.queue.push({ src: id, me: p, ctx: { it: [this.ref(id)] }, a: { k: 'trig', on: [], text: `Miracle ${mir.cost}`, targets: [], do: [{ op: 'castnow', o: { k: 'self' } }] } }); }
      this.emit('draw', id, { pl: p, nth: P.t.drew, that: p, first: step && k === 0, it: [this.ref(id)] });
    }
    this.touch();
  }
  discard(p: number, id: number) {
    this.log(p, `${pname(this.P(p))} discard${this.P(p).human ? '' : 's'} ${this.def(id).name}`, this.i(id).def);
    this.tally(p, 'discarded'); this.emit('discardself', id, { pl: p });
    const mad = this.def(id).ab.find((a): a is Alt => a.k === 'alt' && a.way === 'madness');
    if (mad) {
      this.move(id, 'exile'); if (this.i(id).zone === 'exile') { this.i(id).play = { who: p, until: this.s.turn, cost: mad.cost, way: 'madness' }; this.queue.push({ src: id, me: p, ctx: { it: [this.ref(id)] }, a: { k: 'trig', on: [], text: `Madness ${mad.cost}`, targets: [], do: [{ op: 'castnow', o: { k: 'self' } }, { op: 'if', c: { c: 'zone', z: 'exile' }, do: [{ op: 'put', o: { k: 'self' }, dest: 'gy' }] }] } }); }
    } else { this.move(id, 'gy'); (this.i(id).evenOnce ??= []).push('t' + this.s.turn); }
    this.emit('discard', id, { pl: p, that: p, it: [this.ref(id)] });
  }
  /** Damage after everything that prevents or changes it. */
  private dealt(src: number, r: Ref, n: number, combat: boolean): number {
    const S = this.s.inst[src], hard = this.s.hard;
    if (S && !hard) { if (S.eot.noDeal || (combat && S.eot.noCombatDeal)) return 0; }
    for (const { st, id: g } of [...this.rules('dmgmod')].sort((a, b) => Number(a.st.mul === 0) - Number(b.st.mul === 0))) {
      const me = this.i(g).ctrl, prevents = st.mul === 0 || (st.add ?? 0) < 0; if (prevents && hard) continue;
      if (st.combat !== undefined && st.combat !== combat) continue;
      if (st.on ? !(st.on === 'self' ? src === g : st.on === 'attached' ? this.i(g).attached === src : !!S && this.match(src, st.on as Filter, me, g)) : st.f && S && !this.match(src, st.f, me, g)) continue;
      const to = st.to, hit = to === 'all' || to === undefined ? true : to === 'you' ? 'p' in r && r.p === me : to === 'opp' ? ('p' in r ? r.p !== me : this.i(r.o).ctrl !== me) : to === 'self' ? 'o' in r && r.o === g : to === 'attached' ? 'o' in r && r.o === this.i(g).attached : 'o' in r && this.match(r.o, to, me, g);
      if (!hit) continue; n = Math.max(0, n * (st.mul ?? 1) + (st.add ?? 0));
    }
    if (hard) return n;
    if ('p' in r) { const P = this.P(r.p); if (P.noDmg || (P.safe ?? -1) >= this.s.turn || (combat && P.noCombatDmg)) return 0; if (P.shield) { const k = Math.min(P.shield, n); P.shield -= k; n -= k; } }
    else { const e = this.i(r.o).eot; if (e.noDmg || (combat && e.noCombatDmg)) return 0; if (e.shield) { const k = Math.min(e.shield, n); e.shield -= k; n -= k; } }
    return n;
  }
  hurt(src: number, r: Ref, n: number, combat = false): number {
    if (n <= 0 || !this.ok(r)) return 0;
    n = this.dealt(src, r, n, combat); if (n <= 0) return 0;
    const S = this.s.inst[src], v = S?.zone === 'bf' ? this.view(src) : undefined, kw = v?.kw ?? this.lki.get(src)?.v?.kw ?? new Set(S ? this.def(src).kw : []);
    const me = S ? (S.zone === 'bf' || S.zone === 'stack' ? S.ctrl : this.lki.get(src)?.ctrl ?? S.owner) : 0;
    if ('p' in r) {
      const P = this.P(r.p);
      if (kw.has('infect')) this.addPctr(r.p, 'poison', n);
      else { P.life -= n; P.t.lostLife += n; this.sped(r.p); this.emit('loselife', null, { pl: r.p, amt: n, that: r.p }); }
      if (me !== r.p) { this.P(me).t.dealt += n; this.P(me).s.maxDealt = Math.max(this.P(me).s.maxDealt, this.P(me).t.dealt); }
      if (combat && S?.cmdr) { P.cdmg[src] = (P.cdmg[src] ?? 0) + n; this.P(me).s.cdmg += n; }
      if (combat) { this.tally(me, 'cdealt'); const tox = [...kw].reduce((a, k) => a + (k === 'toxic' ? this.def(src).kwN.toxic ?? 1 : k.startsWith('toxic:') ? +k.slice(6) : 0), 0); if (tox) this.addPctr(r.p, 'poison', tox); if (this.s.monarch === r.p && me !== r.p) this.crown(me); this.emit('hits', src, { it: [this.ref(src)], that: r.p, amt: n }); }
      this.emit('deals', src, { it: [this.ref(src)], that: r.p, amt: n, combat, to: r.p });
    } else {
      const i = this.i(r.o); if (i.zone !== 'bf') return 0;
      if (this.guards(r.o, src)) return 0;
      if (kw.has('wither') || kw.has('infect')) this.addCtr(r.o, '-1/-1', n); else i.dmg += n;
      if (kw.has('deathtouch')) i.dtDmg = true;
      (i.hurtBy ??= []).push(src);
      this.emit('damaged', r.o, { amt: n, it: [r], that: me });
      if (combat) this.emit('hitc', src, { it: [r], amt: n, that: i.ctrl });
      this.emit('deals', src, { it: [r], amt: n, combat, that: i.ctrl });
    }
    if (kw.has('lifelink')) this.gain(me, n);
    this.touch(); return n;
  }
  crown(p: number) { if (this.s.monarch === p) return; this.s.monarch = p; this.log(p, `${pname(this.P(p))} ${this.P(p).human ? 'are' : 'is'} the monarch`); this.emit('monarch', null, { pl: p }); this.touch(); }

  async run(es: Eff[], c: Ctx): Promise<void> {
    for (const e of es) { await this.one(e, c); if (this.s.over) return; }
  }
  async pickSel(s: Sel, c: Ctx, good: boolean): Promise<Ref[]> {
    if (s.k !== 'pick') return this.sel(s, c);
    const from = this.pile(s.zone, c).filter(x => this.match(x, s.zone && s.zone !== 'bf' ? { ...s.f, ctrl: undefined } : s.f, c.me, c.src, c.that, c));
    if (!from.length) { c.it = []; c.did = false; return []; }
    if (s.rand) { c.it = this.shuffle([...from]).slice(0, s.n).map(x => this.ref(x)); return c.it; }
    const n = Math.min(s.n === 9 ? Math.max(1, c.x) : s.n, from.length);
    const ids: number[] = from.length === n && !s.up ? from : await this.agents[c.me].ask(this, c.me, { t: 'pick', from, min: s.up ? 0 : n, max: n, why: 'choose', card: this.s.inst[c.src] ? this.i(c.src).def : '', good }) ?? [];
    const r = ids.map(x => this.ref(x));
    c.it = r;
    return r;
  }
  objs(r: Ref[]) { return r.filter((x): x is { o: number; z: number } => 'o' in x && this.ok(x)).map(x => x.o); }
  private one(e: Eff, c: Ctx): Promise<void> { return more(this, e, c); }
  /** Sets a trigger going right away. */
  queueUp(a: Trig, src: number, me: number, ctx: Partial<Ctx> = {}) { this.queue.push({ a, src, me, ctx }); }

  /* ---------- combat ---------- */
  canAttack(id: number, at?: number): boolean {
    const i = this.i(id), v = this.view(id);
    if (at !== undefined && v.cant.has('attackyou')) { const by = this.s.bf.some(x => this.i(x).ctrl === at && (this.i(x).attached === id || this.ab(x).some(a => a.k === 'static' && a.cant?.includes('attackyou')))); if (by) return false; }
    return i.zone === 'bf' && v.types.includes('creature') && !i.tapped && (!i.sick || v.kw.has('haste')) && (!v.kw.has('defender') || v.kw.has('assault')) && !v.cant.has('attack') && !(v.cant.has('attackyou') && at === undefined && this.opps(i.ctrl).length === 1 && !this.canAttack(id, this.opps(i.ctrl)[0].id));
  }
  canBlock(b: number, a: number): boolean {
    const B = this.view(b), A = this.view(a), bi = this.i(b), ai = this.i(a);
    if (bi.tapped || !B.types.includes('creature') || B.cant.has('block') || A.cant.has('blocked') || A.kw.has('unblockable') || ai.atk !== bi.ctrl) return false;
    if (A.kw.has('flying') && !B.kw.has('flying') && !B.kw.has('reach')) return false;
    if (B.kw.has('onlyfly') && !A.kw.has('flying')) return false;
    if (A.kw.has('evade') && !B.kw.has('flying') && !B.kw.has('reach')) return false;
    if (A.kw.has('shadow') !== B.kw.has('shadow')) return false;
    if (A.kw.has('horsemanship') && !B.kw.has('horsemanship')) return false;
    if (A.kw.has('skulk') && B.p > A.p) return false;
    if (A.kw.has('daunt') && B.p <= 2) return false;
    if (A.kw.has('fear') && !B.colors.includes('B') && !B.types.includes('artifact')) return false;
    if (A.kw.has('intimidate') && !B.types.includes('artifact') && !B.colors.some(c => A.colors.includes(c))) return false;
    if (A.kw.has('nonbasic landwalk') && this.bf(bi.ctrl).some(x => this.isType(x, 'land') && !this.what(x).supers.includes('basic'))) return false;
    for (const [w, l] of [['islandwalk', 'island'], ['swampwalk', 'swamp'], ['forestwalk', 'forest'], ['mountainwalk', 'mountain'], ['plainswalk', 'plains']]) if (A.kw.has(w) && this.bf(bi.ctrl).some(x => this.what(x).subs.includes(l))) return false;
    if (this.guards(a, b)) return false;
    if (A.noBy.some(f => this.match(b, f, ai.ctrl, a)) || (A.onlyBy.length && !A.onlyBy.some(f => this.match(b, f, ai.ctrl, a)))) return false;
    if (B.cantBlock.some(f => this.match(a, f, bi.ctrl, b))) return false;
    return true;
  }
  /** Keeps only blocks that are allowed together. */
  cleanBlocks(bl: [number, number][]): [number, number][] {
    const seen = new Set<number>();
    let out = bl.filter(([b, a]) => { if (seen.has(b) || !this.canBlock(b, a)) return false; seen.add(b); return true; });
    for (const a of new Set(out.map(x => x[1]))) {
      const n = out.filter(x => x[1] === a).length, v = this.view(a);
      if ((v.kw.has('menace') && n < 2) || n < v.minBlock) out = out.filter(x => x[1] !== a);
      if (v.kw.has('onlyone') && n > 1) { let k = 0; out = out.filter(x => x[1] !== a || k++ === 0); }
    }
    if (out.length === 1 && this.view(out[0][0]).cant.has('blockalone')) out = [];
    return out;
  }
  /** Adds the blocks that have to happen: lures, and creatures told to block. */
  private forced(p: number, at: number[], bl: [number, number][]): [number, number][] {
    const mine = this.creatures(p), on = (b: number) => bl.findIndex(x => x[0] === b), put = (b: number, a: number) => { const k = on(b); if (k >= 0) bl[k] = [b, a]; else bl.push([b, a]); };
    for (const b of mine) { const a = this.i(b).eot.mustBlock; if (a && at.includes(a) && this.canBlock(b, a)) put(b, a); }
    for (const a of at) {
      const able = mine.filter(b => this.canBlock(b, a)); if (!able.length) continue; const two = this.has(a, 'menace') ? 2 : 1;
      if (this.has(a, 'lure')) { if (able.length >= two) for (const b of able) if (this.i(b).eot.mustBlock === undefined || this.i(b).eot.mustBlock === a) put(b, a); }
      else if (this.has(a, 'mustbeblocked') && !bl.some(x => x[1] === a)) { const free = able.filter(b => on(b) < 0).sort((x, y) => this.view(x).p + this.view(x).t - this.view(y).p - this.view(y).t); if (free.length >= two) free.slice(0, two).forEach(b => put(b, a)); }
    }
    for (const b of mine) if (this.has(b, 'mustblock') && on(b) < 0) { const a = at.find(q => this.canBlock(b, q) && !this.has(q, 'menace')); if (a !== undefined) put(b, a); }
    return bl;
  }
  /** Whether this has to attack if it can. */
  mustAttack(id: number) { return this.has(id, 'mustattack') || this.has(id, 'goaded') || this.i(id).goad >= 0 || this.ab(id).some(a => a.k === 'static' && a.s === 'mustAttack' && (!a.cond || this.check(a.cond, this.ctx(this.i(id).ctrl, id)))); }

  async attack(p: number, decl: { id: number; at: number }[]) {
    const S = this.s;
    decl = decl.filter(d => this.canAttack(d.id, d.at) && !this.P(d.at).lost);
    if (decl.length === 1 && this.view(decl[0].id).cant.has('attackalone')) decl = [];
    // A toll for attacking: paid for as many as there's mana for.
    decl = decl.filter(d => { const t = this.rules('atktax').filter(x => this.i(x.id).ctrl === d.at).reduce((n, x) => n + this.amount(x.st.n ?? 0, this.ctx(this.i(x.id).ctrl, x.id)), 0); if (!t) return true; const plan = this.plan(p, { pips: [], generic: t, x: 0 }, { keep: new Set(decl.map(q => q.id)) }); if (!plan) return false; for (const u of plan.use) { this.i(u.src.id).tapped = true; } this.P(p).mana = {}; for (const c of plan.float) this.P(p).mana[c] = (this.P(p).mana[c] ?? 0) + 1; this.touch(); return true; });
    if (!decl.length) return;
    S.phase = 'combat'; S.attackDone = true; S.combats = (S.combats ?? 0) + 1; S.step = 'attacks';
    for (const d of decl) { const i = this.i(d.id); i.atk = d.at; i.blocked = false; i.attackedOn = S.turn; if (!this.has(d.id, 'vigilance')) { i.tapped = true; this.emit('tapped', d.id, {}); } }
    this.P(p).t.attacked += decl.length; this.P(p).s.maxAtk = Math.max(this.P(p).s.maxAtk, decl.length);
    const who = [...new Set(decl.map(d => d.at))];
    this.log(p, `${pname(this.P(p))} attack${this.P(p).human ? '' : 's'} ${who.map(w => (this.P(w).human ? 'you' : this.P(w).name)).join(' and ')} with ${decl.length === 1 ? this.def(decl[0].id).name : `${decl.length} creatures`}`);
    this.touch();
    await this.beat('attack', { ids: decl.map(d => d.id), by: p });
    for (const d of decl) if (this.has(d.id, 'enlist')) { const from = this.creatures(p).filter(x => !this.i(x).tapped && this.i(x).atk < 0 && !this.i(x).sick && this.view(x).p > 0); if (from.length) { const [x]: number[] = await this.agents[p].ask(this, p, { t: 'pick', from, min: 0, max: 1, why: 'tap', card: this.i(d.id).def, good: true }) ?? []; if (x) { this.i(x).tapped = true; this.i(d.id).eot.p += this.view(x).p; this.touch(); } } }
    for (const d of decl) this.emit('attacks', d.id, { it: [this.ref(d.id)], that: d.at, alone: decl.length === 1, count: decl.length });
    this.emit('youattack', null, { pl: p, count: decl.length, that: decl[0].at });
    await this.flush();
    await this.priority('attacks');
    // Blocks
    for (const w of who) {
      if (this.P(w).lost) continue;
      const at = this.attackers().filter(a => this.i(a).atk === w);
      if (!at.length) continue;
      const bl = this.cleanBlocks(this.forced(w, at, await this.agents[w].ask(this, w, { t: 'block', attackers: at }) ?? []));
      for (const [b, a] of bl) { this.i(b).blk = a; this.i(a).blocked = true; }
      if (bl.length) this.log(w, `${pname(this.P(w))} block${this.P(w).human ? '' : 's'} with ${bl.map(([b]) => this.def(b).name).join(', ')}`);
      this.touch();
      for (const [b] of bl) this.emit('blocks', b, { it: [this.ref(b)], that: p });
      for (const a of new Set(bl.map(x => x[1]))) this.emit('blocked', a, { it: [this.ref(a)], that: this.i(a).atk });
      for (const [b, a] of bl) { this.emit('blkc', b, { it: [this.ref(a)], that: p }); this.emit('blkdc', a, { it: [this.ref(b)], that: w }); }
    }
    S.step = 'blocks';
    for (const a of this.attackers()) if (!this.i(a).blocked) this.emit('unblocked', a, { it: [this.ref(a)], that: this.i(a).atk });
    await this.flush();
    await this.beat('blocks', { by: p });
    for (const q of this.alive()) await this.agents[q.id].window(this, q.id, 'blocks');
    if (!S.fog || S.hard) {
      const quick = this.fighters().some(id => this.has(id, 'first strike') || this.has(id, 'double strike'));
      if (quick) { this.strike(true); await this.beat('damage', { by: p }); await this.flush(); }
      this.strike(false);
    }
    await this.beat('damage', { by: p });
    await this.flush();
    S.step = '';
    this.emit('endcombat', null, {}); await this.flush(); await this.runLater('endcombat');
    for (const id of S.bf) { const i = this.i(id); i.atk = -1; i.blk = 0; i.blocked = false; }
    S.phase = 'main2';
    this.touch();
    this.emit('main2', null, {});
    await this.flush();
  }
  /** The beginning of combat. Happens once a turn, whether or not anyone attacks. */
  async startCombat(attacking = true) { if (this.s.fought) return; this.s.fought = true; this.emit('combat', null, {}); await this.flush(); if (attacking) await this.priority('combat'); }
  /** Everyone but the player whose turn it is gets a chance to act, then anything they set off happens. */
  private async priority(when: Step) { for (const o of this.opps(this.s.active)) await this.agents[o.id].window(this, o.id, when); await this.flush(); }
  untap(id: number) { const i = this.i(id); if (!i.tapped) return; i.tapped = false; this.emit('untapped', id, { it: [this.ref(id)] }); }
  private async runLater(at: NonNullable<State['later']>[number]['at']) {
    // "The next end step" said during an end step means the one after.
    const due = (this.s.later ?? []).filter(l => l.at === at && l.not !== this.s.turn && (!at.startsWith('my') && at !== 'main' || l.me === this.s.active)); if (!due.length) return;
    this.s.later = this.s.later!.filter(l => !due.includes(l));
    for (const l of due) await this.run(l.do, { ...this.ctx(l.me, l.src), it: l.it, tg: l.tg, amt: l.amt, x: l.x });
    await this.flush();
  }
  attackers() { return this.s.bf.filter(id => this.i(id).atk >= 0); }
  fighters() { return this.s.bf.filter(id => this.i(id).atk >= 0 || this.i(id).blk); }
  private strike(first: boolean) {
    const hits: [number, Ref, number][] = [];
    const now = (id: number) => { const f = this.has(id, 'first strike'), d = this.has(id, 'double strike'); return first ? f || d : !f || d; };
    const force = (id: number) => { const v = this.view(id); return v.kw.has('butts') ? v.t : v.p; };
    for (const a of this.attackers()) {
      const v = this.view(a), i = this.i(a), pw = force(a);
      const bs = this.s.bf.filter(b => this.i(b).blk === a);
      if (now(a) && pw > 0) {
        let left = pw;
        if (!i.blocked || v.kw.has('through')) hits.push([a, { p: i.atk }, left]);
        else {
          bs.sort((x, y) => this.view(x).t - this.view(y).t);
          bs.forEach((b, k) => {
            const lethal = v.kw.has('deathtouch') ? 1 : Math.max(0, this.view(b).t - this.i(b).dmg);
            const n = k === bs.length - 1 && !v.kw.has('trample') ? left : Math.min(left, lethal);
            if (n > 0) hits.push([a, this.ref(b), n]); left -= n;
          });
          if (left > 0 && v.kw.has('trample')) hits.push([a, { p: i.atk }, left]);
        }
      }
      for (const b of bs) if (now(b) && force(b) > 0) hits.push([b, this.ref(a), force(b)]);
    }
    for (const [s, r, n] of hits) this.hurt(s, r, n, true);
  }

  /* ---------- turns ---------- */
  async play() {
    try {
      while (!this.s.over) await this.turn();
    } catch (e) { if (!(e instanceof GameOver)) throw e; }
    this.touch();
  }
  async turn() {
    const S = this.s, p = S.active, P = this.P(p);
    if (P.lost) { this.next(); return; }
    // A saved game resumes in the middle of a main phase.
    if (S.phase === 'untap') {
      P.turns++; P.landsLeft = 1 + (S.start.twist === 'overgrowth' ? 1 : 0) + this.statics('extraLand').filter(x => x.st.who === 'all' || this.i(x.id).ctrl === p).reduce((n, x) => n + (x.st.n as number), 0);
      S.attackDone = false; S.fought = false; S.combats = 0; S.step = '';
      for (const q of S.players) q.t = { cast: 0, drew: 0, gained: 0, lostLife: 0, attacked: 0, dealt: 0 };
      this.lapse(p);
      for (const x of Object.values(S.inst)) if (x.out && x.ctrl === p) { x.out = undefined; x.zone = 'bf'; S.bf.push(x.id); }
      for (const id of [...this.bf(p)]) if (this.def(id).kw.includes('phasing')) this.phaseOut(id);
      this.touch();
      await this.untapStep(p);
      this.log(p, P.human ? 'Your turn' : `${P.name}’s turn`);
      this.touch();
      await this.beat('turn', { by: p });
      S.step = 'upkeep';
      this.emit('upkeep', null, {}); await this.flush();
      await this.runLater('upkeep'); await this.runLater('myupkeep'); await this.unsuspend(p);
      await this.priority('upkeep'); await this.agents[p].window(this, p, 'upkeep');
      S.step = '';
      if (!(S.turn === 1 && S.players.length === 2) && !this.rules('skipdraw', p).length) { this.draw(p, 1, true); if (S.start.twist === 'plenty') this.draw(p, 1); }
      this.emit('drawstep', null, {}); await this.flush();
      await this.priority('draw');
      S.phase = 'main1';
      this.emit('main', null, {}); await this.flush(); await this.runLater('main');
      const rad = this.pctr(p, 'rad'); if (rad) { const top = P.lib.slice(0, rad); let n = 0; for (const x of top) { if (!this.def(x).types.includes('land')) n++; this.move(x, 'gy'); } if (n) { this.loseLife(p, n); this.addPctr(p, 'rad', -n); } await this.flush(); }
    }
    await this.agents[p].main(this, p);
    if (!S.fought) { await this.startCombat(false); this.emit('main2', null, {}); await this.flush(); }
    S.phase = 'end';
    this.emit('end', null, {}); await this.flush();
    await this.runLater('end'); await this.runLater('myend');
    if (S.monarch === p) { this.draw(p, 1); await this.flush(); }
    for (const id of [...this.bf(p)]) if (this.i(id).way === 'impending' && this.i(id).ctr.time > 0) { this.i(id).ctr.time--; this.touch(); }
    if (S.start.twist === 'drain') { this.loseLife(p, 1); await this.flush(); }
    await this.priority('end');
    // Undo may have replaced the player objects since the turn began, so read them fresh.
    const hand = this.P(p).hand, most = Math.max(0, 7 + this.rules('handsize', p).reduce((n, x) => n + (x.st.add ?? 0), 0));
    if (hand.length > most && !this.statics('noMaxHand').some(x => x.st.who === 'all' || this.i(x.id).ctrl === p)) {
      const n = hand.length - most;
      const ids: number[] = await this.agents[p].ask(this, p, { t: 'pick', from: [...hand], min: n, max: n, why: 'discard', card: '', good: false });
      for (const id of ids) this.discard(p, id);
    }
    await this.flush();
    this.cleanup();
    await this.flush();
    this.next();
  }
  private async untapStep(p: number) {
    const stay = new Set(this.statics('noUntap').filter(x => !x.st.cond || this.check(x.st.cond, this.ctx(this.i(x.id).ctrl, x.id))).flatMap(({ st, id }) => (st.on === 'self' ? [id] : [this.i(id).attached]))), all = this.rules('noUntap');
    for (const id of this.bf(p)) {
      const i = this.i(id); i.sick = false; if (i.goad === p) i.goad = -1;
      if (i.stun > 0) { if (i.tapped) i.stun--; else i.stun = Math.max(0, i.stun - 1); continue; }
      if (stay.has(id) || this.has(id, 'stays') || all.some(({ st, id: g }) => this.match(id, st.f!, this.i(g).ctrl, g))) continue;
      // Something held down by staying tapped is a reason to stay tapped.
      if (i.tapped && this.s.bf.some(x => this.i(x).while?.some(w => w.src === id && w.tapped)) && this.ab(id).some(a => a.k === 'static' && a.r === 'mayuntap') && !(await this.agents[p].ask(this, p, { t: 'yes', text: `Untap ${this.def(id).name}?`, card: i.def, body: { targets: [], do: [{ op: 'life', n: 1, who: 'you', lose: true }, { op: 'life', n: 9, who: 'you', lose: true }] } }))) continue;
      this.untap(id);
    }
    for (const { st, id: g } of this.rules('untapall')) if (this.i(g).ctrl !== p) for (const x of st.to === 'self' ? [g] : this.s.bf.filter(q => this.match(q, st.f!, this.i(g).ctrl, g))) this.untap(x);
  }
  /** Ends whatever lasted until this player's next turn. */
  private lapse(p: number) { for (const id of this.s.bf) { const i = this.i(id); if (i.while?.some(w => w.who === p)) { for (const w of i.while) if (w.who === p && w.ctrlBack !== undefined) i.ctrl = w.ctrlBack; i.while = i.while.filter(w => w.who !== p); } } }
  phaseOut(id: number) { const i = this.i(id); if (i.zone !== 'bf') return; for (const x of [...this.s.bf]) if (this.i(x).attached === id) this.phaseOut(x); const k = this.s.bf.indexOf(id); if (k >= 0) this.s.bf.splice(k, 1); i.out = true; i.zone = 'exile'; i.atk = -1; i.blk = 0; this.touch(); }
  /** Suspended cards tick down, and come out when the last counter goes. */
  private async unsuspend(p: number) {
    for (const id of [...this.P(p).exile]) { const i = this.i(id); if (i.hold === undefined || !(i.ctr.time > 0)) continue; i.ctr.time--; this.touch(); if (i.ctr.time > 0) continue; i.hold = undefined; i.playUntil = this.s.turn; const cr = this.def(id).types.includes('creature'); if (await this.cast(p, id, { free: true, anytime: true }) && cr && this.i(id).zone === 'bf') { this.i(id).forever.kw.push('haste'); this.touch(); } else if (this.i(id).zone === 'exile') i.playUntil = 0; }
  }
  /** Ends "until end of turn" effects. */
  cleanup() {
    for (const id of [...this.s.bf]) {
      const i = this.i(id); if (!i || i.zone !== 'bf') continue;
      if (i.eot.kw.includes('unearthed')) { this.move(id, 'exile'); continue; }
      if (i.eot.ctrlBack !== undefined) { i.ctrl = i.eot.ctrlBack; i.sick = true; }
      const k = i.forever.kw.indexOf('eot-copy'); if (k >= 0) { i.forever.kw.splice(k, 1); if (i.orig) { i.def = i.orig; i.orig = undefined; } }
      i.dmg = 0; i.dtDmg = false; i.eot = fresh(); i.hurtBy = undefined;
    }
    for (const p of this.s.players) { if (!this.rules('keepmana', p.id).length) p.mana = {}; p.shield = undefined; p.noDmg = undefined; p.noCombatDmg = undefined; for (const id of p.gy) if (this.i(id).eot.kw.length) this.i(id).eot = fresh(); }
    this.s.watch = this.s.watch?.filter(w => w.until > this.s.turn);
    this.s.died = 0; this.s.left = 0; this.s.fog = false; this.s.hard = undefined; this.lki.clear();
    this.touch();
  }
  private next() {
    const S = this.s, more = S.extra?.pop();
    if (more !== undefined && !this.P(more).lost) S.active = more;
    else { do { S.active = (S.active + 1) % S.players.length; if (this.P(S.active).skip) { this.P(S.active).skip!--; S.active = (S.active + 1) % S.players.length; } } while (this.P(S.active).lost); }
    S.turn++; S.phase = 'untap'; this.touch();
  }

  snapshot(): State { const { defs, ...rest } = this.s; return { ...clone(rest), defs }; }
  restore(z: State) { const { defs, ...rest } = z; const all = { ...this.s.defs, ...defs }; for (const k of ['later', 'watch', 'extra', 'monarch', 'hard', 'step', 'combats', 'left'] as const) delete this.s[k]; this.s.later = []; this.s.fought = false; Object.assign(this.s, clone(rest)); this.s.defs = all; this.queue = []; this.touch(); }
}

const BASICS = ['plains', 'island', 'swamp', 'mountain', 'forest'];
const LANDTYPES = new Set([...BASICS, 'equipment', 'aura', 'vehicle', 'gate', 'desert', 'cave', 'treasure', 'food', 'clue', 'locus', 'saga', 'curse', 'role', 'fortification', 'blood', 'map', 'shard', 'class', 'lair', 'town']);
const COLN: Record<string, string> = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
export const COLW: Record<Color, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
const cmp = (n: number, c: [Op, number]) => (c[0] === '>=' ? n >= c[1] : c[0] === '<=' ? n <= c[1] : c[0] === '>' ? n > c[1] : c[0] === '<' ? n < c[1] : n === c[1]);
const hasWord = (d: CardDef, w: string) => (w === 'a mana ability' ? d.ab.some(a => a.k === 'act' && a.mana) : d.kw.includes(w) || new RegExp(`(^|\\n|, )${w}\\b`, 'i').test(d.text));
export const same = (a: Ref, b: Ref) => ('p' in a ? 'p' in b && a.p === b.p : 'o' in b && a.o === b.o);
export function addNeed(n: Need, mana: string): Need { const q = readCost(mana); n.pips.push(...q.pips); n.generic += q.generic; if (q.phy?.length) (n.phy ??= []).push(...q.phy); return n; }
/** A cost in plain words. */
export function costText(c: Cost): string {
  const out: string[] = [], a = (n: number, w: string) => `${n === 1 ? 'a' : n} ${w}${n === 1 ? '' : 's'}`;
  if (c.mana) out.push(`Pay ${c.mana}`); if (c.life) out.push(`Pay ${c.life} life`); if (c.lifeCi) out.push('Pay life for each of your commander’s colors'); if (c.sac) out.push(`Sacrifice ${a(c.sacN ?? 1, c.sac.any.map(x => x.subs?.[0] ?? x.types?.[0] ?? 'permanent').join(' or '))}`); if (c.discard) out.push(`Discard ${a(c.discard, 'card')}`); if (c.exileGy) out.push(`Exile ${a(c.exileGy.n, 'card')} from your graveyard`);
  if (c.evidence) out.push(`Collect evidence ${c.evidence}`); if (c.tapOther) out.push(`Tap ${a(c.tapOther.n, 'creature')}`); if (c.tapPower) out.push(`Tap creatures with total power ${c.tapPower}`); if (c.bounce) out.push(`Return ${a(c.bounce.n, 'permanent')} to hand`); if (c.exileHand) out.push(`Exile ${a(c.exileHand.n, 'card')} from your hand`); if (c.reveal) out.push('Reveal a card'); if (c.blight) out.push(`Blight ${c.blight}`); if (c.energy) out.push(`Pay ${c.energy} energy`);
  return out.join(', ') || 'Pay the cost';
}

/** Merges chosen modes into one body, renumbering target slots. */
export function joinBodies(bs: Body[]): Body {
  const out: Body = { targets: [], do: [] };
  for (const b of bs) {
    const k = out.targets.length;
    const fix = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(fix);
      // Choices made later on carry their own targets.
      if (x && typeof x === 'object' && ['modal', 'aim'].includes((x as { op?: string }).op ?? '')) return x;
      if (x && typeof x === 'object') {
        const o = Object.fromEntries(Object.entries(x).map(([q, v]) => [q, fix(v)])) as Record<string, unknown>;
        if (o.k === 'target') o.i = (o.i as number) + k;
        if (o.op === 'divide') o.i = (o.i as number) + k;
        if (typeof o.t === 'number' && Object.keys(o).length === 1) o.t = o.t + k;
        return o;
      }
      return x;
    };
    out.targets.push(...b.targets); out.do.push(...(k ? fix(b.do) as Eff[] : b.do));
  }
  return out;
}
