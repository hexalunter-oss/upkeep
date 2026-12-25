import { tokenDef } from './cards';
import { knownToken } from './parse';
import { readCost, solve, total, type Need, type Plan, type Source } from './mana';
import type { Ability, Amount, Body, CardDef, Cond, Cost, Eff, Filter, Inst, Player, Ref, Sel, StackItem, State, Static, TargetSpec, Who, Zone } from './types';

export type Act = Extract<Ability, { k: 'act' }>;
type Trig = Extract<Ability, { k: 'trig' }>;

/** Every decision the engine can ask a player for. */
export type Ask =
  | { t: 'targets'; spec: TargetSpec; from: Ref[]; card: string; good: boolean; text: string; body: Body; index: number; src: number; cancel: boolean; x: number }
  | { t: 'pick'; from: number[]; min: number; max: number; why: 'discard' | 'sacrifice' | 'search' | 'take' | 'legend' | 'seize' | 'choose' | 'land'; card: string; good: boolean }
  | { t: 'yes'; text: string; card: string; body: Body }
  | { t: 'mode'; labels: string[]; min: number; max: number; card: string; list: Body[]; src: number }
  | { t: 'x'; max: number; card: string; id: number }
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

export interface Ctx { me: number; src: number; x: number; tg: Ref[][]; it: Ref[]; that?: number; amt: number; kicked?: boolean; body?: Body; lki?: { p: number; t: number } }
export interface View { p: number; t: number; kw: Set<string>; cant: Set<string> }

/** Counters that hand out the keyword they're named after. */
const KWCTR = new Set(['flying', 'indestructible', 'trample', 'deathtouch', 'lifelink', 'vigilance', 'haste', 'menace', 'reach', 'hexproof']);
const clone = <T,>(x: T): T => structuredClone(x);
export const pname = (p: Player) => (p.human ? 'You' : p.name);

export class GameOver extends Error {}
type Helper = boolean | 'artifact';

export class Game {
  views = new Map<number, View>();
  private dirty = true; private computing = false;
  private queue: { a: Trig; src: number; me: number; ctx: Partial<Ctx> }[] = [];
  private depth = 0;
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
  /** Gods are only creatures while their owner is devoted enough. */
  private dormant(id: number, d: CardDef) { const a = d.ab.find(a => a.k === 'static' && a.s === 'god') as Static | undefined; return !!a && this.i(id).zone === 'bf' && this.amount({ k: 'devotion', c: a.counter! }, this.ctx(this.i(id).ctrl, id)) < (a.n as number); }
  isType(id: number, t: string) { const d = this.def(id); if (t === 'creature' && this.dormant(id, d)) return false; return d.types.includes(t) || (t === 'creature' && this.i(id).eot.kw.includes('crewed')); }
  creatures(p?: number) { return this.bf(p).filter(id => this.isType(id, 'creature')); }
  zone(p: number, z: Zone): number[] {
    const P = this.P(p);
    return z === 'bf' ? this.s.bf : z === 'lib' ? P.lib : z === 'hand' ? P.hand : z === 'gy' ? P.gy : z === 'exile' ? P.exile : z === 'cmd' ? P.cmd : [];
  }

  make(defKey: string, owner: number, zone: Zone, token = false): number {
    const id = this.s.next++;
    this.s.inst[id] = {
      id, zc: 0, token, def: defKey, owner, ctrl: owner, zone, tapped: false, sick: true, dmg: 0, dtDmg: false, ctr: {},
      eot: { p: 0, t: 0, kw: [], cant: [] }, forever: { p: 0, t: 0, kw: [] }, attached: 0, cmdr: false, atk: -1, blk: 0, blocked: false,
      once: 0, goad: -1, playUntil: 0, kicked: false, stun: 0, monstrous: false, wasCast: false,
    };
    return id;
  }

  /* ---------- characteristics ---------- */
  private base(id: number): { p: number; t: number } {
    const d = this.def(id), i = this.i(id);
    const c = (i.ctr['+1/+1'] ?? 0) - (i.ctr['-1/-1'] ?? 0);
    return { p: (parseInt(d.power ?? '0') || 0) + c + i.eot.p + i.forever.p, t: (parseInt(d.tough ?? '0') || 0) + c + i.eot.t + i.forever.t };
  }
  view(id: number): View {
    if (this.dirty && !this.computing) this.compute();
    const v = this.views.get(id);
    if (v) return v;
    if (!this.s.inst[id]) return { p: 0, t: 0, kw: new Set(), cant: new Set() };
    return { ...this.base(id), kw: new Set(this.def(id).kw), cant: new Set() };
  }
  statics(kind: Static['s']): { st: Static; id: number }[] {
    const out: { st: Static; id: number }[] = [];
    for (const id of this.s.bf) for (const a of this.def(id).ab) if (a.k === 'static' && a.s === kind) out.push({ st: a, id });
    return out;
  }
  private compute() {
    this.computing = true;
    this.views.clear();
    for (const id of this.s.bf) {
      const i = this.i(id), kw = new Set([...this.def(id).kw, ...i.eot.kw, ...i.forever.kw]);
      for (const c of Object.keys(i.ctr)) if (i.ctr[c] > 0 && KWCTR.has(c)) kw.add(c);
      if (this.s.start.twist === 'haste') kw.add('haste');
      this.views.set(id, { ...this.base(id), kw, cant: new Set(i.eot.cant) });
    }
    for (const { st, id } of this.statics('cda')) {
      const v = this.views.get(id)!, ctx = this.ctx(this.i(id).ctrl, id);
      if (st.p !== undefined) v.p += this.amount(st.p, ctx);
      if (st.t !== undefined) v.t += this.amount(st.t, ctx);
    }
    for (const { st, id } of this.statics('pump')) {
      const me = this.i(id).ctrl, ctx = this.ctx(me, id);
      if (st.cond && !this.check(st.cond, ctx)) continue;
      const on = st.on === 'self' ? [id] : st.on === 'attached' ? (this.i(id).attached && this.views.has(this.i(id).attached) ? [this.i(id).attached] : [])
        : this.s.bf.filter(x => this.match(x, st.on as Filter, me, id));
      if (!on.length) continue;
      const p = st.p === undefined ? 0 : this.amount(st.p, ctx) * (st.np ? -1 : 1), t = st.t === undefined ? 0 : this.amount(st.t, ctx) * (st.nt ? -1 : 1);
      for (const x of on) {
        const v = this.views.get(x)!;
        v.p += p; v.t += t; st.kw?.forEach(k => v.kw.add(k)); st.cant?.forEach(k => v.cant.add(k));
      }
    }
    this.computing = false; this.dirty = false;
  }
  has(id: number, k: string) { return this.view(id).kw.has(k); }

  match(id: number, f: Filter, me: number, src = 0, that?: number): boolean {
    const i = this.s.inst[id]; if (!i) return false;
    const d = this.s.defs[i.def];
    if (f.other && id === src) return false;
    if (f.ctrl === 'you' && i.ctrl !== me) return false;
    if ((f.ctrl === 'opp' || f.ctrl === 'notyou') && i.ctrl === me) return false;
    if (f.ctrl === 'that' && that !== undefined && i.ctrl !== that) return false;
    if (f.token !== undefined && i.token !== f.token) return false;
    if (f.cmdr && !i.cmdr) return false;
    if (f.tapped !== undefined && i.tapped !== f.tapped) return false;
    if (f.attacking && i.atk < 0) return false;
    if (f.blocking && !i.blk) return false;
    if (f.combat && i.atk < 0 && !i.blk) return false;
    if (f.damaged && !i.dmg) return false;
    if (f.counter && !(i.ctr[f.counter] > 0)) return false;
    if (f.cmc && !cmp(d.cmc, f.cmc)) return false;
    if (f.pow || f.tou || f.kw || f.noKw) {
      const v = this.computing ? { ...this.base(id), kw: new Set(d.kw) } : this.view(id);
      if (f.pow && !cmp(v.p, f.pow)) return false;
      if (f.tou && !cmp(v.t, f.tou)) return false;
      if (f.kw && !v.kw.has(f.kw)) return false;
      if (f.noKw && v.kw.has(f.noKw)) return false;
    }
    return f.any.some(a => {
      if (a.types && !a.types.every(t => this.isType(id, t))) return false;
      if (a.subs && !a.subs.every(t => d.subs.includes(t) || (d.kw.includes('changeling') && !LANDTYPES.has(t)))) return false;
      if (a.supers && !a.supers.every(t => d.supers.includes(t))) return false;
      if (a.colors && !a.colors.some(c => d.colors.includes(c))) return false;
      if (a.colorless && d.colors.length) return false;
      if (a.multi && d.colors.length < 2) return false;
      if (a.not?.some(n => (n === 'token' ? i.token : this.isType(id, n) || d.supers.includes(n) || d.subs.includes(n) || (COLN[n] && d.colors.includes(COLN[n] as never))))) return false;
      return true;
    });
  }

  ctx(me: number, src: number): Ctx { return { me, src, x: 0, tg: [], it: [], amt: 0 }; }

  amount(a: Amount, c: Ctx): number {
    if (typeof a === 'number') return a;
    switch (a.k) {
      case 'X': return c.x;
      case 'that': return c.amt;
      case 'opps': return this.opps(c.me).length * a.mul;
      case 'maxpow': return Math.max(0, ...this.creatures(c.me).map(x => this.view(x).p));
      case 'devotion': return this.bf(c.me).reduce((n, x) => n + readCost(this.def(x).mana).pips.filter(p => [...a.c].some(x => p.includes(x))).length, 0);
      case 'counters': return this.sel(a.of, c).reduce((n, r) => n + ('o' in r ? this.i(r.o)?.ctr[a.c] ?? 0 : 0), 0);
      case 'count': {
        const from = a.zone === 'bf' ? this.s.bf : a.zone === 'gy' ? this.P(c.me).gy : this.P(c.me).hand;
        return from.filter(x => (a.zone === 'hand' && !a.f.any[0].types ? true : this.match(x, a.f, c.me, c.src, c.that))).length * a.mul + (a.plus ?? 0);
      }
      case 'stat': {
        const r = this.sel(a.of, c)[0] ?? (a.of.k === 'it' && c.src ? { o: c.src, z: 0 } : undefined);
        if (!r || !('o' in r)) return 0;
        const id = r.o;
        if (!this.s.inst[id]) return 0;
        if (a.s === 'cmc') return this.def(id).cmc;
        const v = this.i(id).zone === 'bf' ? this.view(id) : this.lki.get(id) ?? this.base(id);
        return Math.max(0, a.s === 'power' ? v.p : v.t);
      }
    }
  }
  lki = new Map<number, { p: number; t: number; ctrl: number; attached: number; ctr: Record<string, number> }>();

  check(c: Cond, x: Ctx): boolean {
    const P = this.P(x.me);
    switch (c.c) {
      case 'control': return this.s.bf.filter(i => this.match(i, c.f, x.me, x.src)).length >= c.n;
      case 'life': return c.op === '>=' ? P.life >= c.n : P.life <= c.n;
      case 'hand': return c.op === '>=' ? P.hand.length >= c.n : P.hand.length <= c.n;
      case 'attacked': return P.t.attacked > 0;
      case 'died': return this.s.died > 0;
      case 'yourTurn': return this.s.active === x.me;
      case 'notYourTurn': return this.s.active !== x.me;
      case 'gained': return P.t.gained > 0;
      case 'lostLife': return this.opps(x.me).some(o => o.t.lostLife > 0);
      case 'kicked': return !!x.kicked || !!this.s.inst[x.src]?.kicked;
      case 'wasCast': return !!this.s.inst[x.src]?.wasCast;
      case 'gy': return P.gy.filter(i => this.match(i, c.f, x.me)).length >= c.n;
      case 'cast': return P.t.cast >= c.n;
      case 'selfAttacking': return (this.s.inst[x.src]?.atk ?? -1) >= 0;
      case 'hasCounter': return (this.s.inst[x.src]?.ctr['+1/+1'] ?? 0) > 0;
      case 'monstrous': return !!this.s.inst[x.src]?.monstrous;
      case 'fresh': return P.turns - (this.s.inst[x.src]?.came ?? -9) === 1;
    }
  }

  sel(s: Sel, c: Ctx): Ref[] {
    switch (s.k) {
      case 'target': return (c.tg[s.i] ?? []).filter(r => this.ok(r));
      case 'self': return this.s.inst[c.src] ? [this.ref(c.src)] : [];
      case 'attached': { const a = this.s.inst[c.src]?.attached; return a && this.s.inst[a]?.zone === 'bf' ? [this.ref(a)] : []; }
      case 'it': return c.it.length ? c.it.filter(r => this.ok(r)) : this.s.inst[c.src] ? [this.ref(c.src)] : [];
      case 'all': return this.s.bf.filter(x => this.match(x, s.f, c.me, c.src, c.that)).map(x => this.ref(x));
      case 'pick': return [];
    }
  }
  whos(w: Who | undefined, c: Ctx): number[] {
    const live = (x: number | undefined) => (x !== undefined && !this.P(x).lost ? [x] : []);
    if (w === undefined || w === 'you') return live(c.me);
    if (w === 'opps') return this.opps(c.me).map(p => p.id);
    if (w === 'all') return this.alive().map(p => p.id);
    if (typeof w === 'object') { const r = c.tg[w.t]?.[0]; return r && 'p' in r ? live(r.p) : r && 'o' in r && this.s.inst[r.o] ? live(this.i(r.o).ctrl) : []; }
    if (w === 'defender') { const d = this.s.inst[c.src]?.atk ?? -1; return live(d >= 0 ? d : c.that); }
    if (w === 'ctrl') { const r = c.tg.flat()[0] ?? c.it[0]; return r && 'o' in r ? live(this.lki.get(r.o)?.ctrl ?? this.s.inst[r.o]?.ctrl) : r && 'p' in r ? live(r.p) : []; }
    return live(c.that ?? this.opps(c.me)[0]?.id);
  }

  /* ---------- moving cards ---------- */
  private detach(id: number) {
    const i = this.i(id), from = this.zone(i.owner, i.zone);
    const k = from.indexOf(id); if (k >= 0) from.splice(k, 1);
  }
  move(id: number, to: Zone, opt: { bottom?: boolean; ctrl?: number; tapped?: boolean } = {}): void {
    const i = this.i(id); if (!i) return;
    const was = i.zone;
    if (was === 'bf') {
      const v = this.view(id);
      this.lki.set(id, { p: v.p, t: v.t, ctrl: i.ctrl, attached: i.attached, ctr: { ...i.ctr } });
      const ctx = { it: [{ o: id, z: i.zc + 1 }] as Ref[], that: i.ctrl };
      if (to === 'gy') {
        if (this.isType(id, 'creature')) { this.s.died++; this.emit('dies', id, ctx); }
        else this.emit('gone', id, ctx);
      }
      if (to !== 'bf') this.emit('leaves', id, ctx);
    }
    this.detach(id);
    i.zc++;
    if (was === 'bf' && i.cmdr && (to === 'gy' || to === 'exile' || to === 'lib')) { to = 'cmd'; }
    if (was === 'stack' && i.cmdr && (to === 'gy' || to === 'exile')) to = 'cmd';
    i.zone = to;
    const kicked = i.kicked, cast = i.wasCast;
    Object.assign(i, { tapped: !!opt.tapped, sick: true, dmg: 0, dtDmg: false, ctr: {}, eot: { p: 0, t: 0, kw: [], cant: [] }, forever: { p: 0, t: 0, kw: [] }, attached: 0, atk: -1, blk: 0, blocked: false, once: 0, goad: -1, playUntil: 0, stun: 0, monstrous: false });
    i.ctrl = to === 'bf' ? opt.ctrl ?? i.ctrl : i.owner;
    i.kicked = to === 'bf' && was === 'stack' ? kicked : false; i.wasCast = to === 'bf' && was === 'stack' ? cast : false;
    if (i.token && to !== 'bf') i.zone = 'exile';
    else {
      const z = this.zone(i.owner, to);
      if (to === 'lib' && !opt.bottom) z.unshift(id); else z.push(id);
    }
    if (was === 'bf') {
      for (const x of this.s.bf) if (this.i(x).attached === id) { this.i(x).attached = 0; }
      // Letting go of something this was in control of.
      const held = this.lki.get(id)!.attached;
      if (held && this.s.inst[held]?.zone === 'bf' && this.s.defs[i.def].ab.some(a => a.k === 'static' && a.s === 'steal')) { const h = this.i(held); h.ctrl = h.owner; h.sick = true; h.atk = -1; h.blk = 0; }
      for (const l of this.s.links.filter(l => l.src === id)) for (const e of l.ids) if (this.s.inst[e]?.zone === 'exile' && !this.i(e).token) this.enter(e, this.i(e).owner);
      this.s.links = this.s.links.filter(l => l.src !== id);
    }
    this.touch();
  }

  enter(id: number, ctrl: number, opt: { tapped?: boolean; on?: number; x?: number } = {}) {
    this.move(id, 'bf', { ctrl, tapped: opt.tapped });
    const i = this.i(id), c = { ...this.ctx(ctrl, id), x: opt.x ?? 0, kicked: i.kicked };
    for (const a of this.def(id).ab) {
      if (a.k !== 'static') continue;
      if (a.s === 'etbTapped') {
        const u = a.unless;
        if (!u) i.tapped = true;
        else if (u.reveal) i.tapped = true;
        else if (u.opps) i.tapped = this.opps(ctrl).length < u.opps;
        else if (u.life) i.tapped = !this.alive().some(p => p.life <= u.life!);
        else { const n = this.s.bf.filter(x => this.match(x, u.f!, ctrl, id)).length; i.tapped = u.n! < 0 ? n > -u.n! : n < u.n!; }
      }
      if (a.s === 'etbCounters' && (!a.cond || this.check(a.cond, c))) i.ctr[a.counter!] = (i.ctr[a.counter!] ?? 0) + this.amount(a.n!, c);
    }
    if (opt.on && this.s.inst[opt.on]?.zone === 'bf') i.attached = opt.on;
    i.came = this.P(ctrl).turns;
    if (i.attached && this.def(id).ab.some(a => a.k === 'static' && a.s === 'steal')) { const h = this.i(i.attached); if (h.ctrl !== ctrl) { h.ctrl = ctrl; h.sick = true; h.atk = -1; h.blk = 0; } }
    this.touch();
    this.emit('enters', id, { it: [this.ref(id)], that: ctrl, x: opt.x });
  }

  createToken(d: CardDef, ctrl: number, opt: { tapped?: boolean; attacking?: number } = {}): number {
    this.s.defs[d.id] ??= d;
    const id = this.make(d.id, ctrl, 'exile', true);
    this.P(ctrl).s.tokens++;
    this.P(ctrl).exile.push(id);
    this.enter(id, ctrl, { tapped: opt.tapped });
    if (opt.attacking !== undefined && opt.attacking >= 0) { this.i(id).atk = opt.attacking; this.i(id).tapped = true; }
    return id;
  }

  /* ---------- events and triggers ---------- */
  emit(e: string, id: number | null, info: Partial<Ctx> & { pl?: number; nth?: number; alone?: boolean; count?: number; spell?: boolean; from?: string; at?: number[] } = {}) {
    const scan = [...this.s.bf];
    if ((e === 'castself' || e === 'cycle') && id) scan.push(id);
    for (const src of scan) {
      const d = this.def(src), me = this.i(src).ctrl;
      for (const a of d.ab) {
        if (a.k !== 'trig') continue;
        if (!a.on.some(w => this.hears(w, e, src, me, id, info))) continue;
        if (a.once) { if (this.i(src).once === this.s.turn) continue; this.i(src).once = this.s.turn; }
        this.queue.push({ a, src, me, ctx: info });
      }
    }
    if ((e === 'dies') && id) {
      const i = this.i(id), l = this.lki.get(id)!;
      for (const [k, c] of [['undying', '+1/+1'], ['persist', '-1/-1']] as const) {
        if (this.def(id).kw.includes(k) && !(l.ctr[c] > 0) && !i.token && !i.cmdr) {
          this.queue.push({ src: id, me: i.owner, ctx: { it: [{ o: id, z: i.zc + 1 }] }, a: { k: 'trig', on: [], text: k, targets: [], do: [{ op: 'gy', o: { k: 'self' }, dest: 'bf' }, { op: 'ctr', o: { k: 'self' }, kind: c, n: 1 }] } });
        }
      }
    }
  }
  private hears(w: Trig['on'][number], e: string, src: number, me: number, id: number | null, info: { pl?: number; nth?: number; alone?: boolean; amt?: number; count?: number; spell?: boolean; from?: string; at?: number[] }): boolean {
    const self = 'self' in w && w.self;
    if (w.e !== e && !(w.e === 'dies' && e === 'gone' && (self || !w.f?.any.some(a => a.types?.includes('creature'))))) return false;
    switch (w.e) {
      case 'upkeep': case 'end': case 'combat': case 'drawstep': case 'main': case 'main2':
        return w.who === 'any' || (w.who === 'you') === (this.s.active === me);
      case 'cast': return (w.who === 'any' || (w.who === 'you') === (info.pl === me)) && (!w.nth || w.nth === info.nth) && (!w.away || this.s.active !== me) && (!w.notHand || info.from !== 'hand') && (!w.at || !!info.at?.some(x => this.match(x, w.at!, me, src))) && this.match(id!, w.f, me, src);
      case 'scry': return info.pl === me;
      case 'castself': case 'unblocked': case 'untapped': case 'hitc': case 'blkc': case 'blkdc': case 'monstrous': return id === src;
      case 'cycle': return w.any ? info.pl === me && id !== src : id === src;
      case 'targeted': return id === src && (w.by === 'any' || (w.by === 'you') === (info.pl === me)) && (!w.spell || !!info.spell);
      case 'draw': return (w.who === 'you') === (info.pl === me) && (!w.nth || w.nth === info.nth);
      case 'gain': return info.pl === me;
      case 'loselife': return info.pl !== me;
      case 'discard': return (w.who === 'you') === (info.pl === me);
      case 'youattack': return info.pl === me && (info.count ?? 0) >= (w.n ?? 1) && (!w.power || this.creatures(me).reduce((n, x) => n + Math.max(0, this.view(x).p), 0) >= w.power);
      case 'sac': return info.pl === me && (!w.f || this.match(id!, w.f, me, src));
      case 'damaged': case 'counters': return id === src;
      case 'blocked': return w.f ? this.match(id!, w.f, me, src) : id === src;
      case 'tapped': return id === src;
      default: {
        if ('alone' in w && w.alone && !info.alone) return false;
        if ('with' in w && w.with && (info.count ?? 0) <= w.with) return false;
        if (self) return id === src;
        if ('attached' in w && w.attached) return this.i(src).attached === id;
        if (id === null) return false;
        // Control is read as it was, for things that have already left.
        return 'f' in w && w.f ? this.match(id, w.f, me, src) : true;
      }
    }
  }

  async flush() {
    if (this.depth > 12) return;
    this.depth++;
    try {
      for (let n = 0; n < 300; n++) {
        this.sba();
        this.end();
        if (!this.queue.length) break;
        const order = this.queue.sort((a, b) => Number(a.me !== this.s.active) - Number(b.me !== this.s.active));
        const q = order.shift()!;
        if (!this.s.inst[q.src] || this.P(q.me).lost) continue;
        const c: Ctx = { ...this.ctx(q.me, q.src), ...q.ctx, me: q.me, src: q.src, tg: [] };
        if (q.a.cond && !this.check(q.a.cond, c)) continue;
        const body = q.a.modes ? await this.pickModes(q.a.modes, c) : q.a;
        if (!body) continue;
        const tg = await this.aim(body, c, q.a.text, false);
        if (!tg) continue;
        c.tg = tg; c.body = body;
        this.log(q.me, `${this.def(q.src).name} triggers`, this.i(q.src).def);
        await this.beat('trigger', { id: q.src, by: q.me });
        this.pointed(tg, q.me, false);
        if (!(await this.answered(q.me, q.src, body, tg, c.x, q.a.text))) continue;
        await this.run(body.do, c);
      }
    } finally { this.depth--; }
  }
  /** Lets the player answer an opponent's ability before it happens. Says whether it still should. */
  private async answered(by: number, src: number, body: Body, tg: Ref[][], x: number, text: string): Promise<boolean> {
    const h = this.s.players.find(p => p.human);
    if (!h || h.lost || h.id === by || !this.s.inst[src]) return true;
    const item: StackItem = { id: this.s.next++, name: this.def(src).name, def: this.i(src).def, by, body, x, tg, text };
    this.s.stack.push(item);
    try { await this.agents[h.id].respond(this, h.id, item); } finally { this.s.stack = this.s.stack.filter(k => k !== item); }
    // With every target gone, there's nothing left for it to do.
    return !(body.targets.length > 0 && tg.flat().length > 0 && !tg.flat().some(r => this.ok(r)));
  }
  /** Tells permanents they've just been targeted. */
  private pointed(tg: Ref[][], pl: number, spell: boolean) { for (const r of tg.flat()) if ('o' in r && this.s.inst[r.o]?.zone === 'bf') this.emit('targeted', r.o, { pl, spell, it: [r] }); }
  private end() {
    const live = this.alive();
    if (!this.s.over && live.length <= 1) { this.s.over = true; this.s.winner = live[0]?.id ?? -1; this.touch(); }
    const h = this.s.players.find(p => p.human);
    if (!this.s.over && h?.lost) { this.s.over = true; this.s.winner = live[0]?.id ?? -1; this.touch(); }
    if (this.s.over) throw new GameOver();
  }

  sba() {
    for (let again = true, n = 0; again && n < 50; n++) {
      again = false;
      for (const p of this.s.players) if (!p.lost && (p.life <= 0 || Object.values(p.cdmg).some(d => d >= 21))) {
        p.lost = true; this.log(p.id, `${pname(p)} ${p.human ? 'are' : 'is'} out`); again = true;
        for (const id of [...this.s.bf]) if (this.s.inst[id].owner === p.id) { this.detach(id); this.i(id).zone = 'exile'; }
        this.dirty = true;
      }
      const legends = new Map<string, number>();
      for (const id of [...this.s.bf]) {
        const i = this.s.inst[id]; if (!i || i.zone !== 'bf') continue;
        const d = this.def(id);
        const a = i.ctr['+1/+1'] ?? 0, b = i.ctr['-1/-1'] ?? 0;
        if (a && b) { const m = Math.min(a, b); i.ctr['+1/+1'] = a - m; i.ctr['-1/-1'] = b - m; this.dirty = true; }
        if (this.isType(id, 'creature')) {
          const v = this.view(id);
          if (v.t <= 0) { this.move(id, i.eot.exile ? 'exile' : 'gy'); again = true; continue; }
          if ((i.dmg >= v.t || i.dtDmg) && !v.kw.has('indestructible')) { this.kill(id); again = true; continue; }
        }
        if (d.subs.includes('aura') && !(i.attached && this.s.inst[i.attached]?.zone === 'bf')) { this.move(id, 'gy'); again = true; continue; }
        if (d.supers.includes('legendary')) {
          const k = i.ctrl + d.name;
          if (legends.has(k)) { this.move(legends.get(k)!, 'gy'); again = true; }
          legends.set(k, id);
        }
      }
    }
  }
  /** Destroy, honouring regeneration and exile-instead effects. */
  kill(id: number) {
    const i = this.i(id);
    if (i.eot.regen) { i.eot.regen--; i.tapped = true; i.dmg = 0; i.dtDmg = false; i.atk = -1; i.blk = 0; this.touch(); return; }
    this.log(i.ctrl, `${this.def(id).name} ${i.eot.exile ? 'is exiled' : 'dies'}`, i.def);
    this.move(id, i.eot.exile ? 'exile' : 'gy');
  }

  /* ---------- targets ---------- */
  legal(r: Ref, spec: TargetSpec, me: number, src: number, x = 0): boolean {
    if ('p' in r) {
      if (spec.what !== 'player' && spec.what !== 'any') return false;
      return !this.P(r.p).lost && !(spec.who === 'opp' && r.p === me);
    }
    const i = this.s.inst[r.o]; if (!i) return false;
    if (spec.what === 'gy') {
      if (i.zone !== 'gy' || (spec.who === 'you' && i.owner !== me)) return false;
      return this.match(r.o, { ...spec.f!, ctrl: undefined, cmc: spec.f!.cmcX ? ['<=', x] : spec.f!.cmc }, me);
    }
    if (spec.what === 'obj' || spec.what === 'any') {
      if (i.zone !== 'bf') return false;
      if (spec.other && r.o === src) return false;
      const v = this.view(r.o), d = this.s.inst[src] ? this.def(src) : undefined;
      if (v.kw.has('shroud') || (v.kw.has('hexproof') && i.ctrl !== me)) return false;
      if (d && [...v.kw].some(k => k.startsWith('protection from ') && d.colors.includes(COLN[k.slice(16)] as never))) return false;
      if (spec.what === 'any') return this.isType(r.o, 'creature') || this.isType(r.o, 'planeswalker');
      return this.match(r.o, spec.f!.cmcX ? { ...spec.f!, cmc: ['<=', x] } : spec.f!, me, src);
    }
    return false;
  }
  candidates(spec: TargetSpec, me: number, src: number, x = 0): Ref[] {
    if (spec.what === 'spell') return this.s.stack.filter(k => k.card && k.card !== src && k.by !== me && this.match(k.card, { ...spec.f!, ctrl: undefined }, me)).map(k => ({ o: k.card!, z: this.i(k.card!).zc }));
    const out: Ref[] = [];
    if (spec.what === 'player' || spec.what === 'any') for (const p of this.alive()) out.push({ p: p.id });
    if (spec.what === 'obj' || spec.what === 'any') for (const id of this.s.bf) out.push(this.ref(id));
    if (spec.what === 'gy') for (const p of this.s.players) for (const id of p.gy) out.push(this.ref(id));
    return out.filter(r => this.legal(r, spec, me, src, x));
  }
  /** Is being hit by target slot `n` a good thing for that target? */
  static helps(b: Body, n: number): boolean {
    const bad = (es: Eff[]): boolean => es.some(e => {
      const at = (s?: Sel) => s?.k === 'target' && s.i === n;
      if ('do' in e) return bad(e.do);
      switch (e.op) {
        case 'dmg': return at(e.o) || (typeof e.who === 'object' && e.who.t === n);
        case 'destroy': case 'exile': case 'bounce': case 'tap': case 'stun': case 'noblock': case 'goad': case 'totop': case 'tobottom': case 'detain': case 'control': case 'exileIfDies': return at(e.o);
        case 'pump': return at(e.o) && !!(e.np || e.nt);
        case 'ctr': return at(e.o) && (e.kind === '-1/-1' || e.kind === 'stun');
        case 'fight': return at(e.b);
        case 'life': return !!e.lose && typeof e.who === 'object' && e.who.t === n;
        case 'discard': case 'mill': case 'edict': case 'exilegy': case 'seize': return typeof e.who === 'object' && (e.who as { t: number }).t === n;
        case 'counter': return true;
        default: return false;
      }
    });
    return !bad(b.do);
  }
  async aim(b: Body, c: Ctx, text: string, cancel: boolean): Promise<Ref[][] | null> {
    const out: Ref[][] = [];
    for (let n = 0; n < b.targets.length; n++) {
      const spec = b.targets[n];
      let from = this.candidates(spec, c.me, c.src, c.x);
      if (n > 0 && spec.other) from = from.filter(r => !out.flat().some(q => same(q, r)));
      if (!from.length) { if (spec.min === 0) { out.push([]); continue; } return null; }
      const good = Game.helps(b, n);
      const max = Math.min(spec.max === 9 ? c.x || 1 : spec.max, from.length);
      const r: Ref[] | null = await this.agents[c.me].ask(this, c.me, { t: 'targets', spec: { ...spec, max, min: Math.min(spec.min, max) }, from, card: this.s.inst[c.src] ? this.i(c.src).def : '', good, text, body: b, index: n, src: c.src, cancel, x: c.x });
      if (!r) return null;
      if (r.length < Math.min(spec.min, max)) return null;
      out.push(r);
    }
    return out;
  }
  private async pickModes(m: { min: number; max: number; list: Body[]; labels: string[] }, c: Ctx): Promise<Body | null> {
    const okay = m.list.map((b, i) => ({ b, i })).filter(({ b }) => b.targets.every(t => t.min === 0 || this.candidates(t, c.me, c.src, c.x).length));
    if (!okay.length) return null;
    const pick: number[] | null = okay.length === 1 && m.min >= 1 ? [0] : await this.agents[c.me].ask(this, c.me, { t: 'mode', labels: okay.map(o => m.labels[o.i]), min: Math.min(m.min, okay.length), max: Math.min(m.max, okay.length), card: this.i(c.src).def, list: okay.map(o => o.b), src: c.src });
    if (!pick || !pick.length) return null;
    return joinBodies(pick.sort().map(k => okay[k].b));
  }

  /* ---------- mana ---------- */
  sources(p: number, opt: { convoke?: Helper; keep?: Set<number> } = {}): Source[] {
    const out: Source[] = [];
    for (const id of this.bf(p)) {
      if (opt.keep?.has(id)) continue;
      const i = this.i(id), d = this.def(id);
      if (i.tapped) continue;
      const creature = this.isType(id, 'creature');
      const v = this.view(id);
      if (v.cant.has('activate')) continue;
      const slow = creature && i.sick && !v.kw.has('haste');
      let best: Source | null = null;
      d.ab.forEach((a, n) => {
        if (a.k !== 'act' || !a.mana || !a.cost.tap || slow) return;
        if (a.cost.sac || a.cost.discard || a.cost.tapOther || a.cost.removeCtr) return;
        if (a.cond && !this.check(a.cond, this.ctx(p, id))) return;
        const e = a.do[0]; if (e.op !== 'mana') return;
        const k = this.amount(e.n, this.ctx(p, id));
        if (k < 1) return;
        let opts = e.opts.map(o => o.repeat(k));
        // "{1}, {T}: Add {W}{U}" nets one mana, so count it as that.
        if (a.cost.mana) { if (total(readCost(a.cost.mana)) !== 1 || opts[0].length < 2) return; opts = [...new Set(opts.flatMap(o => [...o]))]; }
        const hurt = a.do.length > 1 || !!a.cost.life;
        const src: Source = { id, ab: n, opts, hold: (a.cost.sacSelf ? 40 : 0) + (hurt ? 8 : 0) + (creature ? 10 : 0) + opts.length };
        if (!best || src.opts.length > best.opts.length || src.opts[0].length > best.opts[0].length) {
          best = best && !hurt && best.opts[0].length === src.opts[0].length ? { ...src, opts: [...new Set([...best.opts, ...src.opts])] } : best && hurt ? { ...best, opts: [...new Set([...best.opts, ...src.opts])], hold: best.hold + 1 } : src;
        } else best = { ...best, opts: [...new Set([...best.opts, ...src.opts])] };
      });
      if (!best && !slow) for (const { st, id: g } of this.statics('grantMana')) if (this.match(id, st.on as Filter, this.i(g).ctrl, g)) best = { id, ab: -1, opts: st.opts!, hold: 15 };
      if (best) out.push(best);
      else if (opt.convoke === 'artifact') { if (d.types.includes('artifact')) out.push({ id, ab: -1, opts: ['C'], hold: 55, convoke: true }); }
      else if (opt.convoke && creature) out.push({ id, ab: -1, opts: d.colors.length ? [...d.colors] : ['C'], hold: 60, convoke: true });
    }
    return out;
  }
  /** How much mana this player could make right now. */
  ready(p: number) { return this.sources(p).reduce((n, s) => n + s.opts[0].length, 0) + Object.values(this.P(p).mana).reduce((a, b) => a + b, 0); }

  price(p: number, id: number, opt: { x?: number; kick?: boolean; flash?: string } = {}): Need {
    const d = this.def(id), P = this.P(p), i = this.i(id);
    const need = readCost(opt.flash ?? d.mana);
    need.generic += need.x * (opt.x ?? 0);
    if (opt.kick) { const k = d.ab.find(a => a.k === 'kicker'); if (k && k.k === 'kicker') { const q = readCost(k.cost); need.pips.push(...q.pips); need.generic += q.generic; } }
    let less = 0;
    for (const a of d.ab) if (a.k === 'static' && a.s === 'cost' && a.on === 'self' && (!a.cond || this.check(a.cond, this.ctx(p, id)))) less += this.amount(a.n!, this.ctx(p, id));
    for (const { st, id: g } of this.statics('cost')) if (st.on !== 'self' && this.i(g).ctrl === p && this.match(id, { ...st.f!, ctrl: undefined }, p, g) && (!st.cond || this.check(st.cond, this.ctx(p, g)))) less += this.amount(st.n!, this.ctx(p, g));
    if (i.cmdr && i.zone === 'cmd') { if (this.s.start.twist !== 'notax') need.generic += 2 * (P.tax[id] ?? 0); less += P.discount; }
    need.generic = Math.max(0, need.generic - less);
    return need;
  }
  /** What can be tapped to help pay for a card, besides mana. */
  private helper(d: CardDef): Helper { return d.kw.includes('convoke') ? true : d.kw.includes('improvise') ? 'artifact' : false; }
  /** Delve: trims the cost by as few graveyard cards as it takes. Returns how many to exile. */
  private delve(p: number, d: CardDef, need: Need, convoke: Helper): number {
    let k = 0;
    if (d.kw.includes('delve')) while (need.generic > 0 && k < this.P(p).gy.length && !this.plan(p, need, { convoke })) { need.generic--; k++; }
    return k;
  }
  plan(p: number, need: Need, opt: { convoke?: Helper; keep?: Set<number> } = {}): Plan | null { return solve(need, this.P(p).mana, this.sources(p, opt)); }
  async pay(p: number, need: Need, opt: { convoke?: Helper; keep?: Set<number> } = {}): Promise<boolean> {
    const plan = this.plan(p, need, opt);
    if (!plan) return false;
    const P = this.P(p);
    P.mana = {};
    for (const c of plan.float) P.mana[c] = (P.mana[c] ?? 0) + 1;
    for (const { src } of plan.use) this.spendSource(src, p);
    this.touch();
    return true;
  }
  private spendSource(src: Source, p: number) {
    const i = this.i(src.id);
    i.tapped = true;
    if (src.ab >= 0) {
      const a = this.def(src.id).ab[src.ab] as Act;
      for (const e of a.do.slice(1)) if (e.op === 'dmg' || (e.op === 'life' && e.lose)) this.loseLife(p, this.amount(e.n, this.ctx(p, src.id)));
      if (a.cost.life) this.loseLife(p, a.cost.life);
      if (a.cost.sacSelf) { this.emit('sac', src.id, { pl: p }); this.move(src.id, 'gy'); }
    }
    this.emit('tapped', src.id, {});
  }

  /* ---------- playing cards ---------- */
  sorceryOk(p: number) { return this.s.active === p && !this.s.stack.length && (this.s.phase === 'main1' || this.s.phase === 'main2'); }
  private costOk(p: number, id: number, c: Cost): boolean {
    const i = this.i(id), P = this.P(p);
    if (c.tap && (i.tapped || (this.isType(id, 'creature') && i.sick && !this.has(id, 'haste')))) return false;
    if (c.life && P.life <= c.life) return false;
    if (c.discard && P.hand.filter(h => h !== id).length < c.discard) return false;
    if (c.sac && !this.s.bf.some(x => x !== (c.sacSelf ? id : 0) && this.match(x, c.sac!, p, c.sac!.other ? id : 0))) return false;
    if (c.removeCtr && (i.ctr[c.removeCtr.c] ?? 0) < c.removeCtr.n) return false;
    if (c.tapOther && this.s.bf.filter(x => x !== id && this.match(x, c.tapOther!.f, p, id)).length < c.tapOther.n) return false;
    return true;
  }
  private async payExtras(p: number, id: number, c: Cost, card: string): Promise<{ ok: boolean; it?: Ref[] }> {
    const ask = this.agents[p];
    let it: Ref[] | undefined;
    if (c.sac) {
      const from = this.s.bf.filter(x => (x !== id || !c.sacSelf) && this.match(x, c.sac!, p, c.sac!.other ? id : 0));
      const [x] = await ask.ask(this, p, { t: 'pick', from, min: 1, max: 1, why: 'sacrifice', card, good: false }) ?? [];
      if (!x) return { ok: false };
      it = [{ o: x, z: this.i(x).zc + 1 }];
      this.emit('sac', x, { pl: p }); this.move(x, 'gy');
    }
    if (c.discard) {
      const xs: number[] = await ask.ask(this, p, { t: 'pick', from: this.P(p).hand.filter(h => h !== id), min: c.discard, max: c.discard, why: 'discard', card, good: false }) ?? [];
      if (xs.length < c.discard) return { ok: false };
      for (const x of xs) this.discard(p, x);
    }
    if (c.tapOther) this.s.bf.filter(x => x !== id && this.match(x, c.tapOther!.f, p, id)).sort((a, b) => this.view(a).p - this.view(b).p).slice(0, c.tapOther.n).forEach(x => (this.i(x).tapped = true));
    if (c.life) this.loseLife(p, c.life);
    if (c.tap) { this.i(id).tapped = true; this.emit('tapped', id, {}); }
    if (c.removeCtr) this.i(id).ctr[c.removeCtr.c] -= c.removeCtr.n;
    if (c.sacSelf) { this.emit('sac', id, { pl: p }); this.move(id, 'gy'); }
    if (c.discardSelf) this.discard(p, id);
    if (c.exileSelfGy) this.move(id, 'exile');
    this.touch();
    return { ok: true, it };
  }

  /** Why a card can't be played right now, or null when it can. */
  whyNot(p: number, id: number, opt: { free?: boolean; anytime?: boolean } = {}): string | null {
    const i = this.i(id), d = this.def(id), P = this.P(p);
    if (i.owner !== p && i.zone !== 'bf') return 'Not yours';
    const flash = i.zone === 'gy' ? d.ab.find(a => a.k === 'alt') : undefined;
    if (!(i.zone === 'hand' || i.zone === 'cmd' || (i.zone === 'exile' && i.playUntil >= this.s.turn) || flash)) return 'Not in a zone you can play from';
    if (d.types.includes('land')) {
      if (!this.sorceryOk(p)) return 'Lands go down in your main phase';
      if (P.landsLeft < 1 && !opt.free) return 'You already played a land';
      return null;
    }
    if (!opt.anytime && !d.types.includes('instant') && !d.kw.includes('flash') && !this.sorceryOk(p)) return 'Wait for your main phase';
    const spell = d.ab.find(a => a.k === 'spell');
    const okT = (b: Body) => b.targets.every(t => t.min === 0 || this.candidates(t, p, id, 9).length > 0);
    if (spell && spell.k === 'spell') {
      if (!okT(spell)) return 'No legal target';
      if (spell.modes && spell.modes.list.filter(okT).length < Math.max(1, spell.modes.min)) return 'No legal target';
    }
    const en = d.ab.find(a => a.k === 'enchant');
    if (en && en.k === 'enchant' && !this.candidates({ what: 'obj', f: en.f, min: 1, max: 1 }, p, id).length) return 'Nothing to enchant';
    if (d.subs.includes('aura') && !en) return null;
    for (const a of d.ab) if (a.k === 'addcost' && !opt.free) { if (!this.costOk(p, id, a.cost)) return 'Can’t pay the extra cost'; }
    if (!opt.free) {
      const need = this.price(p, id, { flash: flash && flash.k === 'alt' ? flash.cost : undefined });
      for (const a of d.ab) if (a.k === 'addcost' && a.cost.mana) { const q = readCost(a.cost.mana); need.pips.push(...q.pips); need.generic += q.generic; }
      this.delve(p, d, need, this.helper(d));
      if (!this.plan(p, need, { convoke: this.helper(d) })) {
        const short = total(need) - this.ready(p);
        return short > 0 ? `Needs ${short} more mana` : 'Missing a color of mana';
      }
    }
    return null;
  }

  async playLand(p: number, id: number, free = false) {
    if (!free) this.P(p).landsLeft--;
    this.log(p, `${pname(this.P(p))} play${this.P(p).human ? '' : 's'} ${this.def(id).name}`, this.i(id).def);
    this.enter(id, p);
    await this.beat('land', { id, by: p });
    await this.flush();
  }

  async cast(p: number, id: number, opt: { free?: boolean; anytime?: boolean; aim?: Ref } = {}): Promise<boolean> {
    if (this.whyNot(p, id, opt)) return false;
    const i = this.i(id), d = this.def(id), P = this.P(p), agent = this.agents[p];
    if (d.types.includes('land')) { await this.playLand(p, id, opt.free); return true; }
    const flashAb = i.zone === 'gy' ? d.ab.find(a => a.k === 'alt') : undefined;
    const flash = flashAb && flashAb.k === 'alt' ? flashAb.cost : undefined;
    const convoke = this.helper(d);
    const c = this.ctx(p, id);
    // X, kicker, modes and targets are all settled before anything is spent.
    if (readCost(d.mana).x) {
      let max = 0;
      while (max < 30 && this.plan(p, this.price(p, id, { x: max + 1, flash }), { convoke })) max++;
      if (opt.free) max = 10;
      const x = await agent.ask(this, p, { t: 'x', max, card: i.def, id });
      if (x === null) return false;
      c.x = x;
    }
    const add = d.ab.filter(a => a.k === 'addcost').map(a => (a as { cost: Cost }).cost);
    const price = (kick: boolean) => { const n = this.price(p, id, { x: c.x, kick, flash }); for (const a of add) if (a.mana) { const q = readCost(a.mana); n.pips.push(...q.pips); n.generic += q.generic; } return n; };
    const kicked = d.ab.some(a => a.k === 'kicker') && !opt.free && !!this.plan(p, price(true), { convoke });
    c.kicked = kicked;
    const spell = d.ab.find(a => a.k === 'spell');
    let body: Body = { targets: [], do: [] };
    if (spell && spell.k === 'spell') {
      if (spell.modes) {
        const m = await this.pickModes(spell.modes, c); if (!m) return false;
        body = joinBodies([{ targets: spell.targets, do: spell.do }, m]);
      } else body = spell;
    }
    const en = d.ab.find(a => a.k === 'enchant');
    if (en && en.k === 'enchant') body = { targets: [{ what: 'obj', f: en.f, min: 1, max: 1 }], do: d.tags.includes('removal') ? [{ op: 'detain', o: { k: 'target', i: 0 } }] : [] };
    let tg: Ref[][] | null;
    if (opt.aim && body.targets.length && this.candidates(body.targets[0], p, id, c.x).some(r => same(r, opt.aim!))) {
      const restB: Body = { targets: body.targets.slice(1), do: body.do };
      const more = restB.targets.length ? await this.aim(restB, c, d.text, true) : [];
      tg = more && [[opt.aim], ...more];
    } else tg = await this.aim(body, c, d.text, true);
    if (!tg) return false;
    // Ward is paid automatically when there's mana for it.
    const need = price(kicked);
    let warded = false;
    const dug = opt.free ? 0 : this.delve(p, d, need, convoke);
    if (!opt.free) {
      let w = 0;
      for (const r of tg.flat()) if ('o' in r && this.i(r.o).zone === 'bf' && this.i(r.o).ctrl !== p && this.has(r.o, 'ward')) w += this.def(r.o).kwN.ward ?? 2;
      if (w) { if (this.plan(p, { ...need, generic: need.generic + w }, { convoke })) need.generic += w; else warded = true; }
      if (!this.plan(p, need, { convoke })) return false;
    }
    if (!opt.free) {
      for (const a of add) { const r = await this.payExtras(p, id, { ...a, mana: undefined }, i.def); if (!r.ok) return false; if (r.it) c.it = r.it; }
      if (!(await this.pay(p, need, { convoke }))) return false;
      // Lands and cheap cards go first.
      for (const x of [...P.gy].filter(x => x !== id).sort((a, b) => this.def(a).cmc - this.def(b).cmc).slice(0, dug)) this.move(x, 'exile');
    }
    if (i.cmdr && i.zone === 'cmd') { P.tax[id] = (P.tax[id] ?? 0) + 1; if (!P.s.cmdTurn) P.s.cmdTurn = P.turns; }
    const from = i.zone;
    this.detach(id); i.zone = 'stack'; i.ctrl = p; i.zc++; i.kicked = kicked; i.wasCast = true;
    P.t.cast++; P.s.maxCast = Math.max(P.s.maxCast, P.t.cast);
    const item: StackItem = { id: this.s.next++, card: id, name: d.name, def: i.def, by: p, body, x: c.x, tg };
    this.s.stack.push(item);
    this.log(p, `${pname(P)} cast${P.human ? '' : 's'} ${d.name}${c.x ? ` for X = ${c.x}` : ''}${tg.flat().length ? ` on ${tg.flat().map(r => this.nameOf(r)).join(', ')}` : ''}`, i.def);
    this.touch();
    this.emit('cast', id, { pl: p, nth: P.t.cast, it: [this.ref(id)], from, at: tg.flat().flatMap(r => ('o' in r ? [r.o] : [])) });
    this.emit('castself', id, { pl: p, it: [this.ref(id)] });
    this.pointed(tg, p, true);
    const before = this.s.players.reduce((n, q) => n + q.t.cast, 0) - 1;
    await this.beat('cast', { id, by: p });
    await this.flush();
    if (warded) { item.countered = true; this.log(p, `Ward counters ${d.name}`); }
    if (d.kw.includes('cascade')) await this.cascade(p, d.cmc);
    for (let k = 1; k < this.s.players.length; k++) {
      const q = (p + k) % this.s.players.length;
      if (!this.P(q).lost && !item.countered) await this.agents[q].respond(this, q, item);
    }
    this.s.stack = this.s.stack.filter(x => x !== item);
    if (item.countered) {
      this.move(id, 'gy');
      await this.beat('countered', { id, by: p });
    } else {
      const perm = !d.types.includes('instant') && !d.types.includes('sorcery');
      if (perm) {
        const on = d.subs.includes('aura') ? tg[0]?.[0] : undefined;
        if (d.subs.includes('aura') && !(on && this.ok(on))) this.move(id, 'gy');
        else this.enter(id, p, { on: on && 'o' in on ? on.o : undefined, x: c.x });
        await this.beat('resolve', { id, by: p });
      } else {
        c.tg = tg; c.body = body;
        const fizz = body.targets.length > 0 && tg.flat().length > 0 && !tg.flat().some(r => this.ok(r) || this.s.stack.some(k => 'o' in r && k.card === r.o));
        if (!fizz) await this.run(body.do, c);
        // Storm: again for each spell that came before it this turn.
        if (d.kw.includes('storm')) for (let k = 0; k < Math.min(before, 30); k++) { c.it = []; await this.run(body.do, c); }
        if (this.i(id).zone === 'stack') this.move(id, flash ? 'exile' : kicked && d.ab.some(a => a.k === 'kicker' && a.back) ? 'hand' : 'gy');
        await this.beat('resolve', { id, by: p });
      }
    }
    this.touch();
    await this.flush();
    return true;
  }
  nameOf(r: Ref) { return 'p' in r ? (this.P(r.p).human ? 'you' : this.P(r.p).name) : this.s.inst[r.o] ? this.def(r.o).name : 'nothing'; }

  private async cascade(p: number, cmc: number) {
    const P = this.P(p), seen: number[] = [];
    while (P.lib.length) {
      const id = P.lib.shift()!; this.i(id).zone = 'exile';
      const d = this.def(id);
      if (!d.types.includes('land') && d.cmc < cmc && !d.left.length) {
        P.exile.push(id); this.i(id).playUntil = this.s.turn;
        await this.cast(p, id, { free: true, anytime: true });
        if (this.i(id).zone === 'exile') { this.detach(id); seen.push(id); }
        break;
      }
      seen.push(id);
    }
    for (const id of this.shuffle(seen)) { this.i(id).zone = 'lib'; P.lib.push(id); }
    this.touch();
  }

  whyNotAct(p: number, id: number, n: number): string | null {
    const i = this.i(id), a = this.def(id).ab[n];
    if (!a || a.k !== 'act') return 'No such ability';
    const from = a.from ?? 'bf';
    if (i.zone !== from || (from === 'bf' ? i.ctrl : i.owner) !== p) return 'Not available';
    if (from === 'bf' && this.view(id).cant.has('activate')) return 'Its abilities are locked';
    if (a.sorcery && !this.sorceryOk(p)) return 'Wait for your main phase';
    if (a.early && this.s.attackDone) return 'Only before attacking';
    if (a.cond && !this.check(a.cond, this.ctx(p, id))) return 'Not yet. Check what it needs';
    if (a.once && i.once === this.s.turn) return 'Once each turn';
    if (a.crew) {
      if (i.eot.kw.includes('crewed')) return 'Already crewed';
      const pw = this.creatures(p).filter(x => x !== id && !this.i(x).tapped).reduce((s, x) => s + Math.max(0, this.view(x).p), 0);
      return pw >= a.crew ? null : 'Not enough crew';
    }
    if (!this.costOk(p, id, a.cost)) return a.cost.tap && i.tapped ? 'Already tapped' : 'Can’t pay the cost';
    if (!a.targets.every(t => t.min === 0 || this.candidates(t, p, id, 9).length)) return 'No legal target';
    if (a.cost.mana && !this.plan(p, readCost(a.cost.mana), { keep: new Set(a.cost.tap || a.cost.sacSelf ? [id] : []) })) return 'Not enough mana';
    return null;
  }
  async activate(p: number, id: number, n: number, aim?: Ref): Promise<boolean> {
    if (this.whyNotAct(p, id, n)) return false;
    const a = this.def(id).ab[n] as Act, i = this.i(id), c = this.ctx(p, id);
    if (a.crew) {
      let need = a.crew;
      for (const x of this.creatures(p).filter(x => x !== id && !this.i(x).tapped).sort((q, r) => this.view(q).p - this.view(r).p)) { if (need <= 0) break; if (this.view(x).p < 1) continue; this.i(x).tapped = true; need -= this.view(x).p; }
      i.eot.kw.push('crewed'); this.log(p, `${this.def(id).name} is crewed`, i.def); this.touch(); return true;
    }
    if (a.cost.mana && readCost(a.cost.mana).x) {
      let max = 0; const q = readCost(a.cost.mana), keep = new Set(a.cost.tap ? [id] : []);
      while (max < 30 && this.plan(p, { ...q, generic: q.generic + q.x * (max + 1) }, { keep })) max++;
      const x = await this.agents[p].ask(this, p, { t: 'x', max, card: i.def, id }); if (x === null) return false;
      c.x = x;
    }
    let tg: Ref[][] | null = aim && a.targets.length === 1 && this.candidates(a.targets[0], p, id, c.x).some(r => same(r, aim)) ? [[aim]] : null;
    tg ??= await this.aim(a, c, a.text, true);
    if (!tg) return false;
    if (a.cost.mana) {
      const q = readCost(a.cost.mana); q.generic += q.x * c.x;
      if (!(await this.pay(p, q, { keep: new Set(a.cost.tap || a.cost.sacSelf ? [id] : []) }))) return false;
    }
    if (a.once) i.once = this.s.turn;
    const r = await this.payExtras(p, id, a.cost, i.def);
    if (!r.ok) return false;
    if (r.it) c.it = r.it;
    if (a.cost.discardSelf && /cycling/i.test(a.text)) this.emit('cycle', id, { pl: p });
    c.tg = tg; c.body = a;
    this.pointed(tg, p, false);
    if (!a.mana) {
      this.log(p, `${pname(this.P(p))} use${this.P(p).human ? '' : 's'} ${this.def(id).name}${tg.flat().length ? ` on ${tg.flat().map(x => this.nameOf(x)).join(', ')}` : ''}`, i.def);
      await this.beat('activate', { id, by: p });
    }
    if (a.mana || await this.answered(p, id, a, tg, c.x, a.text)) await this.run(a.do, c);
    this.touch();
    await this.flush();
    return true;
  }

  /* ---------- effects ---------- */
  loseLife(p: number, n: number) { const P = this.P(p); if (n <= 0 || P.lost) return; P.life -= n; P.t.lostLife += n; this.emit('loselife', null, { pl: p, amt: n }); this.touch(); }
  gain(p: number, n: number) { const P = this.P(p); if (n <= 0 || P.lost) return; P.life += n; P.t.gained += n; P.s.gained += n; this.emit('gain', null, { pl: p, amt: n }); this.touch(); }
  draw(p: number, n = 1) {
    const P = this.P(p);
    for (let k = 0; k < n; k++) {
      const id = P.lib.shift();
      if (id === undefined) { P.life = Math.min(P.life, 0); this.log(p, `${pname(P)} ran out of cards`); break; }
      this.i(id).zone = 'hand'; this.i(id).zc++; P.hand.push(id); P.t.drew++; P.s.drew++;
      this.emit('draw', id, { pl: p, nth: P.t.drew, that: p });
    }
    this.touch();
  }
  discard(p: number, id: number) { this.log(p, `${pname(this.P(p))} discard${this.P(p).human ? '' : 's'} ${this.def(id).name}`, this.i(id).def); this.move(id, 'gy'); this.emit('discard', id, { pl: p, that: p }); }
  hurt(src: number, r: Ref, n: number, combat = false) {
    if (n <= 0 || !this.ok(r)) return;
    const S = this.s.inst[src], v = S?.zone === 'bf' ? this.view(src) : undefined, kw = v?.kw ?? new Set(S ? this.def(src).kw : []);
    const me = S?.ctrl ?? 0;
    if ('p' in r) {
      const P = this.P(r.p);
      P.life -= n; P.t.lostLife += n;
      this.emit('loselife', null, { pl: r.p, amt: n });
      if (me !== r.p) { this.P(me).t.dealt += n; this.P(me).s.maxDealt = Math.max(this.P(me).s.maxDealt, this.P(me).t.dealt); }
      if (combat && S?.cmdr) { P.cdmg[src] = (P.cdmg[src] ?? 0) + n; this.P(me).s.cdmg += n; }
      if (combat) this.emit('hits', src, { it: [this.ref(src)], that: r.p, amt: n });
    } else {
      const i = this.i(r.o); if (i.zone !== 'bf') return;
      const d = S ? this.def(src) : undefined;
      if (d && [...this.view(r.o).kw].some(k => k.startsWith('protection from ') && d.colors.includes(COLN[k.slice(16)] as never))) return;
      if (kw.has('wither')) i.ctr['-1/-1'] = (i.ctr['-1/-1'] ?? 0) + n; else i.dmg += n;
      if (kw.has('deathtouch')) i.dtDmg = true;
      this.emit('damaged', r.o, { amt: n, it: [r] });
      if (combat) this.emit('hitc', src, { it: [r], amt: n, that: i.ctrl });
    }
    if (kw.has('lifelink')) this.gain(me, n);
    this.touch();
  }

  async run(es: Eff[], c: Ctx): Promise<void> {
    for (const e of es) { await this.one(e, c); if (this.s.over) return; }
  }
  private async pickSel(s: Sel, c: Ctx, good: boolean): Promise<Ref[]> {
    if (s.k !== 'pick') return this.sel(s, c);
    const from = this.s.bf.filter(x => this.match(x, s.f, c.me, c.src));
    if (!from.length) return [];
    const n = Math.min(s.n, from.length);
    const ids: number[] = from.length === n ? from : await this.agents[c.me].ask(this, c.me, { t: 'pick', from, min: n, max: n, why: 'choose', card: this.s.inst[c.src] ? this.i(c.src).def : '', good }) ?? [];
    const r = ids.map(x => this.ref(x));
    c.it = r;
    return r;
  }
  private objs(r: Ref[]) { return r.filter((x): x is { o: number; z: number } => 'o' in x && this.ok(x)).map(x => x.o); }

  private async one(e: Eff, c: Ctx): Promise<void> {
    const A = this.agents[c.me], card = this.s.inst[c.src] ? this.i(c.src).def : '';
    const N = (a: Amount) => Math.max(0, this.amount(a, c));
    switch (e.op) {
      case 'draw': { const n = N(e.n); for (const p of this.whos(e.who, c)) this.draw(p, n); return; }
      case 'discard': {
        for (const p of this.whos(e.who, c)) {
          const H = this.P(p).hand, n = Math.min(N(e.n), H.length);
          if (!n) continue;
          const ids: number[] = e.all || n === H.length ? H.slice(0, n) : e.rand ? this.shuffle([...H]).slice(0, n) : await this.agents[p].ask(this, p, { t: 'pick', from: [...H], min: n, max: n, why: 'discard', card, good: false });
          for (const id of ids) this.discard(p, id);
        }
        return;
      }
      case 'seize': {
        for (const p of this.whos(e.who, c)) {
          const from = this.P(p).hand.filter(id => this.match(id, { ...e.f, ctrl: undefined }, c.me));
          if (!from.length) continue;
          const [id]: number[] = await A.ask(this, c.me, { t: 'pick', from, min: 1, max: 1, why: 'seize', card, good: true });
          if (id) { if (e.exile) this.move(id, 'exile'); else this.discard(p, id); }
        }
        return;
      }
      case 'dmg': {
        const src = e.src ? this.objs(this.sel(e.src, c))[0] ?? c.src : c.src;
        const n = N(e.n);
        if (e.o) for (const r of await this.pickSel(e.o, c, false)) this.hurt(src, r, n);
        else for (const p of this.whos(e.who, c)) this.hurt(src, { p }, n);
        return;
      }
      case 'destroy': for (const id of this.objs(await this.pickSel(e.o, c, false))) if (this.i(id).zone === 'bf' && !this.has(id, 'indestructible')) { if (e.hard) this.i(id).eot.regen = 0; this.kill(id); } return;
      case 'exile': {
        const ids = this.objs(await this.pickSel(e.o, c, false));
        for (const id of ids) this.move(id, 'exile');
        c.it = ids.map(x => this.ref(x));
        if (e.until && this.i(c.src)?.zone === 'bf') this.s.links.push({ src: c.src, ids });
        return;
      }
      case 'bounce': for (const id of this.objs(await this.pickSel(e.o, c, false))) if (['bf', 'gy', 'exile'].includes(this.i(id).zone)) this.move(id, 'hand'); return;
      case 'totop': for (const id of this.objs(await this.pickSel(e.o, c, false))) this.move(id, 'lib'); return;
      case 'tobottom': for (const id of this.objs(await this.pickSel(e.o, c, false))) this.move(id, 'lib', { bottom: true }); return;
      case 'tap': for (const id of this.objs(await this.pickSel(e.o, c, false))) { this.i(id).tapped = true; this.emit('tapped', id, {}); } this.touch(); return;
      case 'untap': for (const id of this.objs(await this.pickSel(e.o, c, true))) this.untap(id); this.touch(); return;
      case 'sac': for (const id of this.objs(this.sel(e.o, c))) if (this.i(id).zone === 'bf') { this.emit('sac', id, { pl: this.i(id).ctrl }); this.move(id, 'gy'); } return;
      case 'stun': for (const id of this.objs(this.sel(e.o, c))) this.i(id).stun++; this.touch(); return;
      case 'detain': for (const id of this.objs(this.sel(e.o, c))) this.i(id).eot.cant.push('attack', 'block', 'activate'); this.touch(); return;
      case 'noblock': for (const id of this.objs(this.sel(e.o, c))) this.i(id).eot.cant.push('block'); this.touch(); return;
      case 'goad': for (const id of this.objs(this.sel(e.o, c))) this.i(id).goad = c.me; this.touch(); return;
      case 'regen': for (const id of this.objs(this.sel(e.o, c))) this.i(id).eot.regen = (this.i(id).eot.regen ?? 0) + 1; return;
      case 'exileIfDies': for (const id of this.objs(this.sel(e.o, c))) this.i(id).eot.exile = true; return;
      case 'copy': {
        for (const id of this.objs(this.sel(e.o, c))) { const n = this.createToken(this.def(id), c.me); c.it = [this.ref(n)]; }
        return;
      }
      case 'populate': {
        const from = this.creatures(c.me).filter(x => this.i(x).token).sort((a, b) => this.view(b).p - this.view(a).p);
        if (from[0]) this.createToken(this.def(from[0]), c.me); return;
      }
      case 'life': { const n = N(e.n); for (const p of this.whos(e.who, c)) e.lose ? this.loseLife(p, n) : this.gain(p, n); c.amt = e.lose ? n * this.whos(e.who, c).length : n; return; }
      case 'token': {
        const n = Math.min(N(e.n), 40), d = tokenDef(e.tok), ids: number[] = [];
        for (const p of this.whos(e.who, c)) {
          const at = e.attacking ? this.s.inst[c.src]?.atk ?? -1 : -1;
          for (let k = 0; k < n; k++) ids.push(this.createToken(d, p, { tapped: e.tapped, attacking: e.attacking ? (at >= 0 ? at : this.opps(p)[0]?.id) : undefined }));
        }
        c.it = ids.map(x => this.ref(x));
        return;
      }
      case 'investigate': this.createToken(tokenDef(knownToken('clue')), c.me); return;
      case 'ctr': {
        const n = N(e.n);
        for (const id of this.objs(await this.pickSel(e.o, c, e.kind !== '-1/-1'))) {
          if (this.i(id).zone !== 'bf' || !n) continue;
          if (e.kind === 'stun') this.i(id).stun += n; else this.i(id).ctr[e.kind] = (this.i(id).ctr[e.kind] ?? 0) + n;
          if (e.kind === '+1/+1') this.emit('counters', id, { amt: n, it: [this.ref(id)] });
        }
        this.touch(); return;
      }
      case 'proliferate': {
        for (const id of this.s.bf) { const i = this.i(id); for (const k of Object.keys(i.ctr)) if (i.ctr[k] > 0 && (k === '-1/-1' ? i.ctrl !== c.me : i.ctrl === c.me)) i.ctr[k]++; }
        this.touch(); return;
      }
      case 'pump': {
        const p = this.amount(e.p, c) * (e.np ? -1 : 1), t = this.amount(e.t, c) * (e.nt ? -1 : 1);
        for (const id of this.objs(await this.pickSel(e.o, c, !(e.np || e.nt)))) { const b = e.forever ? this.i(id).forever : this.i(id).eot; b.p += p; b.t += t; b.kw.push(...e.kw); }
        this.touch(); return;
      }
      case 'fight': {
        const [a] = this.objs(this.sel(e.a, c)), [b] = this.objs(this.sel(e.b, c));
        if (a === undefined || b === undefined) return;
        const pa = this.view(a).p, pb = this.view(b).p;
        this.hurt(a, this.ref(b), pa); this.hurt(b, this.ref(a), pb); return;
      }
      case 'back': for (const r of this.sel(e.o, c)) if ('o' in r && ['exile', 'gy'].includes(this.i(r.o).zone) && !this.i(r.o).token) { this.enter(r.o, this.i(r.o).owner); c.it = [this.ref(r.o)]; } return;
      case 'shufflein': for (const id of this.objs(this.sel(e.o, c))) { const o = this.i(id).owner; this.move(id, 'lib'); this.shuffle(this.P(o).lib); } return;
      case 'protect': {
        const ids = this.objs(this.sel(e.o, c)); if (!ids.length) return;
        const names = Object.keys(COLN).filter(k => k !== 'colorless');
        const k: number = (await A.ask(this, c.me, { t: 'mode', labels: names.map(n => n[0].toUpperCase() + n.slice(1)), min: 1, max: 1, card, list: [], src: c.src }))?.[0] ?? 0;
        for (const id of ids) this.i(id).eot.kw.push(`protection from ${names[k]}`);
        this.log(c.me, `Protection from ${names[k]}`); this.touch(); return;
      }
      case 'byhand': await A.guide?.(this, c.me, e.text, c.src); return;
      case 'later': (this.s.later ??= []).push({ at: e.at, not: this.s.phase === (e.at === 'end' ? 'end' : 'untap') ? this.s.turn : 0, me: c.me, src: c.src, it: c.it, tg: c.tg, amt: c.amt, x: c.x, do: e.do }); return;
      case 'amass': {
        const n = N(e.n); let [army] = this.creatures(c.me).filter(x => this.def(x).subs.includes('army'));
        army ??= this.createToken(tokenDef({ name: `${e.sub[0].toUpperCase() + e.sub.slice(1)} Army`, p: 0, t: 0, types: ['creature'], subs: [e.sub, 'army'], colors: ['B'], kw: [] }), c.me);
        this.i(army).ctr['+1/+1'] = (this.i(army).ctr['+1/+1'] ?? 0) + n; c.it = [this.ref(army)]; this.emit('counters', army, { amt: n, it: c.it }); this.touch(); return;
      }
      case 'bolster': {
        const [w] = this.creatures(c.me).sort((a, b) => this.view(a).t - this.view(b).t || this.view(b).p - this.view(a).p), n = N(e.n);
        if (w && n) { this.i(w).ctr['+1/+1'] = (this.i(w).ctr['+1/+1'] ?? 0) + n; this.emit('counters', w, { amt: n, it: [this.ref(w)] }); this.touch(); } return;
      }
      case 'tick': { const i = this.s.inst[c.src]; if (i?.zone !== 'bf') return; const had = i.ctr[e.c] ?? 0; i.ctr[e.c] = Math.max(0, had - 1); if (e.c === 'fade' ? had < 1 : had <= 1) { this.emit('sac', c.src, { pl: i.ctrl }); this.move(c.src, 'gy'); } this.touch(); return; }
      case 'search': {
        const S = e.who ? this.whos(e.who, c)[0] : c.me; if (S === undefined) return;
        const P = this.P(S), from = P.lib.filter(id => this.match(id, { ...e.f, ctrl: undefined }, S));
        if (from.length) {
          // One of each card is enough to choose from.
          const uniq = [...new Map(from.map(id => [this.i(id).def, id])).values()];
          const ids: number[] = await this.agents[S].ask(this, S, { t: 'pick', from: e.n > 1 ? from.filter((id, k) => from.findIndex(q => this.i(q).def === this.i(id).def) >= k - 1) : uniq, min: 0, max: e.n, why: e.dest === 'bf' || this.def(from[0]).types.includes('land') ? 'land' : 'search', card, good: true }) ?? [];
          for (const id of ids) { if (e.dest === 'bf') this.enter(id, S, { tapped: e.tapped }); else if (e.dest === 'hand') this.move(id, 'hand'); }
          this.shuffle(P.lib);
          if (e.dest === 'top') for (const id of ids) { P.lib.splice(P.lib.indexOf(id), 1); P.lib.unshift(id); }
          if (ids.length) this.log(S, `${pname(P)} ${P.human ? 'find' : 'finds'} ${ids.map(id => this.def(id).name).join(', ')}`);
        }
        this.touch(); return;
      }
      case 'mill': for (const p of this.whos(e.who, c)) for (let k = N(e.n); k > 0 && this.P(p).lib.length; k--) this.move(this.P(p).lib[0], 'gy'); return;
      case 'scry': case 'surveil': {
        const P = this.P(c.me), top = P.lib.slice(0, N(e.n)); if (!top.length) return;
        const away: number[] = await A.ask(this, c.me, { t: 'top', cards: top, to: e.op === 'scry' ? 'bottom' : 'gy' }) ?? [];
        for (const id of away) this.move(id, e.op === 'scry' ? 'lib' : 'gy', { bottom: true });
        this.emit('scry', null, { pl: c.me });
        this.touch(); return;
      }
      case 'toplook': return;
      case 'look': {
        const P = this.P(c.me), top = P.lib.slice(0, N(e.n)); if (!top.length) return;
        const from = e.f ? top.filter(id => this.match(id, { ...e.f!, ctrl: undefined }, c.me)) : top;
        const ids: number[] = e.all ? from : from.length ? await A.ask(this, c.me, { t: 'pick', from, min: e.f ? 0 : Math.min(e.take, from.length), max: Math.min(e.take, from.length), why: 'take', card, good: true }) ?? [] : [];
        for (const id of top) if (e.dest === 'bf' && ids.includes(id)) this.enter(id, c.me, { tapped: e.tapped }); else this.move(id, ids.includes(id) ? 'hand' : e.rest === 'gy' ? 'gy' : 'lib', { bottom: true });
        return;
      }
      case 'impulse': {
        const P = this.P(c.me);
        for (let k = N(e.n); k > 0 && P.lib.length; k--) { const id = P.lib[0]; this.move(id, 'exile'); this.i(id).playUntil = this.s.turn + (e.long ? this.alive().length : 0); }
        return;
      }
      case 'gy': {
        for (const id of this.objs(this.sel(e.o, c).length ? this.sel(e.o, c) : c.it)) {
          if (this.i(id).zone !== 'gy' || this.i(id).token) continue;
          if (e.dest === 'bf') { if (!this.def(id).subs.includes('aura')) { this.enter(id, e.mine ? c.me : this.i(id).owner, { tapped: e.tapped }); c.it = [this.ref(id)]; } }
          else this.move(id, e.dest === 'hand' ? 'hand' : 'lib');
        }
        return;
      }
      case 'edict': {
        for (const p of this.whos(e.who, c)) {
          const from = this.s.bf.filter(id => this.i(id).ctrl === p && this.match(id, { ...e.f, ctrl: undefined, other: e.f.other }, p, c.src)), n = Math.min(N(e.n), from.length);
          if (!n) continue;
          const ids: number[] = from.length === n ? from : await this.agents[p].ask(this, p, { t: 'pick', from, min: n, max: n, why: 'sacrifice', card, good: false });
          for (const id of ids) { this.emit('sac', id, { pl: p }); this.move(id, 'gy'); }
        }
        return;
      }
      case 'counter': {
        const r = c.tg.flat().find(x => 'o' in x), k = r && 'o' in r ? this.s.stack.find(x => x.card === r.o) : undefined;
        if (!k) return;
        if (e.unless && this.plan(k.by, { pips: [], generic: e.unless, x: 0 })) { await this.pay(k.by, { pips: [], generic: e.unless, x: 0 }); this.log(k.by, `${pname(this.P(k.by))} pay${this.P(k.by).human ? '' : 's'} ${e.unless}`); return; }
        k.countered = true; this.log(c.me, `${k.name} is countered`, k.def); this.touch(); return;
      }
      case 'mana': {
        const P = this.P(c.me);
        const opt = e.opts.length === 1 ? e.opts[0] : e.opts[(await A.ask(this, c.me, { t: 'mode', labels: e.opts.map(o => [...o].map(x => `{${x}}`).join('')), min: 1, max: 1, card, list: [], src: c.src }))?.[0] ?? 0];
        for (let k = N(e.n); k > 0; k--) for (const x of opt) P.mana[x] = (P.mana[x] ?? 0) + 1;
        this.touch(); return;
      }
      case 'control': {
        for (const id of this.objs(this.sel(e.o, c))) { const i = this.i(id); if (e.eot && i.eot.ctrlBack === undefined) i.eot.ctrlBack = i.ctrl; i.ctrl = c.me; i.sick = true; i.atk = -1; i.blk = 0; }
        this.touch(); return;
      }
      case 'blink': for (const id of this.objs(await this.pickSel(e.o, c, true))) { if (this.i(id).token) { this.move(id, 'exile'); continue; } const cm = this.i(id).cmdr; this.i(id).cmdr = false; this.move(id, 'exile'); this.i(id).cmdr = cm; this.enter(id, this.i(id).owner); } return;
      case 'attach': { const [to] = this.objs(this.sel(e.o, c)); if (to !== undefined && this.s.inst[c.src]?.zone === 'bf') this.i(c.src).attached = to; this.touch(); return; }
      case 'fog': this.s.fog = true; return;
      case 'extraLand': this.P(c.me).landsLeft++; this.touch(); return;
      case 'handToLand': {
        const from = this.P(c.me).hand.filter(id => this.def(id).types.includes('land')); if (!from.length) return;
        const [id]: number[] = await A.ask(this, c.me, { t: 'pick', from, min: 0, max: 1, why: 'land', card, good: true }) ?? [];
        if (id) this.enter(id, c.me, { tapped: true }); return;
      }
      case 'explore': {
        const P = this.P(c.me), id = P.lib[0]; if (id === undefined) return;
        if (this.def(id).types.includes('land')) this.move(id, 'hand');
        else { const [t] = this.objs(c.tg.flat().length ? c.tg.flat() : c.it.length ? c.it : [this.ref(c.src)]); if (t !== undefined && this.i(t).zone === 'bf') this.i(t).ctr['+1/+1'] = (this.i(t).ctr['+1/+1'] ?? 0) + 1; const away: number[] = await A.ask(this, c.me, { t: 'top', cards: [id], to: 'gy' }) ?? []; if (away.length) this.move(id, 'gy'); }
        this.touch(); return;
      }
      case 'exilegy': for (const p of this.whos(e.who, c)) for (const id of [...this.P(p).gy]) this.move(id, 'exile'); return;
      case 'wheel': for (const p of this.whos(e.who, c)) { for (const id of [...this.P(p).hand]) this.discard(p, id); this.draw(p, e.n); } return;
      case 'shuffle': this.shuffle(this.P(c.me).lib); return;
      case 'monstrous': if (this.s.inst[c.src]) { this.i(c.src).monstrous = true; this.emit('monstrous', c.src, { it: [this.ref(c.src)] }); } return;
      case 'cascade': return;
      case 'may': {
        if (e.cost && !(this.costOk(c.me, c.src, e.cost) && (!e.cost.mana || this.plan(c.me, readCost(e.cost.mana))))) return;
        const yes = await A.ask(this, c.me, { t: 'yes', text: c.body && 'text' in c.body ? String((c.body as Trig).text) : this.s.inst[c.src] ? this.def(c.src).text : '', card, body: { targets: c.body?.targets ?? [], do: e.do } });
        if (!yes) return;
        if (e.cost) { if (e.cost.mana && !(await this.pay(c.me, readCost(e.cost.mana)))) return; if (!(await this.payExtras(c.me, c.src, e.cost, card)).ok) return; }
        return this.run(e.do, c);
      }
      case 'if': if (this.check(e.c, c) !== !!e.not) return this.run(e.do, c); return;
      case 'unlesspay': {
        const [p] = this.whos(e.who, c), n = readCost(e.mana);
        if (p !== undefined && this.plan(p, n) && await this.agents[p].ask(this, p, { t: 'yes', text: `Pay ${e.mana}?`, card, body: { targets: [], do: [] } })) { await this.pay(p, n); return; }
        return this.run(e.do, c);
      }
    }
  }

  /* ---------- combat ---------- */
  canAttack(id: number): boolean {
    const i = this.i(id), v = this.view(id);
    return i.zone === 'bf' && this.isType(id, 'creature') && !i.tapped && (!i.sick || v.kw.has('haste')) && !v.kw.has('defender') && !v.cant.has('attack');
  }
  canBlock(b: number, a: number): boolean {
    const B = this.view(b), A = this.view(a), bi = this.i(b), bd = this.def(b), ad = this.def(a);
    if (bi.tapped || !this.isType(b, 'creature') || B.cant.has('block') || A.cant.has('blocked') || A.kw.has('unblockable') || this.i(a).atk !== bi.ctrl) return false;
    if (A.kw.has('flying') && !B.kw.has('flying') && !B.kw.has('reach')) return false;
    if (B.kw.has('onlyfly') && !A.kw.has('flying')) return false;
    if (A.kw.has('evade') && !B.kw.has('flying') && !B.kw.has('reach')) return false;
    if (A.kw.has('shadow') !== B.kw.has('shadow')) return false;
    if (A.kw.has('horsemanship') && !B.kw.has('horsemanship')) return false;
    if (A.kw.has('skulk') && B.p > A.p) return false;
    if (A.kw.has('daunt') && B.p <= 2) return false;
    if (A.kw.has('fear') && !bd.colors.includes('B') && !bd.types.includes('artifact')) return false;
    if (A.kw.has('intimidate') && !bd.types.includes('artifact') && !bd.colors.some(c => ad.colors.includes(c))) return false;
    for (const [w, l] of [['islandwalk', 'island'], ['swampwalk', 'swamp'], ['forestwalk', 'forest'], ['mountainwalk', 'mountain'], ['plainswalk', 'plains']]) if (A.kw.has(w) && this.bf(bi.ctrl).some(x => this.def(x).subs.includes(l))) return false;
    if ([...A.kw].some(k => k.startsWith('protection from ') && bd.colors.includes(COLN[k.slice(16)] as never))) return false;
    return true;
  }
  /** Keeps only blocks that are allowed together. */
  cleanBlocks(bl: [number, number][]): [number, number][] {
    const seen = new Set<number>();
    let out = bl.filter(([b, a]) => { if (seen.has(b) || !this.canBlock(b, a)) return false; seen.add(b); return true; });
    for (const a of new Set(out.map(x => x[1]))) {
      const n = out.filter(x => x[1] === a).length;
      if (this.has(a, 'menace') && n < 2) out = out.filter(x => x[1] !== a);
      if (this.has(a, 'onlyone') && n > 1) { let k = 0; out = out.filter(x => x[1] !== a || k++ === 0); }
    }
    return out;
  }

  async attack(p: number, decl: { id: number; at: number }[]) {
    const S = this.s;
    decl = decl.filter(d => this.canAttack(d.id) && !this.P(d.at).lost);
    if (!decl.length) return;
    S.phase = 'combat'; S.attackDone = true;
    for (const d of decl) { const i = this.i(d.id); i.atk = d.at; i.blocked = false; if (!this.has(d.id, 'vigilance')) i.tapped = true; }
    this.P(p).t.attacked += decl.length; this.P(p).s.maxAtk = Math.max(this.P(p).s.maxAtk, decl.length);
    const who = [...new Set(decl.map(d => d.at))];
    this.log(p, `${pname(this.P(p))} attack${this.P(p).human ? '' : 's'} ${who.map(w => (this.P(w).human ? 'you' : this.P(w).name)).join(' and ')} with ${decl.length === 1 ? this.def(decl[0].id).name : `${decl.length} creatures`}`);
    this.touch();
    await this.beat('attack', { ids: decl.map(d => d.id), by: p });
    for (const d of decl) this.emit('attacks', d.id, { it: [this.ref(d.id)], that: d.at, alone: decl.length === 1, count: decl.length });
    this.emit('youattack', null, { pl: p, count: decl.length });
    await this.flush();
    await this.priority('attacks');
    // Blocks
    for (const w of who) {
      if (this.P(w).lost) continue;
      const at = this.attackers().filter(a => this.i(a).atk === w);
      if (!at.length) continue;
      const bl = this.cleanBlocks(await this.agents[w].ask(this, w, { t: 'block', attackers: at }) ?? []);
      for (const [b, a] of bl) { this.i(b).blk = a; this.i(a).blocked = true; }
      if (bl.length) this.log(w, `${pname(this.P(w))} block${this.P(w).human ? '' : 's'} with ${bl.map(([b]) => this.def(b).name).join(', ')}`);
      this.touch();
      for (const [b] of bl) this.emit('blocks', b, { it: [this.ref(b)] });
      for (const a of new Set(bl.map(x => x[1]))) this.emit('blocked', a, { it: [this.ref(a)], that: this.i(a).atk });
      for (const [b, a] of bl) { this.emit('blkc', b, { it: [this.ref(a)], that: p }); this.emit('blkdc', a, { it: [this.ref(b)], that: w }); }
    }
    for (const a of this.attackers()) if (!this.i(a).blocked) this.emit('unblocked', a, { it: [this.ref(a)], that: this.i(a).atk });
    await this.flush();
    await this.beat('blocks', { by: p });
    for (const q of this.alive()) await this.agents[q.id].window(this, q.id, 'blocks');
    if (!S.fog) {
      const quick = this.fighters().some(id => this.has(id, 'first strike') || this.has(id, 'double strike'));
      if (quick) { this.strike(true); await this.beat('damage', { by: p }); await this.flush(); }
      this.strike(false);
    }
    await this.beat('damage', { by: p });
    await this.flush();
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
  private async runLater(at: 'end' | 'upkeep') {
    // "The next end step" said during an end step means the one after.
    const due = (this.s.later ?? []).filter(l => l.at === at && l.not !== this.s.turn); if (!due.length) return;
    this.s.later = this.s.later!.filter(l => !due.includes(l));
    for (const l of due) await this.run(l.do, { ...this.ctx(l.me, l.src), it: l.it, tg: l.tg, amt: l.amt, x: l.x });
    await this.flush();
  }
  attackers() { return this.s.bf.filter(id => this.i(id).atk >= 0); }
  fighters() { return this.s.bf.filter(id => this.i(id).atk >= 0 || this.i(id).blk); }
  private strike(first: boolean) {
    const hits: [number, Ref, number][] = [];
    const now = (id: number) => { const f = this.has(id, 'first strike'), d = this.has(id, 'double strike'); return first ? f || d : !f || d; };
    for (const a of this.attackers()) {
      const v = this.view(a), i = this.i(a);
      const bs = this.s.bf.filter(b => this.i(b).blk === a);
      if (now(a) && v.p > 0) {
        let left = v.p;
        if (!i.blocked) hits.push([a, { p: i.atk }, left]);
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
      for (const b of bs) if (now(b) && this.view(b).p > 0) hits.push([b, this.ref(a), this.view(b).p]);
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
      P.turns++; P.landsLeft = 1 + (S.start.twist === 'overgrowth' ? 1 : 0) + this.statics('extraLand').filter(x => this.i(x.id).ctrl === p).length;
      S.attackDone = false; S.fought = false;
      for (const q of S.players) q.t = { cast: 0, drew: 0, gained: 0, lostLife: 0, attacked: 0, dealt: 0 };
      const stay = new Set(this.statics('noUntap').flatMap(({ st, id }) => (st.on === 'self' ? [id] : [this.i(id).attached])));
      for (const id of this.bf(p)) { const i = this.i(id); i.sick = false; if (i.stun > 0) i.stun--; else if (!stay.has(id)) this.untap(id); if (i.goad === p) i.goad = -1; }
      this.log(p, P.human ? 'Your turn' : `${P.name}’s turn`);
      this.touch();
      await this.beat('turn', { by: p });
      this.emit('upkeep', null, {}); await this.flush();
      await this.runLater('upkeep');
      await this.priority('upkeep');
      if (!(S.turn === 1 && S.players.length === 2)) this.draw(p, S.start.twist === 'plenty' ? 2 : 1);
      this.emit('drawstep', null, {}); await this.flush();
      await this.priority('draw');
      S.phase = 'main1';
      this.emit('main', null, {}); await this.flush();
    }
    await this.agents[p].main(this, p);
    if (!S.fought) { await this.startCombat(false); this.emit('main2', null, {}); await this.flush(); }
    S.phase = 'end';
    this.emit('end', null, {}); await this.flush();
    await this.runLater('end');
    if (S.start.twist === 'drain') { this.loseLife(p, 1); await this.flush(); }
    await this.priority('end');
    // Undo may have replaced the player objects since the turn began, so read them fresh.
    const hand = this.P(p).hand;
    if (hand.length > 7 && !this.statics('noMaxHand').some(x => x.st.n === undefined && this.i(x.id).ctrl === p)) {
      const n = hand.length - 7;
      const ids: number[] = await this.agents[p].ask(this, p, { t: 'pick', from: [...hand], min: n, max: n, why: 'discard', card: '', good: false });
      for (const id of ids) this.discard(p, id);
    }
    await this.flush();
    this.cleanup();
    await this.flush();
    this.next();
  }
  /** Ends "until end of turn" effects. */
  cleanup() {
    for (const id of [...this.s.bf]) {
      const i = this.i(id); if (!i || i.zone !== 'bf') continue;
      if (i.eot.kw.includes('unearthed')) { this.move(id, 'exile'); continue; }
      if (i.eot.ctrlBack !== undefined) { i.ctrl = i.eot.ctrlBack; i.sick = true; }
      i.dmg = 0; i.dtDmg = false; i.eot = { p: 0, t: 0, kw: [], cant: [] };
    }
    for (const p of this.s.players) p.mana = {};
    this.s.died = 0; this.s.fog = false; this.lki.clear();
    this.touch();
  }
  private next() {
    const S = this.s;
    do S.active = (S.active + 1) % S.players.length; while (this.P(S.active).lost);
    S.turn++; S.phase = 'untap'; this.touch();
  }

  snapshot(): State { const { defs, ...rest } = this.s; return { ...clone(rest), defs }; }
  restore(z: State) { const { defs, ...rest } = z; const all = { ...this.s.defs, ...defs }; this.s.later = []; this.s.fought = false; Object.assign(this.s, clone(rest)); this.s.defs = all; this.queue = []; this.touch(); }
}

const LANDTYPES = new Set(['plains', 'island', 'swamp', 'mountain', 'forest', 'equipment', 'aura', 'vehicle', 'gate', 'desert', 'cave', 'treasure', 'food', 'clue']);
const COLN: Record<string, string> = { white: 'W', blue: 'U', black: 'B', red: 'R', green: 'G' };
const cmp = (n: number, c: ['>=' | '<=' | '=', number]) => (c[0] === '>=' ? n >= c[1] : c[0] === '<=' ? n <= c[1] : n === c[1]);
export const same = (a: Ref, b: Ref) => ('p' in a ? 'p' in b && a.p === b.p : 'o' in b && a.o === b.o);

/** Merges chosen modes into one body, renumbering target slots. */
export function joinBodies(bs: Body[]): Body {
  const out: Body = { targets: [], do: [] };
  for (const b of bs) {
    const k = out.targets.length;
    const fix = (x: unknown): unknown => {
      if (Array.isArray(x)) return x.map(fix);
      if (x && typeof x === 'object') {
        const o = Object.fromEntries(Object.entries(x).map(([q, v]) => [q, fix(v)])) as Record<string, unknown>;
        if (o.k === 'target') o.i = (o.i as number) + k;
        if (typeof o.t === 'number' && Object.keys(o).length === 1) o.t = o.t + k;
        return o;
      }
      return x;
    };
    out.targets.push(...b.targets); out.do.push(...(fix(b.do) as Eff[]));
  }
  return out;
}
